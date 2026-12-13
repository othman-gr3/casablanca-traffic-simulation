package com.casablanca.traffic.repository;

import com.casablanca.traffic.model.VehicleObservation;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface VehicleObservationRepository extends JpaRepository<VehicleObservation, Long> {
    boolean existsByRunIdAndVehicleIdAndSimTimeAndObservationType(
        Integer runId, String vehicleId, Double simTime, String observationType
    );

    List<VehicleObservation> findByRunIdAndVehicleIdOrderBySimTimeAsc(Integer runId, String vehicleId);

    List<VehicleObservation> findByRunIdAndObservationTypeOrderBySimTimeAsc(Integer runId, String observationType);

    List<VehicleObservation> findByRunIdAndSimTimeBetweenOrderBySimTimeAsc(
        Integer runId, Double fromTime, Double toTime
    );

    @Query("SELECT DISTINCT o.vehicleId FROM VehicleObservation o WHERE o.runId = :runId ORDER BY o.vehicleId")
    List<String> findDistinctVehicleIdsByRunId(@Param("runId") Integer runId);

    long countByRunId(Integer runId);
}
