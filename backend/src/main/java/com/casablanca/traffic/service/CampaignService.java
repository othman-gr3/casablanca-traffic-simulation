package com.casablanca.traffic.service;

import com.casablanca.traffic.exception.ApiExceptionHandler.ConflictException;
import com.casablanca.traffic.exception.ApiExceptionHandler.NotFoundException;
import com.casablanca.traffic.exception.ApiExceptionHandler.ValidationException;
import com.casablanca.traffic.model.Campaign;
import com.casablanca.traffic.model.CampaignSimulation;
import com.casablanca.traffic.model.Scenario;
import com.casablanca.traffic.model.SimulationRun;
import com.casablanca.traffic.model.SimulationState;
import com.casablanca.traffic.repository.CampaignRepository;
import com.casablanca.traffic.repository.CampaignSimulationRepository;
import com.casablanca.traffic.repository.SimulationRunRepository;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.*;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.stream.Collectors;

@Service
public class CampaignService {
    private final CampaignRepository campaigns;
    private final CampaignSimulationRepository campaignSims;
    private final SimulationRunRepository runs;
    private final ScenarioCatalogService scenarios;
    private final SimulationControlService control;
    private final ComparisonService comparison;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    public CampaignService(
            CampaignRepository campaigns,
            CampaignSimulationRepository campaignSims,
            SimulationRunRepository runs,
            ScenarioCatalogService scenarios,
            SimulationControlService control,
            ComparisonService comparison) {
        this.campaigns = campaigns;
        this.campaignSims = campaignSims;
        this.runs = runs;
        this.scenarios = scenarios;
        this.control = control;
        this.comparison = comparison;
    }

    public synchronized Campaign createAndStart(String name, List<String> scenarioIds, List<Integer> seeds, Integer stepsOverride, Long ownerId) {
        if (scenarioIds == null || scenarioIds.isEmpty()) {
            throw new ValidationException("Sélectionnez au moins un scénario pour la campagne");
        }
        List<String> resolvedScenarioIds = scenarioIds.stream().filter(Objects::nonNull).distinct().toList();
        List<Scenario> selectedScenarios = resolvedScenarioIds.stream().map(scenarios::getOrThrow).toList();
        if (selectedScenarios.stream().anyMatch(Objects::isNull)) {
            throw new ValidationException("Un ou plusieurs scénarios sont inconnus");
        }
        if (seeds == null || seeds.isEmpty()) {
            throw new ValidationException("La liste des graines ne peut pas être vide");
        }
        if (seeds.stream().anyMatch(seed -> seed == null || seed < 0)) {
            throw new ValidationException("Chaque graine doit être un entier positif ou nul");
        }
        List<Integer> resolvedSeeds = seeds.stream().distinct().toList();
        int steps = stepsOverride != null ? stepsOverride : selectedScenarios.get(0).getDureeSimulee();
        if (steps <= 0) {
            throw new ValidationException("La durée simulée doit être supérieure à zéro");
        }
        if (!runs.findByStateIn(List.of(SimulationState.EN_PREPARATION, SimulationState.EN_COURS)).isEmpty()) {
            throw new ConflictException("Une simulation est déjà active. Attendez sa fin avant de lancer une campagne");
        }

        Campaign campaign = new Campaign();
        campaign.setNom((name == null || name.isBlank()) ? ("Campagne " + selectedScenarios.get(0).getId()) : name);
        campaign.setScenarioId(String.join(",", resolvedScenarioIds));
        campaign.setSteps(steps);
        campaign.setSeedsCsv(resolvedSeeds.stream().map(String::valueOf).collect(Collectors.joining(",")));
        campaign.setStatus("EN_COURS");
        campaign.setCreatedAt(Instant.now());
        campaign.setOwnerId(ownerId);
        Campaign saved = campaigns.save(campaign);

        executor.submit(() -> runCampaignSequentially(saved.getId(), ownerId, resolvedScenarioIds, resolvedSeeds, steps));
        return saved;
    }

