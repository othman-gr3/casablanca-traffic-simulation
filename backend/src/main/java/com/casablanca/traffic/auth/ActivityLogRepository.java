package com.casablanca.traffic.auth;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
public interface ActivityLogRepository extends JpaRepository<ActivityLog,Long> {
    Page<ActivityLog> findAllByAnalystIdOrderByOccurredAtDesc(Long analystId, Pageable pageable);
}
