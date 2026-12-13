package com.casablanca.traffic.repository;

import com.casablanca.traffic.model.CampaignSimulation;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface CampaignSimulationRepository extends JpaRepository<CampaignSimulation, Long> {
    List<CampaignSimulation> findByCampaignIdOrderByIdAsc(Long campaignId);
}
