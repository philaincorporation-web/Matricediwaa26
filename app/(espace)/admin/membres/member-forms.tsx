"use client";

import { useActionState, useState } from "react";
import { FieldError, FormAlert } from "@/components/auth-shell";
import { createMember, memberAction } from "./actions";

type Role = "super_admin" | "admin" | "juror" | "jury_president" | "jury_honorary_president";
const VOTING: Role[] = ["juror", "jury_president", "jury_honorary_president"];
type Status = "invited" | "active" | "suspended" | "revoked";

export function CreateMemberForm({ canGrantSuperAdmin }: { canGrantSuperAdmin: boolean }) {
  const [state, action, pending] = useActionState(createMember, undefined);
  const [role, setRole] = useState<Role>("juror");

  return (
    <form action={action} className="mt-4 space-y-4">
      <FormAlert message={state?.error} />
      {state?.activationLink && (
        <ActivationLink name={state.createdName} link={state.activationLink} emailedTo={state.emailedTo} emailError={state.emailError} />
      )}

      <div>
        <label htmlFor="m-name" className="mb-1.5 block text-sm font-semibold">
          Nom complet
        </label>
        <input id="m-name" name="name" required className="field" autoComplete="off" />
        <FieldError messages={state?.fieldErrors?.name} />
      </div>
      <div>
        <label htmlFor="m-email" className="mb-1.5 block text-sm font-semibold">
          Adresse e-mail
        </label>
        <input
          id="m-email"
          name="email"
          type="email"
          required
          className="field"
          autoComplete="off"
        />
        <FieldError messages={state?.fieldErrors?.email} />
      </div>
      <div>
        <label htmlFor="m-role" className="mb-1.5 block text-sm font-semibold">
          Rôle
        </label>
        <select
          id="m-role"
          name="role"
          className="field"
          value={role}
          onChange={(e) => setRole(e.target.value as Role)}
        >
          <option value="juror">Membre du jury</option>
          <option value="jury_president">Présidente du jury</option>
          <option value="jury_honorary_president">Présidente honoraire du jury</option>
          <option value="admin">Administrateur</option>
          {canGrantSuperAdmin && <option value="super_admin">Super Admin</option>}
        </select>
        <FieldError messages={state?.fieldErrors?.role} />
      </div>
      {VOTING.includes(role) && (
        <label className="bg-ground flex items-start gap-3 rounded-xl p-3 text-sm">
          <input
            type="checkbox"
            name="assignAll"
            defaultChecked
            className="accent-ink mt-0.5 size-4"
          />
          <span>
            Affecter à toutes les catégories
            <span className="text-muted block text-xs">
              Décochez si les affectations seront faites par catégorie.
            </span>
          </span>
        </label>
      )}
      {(role === "jury_president" || role === "jury_honorary_president") && (
        <p className="bg-champagne rounded-xl px-3 py-2 text-xs">
          Vote comme les autres jurés et peut tout gérer comme un Super Admin (comptes, campagne,
          suivi, dépouillement, journal), sauf remettre les votes à zéro et gérer les comptes Super
          Admin.
        </p>
      )}
      {role === "super_admin" && (
        <p className="bg-champagne rounded-xl px-3 py-2 text-xs">
          Un Super Admin peut tout gérer, y compris nommer d&apos;autres Super Admins.
        </p>
      )}
      <button type="submit" disabled={pending} className="btn btn-primary w-full">
        {pending ? "Création…" : "Créer le compte"}
      </button>
    </form>
  );
}

function ActivationLink({
  name,
  link,
  reset = false,
  emailedTo,
  emailError,
}: {
  name?: string;
  link: string;
  reset?: boolean;
  emailedTo?: string;
  emailError?: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="bg-success/10 space-y-2 rounded-xl p-3 text-sm">
      <p className="text-success font-semibold">
        {reset ? "Lien de nouveau mot de passe créé." : name ? `Compte créé pour ${name}.` : "Nouveau lien généré."}
      </p>
      {emailedTo && <p className="text-success text-xs font-semibold">Lien envoyé par e-mail à {emailedTo}.</p>}
      {emailError && <p className="text-danger text-xs font-semibold">{emailError}</p>}
      <p className="text-ink text-xs">
        {reset
          ? "Envoyez ce lien à la personne par un moyen sûr (WhatsApp, SMS…). Il sert une seule fois, reste valable 24 heures et ne s'affichera plus. Son ancien mot de passe reste valable tant qu'elle n'a pas choisi le nouveau."
          : "Envoyez ce lien à la personne par un moyen sûr. Il est valable 72 heures et ne s'affichera plus."}
      </p>
      <div className="flex gap-2">
        <input
          readOnly
          value={link}
          className="field !bg-card !py-2 font-mono text-xs"
          onFocus={(e) => e.target.select()}
        />
        <button
          type="button"
          className="btn btn-gold shrink-0 !px-3 !py-2"
          onClick={async () => {
            await navigator.clipboard.writeText(link);
            setCopied(true);
          }}
        >
          {copied ? "Copié" : "Copier"}
        </button>
      </div>
    </div>
  );
}

