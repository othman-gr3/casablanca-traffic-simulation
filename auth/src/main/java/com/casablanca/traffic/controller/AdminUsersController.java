package com.casablanca.traffic.controller;

import com.casablanca.traffic.auth.AnalystAccountRepository;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Locale;

@RestController
@RequestMapping("/api/admin/users")
public class AdminUsersController {
    private final AnalystAccountRepository accounts;
    private final String adminEmail;

    public AdminUsersController(AnalystAccountRepository accounts, @Value("${app.admin-email:}") String adminEmail) {
        this.accounts = accounts;
        this.adminEmail = adminEmail == null ? "" : adminEmail.trim().toLowerCase(Locale.ROOT);
    }

    public record UserSummary(Long id, String displayName, String email, String role) {}

    @GetMapping
    public List<UserSummary> users() {
        return accounts.findAll().stream().map(a -> new UserSummary(a.getId(), a.getDisplayName(), a.getEmail(),
                adminEmail.equals(a.getEmail().toLowerCase(Locale.ROOT)) ? "ADMIN" : "ANALYST")).toList();
    }
}
