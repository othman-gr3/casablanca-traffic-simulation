export const METRIC_LABELS: Record<string, string> = {
  meanWaitingTime: "Attente moyenne (s)",
  maxWaitingTime: "Attente maximale (s)",
  meanApproachWait: "Attente moyenne à l’approche (s)",
  meanTravelTime: "Temps de parcours moyen (s)",
  meanSpeed: "Vitesse moyenne (m/s)",
  meanStops: "Arrêts moyens (arrêts/véhicule)",
  meanQueueLength: "File moyenne (véhicules)",
  throughputPerMin: "Débit (véhicules/min)",
};

export const METRIC_EXPLANATIONS: Record<string, string> = {
  meanWaitingTime: "Durée moyenne d’attente des véhicules, en secondes simulées.",
  maxWaitingTime: "Durée d’attente la plus élevée observée, en secondes simulées.",
  meanApproachWait: "Durée moyenne passée à attendre sur une approche du carrefour, en secondes simulées.",
  meanTravelTime: "Durée moyenne nécessaire pour parcourir le trajet simulé, en secondes simulées.",
  meanSpeed: "Vitesse moyenne des véhicules, en mètres par seconde.",
  meanStops: "Nombre moyen d’arrêts par véhicule.",
  meanQueueLength: "Nombre moyen de véhicules présents dans les files.",
  throughputPerMin: "Nombre de véhicules sortis du réseau par minute simulée.",
};
