package com.casablanca.traffic.controller;

import com.casablanca.traffic.auth.AnalystContext;
import com.casablanca.traffic.model.SimulationRun;
import com.casablanca.traffic.repository.*;
import com.casablanca.traffic.service.SimulationControlService;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

/**
 * Legacy /api/runs endpoints kept compatible while delegating to SimulationControlService.
 */
@RestController
@RequestMapping("/api")
public class RunController {
    private final SimulationControlService control;
    private final SimulationRunRepository runs;
    private final IntersectionStateRepository states;
    private final SignalDecisionRepository decisions;
    private final VehicleIndicatorRepository indicators;

    public RunController(
            SimulationControlService control,
            SimulationRunRepository runs,
            IntersectionStateRepository states,
            SignalDecisionRepository decisions,
            VehicleIndicatorRepository indicators) {
        this.control = control;
        this.runs = runs;
        this.states = states;
        this.decisions = decisions;
        this.indicators = indicators;
    }

    public record StartRequest(int runId, String controller, Integer steps, Double delay, Boolean dryRun) {}

    @PostMapping("/runs/start")
    public ResponseEntity<Map<String, Object>> start(@RequestBody StartRequest request) {
        Map<String, Object> response = control.start(
                request.runId(),
                request.controller() == null ? "FIXED" : request.controller(),
                request.steps() == null ? 3600 : request.steps(),
                request.delay() == null ? 0.0 : request.delay(),
                request.dryRun() != null && request.dryRun());
        return ResponseEntity.ok(response);
    }

    @PostMapping("/runs/{runId}/stop")
    public ResponseEntity<Map<String, Object>> stop(@PathVariable int runId) {
        return ResponseEntity.ok(control.stop(runId));
    }

    @GetMapping("/runs/status")
    public ResponseEntity<Map<String, Object>> status() {
        if (runs.findByOwnerIdAndStateIn(AnalystContext.requireId(), List.of(
                com.casablanca.traffic.model.SimulationState.EN_PREPARATION,
                com.casablanca.traffic.model.SimulationState.EN_COURS)).isEmpty()) {
            return ResponseEntity.ok(Map.of("state", "idle"));
        }
        return ResponseEntity.ok(control.status());
    }

    @GetMapping("/runs")
    public ResponseEntity<List<SimulationRun>> runHistory() {
        return ResponseEntity.ok(runs.findAllByOwnerIdOrderByStartedAtDesc(AnalystContext.requireId()));
    }

    @GetMapping("/runs/{runId}/states")
    public ResponseEntity<?> intersectionStates(@PathVariable int runId) {
        control.getOrThrow(runId);
        return ResponseEntity.ok(states.findByRunIdOrderBySimulationTimeAsc(runId));
    }

    @GetMapping("/runs/{runId}/decisions")
    public ResponseEntity<?> decisions(@PathVariable int runId) {
        control.getOrThrow(runId);
        return ResponseEntity.ok(decisions.findByRunIdOrderBySimulationTimeAsc(runId));
    }

    @GetMapping("/runs/{runId}/indicators")
    public ResponseEntity<?> indicators(@PathVariable int runId) {
        control.getOrThrow(runId);
        return ResponseEntity.ok(indicators.findByRunIdOrderByIdAsc(runId));
    }
}
