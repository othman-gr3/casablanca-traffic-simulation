package com.casablanca.traffic.model;

import jakarta.persistence.*;

@Entity
@Table(name = "supervision_alerts", indexes = @Index(name = "idx_alert_run_time", columnList = "runId,simulationTime"))
public class SupervisionAlert {
    @Id @Column(length = 160) private String idempotencyKey;
    private Integer runId;
    private String intersectionId;
    private Double simulationTime;
    private String severity;
    private String alertType;
    @Column(length = 1000) private String message;

    protected SupervisionAlert() {}
    public SupervisionAlert(String idempotencyKey, Integer runId, String intersectionId, Double simulationTime,
                            String severity, String alertType, String message) {
        this.idempotencyKey = idempotencyKey;
        this.runId = runId;
        this.intersectionId = intersectionId;
        this.simulationTime = simulationTime;
        this.severity = severity;
        this.alertType = alertType;
        this.message = message;
    }
    public String getIdempotencyKey() { return idempotencyKey; }
    public Integer getRunId() { return runId; }
    public String getIntersectionId() { return intersectionId; }
    public Double getSimulationTime() { return simulationTime; }
    public String getSeverity() { return severity; }
    public String getAlertType() { return alertType; }
    public String getMessage() { return message; }
}
