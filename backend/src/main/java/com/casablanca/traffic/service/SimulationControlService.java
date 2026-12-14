package com.casablanca.traffic.service;

import com.casablanca.traffic.auth.AnalystContext;
import com.casablanca.traffic.exception.ApiExceptionHandler.*;
import com.casablanca.traffic.model.Scenario;
import com.casablanca.traffic.model.SimulationRun;
import com.casablanca.traffic.model.SimulationState;
import com.casablanca.traffic.repository.SimulationRunRepository;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.HttpClientErrorException;

import java.net.http.HttpClient;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;

@Service
public class SimulationControlService {
    private static final Duration ORPHAN_TIMEOUT = Duration.ofSeconds(30);

    private final RestClient simulationApi;
    private final SimulationRunRepository runs;
    private final ScenarioCatalogService scenarios;

    public SimulationControlService(
            @Value("${simulation.api-url}") String simulationApiUrl,
            SimulationRunRepository runs,
            ScenarioCatalogService scenarios) {
        HttpClient httpClient = HttpClient.newBuilder()
                .version(HttpClient.Version.HTTP_1_1)
                .build();
        this.simulationApi = RestClient.builder()
                .baseUrl(simulationApiUrl)
                .requestFactory(new JdkClientHttpRequestFactory(httpClient))
                .build();
        this.runs = runs;
        this.scenarios = scenarios;
    }

    public synchronized SimulationRun launch(
            Integer requestedId,
            String scenarioId,
            Integer requestedSeed,
            String mode,
            Integer requestedSteps,
            Double delay,
            Boolean dryRun) {
        return launch(requestedId, scenarioId, requestedSeed, mode, requestedSteps, delay, dryRun, AnalystContext.getId());
    }

    public synchronized SimulationRun launch(
            Integer requestedId,
            String scenarioId,
            Integer requestedSeed,
            String mode,
            Integer requestedSteps,
            Double delay,
            Boolean dryRun,
            Long ownerId) {
        String resolvedScenarioId = (scenarioId == null || scenarioId.isBlank()) ? "casablanca_medium" : scenarioId;
        Scenario scenario = scenarios.getOrThrow(resolvedScenarioId);
        if (scenario == null) {
            throw new ValidationException("Scénario inconnu : " + resolvedScenarioId);
        }

        String resolvedMode = (mode == null || mode.isBlank()) ? "FIXED" : mode.toUpperCase();
        if (!"FIXED".equals(resolvedMode) && !"MAXPRESSURE".equals(resolvedMode)) {
            throw new ValidationException("Le mode doit être Feu fixe ou Max-Pressure");
        }

        int steps = requestedSteps != null ? requestedSteps : scenario.getDureeSimulee();
        if (steps <= 0) {
            throw new ValidationException("La durée simulée doit être supérieure à zéro");
        }
        int seed = requestedSeed != null ? requestedSeed : scenario.getSeedDefault();
        if (seed < 0) {
            throw new ValidationException("La graine doit être un entier positif ou nul");
        }
        if (delay != null && (!Double.isFinite(delay) || delay < 0)) {
            throw new ValidationException("Le délai doit être un nombre positif ou nul");
        }

        List<SimulationRun> active = runs.findByStateIn(List.of(SimulationState.EN_PREPARATION, SimulationState.EN_COURS));
        if (!active.isEmpty()) {
            throw new ConflictException("Une simulation est déjà active (n° " + active.get(0).getRunId() + ")");
        }

        if (requestedId != null && requestedId < 1) {
            throw new ValidationException("L’identifiant de simulation doit être positif");
        }

        int runId = requestedId != null ? requestedId : (runs.findMaxRunId() + 1);
        if (runs.existsById(runId)) {
            throw new ConflictException("Cet identifiant de simulation existe déjà : " + runId);
        }

        SimulationRun run = new SimulationRun(runId);
        run.setOwnerId(ownerId);
        run.setScenarioId(scenario.getId());
        run.setSeed(seed);
        run.setController(resolvedMode);
        run.setStepsRequested(steps);
        run.setState(SimulationState.EN_PREPARATION);
        runs.save(run);

        Map<String, Object> request = Map.of(
                "run_id", runId,
                "scenario", scenario.getId(),
                "seed", seed,
                "controller", resolvedMode,
                "steps", steps,
                "delay", delay == null ? 0.0 : delay,
                "dry_run", Boolean.TRUE.equals(dryRun));

        try {
            simulationApi.post()
                    .uri("/commands/start")
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(request)
                    .retrieve()
                    .body(Map.class);
        } catch (HttpClientErrorException.Conflict ex) {
            runs.delete(run);
            throw new ConflictException("Une simulation est déjà active dans le service de simulation");
        } catch (HttpClientErrorException.UnprocessableEntity ex) {
            run.setState(SimulationState.EN_ERREUR);
            run.setFinishedAt(Instant.now());
            run.setUpdatedAt(Instant.now());
            run.setErrorMessage("Paramètres de simulation invalides");
            runs.save(run);
            throw new ValidationException("Paramètres de simulation invalides");
        } catch (RestClientException ex) {
            run.setState(SimulationState.EN_ERREUR);
            run.setFinishedAt(Instant.now());
            run.setUpdatedAt(Instant.now());
            run.setErrorMessage("Simulation service unavailable: " + ex.getMessage());
            runs.save(run);
            throw new BadGatewayException("Le service de simulation est indisponible ou n’a pas pu démarrer la simulation");
        }

        // The simulation may publish its start (or even finish) event before
        // the HTTP command returns. Update only lifecycle fields so a stale
        // in-memory run cannot erase Kafka flags or expected event counts.
        runs.transitionIfState(runId, SimulationState.EN_PREPARATION,
                SimulationState.EN_COURS, SimulationState.EN_COURS.name(), Instant.now());
        return runs.findById(runId).orElseThrow(() -> new NotFoundException("Simulation introuvable : " + runId));
    }

