import path from "path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    host: "0.0.0.0",
    port: 5173,
    // « rdsconnetc » était une inversion de lettres : le serveur refusait donc
    // le seul hôte pour lequel cette liste existait. Vite compare la valeur
    // brute de l'en-tête `Host`, sans tolérance sur l'orthographe.
    allowedHosts: ["dashboard.rdsconnect.site"],
  },
  preview: {
    host: "0.0.0.0",
    port: 8085,
  },
});
