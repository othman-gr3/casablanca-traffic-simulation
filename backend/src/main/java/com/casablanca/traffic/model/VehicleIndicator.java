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
    name = "vehicle_indicators",
    uniqueConstraints = {
        @UniqueConstraint(name = "uk_vehicle_indicator_key", columnNames = {"idempotencyKey"}),
        @UniqueConstraint(
            name = "uk_indicateur_composite",
            columnNames = {"runId", "nature", "portee", "cible_id", "debut_sim", "fin_sim"}
        )
    },
    indexes = @Index(name = "idx_ind_sim_nature_portee", columnList = "runId,nature,portee")
)
public class VehicleIndicator {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    private Integer runId;
    private String kind;
    private String nature;
    @Column(name = "portee")
    private String scope;
    @Column(name = "cible_id")
    private String targetId;
    @Column(name = "debut_sim")
    private Double startSim;
    @Column(name = "fin_sim")
    private Double endSim;
    @Column(name = "valeur")
    private Double valeur;
    private String vehicleId;
    private String idempotencyKey;
    @Column(length = 50000)
    private String payload;

    public VehicleIndicator() {}
    public Long getId() { return id; }
    public Integer getRunId() { return runId; }
    public void setRunId(Integer runId) { this.runId = runId; }
    public String getKind() { return kind; }
    public void setKind(String kind) { this.kind = kind; }
    public String getNature() { return nature; }
    public void setNature(String nature) { this.nature = nature; }
    public String getScope() { return scope; }
    public void setScope(String scope) { this.scope = scope; }
    public String getTargetId() { return targetId; }
    public void setTargetId(String targetId) { this.targetId = targetId; }
    public Double getStartSim() { return startSim; }
    public void setStartSim(Double startSim) { this.startSim = startSim; }
    public Double getEndSim() { return endSim; }
    public void setEndSim(Double endSim) { this.endSim = endSim; }
    public Double getValeur() { return valeur; }
    public void setValeur(Double valeur) { this.valeur = valeur; }
    public String getVehicleId() { return vehicleId; }
    public void setVehicleId(String vehicleId) { this.vehicleId = vehicleId; }
    public String getIdempotencyKey() { return idempotencyKey; }
    public void setIdempotencyKey(String idempotencyKey) { this.idempotencyKey = idempotencyKey; }
    public String getPayload() { return payload; }
    public void setPayload(String payload) { this.payload = payload; }
}
