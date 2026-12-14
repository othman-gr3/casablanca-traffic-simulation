package com.casablanca.traffic.kafka;

import com.casablanca.traffic.model.*;
import com.casablanca.traffic.repository.*;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Component;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;

@Component
public class TrafficKafkaListener {
    private final ObjectMapper objectMapper;
    private final SimulationRunRepository runs;
    private final VehicleObservationRepository observations;
    private final IntersectionStateRepository states;
    private final SignalDecisionRepository decisions;
    private final VehicleIndicatorRepository indicators;
    private final SupervisionAlertRepository alerts;
    private final SimpMessagingTemplate websocket;

    public TrafficKafkaListener(
            ObjectMapper objectMapper,
            SimulationRunRepository runs,
            VehicleObservationRepository observations,
            IntersectionStateRepository states,
            SignalDecisionRepository decisions,
            VehicleIndicatorRepository indicators,
            SupervisionAlertRepository alerts,
            SimpMessagingTemplate websocket) {
        this.objectMapper = objectMapper;
        this.runs = runs;
        this.observations = observations;
        this.states = states;
        this.decisions = decisions;
        this.indicators = indicators;
        this.alerts = alerts;
        this.websocket = websocket;
    }

    @KafkaListener(topics = "simulation.events")
    @SuppressWarnings("unchecked")
    public void simulation(Map<String, Object> event) {
        Integer runId = asInteger(firstNonNull(event.get("simulation_id"), event.get("run_id")));
        if (runId == null) return;

        SimulationRun run = runs.findById(runId).orElseGet(() -> new SimulationRun(runId));
        if (run.getScenarioId() == null && event.get("scenario_id") instanceof String scenarioId) {
            run.setScenarioId(scenarioId);
        }
        if (run.getSeed() == null) {
            run.setSeed(asInteger(event.get("seed")));
        }
        if (event.get("controller") instanceof String ctrl) {
            run.setController(ctrl);
        }
        Integer req = asInteger(event.get("steps_requested"));
        if (req != null) run.setStepsRequested(req);
        String type = asString(event.get("type"));
        String eventType = asString(event.get("event_type"));
        String status = asString(event.get("status"));
        boolean startEvent = "DEMARREE".equals(type) || "simulation.started".equals(eventType);
        Integer completed = asInteger(event.get("steps_completed"));
        if (completed != null && !(startEvent && run.getState() != null && run.getState().isFinal())) {
            run.setStepsCompleted(completed);
        }
        boolean finishEvent = "TERMINEE".equals(type) || "ARRETEE".equals(type) || "EN_ERREUR".equals(type)
                || "finished".equals(status) || "stopped".equals(status) || "error".equals(status)
                || "simulation.finished".equals(eventType);
        if (startEvent) run.setStartedEventRecorded(Boolean.TRUE);
        if (finishEvent) run.setFinishedEventRecorded(Boolean.TRUE);

        if ("DEMARREE".equals(type) || "simulation.started".equals(eventType)) {
            if (run.getState() == null || run.getState() == SimulationState.EN_PREPARATION) {
                run.setState(SimulationState.EN_COURS);
            }
        } else if ("EN_ERREUR".equals(type) || "error".equals(status)) {
            run.setState(SimulationState.EN_ERREUR);
            run.setFinishedAt(Instant.now());
            run.setComplete(Boolean.FALSE);
            run.setErrorMessage(asString(event.get("message")));
        } else if ("ARRETEE".equals(type) || "stopped".equals(status)) {
            run.setState(SimulationState.ARRETEE);
            run.setFinishedAt(Instant.now());
            run.setComplete(Boolean.FALSE);
        } else if ("TERMINEE".equals(type) || "finished".equals(status) || "simulation.finished".equals(eventType)) {
            run.setState(SimulationState.TERMINEE);
            run.setFinishedAt(Instant.now());
            if (event.get("topic_counts") instanceof Map<?, ?> counts) {
                run.setExpectedLifecycleEvents(asLong(counts.get("simulation.events")));
                run.setExpectedObservations(asLong(counts.get("vehicle.observations")));
                run.setExpectedStates(asLong(counts.get("intersection.state")));
                run.setExpectedDecisions(asLong(counts.get("signal.decisions")));
            }
            refreshCompleteness(run);
        }
        if (startEvent && run.getState() == SimulationState.TERMINEE) {
            refreshCompleteness(run);
        }

        run.setUpdatedAt(Instant.now());
        runs.save(run);
        websocket.convertAndSend("/topic/simulations/" + runId + "/events", (Object) event);
        websocket.convertAndSend("/topic/live", (Object) event);
    }

