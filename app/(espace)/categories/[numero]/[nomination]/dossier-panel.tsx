import { LinkifiedText } from "@/components/linkified-text";
import type { getDossier } from "@/lib/dossier-service";
import { FICHE_TARGET } from "@/lib/dossier-service";

type Dossier = NonNullable<Awaited<ReturnType<typeof getDossier>>>;

const LABELS: Record<string, string> = {
  "PROFESSION / SPÉCIALITÉ": "Profession / spécialité",
  "COMPÉTENCES PRINCIPALES": "Compétences principales",
  "EXPÉRIENCES ET RÉALISATIONS": "Expériences et réalisations",
  PORTFOLIO: "Portfolio",
  "SITE WEB PROFESSIONNEL": "Site web professionnel",
  "PROJETS ET CRÉATIONS (LIENS)": "Projets et présence en ligne",
  "CERTIFICATIONS ET DISTINCTIONS": "Certifications et distinctions",
  "AUTRE NOMINATION DIWAA 2026": "Autre nomination DIWAA 2026",
};

const KIND: Record<string, { label: string; tone: string }> = {
  cv: { label: "CV", tone: "bg-ink text-white" },
  portfolio: { label: "Portfolio", tone: "bg-gold text-ink" },
  other: { label: "Pièce", tone: "bg-sand text-ink" },
};

const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "Africa/Libreville" });

export function DossierPanel({ nominationId, dossier }: { nominationId: string; dossier: Dossier | null }) {
  const open = (target: string) => `/api/dossiers/${nominationId}/ouvrir?cible=${encodeURIComponent(target)}`;

  if (!dossier) {
    return (
      <section className="card p-6">
        <p className="eyebrow">Dossier de candidature</p>
        <p className="mt-2 text-sm text-muted">
          Le dossier de cette nomination (fiche technique et pièces justificatives) n&apos;a pas encore été transmis par
          l&apos;organisation. Vous pouvez noter à partir des informations du profil.
        </p>
      </section>
    );
  }

  const complete = dossier.ficheStatus ? /compl[eè]te/i.test(dossier.ficheStatus) : false;

  return (
    <section className="card p-6" aria-labelledby="dossier-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="eyebrow">Étape 1 · À consulter avant de noter</p>
          <h2 id="dossier-title" className="mt-1 text-xl font-bold">
            Dossier de candidature
          </h2>
        </div>
        {dossier.ficheStatus && (
          <span className={`pill ${complete ? "bg-success/10 text-success" : "bg-champagne text-gold-ink"}`}>
            Fiche : {dossier.ficheStatus.toLocaleLowerCase("fr")}
          </span>
        )}
      </div>

      {(dossier.domain || dossier.country) && (
        <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-2 text-sm">
          {dossier.domain && (
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-muted">Domaine</dt>
              <dd className="font-medium">{dossier.domain}</dd>
            </div>
          )}
          {dossier.country && (
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wider text-muted">Pays</dt>
              <dd className="font-medium">{dossier.country.charAt(0).toUpperCase() + dossier.country.slice(1)}</dd>
            </div>
          )}
        </dl>
      )}

      {dossier.presentation && (
        <blockquote className="mt-5 rounded-2xl bg-ground px-5 py-4 text-sm leading-relaxed">
          <LinkifiedText text={dossier.presentation} />
        </blockquote>
      )}

      {dossier.fields.length > 0 && (
        <dl className="mt-5 grid gap-4 sm:grid-cols-2">
          {dossier.fields.map((f) => (
            <div key={f.label} className={f.value.length > 120 ? "sm:col-span-2" : ""}>
              <dt className="text-xs font-semibold uppercase tracking-wider text-muted">{LABELS[f.label] ?? f.label}</dt>
              <dd className="mt-1 text-sm">
                <LinkifiedText text={f.value} />
              </dd>
            </div>
          ))}
        </dl>
      )}

      <div className="mt-6 border-t border-line pt-5">
        <p className="text-sm font-semibold">Pièces justificatives</p>
        {dossier.documents.length === 0 ? (
          <p className="mt-1 text-sm text-muted">Aucune pièce justificative n&apos;a été déposée pour cette candidature.</p>
        ) : (
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {dossier.documents.map((d) => {
              const k = KIND[d.kind] ?? KIND.other;
              return (
                <li key={d.id}>
                  <a
                    href={open(d.id)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-3 rounded-2xl bg-ground px-4 py-3 text-sm transition-colors hover:bg-sand"
                  >
                    <span className={`rounded-lg px-2 py-1 text-[0.6875rem] font-bold ${k.tone}`}>{k.label}</span>
                    <span className="min-w-0 flex-1 truncate font-medium" title={d.name}>
                      {d.name}
                    </span>
                    {d.opened ? (
                      <span className="text-xs font-semibold text-success">✓ Consulté</span>
                    ) : (
                      <span aria-hidden className="text-muted">
                        ↗
                      </span>
                    )}
                    <span className="sr-only">(s&apos;ouvre dans un nouvel onglet)</span>
                  </a>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        {dossier.hasFiche && (
          <a href={open(FICHE_TARGET)} target="_blank" rel="noopener noreferrer" className="btn btn-ghost !py-2 text-xs">
            Fiche technique complète ↗{dossier.ficheOpened && <span className="text-success">✓</span>}
          </a>
        )}
        {dossier.syncedAt && <p className="text-xs text-muted">Dossier mis à jour le {dateFormat.format(dossier.syncedAt)}.</p>}
      </div>

      {dossier.sources.length > 0 && (
        <details className="mt-4 text-xs text-muted">
          <summary className="cursor-pointer font-semibold">Sources et vérification</summary>
          <ul className="mt-2 space-y-1">
            {dossier.sources.map((s) => (
              <li key={s}>· {s}</li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
