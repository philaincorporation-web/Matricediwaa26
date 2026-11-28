import { Logo } from "@/components/logo";

/** Mise en page des écrans publics (connexion, activation) : panneau pétrole + formulaire. */
export function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <main className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <section className="relative hidden overflow-hidden bg-night p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div
          aria-hidden
          className="absolute inset-0 opacity-40"
          style={{
            backgroundImage:
              "radial-gradient(40rem 24rem at 20% 110%, rgb(214 175 98 / .35), transparent 70%), radial-gradient(rgb(214 175 98 / .22) 1px, transparent 1.3px)",
            backgroundSize: "auto, 20px 20px",
          }}
        />
        <div className="relative">
          <Logo width={220} preload />
        </div>
        <div className="relative max-w-md">
          <p className="eyebrow !text-gold">DIWAA 2026 · 4ᵉ édition</p>
          <p className="mt-4 text-3xl font-bold leading-tight">
            Le numérique a ses pionnières.
            <br />
            L&apos;Afrique aussi.
          </p>
          <p className="mt-4 text-sm text-white/70">Espace réservé aux membres du jury et à l&apos;organisation.</p>
        </div>
      </section>

      <section className="flex items-center justify-center p-6 sm:p-12">
        <div className="card w-full max-w-md p-8 sm:p-10">
          <div className="mb-8 lg:hidden">
            <div className="inline-block rounded-2xl bg-night p-3">
              <Logo width={120} />
            </div>
          </div>
          <p className="eyebrow">Espace jury</p>
          <h1 className="mt-2 text-2xl font-bold">{title}</h1>
          <p className="mt-2 text-sm text-muted">{subtitle}</p>
          <div className="mt-8">{children}</div>
        </div>
      </section>
    </main>
  );
}

export function FieldError({ messages }: { messages?: string[] }) {
  if (!messages?.length) return null;
  return <p className="mt-1.5 text-xs font-medium text-danger">{messages[0]}</p>;
}

export function FormAlert({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-xl bg-danger/10 px-4 py-3 text-sm font-medium text-danger">
      {message}
    </p>
  );
}