    @KafkaListener(topics = "vehicle.observations")
    public void observation(Map<String, Object> event) {
        Integer runId = asInteger(firstNonNull(event.get("simulation_id"), event.get("run_id")));
        String vehicleId = asString(event.get("vehicle_id"));
        Double simTime = asDouble(firstNonNull(event.get("sim_time"), event.get("t")));
        String obsType = asString(event.get("observation_type"));
        if (obsType == null) obsType = "position";
        if (runId == null || vehicleId == null || simTime == null) return;

        if (!observations.existsByRunIdAndVehicleIdAndSimTimeAndObservationType(runId, vehicleId, simTime, obsType)) {
            VehicleObservation obs = new VehicleObservation();
            obs.setRunId(runId);
            obs.setVehicleId(vehicleId);
            obs.setSimTime(simTime);
            obs.setEdge(asString(event.get("edge")));
            obs.setPositionM(asDouble(firstNonNull(event.get("position_m"), event.get("position"))));
            obs.setSpeedMs(asDouble(firstNonNull(event.get("speed_ms"), event.get("speed"))));
            obs.setWaitingS(asDouble(firstNonNull(event.get("waiting_s"), event.get("waiting_time"))));
            obs.setObservationType(obsType);
            try {
                observations.save(obs);
            } catch (DataIntegrityViolationException duplicate) {
                return;
            }
        }

        touchRunAndCompleteness(runId);
        websocket.convertAndSend("/topic/simulations/" + runId + "/observations", (Object) event);
    }

    @KafkaListener(topics = "intersection.state")
    public void intersection(Map<String, Object> event) {
        Integer runId = asInteger(firstNonNull(event.get("simulation_id"), event.get("run_id")));
        Double simTime = asDouble(firstNonNull(event.get("sim_time"), event.get("t")));
        String intersectionId = asString(event.get("intersection_id"));
        if (intersectionId == null) intersectionId = "I1";
        if (runId == null || simTime == null) return;

        if (!states.existsByRunIdAndIntersectionIdAndSimulationTime(runId, intersectionId, simTime)) {
            IntersectionState state = new IntersectionState();
            state.setRunId(runId);
            state.setIntersectionId(intersectionId);
            state.setSimulationTime(simTime);
            state.setPhase(asString(event.get("phase")));
            state.setPhaseActive(asInteger(event.get("phase_active")));
            state.setSignal(asString(event.get("signal")));
            state.setBoulevardAverageSpeed(asDouble(event.get("boulevard_avg_speed")));
            if (event.get("queues") != null) {
                state.setQueuesJson(toJson(event.get("queues")));
            }
            Map<String, Object> dbCopy = new LinkedHashMap<>(event);
            dbCopy.remove("map_vehicles");
            state.setPayload(toJson(dbCopy));
            try {
                states.save(state);
            } catch (DataIntegrityViolationException duplicate) {
                return;
            }
        }

        touchRunAndCompleteness(runId);
        websocket.convertAndSend("/topic/simulations/" + runId + "/intersections", (Object) event);
        websocket.convertAndSend("/topic/live", (Object) event);
    }

