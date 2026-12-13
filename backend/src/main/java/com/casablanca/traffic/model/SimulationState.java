package com.casablanca.traffic.model;

/**
 * Simulation lifecycle states defined in the design report.
 */
public enum SimulationState {
    EN_PREPARATION,
    EN_COURS,
    TERMINEE,
    ARRETEE,
    EN_ERREUR;

    public boolean isActive() {
        return this == EN_PREPARATION || this == EN_COURS;
    }

    public boolean isFinal() {
        return this == TERMINEE || this == ARRETEE || this == EN_ERREUR;
    }
}
