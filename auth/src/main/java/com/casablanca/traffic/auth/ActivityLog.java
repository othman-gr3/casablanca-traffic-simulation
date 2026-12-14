package com.casablanca.traffic.auth;

import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "analyst_activity")
public class ActivityLog {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY) private Long id;
    @Column(nullable = false) private Long analystId;
    @Column(nullable = false, length = 40) private String eventType;
    @Column(nullable = false) private Instant occurredAt;
    @Column(length = 500) private String details;
    protected ActivityLog() {}
    public ActivityLog(Long analystId, String eventType, String details) { this.analystId=analystId; this.eventType=eventType; this.details=details; this.occurredAt=Instant.now(); }
    public Long getId(){return id;} public Long getAnalystId(){return analystId;} public String getEventType(){return eventType;} public Instant getOccurredAt(){return occurredAt;} public String getDetails(){return details;}
}
