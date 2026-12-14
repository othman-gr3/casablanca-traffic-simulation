export const METRIC_LABELS: Record<string, string> = {
  meanWaitingTime: "Attente moyenne sur les approches (s)",
  maxWaitingTime: "Attente maximale sur les approches (s)",
  meanApproachWait: "Attente cumulée moyenne à l’intersection (s)",
  meanTravelTime: "Temps de parcours moyen (s)",
  meanSpeed: "Vitesse moyenne par tronçon (m/s)",
  meanStops: "Arrêts moyens (arrêts/véhicule)",
  meanQueueLength: "File moyenne (véhicules)",
  throughputPerMin: "Débit (véhicules/min)",
};

export const METRIC_EXPLANATIONS: Record<string, string> = {
  meanWaitingTime: "Moyenne des temps d’attente observés pour les véhicules présents sur les approches, calculée sur les fenêtres de la simulation.",
  maxWaitingTime: "Plus grand temps d’attente observé pour un véhicule présent sur une approche pendant la simulation.",
  meanApproachWait: "Moyenne, par véhicule, des secondes simulées passées à l’arrêt dans la zone d’approche du carrefour.",
  meanTravelTime: "Durée moyenne nécessaire pour parcourir le trajet simulé, en secondes simulées.",
  meanSpeed: "Moyenne des vitesses mesurées par tronçon sur des fenêtres de 60 secondes simulées.",
  meanStops: "Nombre moyen d’arrêts par véhicule.",
  meanQueueLength: "Nombre moyen de véhicules présents dans les files.",
  throughputPerMin: "Nombre de véhicules sortis du réseau par minute simulée.",
};
