import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type * as schema from "./schema";

/** Toute base Drizzle PostgreSQL portant notre schéma (node-postgres en production, PGlite en test). */
export type AnyDb = PgDatabase<PgQueryResultHKT, typeof schema>;
export type AnyTx = Parameters<Parameters<AnyDb["transaction"]>[0]>[0];
