/**
 * Nominations « actives » : toutes sauf celles retirées par un Super Admin.
 * Une nomination retirée est invisible pour le jury et sort des décomptes et des résultats.
 */
import { isNull } from "drizzle-orm";
import { nominations } from "./db/schema";

export const activeNomination = () => isNull(nominations.withdrawnAt);
