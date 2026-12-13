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
    name = "intersection_states",
    uniqueConstraints = @UniqueConstraint(
        name = "uk_intersection_state_composite",
        columnNames = {"runId", "intersectionId", "simulationTime"}
    ),
    indexes = @Index(name = "idx_state_sim_time", columnList = "runId,simulationTime")
)
public class IntersectionState {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    private Integer runId;
    private String intersectionId;
    private Double simulationTime;
    private String phase;
    private Integer phaseActive;
    private String signal;
    private Double boulevardAverageSpeed;
    @Column(length = 4000)
    private String queuesJson;
    @Column(length = 10000)
    private String payload;

    public IntersectionState() {}

    public Long getId() { return id; }
    public Integer getRunId() { return runId; }
    public void setRunId(Integer runId) { this.runId = runId; }
    public String getIntersectionId() { return intersectionId; }
    public void setIntersectionId(String intersectionId) { this.intersectionId = intersectionId; }
    public Double getSimulationTime() { return simulationTime; }
    public void setSimulationTime(Double simulationTime) { this.simulationTime = simulationTime; }
    public String getPhase() { return phase; }
    public void setPhase(String phase) { this.phase = phase; }
    public Integer getPhaseActive() { return phaseActive; }
    public void setPhaseActive(Integer phaseActive) { this.phaseActive = phaseActive; }
    public String getSignal() { return signal; }
    public void setSignal(String signal) { this.signal = signal; }
    public Double getBoulevardAverageSpeed() { return boulevardAverageSpeed; }
    public void setBoulevardAverageSpeed(Double value) { this.boulevardAverageSpeed = value; }
    public String getQueuesJson() { return queuesJson; }
    public void setQueuesJson(String queuesJson) { this.queuesJson = queuesJson; }
    public String getPayload() { return payload; }
    public void setPayload(String payload) { this.payload = payload; }
}
