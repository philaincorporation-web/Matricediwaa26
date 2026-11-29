"use client";

import { useId } from "react";
import { SCALE } from "@/lib/scoring/matrix";

/**
 * Sélecteur de note 1 à 5 en points : un groupe de boutons radio natifs,
 * donc accessible au clavier et aux lecteurs d'écran, avec de grandes cibles tactiles.
 */
export function DotScale({
  name,
  value,
  onChange,
  label,
  disabled,
}: {
  name: string;
  value: number | undefined;
  onChange: (value: number) => void;
  label: string;
  disabled?: boolean;
}) {
  const id = useId();
  const current = SCALE.find((s) => s.value === value);
  return (
    <fieldset disabled={disabled} className="min-w-0">
      <legend className="sr-only">{label}</legend>
      <div className="flex items-center gap-1">
        {SCALE.map((step) => {
          const checked = value !== undefined && step.value <= value;
          return (
            <label
              key={step.value}
              htmlFor={`${id}-${step.value}`}
              title={`${step.value} — ${step.label}`}
              className={`group grid size-11 place-items-center rounded-full has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-gold-ink ${
                disabled ? "cursor-not-allowed" : "cursor-pointer"
              }`}
            >
              <input
                id={`${id}-${step.value}`}
                type="radio"
                name={name}
                value={step.value}
                checked={value === step.value}
                onChange={() => onChange(step.value)}
                className="sr-only"
              />
              <span
                aria-hidden
                className={`grid size-7 place-items-center rounded-full text-xs font-bold transition-all ${
                  checked
                    ? "bg-gold text-ink scale-110"
                    : disabled
                      ? "border border-dashed border-faint bg-transparent text-faint"
                      : "bg-sand text-muted group-hover:bg-gold-soft group-hover:text-ink"
                }`}
              >
                {step.value}
              </span>
              <span className="sr-only">
                {step.value} — {step.label}
              </span>
            </label>
          );
        })}
      </div>
      <p className="mt-1 min-h-5 text-xs font-medium text-muted" aria-live="polite">
        {current ? `${current.value}/5 · ${current.label}` : disabled ? "Saisie fermée" : "Non noté"}
      </p>
    </fieldset>
  );
}
