package com.casablanca.traffic.auth;

public final class AnalystContext {
    private static final ThreadLocal<Long> CURRENT_ID = new ThreadLocal<>();
    private static final ThreadLocal<String> CURRENT_ROLE = new ThreadLocal<>();

    private AnalystContext() {}

    public static void set(Long id, String role) { CURRENT_ID.set(id); CURRENT_ROLE.set(role); }
    public static String getRole() { return CURRENT_ROLE.get(); }
    public static Long getId() { return CURRENT_ID.get(); }
    public static Long requireId() {
        Long id = CURRENT_ID.get();
        if (id == null) throw new IllegalStateException("Aucun analyste authentifié dans cette requête");
        return id;
    }
    public static void clear() { CURRENT_ID.remove(); CURRENT_ROLE.remove(); }
}
