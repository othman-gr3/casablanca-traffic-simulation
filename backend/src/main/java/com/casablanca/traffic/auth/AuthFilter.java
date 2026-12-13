package com.casablanca.traffic.auth;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;

@Component
public class AuthFilter extends OncePerRequestFilter {
    private final AuthTokenService tokens;
    private final AnalystAccountRepository accounts;

    public AuthFilter(AuthTokenService tokens, AnalystAccountRepository accounts) {
        this.tokens = tokens;
        this.accounts = accounts;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        String path = request.getRequestURI();
        return "OPTIONS".equalsIgnoreCase(request.getMethod())
                || "/api/auth/register".equals(path)
                || "/api/auth/login".equals(path)
                || !path.startsWith("/api/");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String header = request.getHeader("Authorization");
        Long id = header != null && header.startsWith("Bearer ") ? tokens.verify(header.substring(7)) : null;
        if (id == null || !accounts.existsById(id)) {
            response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
            response.setContentType("application/json;charset=UTF-8");
            response.getWriter().write("{\"error\":\"Authentification requise. Connectez-vous pour accéder à cette ressource.\"}");
            return;
        }
        AnalystContext.set(id);
        try {
            chain.doFilter(request, response);
        } finally {
            AnalystContext.clear();
        }
    }
}
