import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  bigserial,
  customType,
  boolean,
  check,
  index,
  inet,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/** Données binaires (photos de profil). */
const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({
  dataType() {
    return "bytea";
  },
});

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

/* ───────────── Énumérations ───────────── */

export const userRole = pgEnum("user_role", [
  "super_admin",
  "admin",
  "juror",
  // Membres du jury aux droits étendus (voir lib/auth/permissions.ts).
  "jury_president",
  "jury_honorary_president",
]);

export const accountStatus = pgEnum("account_status", [
  "invited", // Invitation envoyée / en attente d'activation
  "active",
  "suspended",
  "revoked",
]);

export const campaignStatus = pgEnum("campaign_status", [
  "preparation",
  "open",
  "closed",
  "counting_authorized",
  "results_validated",
  "results_published",
]);

export const evaluationStatus = pgEnum("evaluation_status", [
  "draft",
  "submitted",
  "reopened",
  "resubmitted",
]);

export const tokenPurpose = pgEnum("token_purpose", ["activation", "password_reset"]);

export const nomineeKind = pgEnum("nominee_kind", ["person", "organization", "virtual"]);

/* ───────────── Comptes et sessions ───────────── */

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    name: text("name").notNull(),
    role: userRole("role").notNull(),
    status: accountStatus("status").notNull().default("invited"),
    passwordHash: text("password_hash"),
    avatarUrl: text("avatar_url"),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    /** Page Résultats : voir les tendances provisoires (réglé par un Super Admin, membre par membre). */
    trendsEnabled: boolean("trends_enabled").notNull().default(true),
    /** Page Résultats : télécharger les tendances en Excel. */
    trendsExportEnabled: boolean("trends_export_enabled").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("users_email_unique").on(sql`lower(${t.email})`)],
);

export const sessions = pgTable(
  "sessions",
  {
    /** SHA-256 du jeton : le jeton brut n'existe que dans le cookie. */
    tokenHash: text("token_hash").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ip: inet("ip"),
    userAgent: text("user_agent"),
    createdAt: createdAt(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const accountTokens = pgTable(
  "account_tokens",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    purpose: tokenPurpose("purpose").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index("account_tokens_user_idx").on(t.userId)],
);

export const loginAttempts = pgTable(
  "login_attempts",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    email: text("email").notNull(),
    ip: inet("ip"),
    success: boolean("success").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("login_attempts_email_idx").on(t.email, t.createdAt),
    index("login_attempts_ip_idx").on(t.ip, t.createdAt),
  ],
);

/* ───────────── Campagne et matrice ───────────── */

export const campaigns = pgTable("campaigns", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  year: integer("year").notNull().unique(),
  status: campaignStatus("status").notNull().default("preparation"),
  opensAt: timestamp("opens_at", { withTimezone: true }),
  closesAt: timestamp("closes_at", { withTimezone: true }),
  /** Version de la matrice figée avec la campagne. */
  matrixVersion: text("matrix_version").notNull(),
  /** Nombre minimal d'évaluations soumises pour classer une nomination ; null = toutes les évaluations attendues. */
  quorum: smallint("quorum"),
  /** Empreinte SHA-256 des résultats figés à la validation (dépouillement vérifiable). */
  resultsFingerprint: text("results_fingerprint"),
  resultsValidatedAt: timestamp("results_validated_at", { withTimezone: true }),
  resultsValidatedBy: uuid("results_validated_by"),
  resultsPublishedAt: timestamp("results_published_at", { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Résultats figés à la validation : la publication montre exactement ce qui a été validé. */
export const campaignResults = pgTable(
  "campaign_results",
  {
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "restrict" }),
    nominationId: uuid("nomination_id")
      .notNull()
      .references(() => nominations.id, { onDelete: "restrict" }),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "restrict" }),
    /** Rang « compétition » (1, 1, 3…) ; null si le quorum n'est pas atteint. */
    rank: smallint("rank"),
    average: numeric("average", { precision: 9, scale: 4, mode: "number" }),
    submittedCount: smallint("submitted_count").notNull(),
    expectedCount: smallint("expected_count").notNull(),
    quorumMet: boolean("quorum_met").notNull(),
    tied: boolean("tied").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.campaignId, t.nominationId] }),
    index("campaign_results_category_idx").on(t.categoryId),
    check("campaign_results_average_range", sql`${t.average} is null or ${t.average} between 20 and 100`),
  ],
);

