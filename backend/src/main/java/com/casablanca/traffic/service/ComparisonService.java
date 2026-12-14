package com.casablanca.traffic.service;

import com.casablanca.traffic.exception.ApiExceptionHandler.ConflictException;
import com.casablanca.traffic.exception.ApiExceptionHandler.NotFoundException;
import com.casablanca.traffic.model.IntersectionState;
import com.casablanca.traffic.model.SimulationRun;
import com.casablanca.traffic.model.SimulationState;
import com.casablanca.traffic.model.VehicleIndicator;
import com.casablanca.traffic.repository.IntersectionStateRepository;
import com.casablanca.traffic.repository.SimulationRunRepository;
import com.casablanca.traffic.repository.VehicleIndicatorRepository;
import org.springframework.stereotype.Service;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;

import java.util.*;

@Service
public class ComparisonService {
    private final SimulationRunRepository runs;
    private final VehicleIndicatorRepository indicators;
    private final IntersectionStateRepository states;
    private final ObjectMapper objectMapper;

    public ComparisonService(
            SimulationRunRepository runs,
            VehicleIndicatorRepository indicators,
            IntersectionStateRepository states,
            ObjectMapper objectMapper) {
        this.runs = runs;
        this.indicators = indicators;
        this.states = states;
        this.objectMapper = objectMapper;
    }

    public record MetricGap(Double fixedValue, Double maxPressureValue, Double absoluteGap, Double relativeGap) {}

    public Map<String, Object> compare(int firstId, int secondId) {
        SimulationRun first = runs.findById(firstId)
                .orElseThrow(() -> new NotFoundException("Première simulation introuvable : " + firstId));
        SimulationRun second = runs.findById(secondId)
                .orElseThrow(() -> new NotFoundException("Deuxième simulation introuvable : " + secondId));

        validateComparable(first);
        validateComparable(second);

        if (!Objects.equals(first.getScenarioId(), second.getScenarioId())) {
            throw new ConflictException("Les simulations doivent utiliser le même scénario");
        }
        if (!Objects.equals(first.getSeed(), second.getSeed())) {
            throw new ConflictException("Les simulations doivent utiliser la même graine");
        }
        if (!Objects.equals(first.getStepsRequested(), second.getStepsRequested())) {
            throw new ConflictException("Les simulations doivent avoir la même durée simulée");
        }
        if (!isMode(first.getController()) || !isMode(second.getController())
                || Objects.equals(first.getController(), second.getController())) {
            throw new ConflictException("Choisissez une simulation Feu fixe et une simulation Max-Pressure");
        }

        SimulationRun fixed = "FIXED".equals(first.getController()) ? first : second;
        SimulationRun maxPressure = fixed == first ? second : first;

        Map<String, Object> fixedMetrics = summarizeRun(fixed.getRunId());
        Map<String, Object> mpMetrics = summarizeRun(maxPressure.getRunId());

        Map<String, MetricGap> gaps = new LinkedHashMap<>();
        for (String key : List.of(
                "meanWaitingTime", "maxWaitingTime", "meanApproachWait",
                "meanTravelTime", "meanSpeed", "meanStops",
                "meanQueueLength", "throughputPerMin")) {
            Double fv = asDouble(fixedMetrics.get(key));
            Double mv = asDouble(mpMetrics.get(key));
            gaps.put(key, computeGap(fv, mv));
        }

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("scenarioId", fixed.getScenarioId());
        result.put("seed", fixed.getSeed());
        result.put("steps", fixed.getStepsRequested());
        result.put("fixed", Map.of("simulation", fixed, "metrics", fixedMetrics));
        result.put("maxPressure", Map.of("simulation", maxPressure, "metrics", mpMetrics));
        result.put("gaps", gaps);
        return result;
    }

