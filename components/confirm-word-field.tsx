"use client";

import { matchesConfirmWord } from "@/lib/confirm-word";

/**
 * Champ de confirmation tolérant : majuscules, minuscules et accents acceptés.
 * Le parent garde la valeur pour n'activer le bouton qu'une fois le mot reconnu.
 */
export function ConfirmWordField({
  id,
  word,
  value,
  onChange,
}: {
  id: string;
  word: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const ok = matchesConfirmWord(value, word);
  return (
    <div className="mt-5">
      <label htmlFor={id} className="block text-sm font-semibold">
        Pour confirmer, tapez le mot <span className="rounded bg-ground px-1.5 py-0.5 font-mono">{word}</span>
      </label>
      <input
        id={id}
        name="confirmation"
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={word.toLowerCase()}
        aria-describedby={`${id}-hint`}
        className={`field mt-1.5 font-mono ${ok ? "!border-success" : ""}`}
      />
      <p id={`${id}-hint`} aria-live="polite" className={`mt-1.5 text-xs ${ok ? "font-semibold text-success" : "text-muted"}`}>
        {ok ? "C'est bon, vous pouvez confirmer." : "Majuscules ou minuscules, peu importe."}
      </p>
    </div>
  );
}

export { matchesConfirmWord };
