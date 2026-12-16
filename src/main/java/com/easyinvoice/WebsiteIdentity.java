package com.easyinvoice;

import java.time.Duration;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.*;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.client.*;
import org.springframework.web.server.ResponseStatusException;
import com.fasterxml.jackson.databind.JsonNode;
import static org.springframework.http.HttpStatus.*;

@Service
class WebsiteIdentity {
    private final Accounts accounts;
    private final RestClient client;
    private final jakarta.servlet.http.HttpServletRequest request;

    WebsiteIdentity(Accounts accounts, jakarta.servlet.http.HttpServletRequest request, @Value("${WEBSITE_API:}") String baseUrl) {
        this.accounts = accounts;
        this.request = request;
        // HttpURLConnection silently drops Origin, which the production website requires.
        var http = java.net.http.HttpClient.newBuilder()
            .version(java.net.http.HttpClient.Version.HTTP_1_1)
            .connectTimeout(Duration.ofSeconds(3)).build();
        var factory = new JdkClientHttpRequestFactory(http);
        factory.setReadTimeout(Duration.ofSeconds(10));
        client = baseUrl.isBlank() ? null : RestClient.builder()
            .baseUrl(baseUrl).requestFactory(factory)
            .defaultHeader("X-EasyInvoice", "1")
            .defaultHeader("Origin", "https://vizsell.com")
            .build();
    }

    boolean enabled() { return client != null; }

    // Only the website checks passwords. The transient session never reaches the extension.
    Account authenticate(AccountsApi.Credentials credentials, boolean signup) {
        try {
            var response = client.post().uri(signup?"/api/register":"/api/login")
                .header("X-Real-IP",java.util.Objects.requireNonNullElse(request.getHeader("X-Real-IP"),request.getRemoteAddr()))
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("username", credentials.normalized(), "password", credentials.password()))
                .retrieve().toBodilessEntity();
            String cookie = response.getHeaders().getFirst(HttpHeaders.SET_COOKIE);
            if (cookie == null) throw new ResponseStatusException(BAD_GATEWAY, "网站未返回登录会话");
            String session = cookie.split(";",2)[0];
            try {
                var info = client.get().uri("/api/me").header(HttpHeaders.COOKIE,session)
                    .retrieve().body(JsonNode.class);
                var user = info == null ? null : info.path("user");
                if (user==null || !user.path("id").asText().matches("[a-f0-9]{64}") ||
                    !user.path("name").asText().equals(credentials.normalized()))
                    throw new ResponseStatusException(BAD_GATEWAY,"账号身份校验失败");
                return link(user.get("id").asText(),user.get("name").asText());
            } finally {
                try {
                    client.post().uri("/api/logout").header(HttpHeaders.COOKIE,session)
                        .retrieve().toBodilessEntity();
                } catch (RestClientException ignored) {
                    System.getLogger("easyinvoice").log(System.Logger.Level.WARNING,"临时会话注销失败");
                }
            }
        } catch (RestClientResponseException ex) {
            throw switch (ex.getStatusCode().value()) {
                case 400 -> new ResponseStatusException(BAD_REQUEST, "用户名需 3–32 位中英文、数字或下划线，密码需 10–128 位");
                case 401 -> new ResponseStatusException(UNAUTHORIZED, "用户名或密码错误");
                case 409 -> new ResponseStatusException(CONFLICT,"该用户名已注册，请直接登录");
                case 429 -> new ResponseStatusException(TOO_MANY_REQUESTS,"尝试过于频繁，请稍后登录");
                default -> new ResponseStatusException(BAD_GATEWAY, "网站账号服务暂不可用");
            };
        } catch (RestClientException ex) {
            throw new ResponseStatusException(BAD_GATEWAY,"无法连接账号服务");
        }
    }

    // Never accept the browser's claimed owner without checking the website's live session.
    java.util.UUID workspaceOwner() {
        if (!enabled()) throw new ResponseStatusException(SERVICE_UNAVAILABLE,"网站账号服务未配置");
        String expected=request.getHeader("X-Owner");
        if (!"1".equals(request.getHeader("X-EasyInvoice")) || expected==null || !expected.matches("[a-f0-9]{64}"))
            throw new ResponseStatusException(FORBIDDEN,"请从网站打开批次");
        var cookies=request.getCookies();
        if (cookies!=null) for (var c:cookies) {
            if (!("__Host-einvoice".equals(c.getName()) || "einvoice".equals(c.getName()))
                || !c.getValue().matches("[a-f0-9]{64}")) continue;
            try {
                var response=client.get().uri("/api/me")
                    .header(HttpHeaders.COOKIE,c.getName()+"="+c.getValue()).retrieve().body(JsonNode.class);
                if (response==null) continue;
                var user=response.path("user");
                if(expected.equals(user.path("id").asText()) && user.path("name").isTextual())
                    return link(expected,user.get("name").asText()).id;
            } catch(RestClientException ex) {
                throw new ResponseStatusException(BAD_GATEWAY,"账号服务暂不可用");
            }
        }
        throw new ResponseStatusException(UNAUTHORIZED,"登录已过期或账号已切换，请刷新网站");
    }

    private Account link(String websiteId,String name) {
        String key = "web:" + websiteId;
        return accounts.findByEmail(key).orElseGet(() -> {
            var account = new Account();
            account.email = key;
            account.websiteName = name;
            try {
                return accounts.saveAndFlush(account);
            } catch(DataIntegrityViolationException e) {
                return accounts.findByEmail(key).orElseThrow(() -> e);
            }
        });
    }
}
