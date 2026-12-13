package com.casablanca.traffic.controller;

import com.casablanca.traffic.auth.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import java.util.Locale;

@RestController
@RequestMapping("/api/admin")
public class AdminController {
    private final AnalystAccountRepository accounts;
    private final ActivityLogRepository activity;
    private final String adminEmail;
    public AdminController(AnalystAccountRepository accounts, ActivityLogRepository activity,
                          @Value("${app.admin-email:}") String adminEmail) {
        this.accounts=accounts; this.activity=activity;
        this.adminEmail=adminEmail == null ? "" : adminEmail.trim().toLowerCase(Locale.ROOT);
    }
    public record UserSummary(Long id,String displayName,String email,String role) {}
    public record ActivityEntry(Long id,Long analystId,String displayName,String email,String eventType,
                                java.time.Instant occurredAt,String details) {}
    private void requireAdmin() {
        AnalystAccount current=accounts.findById(AnalystContext.requireId()).orElseThrow();
        if(adminEmail.isBlank() || !adminEmail.equals(current.getEmail().toLowerCase(Locale.ROOT)))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,"Accès réservé à l’administrateur configuré.");
    }
    @GetMapping("/users") public java.util.List<UserSummary> users(){
        requireAdmin();
        return accounts.findAll().stream().map(a->new UserSummary(a.getId(),a.getDisplayName(),a.getEmail(),
            adminEmail.equals(a.getEmail().toLowerCase(Locale.ROOT))?"ADMIN":"ANALYST")).toList();
    }
    @GetMapping("/activity") public Page<ActivityEntry> activity(@RequestParam(defaultValue="0") int page,
            @RequestParam(defaultValue="20") int size){
        requireAdmin();
        return activity.findAll(PageRequest.of(Math.max(0,page),Math.min(100,Math.max(1,size)),
                org.springframework.data.domain.Sort.by("occurredAt").descending()))
            .map(log->{ AnalystAccount a=accounts.findById(log.getAnalystId()).orElse(null);
                return new ActivityEntry(log.getId(),log.getAnalystId(),a==null?"Compte supprimé":a.getDisplayName(),
                    a==null?"":a.getEmail(),log.getEventType(),log.getOccurredAt(),log.getDetails()); });
    }
}
