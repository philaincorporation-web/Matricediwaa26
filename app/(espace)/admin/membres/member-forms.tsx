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
      {state?.activationLink && <ActivationLink name={state.createdName} link={state.activationLink} />}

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
        <input id="m-email" name="email" type="email" required className="field" autoComplete="off" />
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
        <label className="flex items-start gap-3 rounded-xl bg-ground p-3 text-sm">
          <input type="checkbox" name="assignAll" defaultChecked className="mt-0.5 size-4 accent-ink" />
          <span>
            Affecter à toutes les catégories
            <span className="block text-xs text-muted">Décochez si les affectations seront faites par catégorie.</span>
          </span>
        </label>
      )}
      {(role === "jury_president" || role === "jury_honorary_president") && (
        <p className="rounded-xl bg-champagne px-3 py-2 text-xs">
          Membre du jury qui vote, avec les droits d&apos;organisation du Super Admin (comptes, campagne, suivi, dépouillement,
          journal), sauf la réinitialisation des votes et la gestion des comptes Super Admin.
        </p>
      )}
      {role === "super_admin" && (
        <p className="rounded-xl bg-champagne px-3 py-2 text-xs">
          Un Super Admin dispose de tous les droits de gestion, y compris la nomination d&apos;autres Super Admins.
        </p>
      )}
      <button type="submit" disabled={pending} className="btn btn-primary w-full">
        {pending ? "Création…" : "Créer le compte"}
      </button>
    </form>
  );
}

function ActivationLink({ name, link }: { name?: string; link: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-2 rounded-xl bg-success/10 p-3 text-sm">
      <p className="font-semibold text-success">
        {name ? `Compte créé pour ${name}.` : "Nouveau lien généré."}
      </p>
      <p className="text-xs text-ink">
        Transmettez ce lien personnel par un canal sûr. Il est valable 72 h et ne sera plus affiché.
      </p>
      <div className="flex gap-2">
        <input readOnly value={link} className="field !bg-card !py-2 font-mono text-xs" onFocus={(e) => e.target.select()} />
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
}: {
  userId: string;
  name: string;
  status: Status;
  role: Role;
  canGrantSuperAdmin: boolean;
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
          <button name="intent" value="link" disabled={pending} className="btn btn-ghost !px-3 !py-1.5 text-xs">
            Nouveau lien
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
        {status === "suspended" && (
          <button name="intent" value="reactivate" disabled={pending} className="btn btn-ghost !px-3 !py-1.5 text-xs">
            Réactiver
          </button>
        )}
        <select
          name="role"
          defaultValue={role}
          aria-label={`Rôle de ${name}`}
          className="rounded-full bg-ground px-3 py-1.5 text-xs font-semibold"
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
          onClick={confirmThen(`Modifier le rôle de ${name} ? La personne devra se reconnecter.`)}
          className="btn btn-ghost !px-3 !py-1.5 text-xs"
        >
          Appliquer
        </button>
        <button
          name="intent"
          value="revoke"
          disabled={pending}
          onClick={confirmThen(`Révoquer définitivement le compte de ${name} ? Cette action est irréversible.`)}
          className="btn !px-3 !py-1.5 text-xs text-danger hover:bg-danger/10"
        >
          Révoquer
        </button>
      </form>
      {state?.error && <p className="text-xs font-medium text-danger">{state.error}</p>}
      {state?.activationLink && <ActivationLink link={state.activationLink} />}
    </div>
  );
}
