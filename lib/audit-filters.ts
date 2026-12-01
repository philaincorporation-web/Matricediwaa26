import { AUDIT_GROUPS, type AuditGroup } from "./audit-labels";
import type { AuditFilters } from "./audit-service";

/** Fuseau de l'organisation (Libreville, UTC+1, sans heure d'été). */
const OFFSET = "+01:00";
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type RawFilters = { groupe?: string; auteur?: string; du?: string; au?: string; avant?: string };

/** Filtres de l'URL → filtres du service. Toute valeur invalide est ignorée, jamais interprétée. */
export function parseAuditFilters(raw: RawFilters): { filters: AuditFilters; clean: RawFilters } {
  const filters: AuditFilters = {};
  const clean: RawFilters = {};
  if (raw.groupe && Object.hasOwn(AUDIT_GROUPS, raw.groupe)) {
    filters.group = raw.groupe as AuditGroup;
    clean.groupe = raw.groupe;
  }
  if (raw.auteur && UUID.test(raw.auteur)) {
    filters.actorId = raw.auteur;
    clean.auteur = raw.auteur;
  }
  if (raw.du && DAY.test(raw.du) && !Number.isNaN(Date.parse(`${raw.du}T00:00:00${OFFSET}`))) {
    filters.from = new Date(`${raw.du}T00:00:00${OFFSET}`);
    clean.du = raw.du;
  }
  if (raw.au && DAY.test(raw.au) && !Number.isNaN(Date.parse(`${raw.au}T00:00:00${OFFSET}`))) {
    // Jour « au » inclus : borne exclusive au lendemain minuit.
    filters.to = new Date(new Date(`${raw.au}T00:00:00${OFFSET}`).getTime() + 86_400_000);
    clean.au = raw.au;
  }
  if (raw.avant && /^\d{1,15}$/.test(raw.avant)) {
    filters.before = Number(raw.avant);
    clean.avant = raw.avant;
  }
  return { filters, clean };
}

export function toQuery(params: RawFilters): string {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][]);
  const s = q.toString();
  return s ? `?${s}` : "";
}

export function firstValue(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v;
}
