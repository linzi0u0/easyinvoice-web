package com.easyinvoice;

import java.util.*;
import java.util.concurrent.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties={"spring.datasource.url=jdbc:h2:mem:qa;DB_CLOSE_DELAY=-1",
    "spring.jpa.hibernate.ddl-auto=create-drop","BILLING_MOCK_SECRET=local-only"})
@AutoConfigureMockMvc
class ApiTests {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired QueueService service;
    @Autowired Accounts users;

    private String login() throws Exception {
        String body=json.writeValueAsString(Map.of("email",UUID.randomUUID()+"@example.test","password","sample-test-pass"));
        mvc.perform(post("/api/auth/register").contentType("application/json").content(body))
            .andExpect(status().isOk()).andExpect(jsonPath("$.userId").isString());
        String token=mvc.perform(post("/api/auth/login").contentType("application/json").content(body))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        return "Bearer "+json.readTree(token).get("token").asText();
    }

    private UUID account() {
        var user=new Account();
        user.email=UUID.randomUUID()+"@example.test";
        return users.save(user).id;
    }

    private UUID batch(UUID user) {
        var invoice=new QueueService.Invoice("","00123456789012345678","20261211","32.10");
        return service.create(user,new QueueService.Create("demo",List.of(invoice,invoice)));
    }

