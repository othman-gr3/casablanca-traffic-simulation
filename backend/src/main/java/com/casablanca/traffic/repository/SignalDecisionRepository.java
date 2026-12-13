package com.casablanca.traffic.repository;

import com.casablanca.traffic.model.SignalDecision;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface SignalDecisionRepository extends JpaRepository<SignalDecision, Long> {
    boolean existsByRunIdAndIntersectionIdAndSimulationTime(Integer runId, String intersectionId, Double simulationTime);
    List<SignalDecision> findByRunIdOrderBySimulationTimeAsc(Integer runId);
    long countByRunId(Integer runId);
}
