// Live-Server für die V4: jede Änderung lädt den Browser automatisch neu. Start: start.ps1 -> http://localhost:5177
import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  server: { port: 5177, strictPort: true },
  publicDir: false,
  build: { target: "es2022", rollupOptions: { input: { main: "index.html", v3: "v3.html", karte: "karte.html", konzepte: "konzepte.html", quiz: "konzept-quiz.html", netz: "konzept-netz.html", tickets: "konzept-tickets.html", zahlen: "konzept-zahlen.html", blick: "konzept-blick.html", umrechner: "konzept-umrechner.html", fahrt: "konzept-fahrt.html" } } },
  esbuild: { target: "es2022" },
  optimizeDeps: { esbuildOptions: { target: "es2022" } },
});
