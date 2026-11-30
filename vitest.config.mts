import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./", import.meta.url)) },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    // Chaque fichier lance sa propre base PGlite en mémoire : plus de 2 en parallèle sature la mémoire de ce poste.
    maxWorkers: 2,
  },
});
