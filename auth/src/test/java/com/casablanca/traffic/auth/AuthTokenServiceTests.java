package com.casablanca.traffic.auth;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class AuthTokenServiceTests {
    private final AuthTokenService tokens = new AuthTokenService("test-secret-with-more-than-thirty-two-characters");

    @Test
    void signedRoleAndSubjectAreVerified() {
        var claims = tokens.verifyClaims(tokens.create(42L, "ADMIN"));
        assertNotNull(claims);
        assertEquals(42L, claims.id());
        assertEquals("ADMIN", claims.role());
    }

    @Test
    void alteredTokenIsRejected() {
        String token = tokens.create(42L, "ANALYST");
        String[] parts = token.split("\\.");
        String changed = parts[0] + "." + parts[1] + "." + (parts[2].startsWith("A") ? "B" : "A") + parts[2].substring(1);
        assertNull(tokens.verifyClaims(changed));
    }
}
