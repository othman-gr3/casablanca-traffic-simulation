package com.casablanca.gateway;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.cloud.gateway.filter.GlobalFilter;
import org.springframework.core.Ordered;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.reactive.function.client.WebClient;
import org.springframework.web.server.ServerWebExchange;
import reactor.core.publisher.Mono;

import java.nio.charset.StandardCharsets;

@Component
public class GatewayAuthFilter implements GlobalFilter, Ordered {
    private final WebClient auth;

    public GatewayAuthFilter(@Value("${auth.service-url:http://auth:8080}") String authUrl) {
        auth = WebClient.create(authUrl);
    }

    @Override public int getOrder() { return -100; }

    @Override
    public Mono<Void> filter(ServerWebExchange exchange, org.springframework.cloud.gateway.filter.GatewayFilterChain chain) {
        String path = exchange.getRequest().getURI().getPath();
        if (!path.startsWith("/api/") || "OPTIONS".equalsIgnoreCase(exchange.getRequest().getMethod().name())
                || "/api/auth/login".equals(path) || "/api/auth/register".equals(path)) {
            // SockJS has no browser Authorization header; STOMP CONNECT is validated by the manager.
            return chain.filter(exchange);
        }
        String bearer = exchange.getRequest().getHeaders().getFirst(HttpHeaders.AUTHORIZATION);
        if (bearer == null || !bearer.startsWith("Bearer ")) return reject(exchange, HttpStatus.UNAUTHORIZED);
        return auth.get().uri("/api/auth/me").header(HttpHeaders.AUTHORIZATION, bearer)
                .exchangeToMono(response -> Mono.just(response.statusCode().value()))
                .onErrorResume(ex -> Mono.just(503))
                .flatMap(status -> status >= 200 && status < 300 ? chain.filter(exchange)
                        : reject(exchange, status >= 500 ? HttpStatus.SERVICE_UNAVAILABLE
                        : status == 403 ? HttpStatus.FORBIDDEN : HttpStatus.UNAUTHORIZED));
    }

    private Mono<Void> reject(ServerWebExchange exchange, HttpStatus status) {
        exchange.getResponse().setStatusCode(status);
        exchange.getResponse().getHeaders().setContentType(MediaType.APPLICATION_JSON);
        String message = status == HttpStatus.SERVICE_UNAVAILABLE
                ? "Service d’authentification indisponible. Réessayez plus tard."
                : "Session invalide ou expirée. Reconnectez-vous.";
        byte[] body = ("{\"error\":\"" + message + "\"}").getBytes(StandardCharsets.UTF_8);
        return exchange.getResponse().writeWith(Mono.just(exchange.getResponse().bufferFactory().wrap(body)));
    }
}
