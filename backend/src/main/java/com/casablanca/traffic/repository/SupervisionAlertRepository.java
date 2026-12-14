package com.casablanca.traffic.repository;

import com.casablanca.traffic.model.SupervisionAlert;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;

public interface SupervisionAlertRepository extends JpaRepository<SupervisionAlert, String> {
    List<SupervisionAlert> findByRunIdOrderBySimulationTimeAsc(Integer runId);
}
