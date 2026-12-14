import axios, { type AxiosError } from "axios";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "/api";
export const WEBSOCKET_URL = import.meta.env.VITE_WEBSOCKET_URL ?? "/ws";

export type SimulationMode = "FIXED" | "MAXPRESSURE";
export type LifecycleState = "EN_PREPARATION" | "EN_COURS" | "TERMINEE" | "ARRETEE" | "EN_ERREUR";

export interface Scenario {
  id: string;
  nom: string;
  reseau: string;
  niveauDemande: string;
  dureeSimulee: number;
  seedDefault: number;
}

export interface TopologyEdge {
  id: string;
  is_corridor: boolean;
  points: [number, number][];
}

export interface TopologyApproach {
  id: string;
  edge_id: string;
  stop_point: [number, number] | null;
}

export interface TopologyIntersection {
  id: string;
  tls_id: string;
  lat: number;
  lon: number;
  approaches: TopologyApproach[];
}

export interface NetworkTopology {
  scenario_id: string;
  center: [number, number];
  edges: TopologyEdge[];
  intersections: TopologyIntersection[];
}

export interface MapVehicle {
  id: string;
  lat: number;
  lon: number;
  speed: number;
  wait: number;
  angle: number;
}

export interface SimulationRun {
  runId: number;
  scenarioId: string | null;
  seed: number | null;
  status: string;
  state: LifecycleState | null;
  controller: SimulationMode;
  stepsRequested: number | null;
  stepsCompleted: number | null;
  startedAt: string | null;
  finishedAt: string | null;
  updatedAt: string | null;
  complete: boolean | null;
  errorMessage: string | null;
}

export interface PageResponse<T> {
  content: T[];
  totalElements: number;
  totalPages: number;
  number: number;
  size: number;
}
export interface ActivityLog { id:number; eventType:string; occurredAt:string; details:string | null }

export interface LaunchSimulationRequest {
  runId?: number;
  scenarioId: string;
  seed: number;
  mode: SimulationMode;
  steps?: number;
}

export interface IntersectionStateRecord {
  id: number;
  runId: number;
  intersectionId: string;
  simulationTime: number;
  phase: string;
  phaseActive: number | null;
  signal: string | null;
  boulevardAverageSpeed: number | null;
  queuesJson: string | null;
  payload: string;
}

export interface SignalDecisionRecord {
  id: number;
  runId: number;
  intersectionId: string;
  simulationTime: number;
  fromPhase: number;
  toPhase: number;
  greenDuration: number | null;
  pressuresJson: string | null;
  payload: string;
}

export interface SupervisionAlertRecord {
  idempotencyKey: string;
  runId: number;
  intersectionId: string;
  simulationTime: number;
  severity: string;
  alertType: string;
  message: string;
}

export interface VehicleObservationRecord {
  id: number;
  runId: number;
  vehicleId: string;
  simTime: number;
  edge: string | null;
  positionM: number | null;
  speedMs: number | null;
  waitingS: number | null;
  observationType: string;
}

export interface VehicleIndicatorRecord {
  id: number;
  runId: number;
  kind: string;
  nature: string | null;
  scope: string | null;
  targetId: string | null;
  startSim: number | null;
  endSim: number | null;
  valeur: number | null;
  vehicleId: string | null;
  idempotencyKey: string | null;
  payload: string;
}

export interface VehicleDetailsResponse {
  simulationId: number;
  vehicleId: string;
  observations: VehicleObservationRecord[];
  indicators: VehicleIndicatorRecord[];
}

export interface MetricGap {
  fixedValue: number | null;
  maxPressureValue: number | null;
  absoluteGap: number | null;
  relativeGap: number | null;
}

export interface ComparisonSide {
  simulation: SimulationRun;
  metrics: Record<string, unknown>;
}

export interface ComparisonResponse {
  scenarioId: string;
  seed: number;
  steps: number;
  fixed: ComparisonSide;
  maxPressure: ComparisonSide;
  gaps: Record<string, MetricGap>;
}

export interface Campaign {
  id: number;
  nom: string;
  scenarioId: string;
  steps: number;
  seedsCsv: string;
  status: string;
  createdAt: string;
}

export interface CampaignDetails {
  campaign: Campaign;
  simulations: SimulationRun[];
  summary: Record<string, Record<string, { mean: number; stdDev: number; count: number }>>;
}

