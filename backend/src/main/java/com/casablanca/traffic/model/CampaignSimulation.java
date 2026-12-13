package com.casablanca.traffic.model;

import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;

@Entity
@Table(
    name = "campagne_simulation",
    uniqueConstraints = @UniqueConstraint(columnNames = {"campaignId", "simulationId"})
)
public class CampaignSimulation {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    private Long campaignId;
    private Integer simulationId;
    private Integer seed;
    private String mode;

    public CampaignSimulation() {}

    public CampaignSimulation(Long campaignId, Integer simulationId, Integer seed, String mode) {
        this.campaignId = campaignId;
        this.simulationId = simulationId;
        this.seed = seed;
        this.mode = mode;
    }

    public Long getId() { return id; }
    public Long getCampaignId() { return campaignId; }
    public void setCampaignId(Long campaignId) { this.campaignId = campaignId; }
    public Integer getSimulationId() { return simulationId; }
    public void setSimulationId(Integer simulationId) { this.simulationId = simulationId; }
    public Integer getSeed() { return seed; }
    public void setSeed(Integer seed) { this.seed = seed; }
    public String getMode() { return mode; }
    public void setMode(String mode) { this.mode = mode; }
}
