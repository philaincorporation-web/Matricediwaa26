/**
 * Discussion du jury : lecture après son propre vote, réponses, notifications vers la nominée,
 * récusation, retrait d'un commentaire, clôture après validation.
 */
import { PGlite } from "@electric-sql/pglite";
import { and, asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it } from "vitest";
import { CommentError, deleteComment, getDiscussion, postComment } from "@/lib/comment-service";
import * as schema from "@/lib/db/schema";
import { saveEvaluation, setCampaignStatus, type Actor } from "@/lib/evaluation-service";
import { declareRecusal } from "@/lib/recusal-service";
import { importReferential } from "@/lib/referential";

const db = drizzle(new PGlite(), { schema });
const { campaigns, categories, juryAssignments, nominations, notifications, users } = schema;
const meta = { ip: null };
const FULL = { impact: 4, innovation: 3, professionalism: 5, leadership: 2, specific: 4 };

let sa: Actor;
let a: Actor;
let b: Actor;
let c: Actor;
let outsider: Actor;
let nom: string;
let other: string;

const makeUser = async (role: schema.UserRole, email: string): Promise<Actor> => {
  const [u] = await db.insert(users).values({ email, name: email.split("@")[0], role, status: "active" }).returning();
  return { id: u.id, role };
};
const vote = (who: Actor, nominationId: string) => saveEvaluation(db, who, { nominationId, scores: FULL, comment: null, mode: "submit" }, meta);
const notesOf = (who: Actor) => db.select().from(notifications).where(and(eq(notifications.userId, who.id))).orderBy(asc(notifications.createdAt));

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  const { campaign } = await importReferential(db);
  sa = await makeUser("super_admin", "sa@example.org");
  a = await makeUser("juror", "awa@example.org");
  b = await makeUser("juror", "binta@example.org");
  c = await makeUser("juror", "chantal@example.org");
  outsider = await makeUser("juror", "ailleurs@example.org");
  const [c6] = await db.select().from(categories).where(eq(categories.number, 6));
  const noms = (await db.select({ id: nominations.id }).from(nominations).where(eq(nominations.categoryId, c6.id)).orderBy(asc(nominations.position))).map((n) => n.id);
  [nom, other] = noms;
  await db.insert(juryAssignments).values([a, b, c].map((j) => ({ userId: j.id, categoryId: c6.id })));
  await setCampaignStatus(db, sa, campaign.id, "open", meta);
}, 60_000);

describe("discussion du jury", () => {
  it("un juré lit la discussion seulement après avoir soumis son évaluation, mais peut commenter avant", async () => {
    await vote(a, nom);
    await postComment(db, a, { nominationId: nom, body: "Dossier très solide sur l'impact." });

    const beforeVote = await getDiscussion(db, b, nom);
    expect(beforeVote).toMatchObject({ access: { canRead: false, canPost: true }, total: 1, threads: [] });
    await postComment(db, b, { nominationId: nom, body: "Je n'ai pas encore noté, mais la vidéo est remarquable." });

    await vote(b, nom);
    const after = await getDiscussion(db, b, nom);
    expect(after!.access.canRead).toBe(true);
    expect(after!.threads.map((t) => t.body)).toEqual(["Dossier très solide sur l'impact.", "Je n'ai pas encore noté, mais la vidéo est remarquable."]);
    // Hors de la catégorie : aucun accès.
    expect(await getDiscussion(db, outsider, nom)).toBeNull();
    await expect(postComment(db, outsider, { nominationId: nom, body: "Bonjour" })).rejects.toBeInstanceOf(CommentError);
    // La direction lit tout.
    expect((await getDiscussion(db, sa, nom))!.threads).toHaveLength(2);
  });

  it("prévient les autres jurés avec un lien vers la nominée, sans le texte du commentaire", async () => {
    const forC = (await notesOf(c)).filter((n) => n.type === "comment.posted");
    expect(forC).toHaveLength(2);
    expect(forC[0].href).toBe(`/categories/6/${nom}#discussion`);
    expect(forC[0].body).toMatch(/après votre vote/);
    expect(forC.every((n) => !n.body!.includes("impact"))).toBe(true);
    // L'auteur ne se prévient pas lui-même.
    expect((await notesOf(a)).filter((n) => n.title.startsWith("awa"))).toHaveLength(0);
  });

  it("une réponse se rattache au commentaire et prévient son auteur", async () => {
    const d = await getDiscussion(db, b, nom);
    const first = d!.threads[0];
    const { id } = await postComment(db, b, { nominationId: nom, body: "D'accord avec toi.", parentId: first.id });
    // Répondre à une réponse la range sous le même commentaire.
    await postComment(db, a, { nominationId: nom, body: "Merci !", parentId: id });
    const thread = (await getDiscussion(db, a, nom))!.threads[0];
    expect(thread.replies.map((r) => r.body)).toEqual(["D'accord avec toi.", "Merci !"]);
    expect((await notesOf(a)).some((n) => n.type === "comment.reply" && n.title === "binta a répondu à votre commentaire")).toBe(true);
    // Une réponse ne peut pas viser une autre nominée.
    await expect(postComment(db, a, { nominationId: other, body: "x", parentId: first.id })).rejects.toThrow(/n'existe plus/);
  });

  it("retrait : par son auteur ou la direction ; les réponses restent", async () => {
    const thread = (await getDiscussion(db, a, nom))!.threads[0];
    await expect(deleteComment(db, b, thread.id)).rejects.toThrow(/vos propres/);
    await deleteComment(db, a, thread.id);
    const after = (await getDiscussion(db, a, nom))!.threads[0];
    expect(after).toMatchObject({ id: thread.id, body: null });
    expect(after.replies).toHaveLength(2);
    const second = (await getDiscussion(db, sa, nom))!.threads[1];
    await deleteComment(db, sa, second.id);
    expect((await getDiscussion(db, a, nom))!.threads).toHaveLength(1);
  });

  it("un juré récusé n'y a pas accès, et la discussion se ferme après validation des résultats", async () => {
    await declareRecusal(db, c, { nominationId: other, reason: "Lien familial avec la nominée" }, meta);
    expect(await getDiscussion(db, c, other)).toMatchObject({ access: { canRead: false, canPost: false } });
    await expect(postComment(db, c, { nominationId: other, body: "x" })).rejects.toThrow(/récusé/);

    await db.update(campaigns).set({ status: "results_validated" });
    await expect(postComment(db, a, { nominationId: nom, body: "Encore un mot" })).rejects.toThrow(/close/);
    expect((await getDiscussion(db, a, nom))!.access.canRead).toBe(true);
    await db.update(campaigns).set({ status: "open" });
  });
});