export function MemberActions({
  userId,
  name,
  status,
  role,
  canGrantSuperAdmin,
  missingCategories,
  isSelf = false,
}: {
  userId: string;
  name: string;
  status: Status;
  role: Role;
  canGrantSuperAdmin: boolean;
  /** Catégories qui ne lui sont pas encore confiées (0 si le membre ne vote pas). */
  missingCategories: number;
  /** Son propre compte : pas de réinitialisation depuis cette liste. */
  isSelf?: boolean;
}) {
  const [state, action, pending] = useActionState(memberAction, undefined);

  const confirmThen = (message: string) => (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!window.confirm(message)) e.preventDefault();
  };

  return (
    <div className="flex w-full flex-col gap-2 sm:w-auto">
      <form action={action} className="flex flex-wrap items-center gap-1.5">
        <input type="hidden" name="userId" value={userId} />
        {status === "invited" && (
          <button
            name="intent"
            value="link"
            disabled={pending}
            className="btn btn-ghost !px-3 !py-1.5 text-xs"
          >
            Nouveau lien
          </button>
        )}
        {status === "active" && !isSelf && (
          <button
            name="intent"
            value="reset_password"
            disabled={pending}
            onClick={confirmThen(
              `Créer un lien pour que ${name} choisisse un nouveau mot de passe ? Vous devrez lui transmettre ce lien.`,
            )}
            className="btn btn-ghost !px-3 !py-1.5 text-xs"
          >
            Réinitialiser le mot de passe
          </button>
        )}
        {status === "active" && (
          <button
            name="intent"
            value="suspend"
            disabled={pending}
            onClick={confirmThen(`Suspendre le compte de ${name} ? Ses sessions seront fermées.`)}
            className="btn btn-ghost !px-3 !py-1.5 text-xs"
          >
            Suspendre
          </button>
        )}
        {(status === "suspended" || status === "revoked") && (
          <button
            name="intent"
            value="reactivate"
            disabled={pending}
            onClick={
              status === "revoked"
                ? confirmThen(
                    `Réactiver le compte de ${name} ? La personne pourra de nouveau se connecter.`
                  )
                : undefined
            }
            className="btn btn-ghost !px-3 !py-1.5 text-xs"
          >
            Réactiver
          </button>
        )}
        {(status === "suspended" || status === "revoked") && missingCategories > 0 && (
          <button
            name="intent"
            value="reactivate_all"
            disabled={pending}
            onClick={confirmThen(
              `Réactiver le compte de ${name} et lui confier toutes les catégories (${missingCategories} de plus) ? La personne sera prévenue.`,
            )}
            className="btn btn-primary !px-3 !py-1.5 text-xs"
          >
            Réactiver + toutes les catégories
          </button>
        )}
        {(status === "active" || status === "invited") && missingCategories > 0 && (
          <button
            name="intent"
            value="assign_all"
            disabled={pending}
            onClick={confirmThen(`Confier toutes les catégories à ${name} (${missingCategories} de plus) ? La personne sera prévenue.`)}
            className="btn btn-ghost !px-3 !py-1.5 text-xs"
          >
            Toutes les catégories
          </button>
        )}
        {status !== "revoked" && (
          <>
            <select
              name="role"
              defaultValue={role}
              aria-label={`Rôle de ${name}`}
              className="bg-ground rounded-full px-3 py-1.5 text-xs font-semibold"
            >
              <option value="juror">Jury</option>
              <option value="jury_president">Présidente</option>
              <option value="jury_honorary_president">Présidente honoraire</option>
              <option value="admin">Admin</option>
              {canGrantSuperAdmin && <option value="super_admin">Super Admin</option>}
            </select>
            <button
              name="intent"
              value="role"
              disabled={pending}
              onClick={confirmThen(
                `Modifier le rôle de ${name} ? La personne devra se reconnecter.`
              )}
              className="btn btn-ghost !px-3 !py-1.5 text-xs"
            >
              Appliquer
            </button>
            <button
              name="intent"
              value="revoke"
              disabled={pending}
              onClick={confirmThen(
                `Révoquer le compte de ${name} ? La personne ne pourra plus se connecter. Vous pourrez le réactiver plus tard.`
              )}
              className="btn text-danger hover:bg-danger/10 !px-3 !py-1.5 text-xs"
            >
              Révoquer
            </button>
          </>
        )}
      </form>
      <form action={action}>
        <input type="hidden" name="userId" value={userId} />
        <button
          name="intent"
          value="delete"
          disabled={pending}
          onClick={confirmThen(
            `Supprimer le compte de ${name} ?

Ses brouillons, affectations et notifications seront effacés. Si la personne a déjà agi dans l'application (journal, messages), ses données personnelles sont effacées et le compte est fermé définitivement.

Impossible si elle a déjà soumis des évaluations : révoquez plutôt le compte.`,
          )}
          className="text-xs font-semibold text-danger hover:underline"
        >
          Supprimer le compte
        </button>
      </form>
      {state?.error && <p className="text-danger text-xs font-medium">{state.error}</p>}
      {state?.activationLink && <ActivationLink link={state.activationLink} emailedTo={state.emailedTo} emailError={state.emailError} />}
      {state?.resetLink && <ActivationLink link={state.resetLink} reset emailedTo={state.emailedTo} emailError={state.emailError} />}
    </div>
  );
}
