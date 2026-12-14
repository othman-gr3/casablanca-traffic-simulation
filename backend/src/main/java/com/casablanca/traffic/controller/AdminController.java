package com.casablanca.traffic.controller;

import com.casablanca.traffic.auth.ActivityLogRepository;
import com.casablanca.traffic.auth.AnalystContext;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/admin")
public class AdminController {
    private final ActivityLogRepository activity;
    public AdminController(ActivityLogRepository activity) {
        this.activity=activity;
    }
    public record ActivityEntry(Long id,Long analystId,String displayName,String email,String eventType,
                                java.time.Instant occurredAt,String details) {}
    private void requireAdmin() {
        if(!"ADMIN".equals(AnalystContext.getRole()))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN,"Accès réservé à l’administrateur configuré.");
    }
    @GetMapping("/activity") public Page<ActivityEntry> activity(@RequestParam(defaultValue="0") int page,
            @RequestParam(defaultValue="20") int size){
        requireAdmin();
        return activity.findAll(PageRequest.of(Math.max(0,page),Math.min(100,Math.max(1,size)),
                org.springframework.data.domain.Sort.by("occurredAt").descending()))
            .map(log -> new ActivityEntry(log.getId(), log.getAnalystId(), "", "",
                    log.getEventType(), log.getOccurredAt(), log.getDetails()));
    }
}
