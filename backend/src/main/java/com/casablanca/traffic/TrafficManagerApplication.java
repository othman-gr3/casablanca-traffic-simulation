package com.casablanca.traffic;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class TrafficManagerApplication {
    public static void main(String[] args) {
        SpringApplication.run(TrafficManagerApplication.class, args);
    }
}
