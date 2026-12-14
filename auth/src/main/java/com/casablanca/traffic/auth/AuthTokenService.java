package com.casablanca.traffic.auth;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.Base64;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Component
public class AuthTokenService {
    private static final String HEADER = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9";
    private static final long TOKEN_LIFETIME_SECONDS = 8 * 60 * 60;
    private static final Pattern PAYLOAD = Pattern.compile("\\{\\\"sub\\\":\\\"(\\d+)\\\",\\\"role\\\":\\\"(ADMIN|ANALYST)\\\",\\\"iat\\\":(\\d+),\\\"exp\\\":(\\d+)\\}");
    public record Claims(Long id, String role) {}
    private final byte[] secret;

    public AuthTokenService(@Value("${auth.jwt-secret:}") String secret) {
        this.secret = secret.getBytes(StandardCharsets.UTF_8);
        if (this.secret.length < 32) {
            throw new IllegalStateException("JWT_SECRET doit contenir au moins 32 caractères aléatoires");
        }
    }

    public String create(Long analystId, String role) {
        if (!"ADMIN".equals(role) && !"ANALYST".equals(role)) throw new IllegalArgumentException("Rôle invalide");
        long issuedAt = Instant.now().getEpochSecond();
        String payload = Base64.getUrlEncoder().withoutPadding().encodeToString(
                ("{\"sub\":\"" + analystId + "\",\"role\":\"" + role + "\",\"iat\":" + issuedAt + ",\"exp\":" + (issuedAt + TOKEN_LIFETIME_SECONDS) + "}")
                        .getBytes(StandardCharsets.UTF_8));
        String signingInput = HEADER + "." + payload;
        return signingInput + "." + Base64.getUrlEncoder().withoutPadding().encodeToString(sign(signingInput));
    }

    public Claims verifyClaims(String token) {
        try {
            String[] parts = token.split("\\.", -1);
            if (parts.length != 3 || !HEADER.equals(parts[0])) return null;
            byte[] suppliedSignature = Base64.getUrlDecoder().decode(parts[2]);
            if (!MessageDigest.isEqual(sign(parts[0] + "." + parts[1]), suppliedSignature)) return null;
            String payload = new String(Base64.getUrlDecoder().decode(parts[1]), StandardCharsets.UTF_8);
            Matcher matcher = PAYLOAD.matcher(payload);
            if (!matcher.matches()) return null;
            long subject = Long.parseLong(matcher.group(1));
            long issuedAt = Long.parseLong(matcher.group(3));
            long expiresAt = Long.parseLong(matcher.group(4));
            long now = Instant.now().getEpochSecond();
            if (subject < 1 || issuedAt > now + 60 || expiresAt <= now || expiresAt - issuedAt > TOKEN_LIFETIME_SECONDS) return null;
            return new Claims(subject, matcher.group(2));
        } catch (RuntimeException ex) {
            return null;
        }
    }

    public Long verify(String token) {
        Claims claims = verifyClaims(token);
        return claims == null ? null : claims.id();
    }

    private byte[] sign(String input) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret, "HmacSHA256"));
            return mac.doFinal(input.getBytes(StandardCharsets.US_ASCII));
        } catch (Exception ex) {
            throw new IllegalStateException("Impossible de signer le jeton d’accès", ex);
        }
    }
}
