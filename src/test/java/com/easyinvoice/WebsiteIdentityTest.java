package com.easyinvoice;

import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class WebsiteIdentityTest {
    @Test void websiteRequiresOriginAndTransientSession() throws Exception {
        var site = HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
        var loggedOut = new AtomicBoolean();
        site.createContext("/api/", exchange -> {
            try (exchange) {
                exchange.getRequestBody().readAllBytes();
                var headers = exchange.getRequestHeaders();
                boolean validPost = "https://vizsell.com".equals(headers.getFirst("Origin"))
                    && "1".equals(headers.getFirst("X-EasyInvoice"));
                boolean cookie = "__Host-einvoice=test".equals(headers.getFirst("Cookie"));
                String path = exchange.getRequestURI().getPath();
                if (path.equals("/api/login") && validPost && "192.0.2.1".equals(headers.getFirst("X-Real-IP"))) {
                    exchange.getResponseHeaders().add("Set-Cookie","__Host-einvoice=test; Secure; HttpOnly; Path=/");
                } else if (path.equals("/api/logout") && validPost && cookie) {
                    loggedOut.set(true);
                } else if (!path.equals("/api/me") || !cookie) {
                    exchange.sendResponseHeaders(403,-1);
                    return;
                }
                var bytes = ("{\"user\":{\"id\":\"" + "a".repeat(64) + "\",\"name\":\"tester\"}}")
                    .getBytes(StandardCharsets.UTF_8);
                exchange.getResponseHeaders().add("Content-Type","application/json");
                exchange.sendResponseHeaders(200,bytes.length);
                exchange.getResponseBody().write(bytes);
            }
        });
        site.start();
        try {
            var request = new MockHttpServletRequest();
            request.addHeader("X-Real-IP","192.0.2.1");
            var accounts = mock(Accounts.class);
            var expected = new Account();
            when(accounts.findByEmail("web:"+"a".repeat(64))).thenReturn(Optional.of(expected));
            var identity = new WebsiteIdentity(accounts,request,"http://127.0.0.1:"+site.getAddress().getPort());
            assertSame(expected,identity.authenticate(new AccountsApi.Credentials("Tester","example-only"),false));
            assertTrue(loggedOut.get());
        } finally {
            site.stop(0);
        }
    }
}
