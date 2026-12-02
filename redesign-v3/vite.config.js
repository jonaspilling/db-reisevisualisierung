// Live-Server für die V3: Vite beobachtet alle Dateien (Code, Stil, Daten) und lädt den Browser
// bei jeder Änderung automatisch neu. Start: start-v3.ps1 oder "npm run dev" -> http://localhost:5176
import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  server: { port: 5176, strictPort: true },
  // die Daten liegen neben index.html (data/...), nicht in public/
  publicDir: false,
  build: { target: "es2022" },
  esbuild: { target: "es2022" },
  optimizeDeps: { esbuildOptions: { target: "es2022" } },
});
