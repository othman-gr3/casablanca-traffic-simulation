package com.casablanca.traffic.repository;

import com.casablanca.traffic.model.Campaign;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface CampaignRepository extends JpaRepository<Campaign, Long> {
    List<Campaign> findAllByOrderByCreatedAtDesc();
    List<Campaign> findAllByOwnerIdOrderByCreatedAtDesc(Long ownerId);
    java.util.Optional<Campaign> findByIdAndOwnerId(Long id, Long ownerId);

    @org.springframework.data.jpa.repository.Modifying
    @org.springframework.data.jpa.repository.Query("UPDATE Campaign c SET c.ownerId = :ownerId WHERE c.ownerId IS NULL")
    int assignUnownedTo(@org.springframework.data.repository.query.Param("ownerId") Long ownerId);
}
