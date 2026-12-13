import { defineConfig } from "vitest/config";
import path from "node:path";

// Tests unitaires des modules purs (frontend + modules partagés des fonctions Edge).
export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: { include: ["tests/**/*.test.ts"], environment: "node" },
});
