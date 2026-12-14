package com.casablanca.traffic.auth;

import com.casablanca.traffic.repository.SimulationRunRepository;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.MessageDeliveryException;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.stereotype.Component;

import java.security.Principal;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Component
public class AuthChannelInterceptor implements ChannelInterceptor {
    private static final Pattern PRIVATE_CHANNEL = Pattern.compile("^/topic/simulations/(\\d+)/(observations|intersections|indicators|decisions|alerts)$");
    private final AuthTokenService tokens;
    private final SimulationRunRepository runs;

    public AuthChannelInterceptor(AuthTokenService tokens, SimulationRunRepository runs) {
        this.tokens = tokens;
        this.runs = runs;
    }

    @Override
    public Message<?> preSend(Message<?> message, MessageChannel channel) {
        StompHeaderAccessor accessor = MessageHeaderAccessor.getAccessor(message, StompHeaderAccessor.class);
        if (accessor == null) return message;

        if (StompCommand.CONNECT.equals(accessor.getCommand())) {
            String authorization = accessor.getFirstNativeHeader("Authorization");
            Long id = authorization != null && authorization.startsWith("Bearer ")
                    ? tokens.verify(authorization.substring(7)) : null;
            if (id == null) throw new MessageDeliveryException(message, "Connexion refusée : authentification requise.");
            accessor.setUser(principal(id));
        } else if (StompCommand.SUBSCRIBE.equals(accessor.getCommand())) {
            Long id = principalId(accessor.getUser());
            Matcher matcher = PRIVATE_CHANNEL.matcher(accessor.getDestination() == null ? "" : accessor.getDestination());
            if (id == null || !matcher.matches()) {
                throw new MessageDeliveryException(message, "Abonnement refusé : canal privé invalide.");
            }
            int runId = Integer.parseInt(matcher.group(1));
            boolean allowed = runs.findByRunIdAndOwnerId(runId, id).isPresent();
            if (!allowed) throw new MessageDeliveryException(message, "Abonnement refusé : simulation introuvable.");
        } else if (StompCommand.SEND.equals(accessor.getCommand())) {
            throw new MessageDeliveryException(message, "Publication client interdite sur les canaux de simulation.");
        }
        return message;
    }

    private Principal principal(Long id) {
        return () -> id.toString();
    }

    private Long principalId(Principal principal) {
        if (principal == null) return null;
        try { return Long.valueOf(principal.getName()); }
        catch (NumberFormatException ex) { return null; }
    }
}