/** Copie des critères officiels au moment de la campagne : l'historique n'est jamais réécrit. */
export const campaignCriteria = pgTable(
  "campaign_criteria",
  {
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    label: text("label").notNull(),
    description: text("description").notNull(),
    weight: numeric("weight", { precision: 6, scale: 3, mode: "number" }).notNull(),
    position: smallint("position").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.campaignId, t.code] }),
    check("campaign_criteria_weight_positive", sql`${t.weight} > 0`),
  ],
);

export const categories = pgTable(
  "categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "restrict" }),
    number: smallint("number").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    /** Grande famille (ex. « Catégories techniques »), reprise de l'organisation des dossiers de l'organisation. */
    family: text("family"),
    familyOrder: smallint("family_order"),
    /** Critère spécifique (30 %) : null tant que l'organisation ne l'a pas fourni. */
    specificCriterionLabel: text("specific_criterion_label"),
    specificCriterionDescription: text("specific_criterion_description"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("categories_campaign_number_unique").on(t.campaignId, t.number)],
);

/* ───────────── Nominées ───────────── */

/** Une personne, une organisation ou un avatar ; peut concourir dans plusieurs catégories. */
export const nominees = pgTable(
  "nominees",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    displayName: text("display_name").notNull(),
    /** Clé de dédoublonnage (casse, accents et espaces ignorés). */
    normalizedName: text("normalized_name").notNull(),
    kind: nomineeKind("kind"),
    headline: text("headline"),
    bio: text("bio"),
    organization: text("organization"),
    photoUrl: text("photo_url"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("nominees_normalized_name_unique").on(t.normalizedName)],
);

export const nomineeLinks = pgTable(
  "nominee_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    nomineeId: uuid("nominee_id")
      .notNull()
      .references(() => nominees.id, { onDelete: "cascade" }),
    type: text("type").notNull(), // website, facebook, instagram, linkedin, x, tiktok, youtube, other
    url: text("url").notNull(),
  },
  (t) => [
    index("nominee_links_nominee_idx").on(t.nomineeId),
    check("nominee_links_https", sql`${t.url} ~ '^https?://'`),
  ],
);

/** Une nominée dans une catégorie : c'est l'objet évalué par le jury. */
export const nominations = pgTable(
  "nominations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "restrict" }),
    nomineeId: uuid("nominee_id")
      .notNull()
      .references(() => nominees.id, { onDelete: "restrict" }),
    /** Code public éventuel (ex. OAADA01-3 sur le site officiel). */
    externalCode: text("external_code"),
    position: smallint("position").notNull(),
    /**
     * Nomination retirée par un Super Admin : invisible pour le jury, hors décomptes et hors résultats.
     * Rien n'est effacé (évaluations conservées) et la nomination peut être rétablie.
     */
    withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
    withdrawnReason: text("withdrawn_reason"),
    withdrawnBy: uuid("withdrawn_by").references(() => users.id, { onDelete: "restrict" }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("nominations_category_nominee_unique").on(t.categoryId, t.nomineeId),
    index("nominations_nominee_idx").on(t.nomineeId),
  ],
);

/* ───────────── Dossiers de candidature ───────────── */

/** Fiche technique d'une nomination, importée depuis le Drive de l'organisation (lecture seule). */
export const nominationDossiers = pgTable("nomination_dossiers", {
  nominationId: uuid("nomination_id")
    .primaryKey()
    .references(() => nominations.id, { onDelete: "cascade" }),
  /** Dossier du Drive ; null pour une fiche saisie dans l'application. */
  driveFolderId: text("drive_folder_id"),
  ficheDocId: text("fiche_doc_id"),
  country: text("country"),
  structure: text("structure"),
  domain: text("domain"),
  /** État indiqué par la fiche : « À compléter », « En cours », « À valider », « Complète ». */
  ficheStatus: text("fiche_status"),
  presentation: text("presentation"),
  /** Rubriques renseignées uniquement : [{ section, label, value }]. */
  fields: jsonb("fields").notNull().default([]),
  sources: jsonb("sources").notNull().default([]),
  syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
  /** Fiche complétée dans l'application : l'import du Drive ne réécrit plus son contenu. */
  editedAt: timestamp("edited_at", { withTimezone: true }),
  editedBy: uuid("edited_by").references(() => users.id, { onDelete: "restrict" }),
});

