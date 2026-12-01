/**
 * Après validation des résultats, l'identité des nominées affichée dans le classement (nom, code)
 * ne change plus : le classement figé doit montrer exactement ce qui a été validé.
 */
import { desc } from "drizzle-orm";
import { campaigns } from "./db/schema";
import type { AnyDb, AnyTx } from "./db/types";

export const FROZEN_STATUSES: readonly string[] = ["results_validated", "results_published"];

export const FROZEN_IDENTITY_MESSAGE = "Les résultats sont validés : le nom et le code des nominées ne peuvent plus changer.";

/** La dernière campagne a-t-elle des résultats validés ou publiés ? */
export async function resultsFrozen(db: AnyDb | AnyTx) {
  const [c] = await db.select({ status: campaigns.status }).from(campaigns).orderBy(desc(campaigns.year)).limit(1);
  return Boolean(c && FROZEN_STATUSES.includes(c.status));
}
