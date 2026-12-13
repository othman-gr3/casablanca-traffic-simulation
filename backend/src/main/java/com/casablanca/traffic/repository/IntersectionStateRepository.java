package com.casablanca.traffic.repository;

import com.casablanca.traffic.model.IntersectionState;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface IntersectionStateRepository extends JpaRepository<IntersectionState, Long> {
    boolean existsByRunIdAndIntersectionIdAndSimulationTime(Integer runId, String intersectionId, Double simulationTime);
    List<IntersectionState> findByRunIdOrderBySimulationTimeAsc(Integer runId);
    long countByRunId(Integer runId);
}