/**
 * Affiche officielle d'une nomination (visuel « Votez pour moi » publié par l'organisation).
 * Une affiche par nomination : elle mentionne la catégorie et le code de nomination.
 * Copie réduite conservée ici pour ne dépendre ni de la disponibilité ni des mises à jour du site public.
 */
export const nominationPosters = pgTable(
  "nomination_posters",
  {
    nominationId: uuid("nomination_id")
      .primaryKey()
      .references(() => nominations.id, { onDelete: "cascade" }),
    /** Vignette carrée recadrée sur la photo de l'affiche (pastille de profil). */
    thumb: bytea("thumb").notNull(),
    /** Affiche entière, réduite. */
    poster: bytea("poster").notNull(),
    /** Empreinte SHA-256 du fichier source : versionne les URL et évite les retéléchargements inutiles. */
    sourceHash: text("source_hash").notNull(),
    sourceUrl: text("source_url").notNull(),
    /** Identifiant de la nomination sur le site officiel (« keyword »). */
    sourceCode: text("source_code").notNull(),
    syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("nomination_posters_thumb_size", sql`octet_length(${t.thumb}) <= 100000`),
    check("nomination_posters_poster_size", sql`octet_length(${t.poster}) <= 1500000`),
  ],
);

export const documentKind = pgEnum("document_kind", ["cv", "photo", "portfolio", "other"]);

/** Pièces justificatives d'une nomination (fichiers du Drive). */
export const nominationDocuments = pgTable(
  "nomination_documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    nominationId: uuid("nomination_id")
      .notNull()
      .references(() => nominations.id, { onDelete: "cascade" }),
    kind: documentKind("kind").notNull(),
    name: text("name").notNull(),
    /** Origine : « drive » (import du Drive), « link » (lien ajouté à la main), « upload » (fichier envoyé). */
    source: text("source").notNull().default("drive"),
    /** Fichier du Drive (source « drive »). */
    driveFileId: text("drive_file_id"),
    /** Adresse (source « link »), toujours en HTTPS. */
    url: text("url"),
    position: smallint("position").notNull(),
    addedBy: uuid("added_by").references(() => users.id, { onDelete: "restrict" }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("nomination_documents_unique").on(t.nominationId, t.driveFileId),
    check(
      "nomination_documents_source",
      sql`(${t.source} = 'drive' and ${t.driveFileId} is not null) or (${t.source} = 'link' and ${t.url} like 'https://%') or ${t.source} = 'upload'`,
    ),
  ],
);

/** Contenu d'une pièce envoyée à la main (servi aux seuls utilisateurs autorisés). */
export const nominationDocumentFiles = pgTable(
  "nomination_document_files",
  {
    documentId: uuid("document_id")
      .primaryKey()
      .references(() => nominationDocuments.id, { onDelete: "cascade" }),
    mime: text("mime").notNull(),
    data: bytea("data").notNull(),
  },
  (t) => [
    check("nomination_document_files_mime", sql`${t.mime} in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')`),
    check("nomination_document_files_size", sql`octet_length(${t.data}) <= 4000000`),
  ],
);

/** Consultation du dossier par un membre : fiche vue, pièces ouvertes (pour le suivi, jamais bloquant). */
export const dossierViews = pgTable(
  "dossier_views",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    nominationId: uuid("nomination_id")
      .notNull()
      .references(() => nominations.id, { onDelete: "cascade" }),
    /** "fiche" pour la fiche complète, sinon l'identifiant du document ouvert. */
    target: text("target").notNull(),
    firstViewedAt: timestamp("first_viewed_at", { withTimezone: true }).notNull().defaultNow(),
    lastViewedAt: timestamp("last_viewed_at", { withTimezone: true }).notNull().defaultNow(),
    count: integer("count").notNull().default(1),
  },
  (t) => [primaryKey({ columns: [t.userId, t.nominationId, t.target] }), index("dossier_views_nomination_idx").on(t.nominationId)],
);

/* ───────────── Jury ───────────── */

