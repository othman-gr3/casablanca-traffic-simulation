package com.casablanca.traffic.controller;

import com.casablanca.traffic.auth.AnalystAccount;
import com.casablanca.traffic.auth.AnalystAccountRepository;
import com.casablanca.traffic.auth.AnalystContext;
import com.casablanca.traffic.auth.AuthTokenService;
import com.casablanca.traffic.auth.PasswordHasher;
import com.casablanca.traffic.auth.ActivityLog;
import com.casablanca.traffic.auth.ActivityLogRepository;
import com.casablanca.traffic.repository.CampaignRepository;
import com.casablanca.traffic.repository.SimulationRunRepository;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;

@RestController
@RequestMapping("/api/auth")
public class AuthController {
    private static final Pattern EMAIL = Pattern.compile("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$");
    private final AnalystAccountRepository accounts;
    private final PasswordHasher passwords;
    private final AuthTokenService tokens;
    private final SimulationRunRepository runs;
    private final CampaignRepository campaigns;
    private final ActivityLogRepository activity;
    private final String adminEmail;

    public AuthController(AnalystAccountRepository accounts, PasswordHasher passwords, AuthTokenService tokens,
                          SimulationRunRepository runs, CampaignRepository campaigns, ActivityLogRepository activity,
                          @Value("${app.admin-email:}") String adminEmail) {
        this.accounts = accounts;
        this.passwords = passwords;
        this.tokens = tokens;
        this.runs = runs;
        this.campaigns = campaigns;
        this.activity = activity;
        this.adminEmail = adminEmail == null ? "" : adminEmail.trim().toLowerCase(Locale.ROOT);
    }

    public record RegisterRequest(String displayName, String email, String password) {}
    public record LoginRequest(String email, String password) {}
    public record AnalystResponse(Long id, String displayName, String email, String role) {}
    public record AuthResponse(String token, AnalystResponse analyst) {}

    @PostMapping("/register")
    @Transactional
    public AuthResponse register(@RequestBody RegisterRequest request) {
        if (request == null || request.displayName() == null || request.email() == null || request.password() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Renseignez le nom, l’adresse e-mail et le mot de passe.");
        }
        String name = request.displayName().trim();
        String email = normalizeEmail(request.email());
        if (name.isBlank() || name.length() > 80) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Le nom doit contenir entre 1 et 80 caractères.");
        }
        if (email.length() > 254 || !EMAIL.matcher(email).matches()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Saisissez une adresse e-mail valide.");
        }
        if (request.password().length() < 10 || request.password().length() > 128) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Le mot de passe doit contenir entre 10 et 128 caractères.");
        }
        try {
            boolean firstAnalyst = accounts.count() == 0;
            AnalystAccount saved = accounts.saveAndFlush(new AnalystAccount(email, name, passwords.hash(request.password())));
            if (firstAnalyst) {
                runs.assignUnownedTo(saved.getId());
                campaigns.assignUnownedTo(saved.getId());
            }
            activity.save(new ActivityLog(saved.getId(), "ACCOUNT_CREATED", "Création du compte analyste"));
            return response(saved);
        } catch (DataIntegrityViolationException ex) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Un compte utilise déjà cette adresse e-mail.");
        }
    }

    @PostMapping("/login")
    public AuthResponse login(@RequestBody LoginRequest request) {
        if (request == null || request.email() == null || request.password() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Renseignez l’adresse e-mail et le mot de passe.");
        }
        AnalystAccount account = accounts.findByEmailIgnoreCase(normalizeEmail(request.email())).orElse(null);
        if (account == null || !passwords.matches(request.password(), account.getPasswordHash())) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Adresse e-mail ou mot de passe incorrect.");
        }
        activity.save(new ActivityLog(account.getId(), "LOGIN", "Connexion réussie"));
        return response(account);
    }

    @GetMapping("/me")
    public AnalystResponse me() {
        return accounts.findById(AnalystContext.requireId())
                .map(this::analyst)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Session invalide."));
    }

    private AuthResponse response(AnalystAccount account) {
        return new AuthResponse(tokens.create(account.getId()), analyst(account));
    }

    private AnalystResponse analyst(AnalystAccount account) {
        String role = !adminEmail.isBlank() && adminEmail.equals(normalizeEmail(account.getEmail())) ? "ADMIN" : "ANALYST";
        return new AnalystResponse(account.getId(), account.getDisplayName(), account.getEmail(), role);
    }

    private String normalizeEmail(String email) {
        return email.trim().toLowerCase(Locale.ROOT);
    }
}
