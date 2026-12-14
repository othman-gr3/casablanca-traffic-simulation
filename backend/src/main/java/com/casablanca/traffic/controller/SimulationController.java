package com.casablanca.traffic.controller;

import com.casablanca.traffic.auth.AnalystContext;
import com.casablanca.traffic.auth.ActivityLog;
import com.casablanca.traffic.auth.ActivityLogRepository;
import com.casablanca.traffic.model.Campaign;
import com.casablanca.traffic.model.Scenario;
import com.casablanca.traffic.model.SimulationRun;
import com.casablanca.traffic.model.VehicleIndicator;
import com.casablanca.traffic.model.VehicleObservation;
import com.casablanca.traffic.repository.IntersectionStateRepository;
import com.casablanca.traffic.repository.SignalDecisionRepository;
import com.casablanca.traffic.repository.SupervisionAlertRepository;
import com.casablanca.traffic.repository.VehicleIndicatorRepository;
import com.casablanca.traffic.repository.VehicleObservationRepository;
import com.casablanca.traffic.service.CampaignService;
import com.casablanca.traffic.service.ComparisonService;
import com.casablanca.traffic.service.ScenarioCatalogService;
import com.casablanca.traffic.service.SimulationControlService;
import com.casablanca.traffic.exception.ApiExceptionHandler.ValidationException;
import org.springframework.data.domain.Page;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api")
public class SimulationController {
    private final ScenarioCatalogService scenarios;
    private final SimulationControlService control;
    private final ComparisonService comparison;
    private final CampaignService campaigns;
    private final VehicleObservationRepository observations;
    private final IntersectionStateRepository states;
    private final SignalDecisionRepository decisions;
    private final SupervisionAlertRepository alerts;
    private final VehicleIndicatorRepository indicators;
    private final ActivityLogRepository activity;

    public SimulationController(
            ScenarioCatalogService scenarios,
            SimulationControlService control,
            ComparisonService comparison,
            CampaignService campaigns,
            VehicleObservationRepository observations,
            IntersectionStateRepository states,
            SignalDecisionRepository decisions,
            SupervisionAlertRepository alerts,
            VehicleIndicatorRepository indicators,
            ActivityLogRepository activity) {
        this.scenarios = scenarios;
        this.control = control;
        this.comparison = comparison;
        this.campaigns = campaigns;
        this.observations = observations;
        this.states = states;
        this.decisions = decisions;
        this.alerts = alerts;
        this.indicators = indicators;
        this.activity = activity;
    }

    public record LaunchSimulationRequest(
            Integer runId,
            String scenarioId,
            Integer seed,
            String mode,
            String controller,
            Integer steps,
            Double delay,
            Boolean dryRun) {}

    public record CreateCampaignRequest(
            String nom,
            String scenarioId,
            List<String> scenarioIds,
            List<Integer> seeds,
            Integer steps) {}

    @GetMapping("/scenarios")
    public List<Scenario> listScenarios() {
        return scenarios.listAll();
    }

    @GetMapping("/scenarios/{id}/topology")
    public Map<String, Object> scenarioTopology(@PathVariable String id) {
        return control.topology(id);
    }

    @PostMapping("/simulations")
    public ResponseEntity<SimulationRun> launch(@RequestBody LaunchSimulationRequest req) {
        if (req == null) throw new ValidationException("Les paramètres de lancement sont obligatoires");
        String mode = req.mode() != null ? req.mode() : req.controller();
        Long analystId = AnalystContext.requireId();
        SimulationRun created = control.launch(
                req.runId(),
                req.scenarioId(),
                req.seed(),
                mode,
                req.steps(),
                req.delay(),
                req.dryRun(),
                analystId);
        activity.save(new ActivityLog(analystId, "SIMULATION_STARTED",
                "Simulation #%d lancée · scénario %s · mode %s · graine %s · durée demandée %s pas"
                        .formatted(created.getRunId(), created.getScenarioId(), created.getController(),
                                created.getSeed(), created.getStepsRequested())));
        return ResponseEntity.status(HttpStatus.CREATED).body(created);
    }

    @PostMapping("/simulations/{id}/stop")
    public SimulationRun stop(@PathVariable int id) {
        Long analystId = AnalystContext.requireId();
        SimulationRun stopped = control.stopSimulation(id);
        activity.save(new ActivityLog(analystId, "SIMULATION_STOPPED",
                "Arrêt demandé pour la simulation #%d".formatted(stopped.getRunId())));
        return stopped;
    }

