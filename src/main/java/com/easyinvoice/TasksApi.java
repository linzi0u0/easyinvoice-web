package com.easyinvoice;

import java.util.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.http.*;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import static com.easyinvoice.AccountsApi.uid;

@RestController
@RequestMapping("/api")
class TasksApi {
    private final QueueService queue;
    private final PythonTools tools;

    TasksApi(QueueService queue, PythonTools tools) {
        this.queue=queue;
        this.tools=tools;
    }

    @PostMapping("/batches")
    Map<String,UUID> create(Authentication auth,@Valid @RequestBody QueueService.Create body) {
        return Map.of("batchId",queue.create(uid(auth),body));
    }

    @GetMapping("/batches")
    List<QueueService.Summary> list(Authentication auth) { return queue.list(uid(auth)); }

    @GetMapping("/batches/{id}")
    Map<String,Object> batch(Authentication auth,@PathVariable UUID id) {
        return Map.of("batchId",id,"tasks",queue.bundle(uid(auth),id,false).tasks());
    }

    @GetMapping("/tasks/next")
    ResponseEntity<QueueService.View> next(Authentication auth,@RequestParam(required=false) UUID batchId) {
        var task=queue.next(uid(auth),batchId);
        return task==null?ResponseEntity.noContent().build():ResponseEntity.ok(task);
    }

    @GetMapping("/tasks/{id}")
    QueueService.View task(Authentication auth,@PathVariable UUID id) {
        return queue.get(uid(auth),id);
    }

    @PostMapping("/tasks/{id}/release")
    QueueService.View release(Authentication auth,@PathVariable UUID id) {
        return queue.release(uid(auth),id);
    }

    @PostMapping("/tasks/{id}/correct")
    QueueService.View correct(Authentication auth,@PathVariable UUID id,@RequestBody @Valid QueueService.Invoice body) {
        return queue.correct(uid(auth),id,body);
    }

    @PostMapping("/tasks/{id}/result")
    QueueService.View result(Authentication auth,@PathVariable UUID id,@RequestBody @Valid QueueService.Report body) {
        return queue.report(uid(auth),id,body);
    }

    record Phase(@NotBlank @Size(max=80) String phase) {}

    @PostMapping("/events/rate-limit")
    Map<String,Object> pause(Authentication auth,@RequestBody @Valid Phase body) {
        return queue.state(uid(auth),body.phase());
    }

    @GetMapping("/proxy/state")
    Map<String,Object> state(Authentication auth) { return queue.state(uid(auth),null); }

    @PostMapping("/recognize")
    Object recognize(@RequestParam("file") MultipartFile file) { return tools.recognize(file); }

    record CaptchaInput(@Size(max=4_000_000) String imageBase64,@Size(max=80) String hint) {}

    @PostMapping("/captcha/ocr")
    Object captcha(@RequestBody @Valid CaptchaInput body) {
        return tools.captcha(body.imageBase64(),body.hint());
    }

    Object captcha(String imageBase64,String hint) { return tools.captcha(imageBase64,hint); }

    @GetMapping("/package/{batchId}")
    ResponseEntity<byte[]> download(Authentication auth,@PathVariable UUID batchId) {
        return export(uid(auth),batchId,false);
    }

    @GetMapping("/excel/{batchId}")
    ResponseEntity<byte[]> excel(Authentication auth,@PathVariable UUID batchId) {
        return export(uid(auth),batchId,true);
    }

    ResponseEntity<byte[]> export(UUID owner,UUID batchId,boolean excel) {
        if(excel) return ResponseEntity.ok()
            .header("Content-Disposition","attachment; filename=batch-"+batchId+".xlsx")
            .contentType(MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))
            .body(tools.excel(queue.bundle(owner,batchId,false)));
        var data=tools.pack(queue.bundle(owner,batchId,true));
        return ResponseEntity.ok().header("Content-Disposition","attachment; filename=batch-"+batchId+".zip")
            .contentType(MediaType.parseMediaType("application/zip")).body(data);
    }
}