    @SuppressWarnings("unchecked")
    public Map<String, Object> summarizeRun(int runId) {
        List<VehicleIndicator> allIndicators = indicators.findByRunIdOrderByIdAsc(runId);
        List<Double> meanApproachWaitSamples = new ArrayList<>();
        List<Double> approachWaits = new ArrayList<>();
        List<Double> travelTimes = new ArrayList<>();
        List<Double> meanSpeeds = new ArrayList<>();
        List<Double> stops = new ArrayList<>();
        List<Double> queueLengths = new ArrayList<>();
        List<Double> maxApproachWaits = new ArrayList<>();
        Map<Integer, Double> flowByWindow = new TreeMap<>();
        Map<String, Object> downstreamProfiles = new LinkedHashMap<>();

        for (VehicleIndicator ind : allIndicators) {
            Map<String, Object> payload = parsePayload(ind.getPayload());
            String nature = ind.getNature() != null ? ind.getNature() : ind.getKind();
            if ("vehicle".equals(ind.getKind()) || "vehicle_summary".equals(nature)) {
                addIfPresent(approachWaits, payload.get("approach_wait"));
                addIfPresent(travelTimes, payload.get("travel_time"));
                addIfPresent(stops, payload.get("stops"));
            } else if ("flow".equals(ind.getKind()) || "throughput".equals(nature)) {
                Integer wStart = asInteger(payload.get("window_start"));
                Double completed = asDouble(payload.get("completed_vehicles"));
                if (wStart != null && completed != null) {
                    flowByWindow.merge(wStart, completed, Math::max);
                }
            } else if ("queue_length".equals(nature)) {
                addIfPresent(queueLengths, ind.getValeur());
            } else if ("mean_wait".equals(nature)) {
                addIfPresent(meanApproachWaitSamples, ind.getValeur());
            } else if ("max_wait".equals(nature)) {
                addIfPresent(maxApproachWaits, ind.getValeur());
            } else if ("mean_speed".equals(nature)) {
                addIfPresent(meanSpeeds, ind.getValeur());
            } else if ("downstream_speed_profile".equals(nature)) {
                String target = ind.getTargetId() != null ? ind.getTargetId() : "unknown";
                downstreamProfiles.put(target, payload.get("profile"));
            }
        }

        if (queueLengths.isEmpty()) {
            for (IntersectionState st : states.findByRunIdOrderBySimulationTimeAsc(runId)) {
                if (st.getQueuesJson() != null) {
                    try {
                        Map<String, Object> qMap = objectMapper.readValue(st.getQueuesJson(), Map.class);
                        for (Object v : qMap.values()) {
                            addIfPresent(queueLengths, v);
                        }
                    } catch (JacksonException ignored) {
                    }
                }
            }
        }

        double maxWait = maxApproachWaits.stream()
                .mapToDouble(Double::doubleValue)
                .max()
                .orElse(0.0);

        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("completedVehicles", travelTimes.size());
        summary.put("meanWaitingTime", mean(meanApproachWaitSamples));
        summary.put("maxWaitingTime", maxWait);
        summary.put("meanApproachWait", mean(approachWaits));
        summary.put("meanTravelTime", mean(travelTimes));
        summary.put("meanSpeed", mean(meanSpeeds));
        summary.put("meanStops", mean(stops));
        summary.put("meanQueueLength", mean(queueLengths));
        summary.put("throughputPerMin", mean(new ArrayList<>(flowByWindow.values())));
        summary.put("downstreamProfiles", downstreamProfiles);
        return summary;
    }

    private void validateComparable(SimulationRun run) {
        if (run.getState() != SimulationState.TERMINEE) {
            throw new ConflictException("La simulation " + run.getRunId() + " n’est pas terminée");
        }
        if (!Boolean.TRUE.equals(run.getComplete())) {
            throw new ConflictException("La simulation " + run.getRunId() + " est incomplète et ne peut pas être comparée");
        }
    }

    private boolean isMode(String mode) {
        return "FIXED".equals(mode) || "MAXPRESSURE".equals(mode);
    }

    public static MetricGap computeGap(Double fixedValue, Double maxPressureValue) {
        if (fixedValue == null || maxPressureValue == null) {
            return new MetricGap(fixedValue, maxPressureValue, null, null);
        }
        double abs = round4(maxPressureValue - fixedValue);
        Double rel = fixedValue != 0.0 ? round4(abs / fixedValue) : null;
        return new MetricGap(round4(fixedValue), round4(maxPressureValue), abs, rel);
    }

    private static Double mean(List<Double> values) {
        if (values == null || values.isEmpty()) return 0.0;
        return round4(values.stream().mapToDouble(Double::doubleValue).average().orElse(0.0));
    }

    private static double round4(double v) {
        return Math.round(v * 10000.0) / 10000.0;
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> parsePayload(String json) {
        if (json == null || json.isBlank()) return Map.of();
        try {
            return objectMapper.readValue(json, Map.class);
        } catch (JacksonException ex) {
            return Map.of();
        }
    }

    private static void addIfPresent(List<Double> target, Object value) {
        Double d = asDouble(value);
        if (d != null) target.add(d);
    }

    private static Double asDouble(Object value) {
        if (value instanceof Number n) return n.doubleValue();
        return null;
    }

    private static Integer asInteger(Object value) {
        if (value instanceof Number n) return n.intValue();
        return null;
    }
}
