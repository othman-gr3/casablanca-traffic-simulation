package com.casablanca.traffic.repository;

import com.casablanca.traffic.model.Scenario;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ScenarioRepository extends JpaRepository<Scenario, String> {}
