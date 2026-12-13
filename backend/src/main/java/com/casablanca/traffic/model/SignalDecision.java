package com.casablanca.traffic.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;

@Entity
@Table(
    name = "signal_decisions",
    uniqueConstraints = @UniqueConstraint(
        name = "uk_signal_decision_composite",
        columnNames = {"runId", "intersectionId", "simulationTime"}
    ),
    indexes = @Index(name = "idx_decision_sim_time", columnList = "runId,simulationTime")
)
public class SignalDecision {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    private Integer runId;
    private String intersectionId;
    private Double simulationTime;
    private Integer fromPhase;
    private Integer toPhase;
    private Double greenDuration;
    @Column(length = 2000)
    private String pressuresJson;
    @Column(length = 10000)
    private String payload;

    public SignalDecision() {}
    public Long getId() { return id; }
    public Integer getRunId() { return runId; }
    public void setRunId(Integer runId) { this.runId = runId; }
    public String getIntersectionId() { return intersectionId; }
    public void setIntersectionId(String intersectionId) { this.intersectionId = intersectionId; }
    public Double getSimulationTime() { return simulationTime; }
    public void setSimulationTime(Double simulationTime) { this.simulationTime = simulationTime; }
    public Integer getFromPhase() { return fromPhase; }
    public void setFromPhase(Integer fromPhase) { this.fromPhase = fromPhase; }
    public Integer getToPhase() { return toPhase; }
    public void setToPhase(Integer toPhase) { this.toPhase = toPhase; }
    public Double getGreenDuration() { return greenDuration; }
    public void setGreenDuration(Double greenDuration) { this.greenDuration = greenDuration; }
    public String getPressuresJson() { return pressuresJson; }
    public void setPressuresJson(String pressuresJson) { this.pressuresJson = pressuresJson; }
    public String getPayload() { return payload; }
    public void setPayload(String payload) { this.payload = payload; }
}
