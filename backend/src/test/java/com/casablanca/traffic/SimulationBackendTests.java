package com.casablanca.traffic;

import com.casablanca.traffic.exception.ApiExceptionHandler.*;
import com.casablanca.traffic.kafka.TrafficKafkaListener;
import com.casablanca.traffic.model.SimulationRun;
import com.casablanca.traffic.model.SimulationState;
import com.casablanca.traffic.model.VehicleIndicator;
import com.casablanca.traffic.repository.*;
import com.casablanca.traffic.service.CampaignService;
import com.casablanca.traffic.service.ComparisonService;
import com.casablanca.traffic.service.SimulationControlService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

import java.util.List;
import java.util.Map;
import java.time.Instant;

import static org.junit.jupiter.api.Assertions.*;

@SpringBootTest
class SimulationBackendTests {
    @Autowired private TrafficKafkaListener listener;
    @Autowired private SimulationControlService control;
    @Autowired private ComparisonService comparison;
    @Autowired private SimulationRunRepository runs;
    @Autowired private VehicleObservationRepository observations;
    @Autowired private IntersectionStateRepository states;
    @Autowired private SignalDecisionRepository decisions;
    @Autowired private VehicleIndicatorRepository indicators;

    @BeforeEach
    void cleanDb() {
        indicators.deleteAll();
        decisions.deleteAll();
        states.deleteAll();
        observations.deleteAll();
        runs.deleteAll();
    }

    @Test
    void kafkaIngestionIsIdempotentAndDetectsCompleteness() {
        listener.simulation(Map.of(
                "simulation_id", 101,
                "type", "DEMARREE",
                "scenario_id", "casablanca_medium",
                "seed", 42,
                "controller", "MAXPRESSURE",
                "steps_requested", 60
        ));
        SimulationRun run = runs.findById(101).orElseThrow();
        assertEquals(SimulationState.EN_COURS, run.getState());

        Map<String, Object> obsEvent = Map.of(
                "simulation_id", 101,
                "vehicle_id", "veh.1",
                "sim_time", 5.0,
                "edge", "250426641#1",
                "position_m", 150.0,
                "speed_ms", 10.0,
                "waiting_s", 0.0,
                "observation_type", "position"
        );
        listener.observation(obsEvent);
        listener.observation(obsEvent); // duplicate redelivery
        assertEquals(1, observations.countByRunId(101));

        Map<String, Object> stateEvent = Map.of(
                "simulation_id", 101,
                "intersection_id", "I1",
                "sim_time", 5.0,
                "phase", "VERT:0",
                "phase_active", 0,
                "signal", "VERT",
                "boulevard_avg_speed", 10.0,
                "queues", Map.of("250426641#1", 1)
        );
        listener.intersection(stateEvent);
        listener.intersection(stateEvent);
        assertEquals(1, states.countByRunId(101));

        // Finish expecting 2 observations -> incomplete!
        listener.simulation(Map.of(
                "simulation_id", 101,
                "type", "TERMINEE",
                "steps_completed", 60,
                "topic_counts", Map.of("simulation.events", 2, "vehicle.observations", 2, "intersection.state", 1, "signal.decisions", 0)
        ));
        run = runs.findById(101).orElseThrow();
        assertEquals(SimulationState.TERMINEE, run.getState());
        assertFalse(Boolean.TRUE.equals(run.getComplete()));

        // Late second observation arrives -> completeness flips to true!
        listener.observation(Map.of(
                "simulation_id", 101,
                "vehicle_id", "veh.1",
                "sim_time", 6.0,
                "observation_type", "exit"
        ));
        listener.indicator(Map.of(
                "simulation_id", 101,
                "event_type", "tracking.completed",
                "indicator_count", 0
        ));
        run = runs.findById(101).orElseThrow();
        assertTrue(Boolean.TRUE.equals(run.getComplete()));
    }