export const juryAssignments = pgTable(
  "jury_assignments",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
    assignedBy: uuid("assigned_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.categoryId] })],
);

/** Conflit d'intérêts déclaré : le juré ne note pas cette nomination. */
export const juryRecusals = pgTable(
  "jury_recusals",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    nominationId: uuid("nomination_id")
      .notNull()
      .references(() => nominations.id, { onDelete: "cascade" }),
    reason: text("reason").notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.nominationId] })],
);

/* ───────────── Évaluations ───────────── */

export const evaluations = pgTable(
  "evaluations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "restrict" }),
    nominationId: uuid("nomination_id")
      .notNull()
      .references(() => nominations.id, { onDelete: "restrict" }),
    jurorId: uuid("juror_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    status: evaluationStatus("status").notNull().default("draft"),
    /** Total officiel calculé par le serveur à la soumission ; null en brouillon. */
    totalScore: numeric("total_score", { precision: 9, scale: 4, mode: "number" }),
    comment: text("comment"),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("evaluations_juror_nomination_unique").on(t.campaignId, t.jurorId, t.nominationId),
    index("evaluations_nomination_idx").on(t.nominationId),
    check(
      "evaluations_submitted_consistency",
      sql`(${t.status} in ('submitted','resubmitted')) = (${t.submittedAt} is not null and ${t.totalScore} is not null)`,
    ),
    check("evaluations_total_range", sql`${t.totalScore} is null or ${t.totalScore} between 20 and 100`),
  ],
);

/** Une ligne par critère renseigné (absence de ligne = critère non noté en brouillon). */
export const evaluationScores = pgTable(
  "evaluation_scores",
  {
    evaluationId: uuid("evaluation_id")
      .notNull()
      .references(() => evaluations.id, { onDelete: "cascade" }),
    criterionCode: text("criterion_code").notNull(),
    score: smallint("score").notNull(),
    weightedScore: numeric("weighted_score", { precision: 9, scale: 4, mode: "number" }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.evaluationId, t.criterionCode] }),
    check("evaluation_scores_range", sql`${t.score} between 1 and 5`),
  ],
);

/** Copie de l'évaluation avant chaque réouverture : l'ancienne valeur est conservée. */
export const evaluationRevisions = pgTable(
  "evaluation_revisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    evaluationId: uuid("evaluation_id")
      .notNull()
      .references(() => evaluations.id, { onDelete: "cascade" }),
    snapshot: jsonb("snapshot").notNull(),
    reason: text("reason").notNull(),
    reopenedBy: uuid("reopened_by")
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index("evaluation_revisions_eval_idx").on(t.evaluationId)],
);

/* ───────────── Collaboration ───────────── */

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    title: text("title").notNull(),
    body: text("body"),
    href: text("href"),
    readAt: timestamp("read_at", { withTimezone: true }),
    /** Prise en charge par l'envoi push (envoyée, ou sans appareil abonné). Null : en attente. */
    pushedAt: timestamp("pushed_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index("notifications_user_idx").on(t.userId, t.createdAt),
    index("notifications_push_pending_idx").on(t.createdAt).where(sql`${t.pushedAt} is null`),
  ],
);

/** Appareils abonnés aux notifications push (un par navigateur / appli installée). */
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    /** Libellé lisible de l'appareil (« iPhone · Safari »), pour la page Profil. */
    device: text("device"),
    createdAt: createdAt(),
    lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("push_subscriptions_endpoint_idx").on(t.endpoint),
    index("push_subscriptions_user_idx").on(t.userId),
    check("push_subscriptions_endpoint_https", sql`${t.endpoint} like 'https://%'`),
  ],
);

export const presence = pgTable("presence", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
});

export const chatRooms = pgTable(
  "chat_rooms",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    categoryId: uuid("category_id").references(() => categories.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  // Un seul salon commun (sans catégorie), même si deux premiers messages arrivent en même temps.
  (t) => [uniqueIndex("chat_rooms_single_general").on(sql`(${t.categoryId} is null)`).where(sql`${t.categoryId} is null`)],
);

export const chatMessages = pgTable(
  "chat_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    roomId: uuid("room_id")
      .notNull()
      .references(() => chatRooms.id, { onDelete: "cascade" }),
    authorId: uuid("author_id")
      .notNull()
      .references(() => users.id),
    body: text("body").notNull(),
    /** Ordre strict d'arrivée : sert de curseur pour récupérer les nouveaux messages. */
    seq: bigserial("seq", { mode: "number" }).notNull().unique(),
    createdAt: createdAt(),
  },
  (t) => [
    index("chat_messages_room_idx").on(t.roomId, t.seq),
    check("chat_messages_length", sql`char_length(${t.body}) between 1 and 4000`),
  ],
);