    @KafkaListener(topics = "signal.decisions")
    public void decision(Map<String, Object> event) {
        Integer runId = asInteger(firstNonNull(event.get("simulation_id"), event.get("run_id")));
        Double simTime = asDouble(firstNonNull(event.get("sim_time"), event.get("t")));
        String intersectionId = asString(event.get("intersection_id"));
        if (intersectionId == null) intersectionId = "I1";
        if (runId == null || simTime == null) return;

        if (!decisions.existsByRunIdAndIntersectionIdAndSimulationTime(runId, intersectionId, simTime)) {
            SignalDecision decision = new SignalDecision();
            decision.setRunId(runId);
            decision.setIntersectionId(intersectionId);
            decision.setSimulationTime(simTime);
            decision.setFromPhase(asInteger(firstNonNull(event.get("previous_phase"), event.get("from_phase"))));
            decision.setToPhase(asInteger(firstNonNull(event.get("chosen_phase"), event.get("to_phase"))));
            decision.setGreenDuration(asDouble(event.get("green_duration")));
            if (event.get("pressures") != null) {
                decision.setPressuresJson(toJson(event.get("pressures")));
            }
            decision.setPayload(toJson(event));
            try {
                decisions.save(decision);
            } catch (DataIntegrityViolationException duplicate) {
                return;
            }
        }

        touchRunAndCompleteness(runId);
        websocket.convertAndSend("/topic/simulations/" + runId + "/decisions", (Object) event);
        websocket.convertAndSend("/topic/live", (Object) event);
    }

    @KafkaListener(topics = "vehicle.indicators")
    public void indicator(Map<String, Object> event) {
        Integer runId = asInteger(firstNonNull(event.get("simulation_id"), event.get("run_id")));
        if (runId == null) return;
        if ("tracking.completed".equals(asString(event.get("event_type")))) {
            runs.findById(runId).ifPresent(run -> {
                run.setExpectedIndicators(asLong(event.get("indicator_count")));
                run.setUpdatedAt(Instant.now());
                refreshCompleteness(run);
                runs.save(run);
            });
            return;
        }
        String idempotencyKey = asString(event.get("idempotency_key"));
        String kind = asString(event.get("kind"));
        String nature = asString(firstNonNull(event.get("nature"), kind));
        Double value = asDouble(firstNonNull(event.get("value"), event.get("completed_vehicles")));
        boolean isProgressiveFlow = "flow".equals(kind) || "throughput".equals(nature);

        if (idempotencyKey != null) {
            var existingOpt = indicators.findByIdempotencyKey(idempotencyKey);
            if (existingOpt.isPresent()) {
                if (!isProgressiveFlow) {
                    return;
                }
                VehicleIndicator existing = existingOpt.get();
                if (value != null && (existing.getValeur() == null || value > existing.getValeur())) {
                    existing.setValeur(value);
                    existing.setPayload(toJson(event));
                    indicators.save(existing);
                    websocket.convertAndSend("/topic/simulations/" + runId + "/indicators", (Object) event);
                    websocket.convertAndSend("/topic/live", (Object) event);
                }
                return;
            }
        }

        VehicleIndicator indicator = new VehicleIndicator();
        indicator.setRunId(runId);
        indicator.setKind(kind);
        indicator.setNature(nature);
        indicator.setScope(asString(event.get("scope")));
        indicator.setTargetId(asString(firstNonNull(event.get("target_id"), event.get("vehicle_id"))));
        indicator.setStartSim(asDouble(firstNonNull(event.get("start"), event.get("entry_t"))));
        indicator.setEndSim(asDouble(firstNonNull(event.get("end"), event.get("exit_t"))));
        indicator.setValeur(value);
        indicator.setVehicleId(asString(event.get("vehicle_id")));
        indicator.setIdempotencyKey(idempotencyKey);
        indicator.setPayload(toJson(event));
        try {
            indicators.save(indicator);
        } catch (DataIntegrityViolationException duplicate) {
            return;
        }

        websocket.convertAndSend("/topic/simulations/" + runId + "/indicators", (Object) event);
        websocket.convertAndSend("/topic/live", (Object) event);
    }