    @Test
    void finishedRunWithoutProducerCountsIsNotMarkedComplete() {
        listener.simulation(Map.of(
                "simulation_id", 102,
                "type", "DEMARREE",
                "scenario_id", "casablanca_medium",
                "seed", 42,
                "controller", "FIXED",
                "steps_requested", 60
        ));

        listener.simulation(Map.of(
                "simulation_id", 102,
                "type", "TERMINEE",
                "steps_completed", 60
        ));

        SimulationRun run = runs.findById(102).orElseThrow();
        assertEquals(SimulationState.TERMINEE, run.getState());
        assertFalse(Boolean.TRUE.equals(run.getComplete()));

        SimulationRun legacyRun = new SimulationRun(103);
        legacyRun.setState(SimulationState.TERMINEE);
        legacyRun.setComplete(Boolean.TRUE);
        assertFalse(Boolean.TRUE.equals(legacyRun.getComplete()));
    }

    @Test
    void launchTransitionPreservesStartEventRecordedWhileCommandReturns() {
        SimulationRun run = new SimulationRun(104);
        runs.save(run);
        listener.simulation(Map.of("simulation_id", 104, "type", "DEMARREE", "steps_completed", 0));

        int updated = runs.transitionIfState(104, SimulationState.EN_PREPARATION,
                SimulationState.EN_COURS, SimulationState.EN_COURS.name(), Instant.now());

        assertEquals(0, updated); // Kafka already advanced the state.
        assertTrue(Boolean.TRUE.equals(runs.findById(104).orElseThrow().getStartedEventRecorded()));

        SimulationRun preparing = new SimulationRun(106);
        preparing.setStartedEventRecorded(Boolean.TRUE);
        runs.save(preparing);
        assertEquals(1, runs.transitionIfState(106, SimulationState.EN_PREPARATION,
                SimulationState.EN_COURS, SimulationState.EN_COURS.name(), Instant.now()));
        SimulationRun transitioned = runs.findById(106).orElseThrow();
        assertEquals(SimulationState.EN_COURS, transitioned.getState());
        assertTrue(Boolean.TRUE.equals(transitioned.getStartedEventRecorded()));
    }

    @Test
    void lateStartEventCompletesRunWithoutResettingItsElapsedTime() {
        SimulationRun run = new SimulationRun(105);
        run.setState(SimulationState.TERMINEE);
        run.setStepsCompleted(300);
        run.setExpectedLifecycleEvents(2L);
        run.setExpectedObservations(0L);
        run.setExpectedStates(0L);
        run.setExpectedDecisions(0L);
        run.setExpectedIndicators(0L);
        run.setFinishedEventRecorded(Boolean.TRUE);
        runs.save(run);

        listener.simulation(Map.of("simulation_id", 105, "type", "DEMARREE", "steps_completed", 0));

        SimulationRun updated = runs.findById(105).orElseThrow();
        assertEquals(SimulationState.TERMINEE, updated.getState());
        assertEquals(300, updated.getStepsCompleted());
        assertTrue(Boolean.TRUE.equals(updated.getStartedEventRecorded()));
        assertTrue(Boolean.TRUE.equals(updated.getComplete()));
    }

