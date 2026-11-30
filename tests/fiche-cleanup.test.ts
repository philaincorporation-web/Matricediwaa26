import { describe, expect, it } from "vitest";
import { cleanFicheSource, cleanFicheStatus, cleanFicheText, juryVisibleSources } from "@/lib/fiche-cleanup";

describe("nettoyage des fiches techniques", () => {
  it("retire les lignes de gabarit, et tout le texte s'il ne contenait que ça", () => {
    expect(cleanFicheText("[À compléter] Présentation à rédiger à partir d'informations vérifiées.")).toBeNull();
    expect(cleanFicheText("[À compléter]")).toBeNull();
    expect(cleanFicheText("À compléter")).toBeNull();
    expect(cleanFicheText("Développeuse web.\n[À compléter] Ajouter les certifications.\nFondatrice de X.")).toBe(
      "Développeuse web.\nFondatrice de X.",
    );
    // Un vrai texte qui contient le mot n'est pas touché.
    expect(cleanFicheText("Elle a dû compléter sa formation en 2020.")).toBe("Elle a dû compléter sa formation en 2020.");
    expect(cleanFicheText(null)).toBeNull();
  });

  it("présente « En cours » plutôt qu'une consigne de travail", () => {
    expect(cleanFicheStatus("À compléter")).toBe("En cours");
    expect(cleanFicheStatus("À valider")).toBe("En cours");
    expect(cleanFicheStatus("En cours")).toBe("En cours");
    expect(cleanFicheStatus("Complète")).toBe("Complète");
    expect(cleanFicheStatus(null)).toBeNull();
  });

  it("retire les annotations de vérification des sources", () => {
    expect(cleanFicheSource("Site dgdi.ga — Gabonreview — À vérifier (09/11/2026)")).toBe("Site dgdi.ga — Gabonreview");
    expect(cleanFicheSource("Site web — womenintech.bj — Site de la structure — rôle de la nominée à confirmer")).toBe(
      "Site web — womenintech.bj — Site de la structure",
    );
    expect(cleanFicheSource("Site — exemple.ga — site injoignable au 09/11/2026, à vérifier")).toBe("Site — exemple.ga");
    expect(cleanFicheSource("Page Facebook officielle — 12 000 abonnés")).toBe("Page Facebook officielle — 12 000 abonnés");
  });

  it("ne montre pas au jury les notes de travail de l'équipe", () => {
    expect(
      juryVisibleSources([
        "Point à vérifier — Pays : les sources consultées situent ses activités ailleurs — À confirmer auprès du comité d'organisation",
        "Rapprochement candidature / nomination — Candidature déposée sous le nom « X » : rapprochement par le nom, à confirmer. — À vérifier (09/11/2026)",
        "Site dgdi.ga — Gabonreview — À vérifier (09/11/2026)",
      ]),
    ).toEqual(["Site dgdi.ga — Gabonreview"]);
  });
});