/**
 * Discussion du jury sur une nomination : commentaires partagés entre les jurés de la catégorie,
 * avec réponses (un seul niveau). Distinct du commentaire privé joint à chaque évaluation.
 */
export const nominationComments = pgTable(
  "nomination_comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    nominationId: uuid("nomination_id")
      .notNull()
      .references(() => nominations.id, { onDelete: "cascade" }),
    authorId: uuid("author_id")
      .notNull()
      .references(() => users.id),
    /** Commentaire auquel celui-ci répond (toujours un commentaire de premier niveau). */
    parentId: uuid("parent_id").references((): AnyPgColumn => nominationComments.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    createdAt: createdAt(),
    /** Retiré par son auteur ou par la direction : le texte n'est plus affiché, les réponses restent. */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    index("nomination_comments_nomination_idx").on(t.nominationId, t.createdAt),
    check("nomination_comments_length", sql`char_length(${t.body}) between 1 and 2000`),
  ],
);

/**
 * Justification demandée quand un membre du jury donne exactement les mêmes notes à toutes les nominées
 * d'une catégorie. Tant qu'elle est en attente, ses évaluations de la catégorie ne comptent pas dans les résultats ;
 * refusée, elles sont rouvertes pour correction.
 */
export const scoreJustifications = pgTable(
  "score_justifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "restrict" }),
    jurorId: uuid("juror_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "restrict" }),
    body: text("body").notNull(),
    /** Notes identiques données (critère → note), conservées telles qu'au moment de la demande. */
    scores: jsonb("scores").notNull(),
    nominationCount: integer("nomination_count").notNull(),
    status: text("status").notNull().default("pending"),
    reviewedBy: uuid("reviewed_by").references(() => users.id),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewNote: text("review_note"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("score_justifications_pending_unique").on(t.jurorId, t.categoryId).where(sql`${t.status} = 'pending'`),
    index("score_justifications_status_idx").on(t.status),
    check("score_justifications_status", sql`${t.status} in ('pending','approved','rejected')`),
    check("score_justifications_length", sql`char_length(${t.body}) between 1 and 2000`),
  ],
);

/** Dernier message lu par utilisateur et par salon (indicateur de nouveaux messages). */
export const chatReads = pgTable(
  "chat_reads",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    roomId: uuid("room_id")
      .notNull()
      .references(() => chatRooms.id, { onDelete: "cascade" }),
    lastSeq: bigint("last_seq", { mode: "number" }).notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.roomId] })],
);

/** Photo de profil redimensionnée (≤ 256 px), servie aux seuls utilisateurs connectés. */
export const userAvatars = pgTable(
  "user_avatars",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    mime: text("mime").notNull(),
    data: bytea("data").notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("user_avatars_mime", sql`${t.mime} in ('image/jpeg', 'image/png', 'image/webp')`),
    check("user_avatars_size", sql`octet_length(${t.data}) <= 300000`),
  ],
);

/* ───────────── Traçabilité ───────────── */

/** Journal en ajout seul : un déclencheur SQL interdit UPDATE et DELETE (voir migration). */
export const auditLogs = pgTable(
  "audit_logs",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    // Pas de SET NULL : le journal est immuable, un compte journalisé se révoque, il ne se supprime pas.
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "restrict" }),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id"),
    metadata: jsonb("metadata"),
    ip: inet("ip"),
    createdAt: createdAt(),
  },
  (t) => [
    index("audit_logs_entity_idx").on(t.entityType, t.entityId),
    index("audit_logs_created_idx").on(t.createdAt),
  ],
);

export type User = typeof users.$inferSelect;
export type UserRole = (typeof userRole.enumValues)[number];
export type AccountStatus = (typeof accountStatus.enumValues)[number];
