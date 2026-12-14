package com.casablanca.traffic.repository;

import com.casablanca.traffic.model.VehicleIndicator;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface VehicleIndicatorRepository extends JpaRepository<VehicleIndicator, Long> {
    boolean existsByIdempotencyKey(String idempotencyKey);
    Optional<VehicleIndicator> findByIdempotencyKey(String idempotencyKey);
    List<VehicleIndicator> findByRunIdOrderByIdAsc(Integer runId);
    long countByRunId(Integer runId);
    List<VehicleIndicator> findByRunIdAndVehicleIdOrderByIdAsc(Integer runId, String vehicleId);

    @Query("""
        SELECT v FROM VehicleIndicator v
        WHERE v.runId = :runId
          AND (:nature IS NULL OR v.nature = :nature OR v.kind = :nature)
          AND (:scope IS NULL OR v.scope = :scope)
          AND (:fromSim IS NULL OR v.endSim >= :fromSim)
          AND (:toSim IS NULL OR v.startSim <= :toSim)
        ORDER BY v.id ASC
        """)
    List<VehicleIndicator> findFiltered(
        @Param("runId") Integer runId,
        @Param("nature") String nature,
        @Param("scope") String scope,
        @Param("fromSim") Double fromSim,
        @Param("toSim") Double toSim
    );
}