    private void runCampaignSequentially(Long campaignId, Long ownerId, List<String> scenarioIds, List<Integer> seeds, int steps) {
        boolean allOk = true;
        try {
            for (String scenarioId : scenarioIds) {
                for (Integer seed : seeds) {
                    for (String mode : List.of("FIXED", "MAXPRESSURE")) {
                        SimulationRun run = control.launch(null, scenarioId, seed, mode, steps, 0.0, false, ownerId);
                        campaignSims.save(new CampaignSimulation(campaignId, run.getRunId(), seed, mode));
                        SimulationState finalState = waitForCompletion(run.getRunId());
                        if (finalState != SimulationState.TERMINEE || !Boolean.TRUE.equals(runs.findById(run.getRunId()).map(SimulationRun::getComplete).orElse(false))) {
                            allOk = false;
                        }
                    }
                }
            }
        } catch (Exception ex) {
            allOk = false;
        }
        String finalStatus = allOk ? "TERMINEE" : "PARTIELLE";
        campaigns.findById(campaignId).ifPresent(c -> {
            c.setStatus(finalStatus);
            campaigns.save(c);
        });
    }

    private SimulationState waitForCompletion(int runId) throws InterruptedException {
        while (true) {
            SimulationRun run = runs.findById(runId).orElse(null);
            if (run == null || run.getState() == null || run.getState().isFinal()) {
                return run == null ? SimulationState.EN_ERREUR : run.getState();
            }
            Thread.sleep(500);
        }
    }

    public List<Campaign> listAll(Long ownerId) {
        return campaigns.findAllByOwnerIdOrderByCreatedAtDesc(ownerId);
    }

    public Map<String, Object> getDetails(Long campaignId, Long ownerId) {
        Campaign campaign = campaigns.findByIdAndOwnerId(campaignId, ownerId)
                .orElseThrow(() -> new NotFoundException("Campagne introuvable : " + campaignId));
        List<CampaignSimulation> links = campaignSims.findByCampaignIdOrderByIdAsc(campaignId);
        List<SimulationRun> simRuns = new ArrayList<>();
        Map<String, List<Map<String, Object>>> metricsByMode = new LinkedHashMap<>();
        metricsByMode.put("FIXED", new ArrayList<>());
        metricsByMode.put("MAXPRESSURE", new ArrayList<>());

        for (CampaignSimulation link : links) {
            runs.findById(link.getSimulationId()).ifPresent(sim -> {
                simRuns.add(sim);
                if (sim.getState() == SimulationState.TERMINEE && Boolean.TRUE.equals(sim.getComplete())) {
                    metricsByMode.computeIfAbsent(link.getMode(), k -> new ArrayList<>())
                            .add(comparison.summarizeRun(sim.getRunId()));
                }
            });
        }

        Map<String, Object> summaryByMode = new LinkedHashMap<>();
        for (Map.Entry<String, List<Map<String, Object>>> entry : metricsByMode.entrySet()) {
            summaryByMode.put(entry.getKey(), aggregateMeanAndStdDev(entry.getValue()));
        }

        Map<String, Object> response = new LinkedHashMap<>();
        response.put("campaign", campaign);
        response.put("scenarioIds", Arrays.stream(campaign.getScenarioId().split(",")).toList());
        response.put("simulations", simRuns);
        response.put("summary", summaryByMode);
        return response;
    }

    public static Map<String, Map<String, Double>> aggregateMeanAndStdDev(List<Map<String, Object>> runsMetrics) {
        Map<String, Map<String, Double>> stats = new LinkedHashMap<>();
        for (String metric : List.of(
                "meanWaitingTime", "maxWaitingTime", "meanApproachWait",
                "meanTravelTime", "meanSpeed", "meanStops",
                "meanQueueLength", "throughputPerMin")) {
            List<Double> vals = runsMetrics.stream()
                    .map(m -> m.get(metric))
                    .filter(Number.class::isInstance)
                    .map(v -> ((Number) v).doubleValue())
                    .toList();
            if (vals.isEmpty()) continue;
            double mean = vals.stream().mapToDouble(Double::doubleValue).average().orElse(0.0);
            double variance = vals.stream().mapToDouble(v -> (v - mean) * (v - mean)).average().orElse(0.0);
            double stdDev = Math.sqrt(variance);
            stats.put(metric, Map.of(
                    "mean", Math.round(mean * 10000.0) / 10000.0,
                    "stdDev", Math.round(stdDev * 10000.0) / 10000.0,
                    "count", (double) vals.size()
            ));
        }
        return stats;
    }
}
