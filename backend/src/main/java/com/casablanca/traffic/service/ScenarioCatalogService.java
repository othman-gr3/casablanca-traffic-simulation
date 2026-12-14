package com.casablanca.traffic.service;

import com.casablanca.traffic.model.Scenario;
import com.casablanca.traffic.repository.ScenarioRepository;
import jakarta.annotation.PostConstruct;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.Map;
import java.util.stream.Stream;

@Service
public class ScenarioCatalogService {
    private final ScenarioRepository scenarios;
    private final ObjectMapper objectMapper;
    private final String scenariosDir;
    private Set<String> availableIds = Set.of();

    public ScenarioCatalogService(
            ScenarioRepository scenarios,
            ObjectMapper objectMapper,
            @Value("${simulation.scenarios-dir:../simulation/scenarios}") String scenariosDir) {
        this.scenarios = scenarios;
        this.objectMapper = objectMapper;
        this.scenariosDir = scenariosDir;
    }

    @PostConstruct
    public synchronized void seedScenarios() {
        Path dir = Path.of(scenariosDir);
        if (!Files.isDirectory(dir)) {
            throw new IllegalStateException("Répertoire de scénarios introuvable : " + dir.toAbsolutePath());
        }
        try (Stream<Path> files = Files.list(dir)) {
            List<Path> descriptors = files.filter(p -> p.toString().endsWith(".json")).sorted().toList();
            if (descriptors.isEmpty()) throw new IllegalStateException("Aucun scénario JSON dans " + dir.toAbsolutePath());
            for (Path path : descriptors) loadFile(path);
            availableIds = descriptors.stream().map(path -> path.getFileName().toString().replaceFirst("\\.json$", ""))
                    .collect(Collectors.toUnmodifiableSet());
        } catch (IOException ex) {
            throw new IllegalStateException("Impossible de lire les scénarios dans " + dir.toAbsolutePath(), ex);
        }
    }

    @SuppressWarnings("unchecked")
    private void loadFile(Path path) {
        try {
            Map<String, Object> raw = objectMapper.readValue(Files.readString(path), Map.class);
            String id = (String) raw.get("id");
            if (id == null || !id.equals(path.getFileName().toString().replaceFirst("\\.json$", ""))) {
                throw new IllegalArgumentException("Identifiant de scénario invalide dans " + path);
            }
            Scenario scenario = scenarios.findById(id).orElseGet(Scenario::new);
            scenario.setId(id);
            scenario.setNom((String) raw.getOrDefault("nom", id));
            scenario.setReseau((String) raw.getOrDefault("reseau", "casablanca"));
            scenario.setNiveauDemande((String) raw.getOrDefault("niveau_demande", "MOYENNE"));
            scenario.setDureeSimulee(((Number) raw.getOrDefault("duree_simulee", 3600)).intValue());
            scenario.setSeedDefault(((Number) raw.getOrDefault("seed_default", 42)).intValue());
            scenarios.save(scenario);
        } catch (Exception ex) {
            throw new IllegalStateException("Scénario JSON invalide : " + path.toAbsolutePath(), ex);
        }
    }

    public List<Scenario> listAll() {
        seedScenarios();
        return scenarios.findAll().stream().filter(s -> availableIds.contains(s.getId())).toList();
    }

    public Scenario getOrThrow(String id) {
        seedScenarios();
        return availableIds.contains(id) ? scenarios.findById(id).orElse(null) : null;
    }
}
