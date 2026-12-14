package com.casablanca.traffic.auth;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;

public interface AnalystAccountRepository extends JpaRepository<AnalystAccount, Long> {
    Optional<AnalystAccount> findByEmailIgnoreCase(String email);
    boolean existsByEmailIgnoreCase(String email);
}
