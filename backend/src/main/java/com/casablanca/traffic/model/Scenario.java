package com.casablanca.traffic.model;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "scenario")
public class Scenario {
    @Id
    private String id;
    private String nom;
    private String reseau;
    private String niveauDemande;
    private Integer dureeSimulee;
    private Integer seedDefault;

    public Scenario() {}

    public Scenario(String id, String nom, String reseau, String niveauDemande, Integer dureeSimulee, Integer seedDefault) {
        this.id = id;
        this.nom = nom;
        this.reseau = reseau;
        this.niveauDemande = niveauDemande;
        this.dureeSimulee = dureeSimulee;
        this.seedDefault = seedDefault;
    }

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }
    public String getNom() { return nom; }
    public void setNom(String nom) { this.nom = nom; }
    public String getReseau() { return reseau; }
    public void setReseau(String reseau) { this.reseau = reseau; }
    public String getNiveauDemande() { return niveauDemande; }
    public void setNiveauDemande(String niveauDemande) { this.niveauDemande = niveauDemande; }
    public Integer getDureeSimulee() { return dureeSimulee; }
    public void setDureeSimulee(Integer dureeSimulee) { this.dureeSimulee = dureeSimulee; }
    public Integer getSeedDefault() { return seedDefault; }
    public void setSeedDefault(Integer seedDefault) { this.seedDefault = seedDefault; }
}
