import { Client, ReconnectionTimeMode, type IMessage, type StompSubscription } from "@stomp/stompjs";
import SockJS from "sockjs-client";
import { WEBSOCKET_URL } from "./api";

export type TrafficChannel = "observations" | "intersections" | "indicators" | "decisions" | "alerts";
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
  const seen = new Set<string>();
  const client = new Client({
    webSocketFactory: () => new SockJS(WEBSOCKET_URL),
    connectHeaders: { Authorization: `Bearer ${accessToken()}` },
    reconnectTimeMode: ReconnectionTimeMode.EXPONENTIAL,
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
            const eventKey = event.idempotency_key ?? event.id ?? frame.body;
            const dedupeKey = `${channel}:${String(eventKey)}`;
            if (seen.has(dedupeKey)) return;
            seen.add(dedupeKey);
            // Keep a bounded LRU-like dedupe window; clearing the whole set
            // would allow a burst of old at-least-once deliveries to reappear.
            if (seen.size > 5000) {
              const oldest = seen.values().next().value;
              if (oldest !== undefined) seen.delete(oldest);
            }
            // Keep out-of-order events. Consumers sort by simulated time so an
            // older delivery is not silently lost after a reconnect/rebalance.
            onEvent(channel, event);
          } catch {
            // Ignore malformed frames; subsequent valid events remain processable.
          }
        },
      );
      subscriptions.push(subscribe("observations"), subscribe("intersections"), subscribe("indicators"), subscribe("decisions"), subscribe("alerts"));
    },
    onWebSocketClose: () => onConnectionChange?.(false),
    onStompError: () => onConnectionChange?.(false),
  });
  client.onDisconnect = () => onConnectionChange?.(false);
  client.activate();
  return client;
}