    @KafkaListener(topics = "supervision.alerts")
    public void supervisionAlert(Map<String, Object> event) {
        if (!"supervision.alert".equals(event.get("event_type"))) return;
        Integer runId = asInteger(firstNonNull(event.get("simulation_id"), event.get("run_id")));
        Double simTime = asDouble(firstNonNull(event.get("sim_time"), event.get("t")));
        String key = asString(event.get("idempotency_key"));
        if (runId == null || simTime == null || key == null || !runs.existsById(runId)) return;
        if (alerts.existsById(key)) return;
        try {
            alerts.save(new SupervisionAlert(key, runId, asString(event.get("intersection_id")), simTime,
                    asString(event.get("severity")), asString(event.get("alert_type")), asString(event.get("message"))));
        } catch (DataIntegrityViolationException duplicate) {
            return;
        }
        websocket.convertAndSend("/topic/simulations/" + runId + "/alerts", (Object) event);
    }

    private synchronized void touchRunAndCompleteness(Integer runId) {
        runs.touchUpdatedAt(runId, Instant.now());
        runs.findById(runId).ifPresent(run -> {
            if (run.getState() == SimulationState.TERMINEE && !Boolean.TRUE.equals(run.getComplete())) {
                refreshCompleteness(run);
                if (Boolean.TRUE.equals(run.getComplete())) {
                    runs.save(run);
                }
            }
        });
    }

    private void refreshCompleteness(SimulationRun run) {
        if (run.getState() != SimulationState.TERMINEE) {
            run.setComplete(Boolean.FALSE);
            return;
        }
        Long expObs = run.getExpectedObservations();
        Long expStates = run.getExpectedStates();
        Long expDec = run.getExpectedDecisions();
        Long expIndicators = run.getExpectedIndicators();
        Long expLifecycle = run.getExpectedLifecycleEvents();
        // A TERMINEE event without producer counters cannot prove that all
        // at-least-once Kafka events were persisted. Keep the run ineligible
        // for comparison until the expected counts have been received.
        if (expLifecycle == null || expObs == null || expStates == null || expDec == null || expIndicators == null) {
            run.setComplete(Boolean.FALSE);
            return;
        }
        boolean obsOk = expObs == null || observations.countByRunId(run.getRunId()) >= expObs;
        boolean statesOk = expStates == null || states.countByRunId(run.getRunId()) >= expStates;
        boolean decOk = expDec == null || decisions.countByRunId(run.getRunId()) >= expDec;
        boolean indicatorsOk = indicators.countByRunId(run.getRunId()) >= expIndicators;
        long observedLifecycleEvents = (Boolean.TRUE.equals(run.getStartedEventRecorded()) ? 1 : 0)
                + (Boolean.TRUE.equals(run.getFinishedEventRecorded()) ? 1 : 0);
        boolean lifecycleOk = observedLifecycleEvents >= expLifecycle;
        run.setComplete(lifecycleOk && obsOk && statesOk && decOk && indicatorsOk);
    }

    private static Object firstNonNull(Object a, Object b) {
        return a != null ? a : b;
    }

    private Integer asInteger(Object value) {
        if (value instanceof Number number) return number.intValue();
        if (value instanceof String string && !string.isBlank()) return Integer.valueOf(string);
        return null;
    }

    private Long asLong(Object value) {
        if (value instanceof Number number) return number.longValue();
        if (value instanceof String string && !string.isBlank()) return Long.valueOf(string);
        return null;
    }

    private Double asDouble(Object value) {
        if (value instanceof Number number) return number.doubleValue();
        if (value instanceof String string && !string.isBlank()) return Double.valueOf(string);
        return null;
    }

    private String asString(Object value) {
        return value == null ? null : String.valueOf(value);
    }

    private String toJson(Object value) {
        try {
            return objectMapper.writeValueAsString(value);
        } catch (JacksonException exception) {
            throw new IllegalArgumentException("Cannot serialize Kafka payload", exception);
        }
    }
}