    @Test void ownerOnlyAndPause() throws Exception {
        mvc.perform(get("/api/me")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/me").header("Authorization","Bearer invalid")).andExpect(status().isUnauthorized());
        var token=login();
        mvc.perform(get("/api/me").header("Authorization",token))
            .andExpect(status().isOk()).andExpect(jsonPath("$.used").value(0));
        mvc.perform(post("/api/batches").header("Authorization",token).contentType("application/json")
            .content("{\"items\":[{}]}")).andExpect(status().isBadRequest());
        var id=batch(account());
        for(String url:List.of("/api/batches/","/api/package/"))
            mvc.perform(get(url+id).header("Authorization",token)).andExpect(status().isNotFound());
        mvc.perform(post("/api/events/rate-limit").header("Authorization",token)
            .contentType("application/json").content("{\"phase\":\"submit\"}"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.switchProxy").value(false));
        mvc.perform(get("/api/tasks/next").header("Authorization",token)).andExpect(status().isTooManyRequests());
    }

    @Test void serializedClaimAndIdempotentReport() throws Exception {
        UUID owner=account();
        batch(owner);
        try(var pool=Executors.newFixedThreadPool(2)) {
            var a=pool.submit(()->service.next(owner));
            var b=pool.submit(()->service.next(owner));
            var task=a.get().id();
            assertEquals(task,b.get().id());
            var report=new QueueService.Report("一致","手动记录",null,false);
            assertThrows(ResponseStatusException.class,()->service.report(account(),task,report));
            assertEquals("done",service.report(owner,task,report).status());
            service.report(owner,task,report);
            assertEquals(1,users.findById(owner).orElseThrow().used);
            var next=service.next(owner);
            assertNotEquals(task,next.id());
            service.report(owner,next.id(),new QueueService.Report("失败","未查验",null,true));
            assertNull(service.next(owner));
            assertEquals(1,users.findById(owner).orElseThrow().used);
        }
    }

    @Test void screenshotIsScopedAndZipContainsOnlyRequestedBatch() throws Exception {
        UUID owner=account();
        UUID first=batch(owner);
        UUID second=batch(owner);
        var task=service.next(owner);
        String png="iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
        service.report(owner,task.id(),new QueueService.Report("recorded",null,png,false));
        assertEquals(1,service.bundle(owner,first,true).images().size());
        assertTrue(service.bundle(owner,second,true).images().isEmpty());
        assertThrows(ResponseStatusException.class,()->service.bundle(account(),first,true));
        var zip=tools.pack(service.bundle(owner,first,true));
        try(var stream=new java.util.zip.ZipInputStream(new java.io.ByteArrayInputStream(zip))) {
            var names=new HashSet<String>();
            for(var entry=stream.getNextEntry();entry!=null;entry=stream.getNextEntry()) names.add(entry.getName());
            assertEquals(Set.of("results.json","results.xlsx",task.id()+".png"),names);
        }
    }

    @Test void scopedResumeCorrectionAndProgress() throws Exception {
        var owner=account();
        var first=batch(owner);
        var second=batch(owner);
        var t=service.next(owner,second);
        assertEquals(second,t.batchId());
        assertEquals(1,service.list(owner).stream().filter(b->b.id().equals(second)).findFirst().orElseThrow().running());
        assertThrows(ResponseStatusException.class,()->service.next(owner,first));
        assertThrows(ResponseStatusException.class,()->service.release(account(),t.id()));
        service.release(owner,t.id());
        var correction=new QueueService.Invoice("","00000000000000000077","20261110","150.70");
        assertThrows(ResponseStatusException.class,()->service.correct(account(),t.id(),correction));
        service.correct(owner,t.id(),correction);
        var resumed=service.next(owner,second);
        assertEquals(t.id(),resumed.id());
        assertEquals("150.70",resumed.amount());
        assertEquals(2,resumed.attempts());
        service.report(owner,t.id(),new QueueService.Report("一致","=1+2",null,false));
        assertThrows(ResponseStatusException.class,()->service.correct(owner,t.id(),correction));
        assertThrows(ResponseStatusException.class,()->service.next(account(),second));
        var last=service.next(owner,second);
        service.report(owner,last.id(),new QueueService.Report("跳过",null,null,true));
        assertNull(service.next(owner,second));
        assertEquals(first,service.next(owner,first).batchId());
        var summary=service.list(owner).stream().filter(b->b.id().equals(second)).findFirst().orElseThrow();
        assertEquals(1,summary.done());
        assertEquals(1,summary.failed());
        var xlsx=tools.excel(service.bundle(owner,second,false));
        try(var stream=new java.util.zip.ZipInputStream(new java.io.ByteArrayInputStream(xlsx))) {
            for(var e=stream.getNextEntry();e!=null;e=stream.getNextEntry()) {
                if(e.getName().equals("xl/worksheets/sheet1.xml")) {
                    var sheet=new String(stream.readAllBytes(),java.nio.charset.StandardCharsets.UTF_8);
                    assertTrue(sheet.contains("00000000000000000077"));
                    assertTrue(sheet.contains("=1+2"));
                    assertFalse(sheet.contains("<f>"));
                    return;
                }
            }
        }
        fail("Missing Excel sheet");
    }

    @Test void quickStartRollsBackOnConflictAndRejectsDuplicateNumbers() {
        var owner=account();
        var input=new QueueService.Invoice("","00000000000000000010","20261210","100.00");
        var one=new QueueService.Create("first",List.of(input));
        var dup=new QueueService.Create("duplicate",List.of(input,input));
        assertThrows(ResponseStatusException.class,()->service.start(owner,dup));
        assertTrue(service.list(owner).isEmpty());
        var active=service.start(owner,one);
        assertEquals("running",active.status());
        assertThrows(ResponseStatusException.class,()->service.start(owner,one));
        assertEquals(1,service.list(owner).size());
        service.report(owner,active.id(),new QueueService.Report("一致","浏览器读取查验结果",null,false));
        assertNull(service.next(owner,active.batchId()));
    }

    @Autowired PythonTools tools;

    @Test void mockPaymentSecretAndReplay() throws Exception {
        String token=login();
        String order=mvc.perform(post("/api/billing/order").header("Authorization",token)
            .contentType("application/json").content("{\"plan\":\"ten\"}"))
            .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        mvc.perform(post("/api/billing/callback").header("Authorization",token)
            .contentType("application/json").content(order)).andExpect(status().isForbidden());
        for(int i=0;i<2;i++)
            mvc.perform(post("/api/billing/callback").header("Authorization",token)
                .header("X-Mock-Secret","local-only").contentType("application/json").content(order))
                .andExpect(status().isOk());
        mvc.perform(get("/api/me").header("Authorization",token)).andExpect(jsonPath("$.quota").value(10));
    }
}
