import "server-only";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

type Database = NodePgDatabase<typeof schema>;

const globalForDb = globalThis as unknown as { diwaDb?: Database };

/** Connexion créée à la première requête : le build n'a pas besoin de DATABASE_URL. */
function getDb(): Database {
  if (globalForDb.diwaDb) return globalForDb.diwaDb;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL manquante : voir .env.example.");
  }
  const pool = new Pool({ connectionString, max: 5, idleTimeoutMillis: 10_000 });
  // Réutilisé entre rechargements à chaud et invocations d'une même instance.
  globalForDb.diwaDb = drizzle(pool, { schema });
  return globalForDb.diwaDb;
}

export const db = new Proxy({} as Database, {
  get(_target, prop) {
    const instance = getDb();
    const value = Reflect.get(instance, prop, instance);
    return typeof value === "function" ? value.bind(instance) : value;
  },
});

export type Db = Database;
export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
