package com.casablanca.traffic.controller;
import com.casablanca.traffic.auth.*;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.web.bind.annotation.*;
@RestController @RequestMapping("/api/activity")
public class ActivityController {
    private final ActivityLogRepository logs;
    public ActivityController(ActivityLogRepository logs){this.logs=logs;}
    public record LogoutRequest() {}
    @GetMapping public Page<ActivityLog> history(@RequestParam(defaultValue="0") int page,@RequestParam(defaultValue="20") int size){return logs.findAllByAnalystIdOrderByOccurredAtDesc(AnalystContext.requireId(),PageRequest.of(Math.max(0,page),Math.min(100,Math.max(1,size))));}
    @PostMapping("/logout") public void logout(){logs.save(new ActivityLog(AnalystContext.requireId(),"LOGOUT","Déconnexion de la session"));}
}