    @GetMapping("/simulations")
    public Page<SimulationRun> listSimulations(
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "20") int size) {
        return control.listPaginated(page, size);
    }

    @GetMapping("/simulations/{id}")
    public SimulationRun getSimulation(@PathVariable int id) {
        return control.getOrThrow(id);
    }

    @GetMapping("/simulations/{id}/states")
    public List<?> simulationStates(@PathVariable int id) {
        control.getOrThrow(id);
        return states.findByRunIdOrderBySimulationTimeAsc(id);
    }

    @GetMapping("/simulations/{id}/decisions")
    public List<?> simulationDecisions(@PathVariable int id) {
        control.getOrThrow(id);
        return decisions.findByRunIdOrderBySimulationTimeAsc(id);
    }

    @GetMapping("/simulations/{id}/alerts")
    public List<?> simulationAlerts(@PathVariable int id) {
        control.getOrThrow(id);
        return alerts.findByRunIdOrderBySimulationTimeAsc(id);
    }

    @GetMapping("/simulations/{id}/observations")
    public List<VehicleObservation> simulationObservations(
            @PathVariable int id,
            @RequestParam(required = false) Double fromTime,
            @RequestParam(required = false) Double toTime) {
        control.getOrThrow(id);
        if (fromTime != null && toTime != null) {
            return observations.findByRunIdAndSimTimeBetweenOrderBySimTimeAsc(id, fromTime, toTime);
        }
        return observations.findByRunIdAndObservationTypeOrderBySimTimeAsc(id, "position");
    }

    @GetMapping("/simulations/{id}/vehicles")
    public List<String> simulationVehicles(@PathVariable int id) {
        control.getOrThrow(id);
        return observations.findDistinctVehicleIdsByRunId(id);
    }

    @GetMapping("/simulations/{id}/vehicles/{vehicleId}")
    public Map<String, Object> vehicleDetails(@PathVariable int id, @PathVariable String vehicleId) {
        control.getOrThrow(id);
        List<VehicleObservation> trajectory = observations.findByRunIdAndVehicleIdOrderBySimTimeAsc(id, vehicleId);
        List<VehicleIndicator> vehicleIndicators = indicators.findByRunIdAndVehicleIdOrderByIdAsc(id, vehicleId);
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("simulationId", id);
        body.put("vehicleId", vehicleId);
        body.put("observations", trajectory);
        body.put("indicators", vehicleIndicators);
        return body;
    }

    @GetMapping("/simulations/{id}/indicators")
    public List<VehicleIndicator> simulationIndicators(
            @PathVariable int id,
            @RequestParam(required = false) String nature,
            @RequestParam(required = false) String scope,
            @RequestParam(required = false) Double start,
            @RequestParam(required = false) Double end) {
        control.getOrThrow(id);
        return indicators.findFiltered(id, nature, scope, start, end);
    }

    @GetMapping("/comparisons")
    public Map<String, Object> compare(@RequestParam int firstId, @RequestParam int secondId) {
        control.getOrThrow(firstId);
        control.getOrThrow(secondId);
        return comparison.compare(firstId, secondId);
    }

    @PostMapping("/campaigns")
    public ResponseEntity<Campaign> createCampaign(@RequestBody CreateCampaignRequest req) {
        if (req == null) throw new ValidationException("Les paramètres de campagne sont obligatoires");
        List<String> requestedScenarios = req.scenarioIds() == null || req.scenarioIds().isEmpty()
                ? (req.scenarioId() == null ? List.of() : List.of(req.scenarioId()))
                : req.scenarioIds();
        Campaign created = campaigns.createAndStart(req.nom(), requestedScenarios, req.seeds(), req.steps(), AnalystContext.requireId());
        return ResponseEntity.status(HttpStatus.CREATED).body(created);
    }

    @GetMapping("/campaigns")
    public List<Campaign> listCampaigns() {
        return campaigns.listAll(AnalystContext.requireId());
    }

    @GetMapping("/campaigns/{id}")
    public Map<String, Object> getCampaign(@PathVariable Long id) {
        return campaigns.getDetails(id, AnalystContext.requireId());
    }
}
