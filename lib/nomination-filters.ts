/**
 * Nominations « actives » : toutes sauf celles retirées par un Super Admin.
 * Une nomination retirée est invisible pour le jury et sort des décomptes et des résultats.
 */
import { isNull, sql } from "drizzle-orm";
import { categories, nominations } from "./db/schema";

export const activeNomination = () => isNull(nominations.withdrawnAt);

/** La catégorie appartient à la campagne en cours (la plus récente) : une nomination d'une ancienne campagne n'est plus servie. */
export const inCurrentCampaign = () => sql`${categories.campaignId} = (select c.id from campaigns c order by c.year desc limit 1)`;
