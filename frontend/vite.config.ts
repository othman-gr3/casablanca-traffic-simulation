import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "");
  const backend = env.VITE_BACKEND_PROXY_URL;
  return {
    plugins: [react()],
    define: { global: "globalThis" },
    server: {
      port: 3000,
      ...(backend ? { proxy: { "/api": backend, "/ws": { target: backend, ws: true } } } : {}),
    },
  };
});
