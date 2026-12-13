package com.casablanca.traffic.model;

import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;

@Entity
@Table(
    name = "observation",
    uniqueConstraints = @UniqueConstraint(
        name = "uk_observation_composite",
        columnNames = {"runId", "vehicleId", "simTime", "observationType"}
    ),
    indexes = {
        @Index(name = "idx_obs_sim_veh", columnList = "runId,vehicleId"),
        @Index(name = "idx_obs_sim_time", columnList = "runId,simTime")
    }
)
public class VehicleObservation {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    private Integer runId;
    private String vehicleId;
    private Double simTime;
    private String edge;
    private Double positionM;
    private Double speedMs;
    private Double waitingS;
    private String observationType;

    public VehicleObservation() {}

    public Long getId() { return id; }
    public Integer getRunId() { return runId; }
    public void setRunId(Integer runId) { this.runId = runId; }
    public String getVehicleId() { return vehicleId; }
    public void setVehicleId(String vehicleId) { this.vehicleId = vehicleId; }
    public Double getSimTime() { return simTime; }
    public void setSimTime(Double simTime) { this.simTime = simTime; }
    public String getEdge() { return edge; }
    public void setEdge(String edge) { this.edge = edge; }
    public Double getPositionM() { return positionM; }
    public void setPositionM(Double positionM) { this.positionM = positionM; }
    public Double getSpeedMs() { return speedMs; }
    public void setSpeedMs(Double speedMs) { this.speedMs = speedMs; }
    public Double getWaitingS() { return waitingS; }
    public void setWaitingS(Double waitingS) { this.waitingS = waitingS; }
    public String getObservationType() { return observationType; }
    public void setObservationType(String observationType) { this.observationType = observationType; }
}
