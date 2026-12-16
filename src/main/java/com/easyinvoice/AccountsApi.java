package com.easyinvoice;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.*;
import org.springframework.security.core.Authentication;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@RestController
@RequestMapping("/api")
class AccountsApi {
    private final Accounts accounts;
    private final Orders orders;
    private final BCryptPasswordEncoder passwords;
    private final JwtEncoder encoder;
    private final String mockSecret;
    private final WebsiteIdentity website;

    AccountsApi(Accounts accounts, Orders orders, BCryptPasswordEncoder passwords, JwtEncoder encoder, WebsiteIdentity website,
                @Value("${BILLING_MOCK_SECRET:}") String mockSecret) {
        this.accounts = accounts;
        this.website = website;
        this.orders = orders;
        this.passwords = passwords;
        this.encoder = encoder;
        this.mockSecret = mockSecret;
    }

    record Credentials(@com.fasterxml.jackson.annotation.JsonAlias("username") @NotBlank @Size(max=200) String email,
                       @NotBlank @Size(min=10,max=128) String password) {
        String normalized() { return email.trim().toLowerCase(Locale.ROOT); }
    }

    @PostMapping("/auth/register")
    Map<String,UUID> register(@Valid @RequestBody Credentials credentials) {
        if (website.enabled()) return Map.of("userId",website.authenticate(credentials, true).id);
        if (!credentials.normalized().matches("[^@ ]+@[^@ ]+[.][^@ ]+")) throw new ResponseStatusException(BAD_REQUEST,"请使用邮箱注册");
        if (credentials.password().getBytes(StandardCharsets.UTF_8).length > 72)
            throw new ResponseStatusException(BAD_REQUEST, "密码不能超过 72 字节");
        var user = new Account();
        user.email = credentials.normalized();
        user.passwordHash = passwords.encode(credentials.password());
        try {
            return Map.of("userId", accounts.saveAndFlush(user).id);
        } catch (DataIntegrityViolationException e) {
            throw new ResponseStatusException(CONFLICT,"邮箱已注册");
        }
    }

    @PostMapping("/auth/login")
    Map<String,String> login(@Valid @RequestBody Credentials credentials) {
        var user = website.enabled() ? website.authenticate(credentials, false) : accounts.findByEmail(credentials.normalized())
            .filter(u -> u.websiteName==null && credentials.password().getBytes(StandardCharsets.UTF_8).length<=72
                && passwords.matches(credentials.password(),u.passwordHash))
            .orElseThrow(() -> new ResponseStatusException(UNAUTHORIZED,"邮箱或密码错误"));
        Instant now = Instant.now();
        var claims = JwtClaimsSet.builder().issuer("easyinvoice").subject(user.id.toString())
            .issuedAt(now).expiresAt(now.plusSeconds(8*3600)).build();
        var header = JwsHeader.with(MacAlgorithm.HS256).build();
        return Map.of("token", encoder.encode(JwtEncoderParameters.from(header, claims)).getTokenValue());
    }

    static UUID uid(Authentication auth) { return UUID.fromString(auth.getName()); }

    @GetMapping("/me")
    Map<String,Object> me(Authentication auth) {
        var user = accounts.findById(uid(auth)).orElseThrow();
        return Map.of("username",Objects.requireNonNullElse(user.websiteName,user.email),"email",user.websiteName==null?user.email:"","plan",user.plan,"quota",user.quota,"used",user.used);
    }

    record Plan(@NotBlank @Size(max=40) String plan) {}
    record Callback(@NotNull UUID orderId) {}

    @PostMapping("/billing/order")
    Map<String,Object> order(Authentication auth,@Valid @RequestBody Plan body) {
        if (website.enabled()) throw new ResponseStatusException(FORBIDDEN,"当前免费，暂不支持下单");
        var order = new Purchase();
        order.plan = body.plan();
        order.owner = uid(auth);
        orders.save(order);
        return Map.of("orderId",order.id,"payUrl","","mode","mock","priceCents",100,"credits",10);
    }

    @Transactional
    @PostMapping("/billing/callback")
    Map<String,String> callback(Authentication auth,@Valid @RequestBody Callback body,
                @RequestHeader(value="X-Mock-Secret",defaultValue="") String secret) {
        if (mockSecret.isBlank() || !MessageDigest.isEqual(mockSecret.getBytes(StandardCharsets.UTF_8),
                secret.getBytes(StandardCharsets.UTF_8)))
            throw new ResponseStatusException(FORBIDDEN,"模拟支付未启用或凭证无效");
        var user = accounts.locked(uid(auth)).orElseThrow();
        var order = orders.findByIdAndOwner(body.orderId(),user.id).orElseThrow(
            () -> new ResponseStatusException(NOT_FOUND));
        if ("pending".equals(order.status)) {
            order.status = "paid";
            user.plan = "mock-10";
            user.quota = Math.max(user.quota,user.used)+10;
        }
        return Map.of("status",order.status);
    }
}

@RestControllerAdvice
class Errors {
    @ExceptionHandler(org.springframework.web.bind.MethodArgumentNotValidException.class)
    ResponseEntity<?> invalid() {
        return ResponseEntity.badRequest().body(Map.of("error","字段格式无效，请检查邮箱、密码长度或票面信息"));
    }

    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<?> status(ResponseStatusException e) {
        return ResponseEntity.status(e.getStatusCode()).body(
            Map.of("error", Objects.requireNonNullElse(e.getReason(),"请求无效或记录不存在")));
    }
}
