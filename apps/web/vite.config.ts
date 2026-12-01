import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const server = "http://localhost:5001";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: { chunkSizeWarningLimit: 1000 },
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: {
    // Whole path segments only: a bare "/session" prefix would also swallow the dashboard's /sessions page.
    proxy: {
      "^/(rest|session|message|profile|media|health|docs|openapi\\.json)(/|\\?|$)": server,
    },
  },
});
