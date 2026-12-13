package com.casablanca.traffic.repository;

import com.casablanca.traffic.model.SimulationRun;
import com.casablanca.traffic.model.SimulationState;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.Collection;
import java.util.List;

public interface SimulationRunRepository extends JpaRepository<SimulationRun, Integer> {
    List<SimulationRun> findByStateIn(Collection<SimulationState> states);
    Page<SimulationRun> findAllByOrderByStartedAtDesc(Pageable pageable);
    Page<SimulationRun> findByOwnerIdOrderByStartedAtDesc(Long ownerId, Pageable pageable);
    List<SimulationRun> findAllByOwnerIdOrderByStartedAtDesc(Long ownerId);
    List<SimulationRun> findByOwnerIdAndStateIn(Long ownerId, Collection<SimulationState> states);
    java.util.Optional<SimulationRun> findByRunIdAndOwnerId(Integer runId, Long ownerId);

    @org.springframework.data.jpa.repository.Modifying
    @org.springframework.data.jpa.repository.Query("UPDATE SimulationRun s SET s.ownerId = :ownerId WHERE s.ownerId IS NULL")
    int assignUnownedTo(@org.springframework.data.repository.query.Param("ownerId") Long ownerId);

    @Query("SELECT COALESCE(MAX(s.runId), 0) FROM SimulationRun s")
    Integer findMaxRunId();

    @Modifying
    @Transactional
    @Query("UPDATE SimulationRun s SET s.updatedAt = :updatedAt WHERE s.runId = :runId")
    void touchUpdatedAt(@Param("runId") Integer runId, @Param("updatedAt") Instant updatedAt);
}
