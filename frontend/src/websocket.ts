import { Client, type IMessage, type StompSubscription } from "@stomp/stompjs";
import SockJS from "sockjs-client";
import { WEBSOCKET_URL } from "./api";

export type TrafficChannel = "observations" | "intersections" | "indicators";
export type TrafficEvent = Record<string, unknown>;

function accessToken(): string {
  return sessionStorage.getItem("traffic_access_token") ?? "";
}

export function createTrafficConnection(
  simulationId: number,
  onEvent: (channel: TrafficChannel, event: TrafficEvent) => void,
  onConnectionChange?: (connected: boolean) => void,
): Client {
  let subscriptions: StompSubscription[] = [];
  const lastTime = new Map<TrafficChannel, number>();
  const seen = new Set<string>();
  const client = new Client({
    webSocketFactory: () => new SockJS(WEBSOCKET_URL),
    connectHeaders: { Authorization: `Bearer ${accessToken()}` },
    reconnectDelay: 1000,
    maxReconnectDelay: 15000,
    onConnect: () => {
      subscriptions.forEach((subscription) => subscription.unsubscribe());
      subscriptions = [];
      onConnectionChange?.(true);
      const subscribe = (channel: TrafficChannel): StompSubscription => client.subscribe(
        `/topic/simulations/${simulationId}/${channel}`,
        (frame: IMessage) => {
          try {
            const event = JSON.parse(frame.body) as TrafficEvent;
            const dedupeKey = String(event.idempotency_key ?? event.id ?? `${channel}:${frame.body}`);
            if (seen.has(dedupeKey)) return;
            seen.add(dedupeKey);
            if (seen.size > 5000) seen.clear();
            const time = Number(event.sim_time ?? event.t);
            const previous = lastTime.get(channel);
            // Ignore stale snapshots while retaining same-time events with distinct IDs.
            if (Number.isFinite(time) && previous !== undefined && time < previous) return;
            if (Number.isFinite(time)) lastTime.set(channel, Math.max(previous ?? time, time));
            onEvent(channel, event);
          } catch {
            // Ignore malformed frames; subsequent valid events remain processable.
          }
        },
      );
      subscriptions.push(subscribe("observations"), subscribe("intersections"), subscribe("indicators"));
    },
    onWebSocketClose: () => onConnectionChange?.(false),
    onStompError: () => onConnectionChange?.(false),
  });
  client.onDisconnect = () => onConnectionChange?.(false);
  client.activate();
  return client;
}