    @Test
    void launchValidationConflictAndComparisonGapsWork() {
        assertThrows(ValidationException.class,
                () -> control.launch(null, "unknown_scenario", 42, "FIXED", 60, 0.0, false));
        assertThrows(ValidationException.class,
                () -> control.launch(null, "casablanca_medium", 42, "INVALID", 60, 0.0, false));

        SimulationRun active = new SimulationRun(200);
        active.setState(SimulationState.EN_COURS);
        runs.save(active);
        assertThrows(ConflictException.class,
                () -> control.launch(null, "casablanca_medium", 42, "FIXED", 60, 0.0, false));

        // Prepare two comparable completed runs (FIXED vs MAXPRESSURE)
        SimulationRun fixed = new SimulationRun(201);
        fixed.setScenarioId("casablanca_medium");
        fixed.setSeed(42);
        fixed.setController("FIXED");
        fixed.setStepsRequested(600);
        fixed.setState(SimulationState.TERMINEE);
        setExpectedCounts(fixed);
        fixed.setComplete(Boolean.TRUE);
        runs.save(fixed);

        SimulationRun mp = new SimulationRun(202);
        mp.setScenarioId("casablanca_medium");
        mp.setSeed(42);
        mp.setController("MAXPRESSURE");
        mp.setStepsRequested(600);
        mp.setState(SimulationState.TERMINEE);
        setExpectedCounts(mp);
        mp.setComplete(Boolean.TRUE);
        runs.save(mp);

        VehicleIndicator fVeh = new VehicleIndicator();
        fVeh.setRunId(201);
        fVeh.setKind("vehicle");
        fVeh.setNature("vehicle_summary");
        fVeh.setIdempotencyKey("201:vehicle:v1");
        fVeh.setPayload("{\"waiting_time\": 100.0, \"approach_wait\": 15.0, \"travel_time\": 50.0, \"mean_speed\": 3.0, \"stops\": 2}");
        indicators.save(fVeh);

        VehicleIndicator mVeh = new VehicleIndicator();
        mVeh.setRunId(202);
        mVeh.setKind("vehicle");
        mVeh.setNature("vehicle_summary");
        mVeh.setIdempotencyKey("202:vehicle:v1");
        mVeh.setPayload("{\"waiting_time\": 200.0, \"approach_wait\": 8.0, \"travel_time\": 40.0, \"mean_speed\": 4.0, \"stops\": 1}");
        indicators.save(mVeh);

        saveWindowIndicator(201, "mean_wait", 20.0);
        saveWindowIndicator(201, "max_wait", 30.0);
        saveWindowIndicator(201, "mean_speed", 10.0);
        saveWindowIndicator(202, "mean_wait", 10.0);
        saveWindowIndicator(202, "max_wait", 15.0);
        saveWindowIndicator(202, "mean_speed", 12.0);

        Map<String, Object> result = comparison.compare(201, 202);
        @SuppressWarnings("unchecked")
        Map<String, ComparisonService.MetricGap> gaps =
                (Map<String, ComparisonService.MetricGap>) result.get("gaps");
        assertEquals(-10.0, gaps.get("meanWaitingTime").absoluteGap());
        assertEquals(-0.5, gaps.get("meanWaitingTime").relativeGap());
        assertEquals(-15.0, gaps.get("maxWaitingTime").absoluteGap());
        assertEquals(2.0, gaps.get("meanSpeed").absoluteGap());
        assertEquals(0.2, gaps.get("meanSpeed").relativeGap());

        // Incomplete run must be rejected from comparison
        mp.setComplete(Boolean.FALSE);
        runs.save(mp);
        assertThrows(ConflictException.class, () -> comparison.compare(201, 202));
    }

    @Test
    void campaignAggregationComputesMeanAndStdDev() {
        Map<String, Map<String, Double>> stats = CampaignService.aggregateMeanAndStdDev(List.of(
                Map.of("meanWaitingTime", 10.0, "meanSpeed", 8.0),
                Map.of("meanWaitingTime", 20.0, "meanSpeed", 12.0)
        ));
        assertEquals(15.0, stats.get("meanWaitingTime").get("mean"));
        assertEquals(5.0, stats.get("meanWaitingTime").get("stdDev"));
        assertEquals(10.0, stats.get("meanSpeed").get("mean"));
        assertEquals(2.0, stats.get("meanSpeed").get("stdDev"));
    }

    private void saveWindowIndicator(int runId, String nature, double value) {
        VehicleIndicator indicator = new VehicleIndicator();
        indicator.setRunId(runId);
        indicator.setKind(nature);
        indicator.setNature(nature);
        indicator.setIdempotencyKey(runId + ":" + nature);
        indicator.setValeur(value);
        indicator.setPayload("{\"value\":" + value + "}");
        indicators.save(indicator);
    }

    private void setExpectedCounts(SimulationRun run) {
        run.setExpectedObservations(0L);
        run.setExpectedStates(0L);
        run.setExpectedDecisions(0L);
        run.setExpectedIndicators(0L);
        run.setExpectedLifecycleEvents(2L);
        run.setStartedEventRecorded(Boolean.TRUE);
        run.setFinishedEventRecorded(Boolean.TRUE);
    }
}
