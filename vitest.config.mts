import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./", import.meta.url)) },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    // Chaque fichier lance sa propre base PGlite en mémoire : au-delà de 4 en parallèle, la mémoire sature.
    maxWorkers: 4,
  },
});
