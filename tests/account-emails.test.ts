import { describe, expect, it } from "vitest";
import { activationMail, passwordResetMail } from "@/lib/account-emails";

describe("e-mails de compte", () => {
  it("contiennent le lien, échappent le nom et ont une version texte", () => {
    const m = passwordResetMail("a@example.org", "Awa <b>", "https://exemple.test/nouveau-mot-de-passe/abc");
    expect(m.to).toBe("a@example.org");
    expect(m.text).toContain("https://exemple.test/nouveau-mot-de-passe/abc");
    expect(m.html).toContain("Awa &lt;b&gt;");
    expect(m.html).not.toContain("<b>");
    expect(activationMail("a@example.org", "Awa", "https://exemple.test/activation/x").subject).toMatch(/accès/);
  });
});
