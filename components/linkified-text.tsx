/**
 * Affiche un texte en rendant cliquables les adresses web qu'il contient
 * (« linkedin.com/in/… », « https://… »). Le texte reste échappé par React : aucun HTML n'est interprété.
 */
const URLISH = /\b((?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s«»"<>]*)?)/gi;

export function LinkifiedText({ text }: { text: string }) {
  const parts: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(URLISH)) {
    const raw = m[1].replace(/[.,;:)]+$/, "");
    const start = m.index!;
    // Ignore les adresses e-mail et les mots sans domaine plausible.
    if (text[start - 1] === "@" || !/\.[a-z]{2,}/i.test(raw)) continue;
    parts.push(text.slice(last, start));
    const href = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    parts.push(
      <a key={start} href={href} target="_blank" rel="noopener noreferrer nofollow" className="break-all font-medium text-gold-ink underline">
        {raw}
      </a>,
    );
    last = start + raw.length;
  }
  parts.push(text.slice(last));
  return <span className="whitespace-pre-line">{parts}</span>;
}
