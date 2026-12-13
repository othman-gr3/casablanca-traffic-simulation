import type { VehicleIndicatorRecord, VehicleObservationRecord } from "../api";

export interface DownstreamBin {
  dx_m: number;
  mean_speed: number;
  samples: number;
}

export function parseJsonSafe<T = Record<string, unknown>>(raw: string | null | undefined): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function extractQueueSeries(events: Record<string, unknown>[]) {
  const times: number[] = [];
  const byApproach: Record<string, number[]> = {};

  for (const ev of events) {
    const t = Number(ev.sim_time ?? ev.t);
    if (Number.isNaN(t)) continue;
    const queues = (ev.queues as Record<string, unknown> | undefined) ?? {};
    const roads = Array.isArray(ev.roads) ? (ev.roads as Array<Record<string, unknown>>) : [];
    const row: Record<string, number> = {};

    for (const [k, v] of Object.entries(queues)) {
      if (typeof v === "number") row[k] = v;
    }
    for (const r of roads) {
      if (typeof r.road === "string" && typeof r.queue === "number") {
        row[r.road] = r.queue;
      }
    }

    if (Object.keys(row).length === 0) continue;
    const idx = times.length;
    times.push(t);
    for (const [approach, q] of Object.entries(row)) {
      if (!byApproach[approach]) {
        byApproach[approach] = new Array(idx).fill(0);
      }
      byApproach[approach].push(q);
    }
    for (const arr of Object.values(byApproach)) {
      if (arr.length < times.length) {
        arr.push(0);
      }
    }
  }
  return { times, byApproach };
}

export function extractSpaceTimePoints(observations: VehicleObservationRecord[]) {
  const times: number[] = [];
  const positions: number[] = [];
  const speeds: number[] = [];
  const vehicleIds: string[] = [];

  for (const obs of observations) {
    if (obs.observationType !== "position" || obs.positionM === null || obs.speedMs === null) continue;
    times.push(obs.simTime);
    positions.push(obs.positionM);
    speeds.push(obs.speedMs);
    vehicleIds.push(obs.vehicleId);
  }
  return { times, positions, speeds, vehicleIds };
}

export function extractDownstreamProfiles(indicators: VehicleIndicatorRecord[]) {
  const waited: DownstreamBin[] = [];
  const notWaited: DownstreamBin[] = [];

  for (const ind of indicators) {
    const nature = ind.nature ?? ind.kind;
    if (nature !== "downstream_speed_profile") continue;
    const parsed = parseJsonSafe<{ target_id?: string; profile?: DownstreamBin[] }>(ind.payload);
    const profile = parsed?.profile ?? [];
    const target = ind.targetId ?? parsed?.target_id;
    if (target === "waited") {
      waited.splice(0, waited.length, ...profile);
    } else if (target === "not_waited") {
      notWaited.splice(0, notWaited.length, ...profile);
    }
  }
  return { waited, notWaited };
}