const client = axios.create({ baseURL: API_BASE_URL });

export interface AnalystAccount {
  id: number;
  displayName: string;
  email: string;
  role: "ADMIN" | "ANALYST";
}
export interface AdminActivity { id:number; analystId:number; displayName:string; email:string; eventType:string; occurredAt:string; details:string | null }

export interface AuthResponse {
  token: string;
  analyst: AnalystAccount;
}

client.interceptors.request.use((config) => {
  const token = sessionStorage.getItem("traffic_access_token");
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

client.interceptors.response.use((response) => response, (error: AxiosError) => {
  if (error.response?.status === 401 && !String(error.config?.url ?? "").includes("/auth/login")) {
    sessionStorage.removeItem("traffic_access_token");
    window.dispatchEvent(new Event("traffic:session-expired"));
  }
  return Promise.reject(error);
});

export function frenchApiError(error: unknown, fallback: string): string {
  const status = (error as AxiosError)?.response?.status;
  const detail = (error as AxiosError<{ error?: string }>)?.response?.data?.error;
  if (detail) return detail;
  if (status === 409) return "Une simulation est déjà active ou cette opération est incompatible avec son état.";
  if (status === 422) return "Les paramètres fournis sont invalides. Vérifiez les champs puis réessayez.";
  if (status === 502) return "Le service de simulation est indisponible. Réessayez dans quelques instants.";
  if (status === 404) return "La simulation ou la ressource demandée est introuvable.";
  return error instanceof Error ? error.message : fallback;
}

export const trafficApi = {
  register: (payload: { displayName: string; email: string; password: string }) => client.post<AuthResponse>("/auth/register", payload),
  login: (payload: { email: string; password: string }) => client.post<AuthResponse>("/auth/login", payload),
  me: () => client.get<AnalystAccount>("/auth/me"),
  activity: (page=0,size=20) => client.get<PageResponse<ActivityLog>>("/activity", {params:{page,size}}),
  adminActivity: (page=0,size=50) => client.get<PageResponse<AdminActivity>>("/admin/activity", {params:{page,size}}),
  adminUsers: () => client.get<AnalystAccount[]>("/admin/users"),
  logout: () => client.post("/activity/logout"),
  scenarios: () => client.get<Scenario[]>("/scenarios"),
  topology: (id: string) => client.get<NetworkTopology>(`/scenarios/${encodeURIComponent(id)}/topology`),
  launch: (request: LaunchSimulationRequest) => client.post<SimulationRun>("/simulations", request),
  stop: (id: number) => client.post<SimulationRun>(`/simulations/${id}/stop`),
  simulations: (page = 0, size = 20) =>
    client.get<PageResponse<SimulationRun>>("/simulations", { params: { page, size } }),
  simulation: (id: number) => client.get<SimulationRun>(`/simulations/${id}`),
  states: (id: number) => client.get<IntersectionStateRecord[]>(`/simulations/${id}/states`),
  decisions: (id: number) => client.get<SignalDecisionRecord[]>(`/simulations/${id}/decisions`),
  alerts: (id: number) => client.get<SupervisionAlertRecord[]>(`/simulations/${id}/alerts`),
  observations: (id: number, fromTime?: number, toTime?: number) =>
    client.get<VehicleObservationRecord[]>(`/simulations/${id}/observations`, {
      params: fromTime !== undefined && toTime !== undefined ? { fromTime, toTime } : undefined,
    }),
  vehicles: (id: number) => client.get<string[]>(`/simulations/${id}/vehicles`),
  vehicleDetails: (id: number, vehicleId: string) =>
    client.get<VehicleDetailsResponse>(`/simulations/${id}/vehicles/${encodeURIComponent(vehicleId)}`),
  indicators: (id: number, params?: { nature?: string; scope?: string; start?: number; end?: number }) =>
    client.get<VehicleIndicatorRecord[]>(`/simulations/${id}/indicators`, { params }),
  compare: (firstId: number, secondId: number) =>
    client.get<ComparisonResponse>("/comparisons", { params: { firstId, secondId } }),
  createCampaign: (payload: { nom: string; scenarioIds: string[]; seeds: number[]; steps: number }) =>
    client.post<Campaign>("/campaigns", payload),
  campaigns: () => client.get<Campaign[]>("/campaigns"),
  campaign: (id: number) => client.get<CampaignDetails>(`/campaigns/${id}`),
};