    public Map<String, Object> start(int runId, String controller, int steps, double delay, boolean dryRun) {
        SimulationRun run = launch(runId, "casablanca_medium", null, controller, steps, delay, dryRun);
        return Map.of("run_id", run.getRunId(), "state", run.getState().name(), "status", run.getStatus());
    }

    public synchronized SimulationRun stopSimulation(int runId) {
        SimulationRun run = getOrThrow(runId);
        if (run.getState() == null || !run.getState().isActive()) {
            throw new ConflictException("La simulation " + runId + " n’est pas en cours et ne peut pas être arrêtée");
        }
        try {
            simulationApi.post()
                    .uri("/commands/stop")
                    .retrieve()
                    .body(Map.class);
        } catch (HttpClientErrorException.Conflict ex) {
            throw new ConflictException("Le service de simulation indique qu’aucune simulation active ne peut être arrêtée");
        } catch (RestClientException ex) {
            throw new BadGatewayException("Le service de simulation est indisponible pendant l’arrêt");
        }
        Instant stoppedAt = Instant.now();
        runs.stopIfActive(runId, List.of(SimulationState.EN_PREPARATION, SimulationState.EN_COURS),
                SimulationState.ARRETEE, SimulationState.ARRETEE.name(), stoppedAt, stoppedAt);
        return runs.findById(runId).orElseThrow(() -> new NotFoundException("Simulation introuvable : " + runId));
    }

    public Map<String, Object> stop(int runId) {
        SimulationRun run = stopSimulation(runId);
        return Map.of("run_id", run.getRunId(), "state", run.getState().name(), "status", run.getStatus());
    }

    @SuppressWarnings("unchecked")
    public Map<String, Object> status() {
        try {
            Map<String, Object> body = simulationApi.get()
                    .uri("/status")
                    .retrieve()
                    .body(Map.class);
            return body == null ? Map.of("state", "unknown") : body;
        } catch (RestClientException ex) {
            throw new BadGatewayException("Simulation service unavailable: " + ex.getMessage());
        }
    }

    @SuppressWarnings("unchecked")
    public Map<String, Object> topology(String scenarioId) {
        if (scenarios.getOrThrow(scenarioId) == null) {
            throw new NotFoundException("Scénario introuvable : " + scenarioId);
        }
        try {
            Map<String, Object> body = simulationApi.get()
                    .uri("/scenarios/{id}/topology", scenarioId)
                    .retrieve()
                    .body(Map.class);
            return body == null ? Map.of() : body;
        } catch (RestClientException ex) {
            throw new BadGatewayException("Simulation service unavailable: " + ex.getMessage());
        }
    }

    public Page<SimulationRun> listPaginated(int page, int size) {
        if (page < 0 || size < 1 || size > 100) {
            throw new ValidationException("La pagination doit utiliser une page positive et une taille comprise entre 1 et 100");
        }
        return runs.findByOwnerIdOrderByStartedAtDesc(AnalystContext.requireId(), PageRequest.of(page, size));
    }

    public SimulationRun getOrThrow(int runId) {
        return runs.findByRunIdAndOwnerId(runId, AnalystContext.requireId())
                .orElseThrow(() -> new NotFoundException("Simulation introuvable : " + runId));
    }

    @Scheduled(fixedDelay = 10000)
    @SuppressWarnings("unchecked")
    public void detectOrphanSimulations() {
        Instant cutoff = Instant.now().minus(ORPHAN_TIMEOUT);
        List<SimulationRun> active = runs.findByStateIn(List.of(SimulationState.EN_PREPARATION, SimulationState.EN_COURS));
        for (SimulationRun run : active) {
            if (run.getUpdatedAt() == null || !run.getUpdatedAt().isBefore(cutoff)) {
                continue;
            }
            try {
                Map<String, Object> remote = simulationApi.get().uri("/status").retrieve().body(Map.class);
                String remoteState = remote != null ? String.valueOf(remote.get("state")) : "unknown";
                Object remoteRunId = remote != null ? remote.get("run_id") : null;
                boolean sameRun = remoteRunId instanceof Number n && n.intValue() == run.getRunId();
                if (sameRun && "running".equals(remoteState)) {
                    run.setUpdatedAt(Instant.now());
                } else if (sameRun && "finished".equals(remoteState)) {
                    run.setState(SimulationState.TERMINEE);
                    run.setFinishedAt(Instant.now());
                    run.setComplete(Boolean.FALSE);
                    run.setUpdatedAt(Instant.now());
                } else if (sameRun && "stopped".equals(remoteState)) {
                    run.setState(SimulationState.ARRETEE);
                    run.setFinishedAt(Instant.now());
                    run.setComplete(Boolean.FALSE);
                    run.setUpdatedAt(Instant.now());
                } else {
                    markOrphanError(run, "Orphan simulation detected (remote state: " + remoteState + ")");
                }
            } catch (RestClientException ex) {
                markOrphanError(run, "Orphan simulation detected: simulation-service unreachable");
            }
            runs.save(run);
        }
    }

    private void markOrphanError(SimulationRun run, String reason) {
        run.setState(SimulationState.EN_ERREUR);
        run.setFinishedAt(Instant.now());
        run.setUpdatedAt(Instant.now());
        run.setComplete(Boolean.FALSE);
        run.setErrorMessage(reason);
    }
}
