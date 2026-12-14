package com.casablanca.traffic.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;

@Entity
@Table(name = "simulation_runs")
public class SimulationRun {
    @Id
    private Integer runId;
    private String scenarioId;
    private Integer seed;
    private String status;
    @Enumerated(EnumType.STRING)
    private SimulationState state;
    private String controller;
    private Integer stepsRequested;
    private Integer stepsCompleted;
    private Instant startedAt;
    private Instant finishedAt;
    private Instant updatedAt;
    private Boolean complete;
    private Long expectedObservations;
    private Long expectedStates;
    private Long expectedDecisions;
    private Long expectedIndicators;
    private Long expectedLifecycleEvents;
    private Boolean startedEventRecorded = Boolean.FALSE;
    private Boolean finishedEventRecorded = Boolean.FALSE;
    @Column(name = "owner_id")
    private Long ownerId;
    @Column(length = 2000)
    private String errorMessage;

    public SimulationRun() {}

    public SimulationRun(Integer runId) {
        this.runId = runId;
        this.startedAt = Instant.now();
        this.updatedAt = this.startedAt;
        this.state = SimulationState.EN_PREPARATION;
        this.status = "EN_PREPARATION";
        this.complete = Boolean.FALSE;
    }

    public Integer getRunId() { return runId; }
    public void setRunId(Integer runId) { this.runId = runId; }
    public Integer getId() { return runId; }
    public String getScenarioId() { return scenarioId; }
    public void setScenarioId(String scenarioId) { this.scenarioId = scenarioId; }
    public Integer getSeed() { return seed; }
    public void setSeed(Integer seed) { this.seed = seed; }
    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }
    public SimulationState getState() { return state; }
    public void setState(SimulationState state) {
        this.state = state;
        if (state != null) {
            this.status = state.name();
        }
    }
    public String getController() { return controller; }
    public void setController(String controller) { this.controller = controller; }
    public String getMode() { return controller; }
    public Integer getStepsRequested() { return stepsRequested; }
    public void setStepsRequested(Integer stepsRequested) { this.stepsRequested = stepsRequested; }
    public Integer getStepsCompleted() { return stepsCompleted; }
    public void setStepsCompleted(Integer stepsCompleted) { this.stepsCompleted = stepsCompleted; }
    public Instant getStartedAt() { return startedAt; }
    public void setStartedAt(Instant startedAt) { this.startedAt = startedAt; }
    public Instant getFinishedAt() { return finishedAt; }
    public void setFinishedAt(Instant finishedAt) { this.finishedAt = finishedAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(Instant updatedAt) { this.updatedAt = updatedAt; }
    public Boolean getComplete() {
        // Rows created before count verification was introduced must not be
        // advertised as comparable just because an older code path set true.
        return Boolean.TRUE.equals(complete)
                && expectedObservations != null
                && expectedStates != null
                && expectedDecisions != null
                && expectedIndicators != null
                && expectedLifecycleEvents != null;
    }
    public void setComplete(Boolean complete) { this.complete = complete; }
    public Long getExpectedObservations() { return expectedObservations; }
    public void setExpectedObservations(Long expectedObservations) { this.expectedObservations = expectedObservations; }
    public Long getExpectedStates() { return expectedStates; }
    public void setExpectedStates(Long expectedStates) { this.expectedStates = expectedStates; }
    public Long getExpectedDecisions() { return expectedDecisions; }
    public void setExpectedDecisions(Long expectedDecisions) { this.expectedDecisions = expectedDecisions; }
    public Long getExpectedIndicators() { return expectedIndicators; }
    public void setExpectedIndicators(Long expectedIndicators) { this.expectedIndicators = expectedIndicators; }
    public Long getExpectedLifecycleEvents() { return expectedLifecycleEvents; }
    public void setExpectedLifecycleEvents(Long expectedLifecycleEvents) { this.expectedLifecycleEvents = expectedLifecycleEvents; }
    public Boolean getStartedEventRecorded() { return startedEventRecorded; }
    public void setStartedEventRecorded(Boolean startedEventRecorded) { this.startedEventRecorded = startedEventRecorded; }
    public Boolean getFinishedEventRecorded() { return finishedEventRecorded; }
    public void setFinishedEventRecorded(Boolean finishedEventRecorded) { this.finishedEventRecorded = finishedEventRecorded; }
    public Long getOwnerId() { return ownerId; }
    public void setOwnerId(Long ownerId) { this.ownerId = ownerId; }
    public String getErrorMessage() { return errorMessage; }
    public void setErrorMessage(String errorMessage) { this.errorMessage = errorMessage; }
}
