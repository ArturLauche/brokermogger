import { expect, it } from "vitest";
import { hasOperatorPublication } from "@/lib/templates/scopes";
import { rehearseMigration } from "../../helpers/migration";

it("keeps installed template selections and revisions across upgrade and deploy re-entry", async () => {
  await rehearseMigration(
    "20261213010000_template_publication_origin",
    async (client, deploy) => {
      const create = (key: string, updatedById: string | null) =>
        client.requestTemplate.create({
          data: { key, name: key, requestType: "SUPPRESSION", updatedById },
          select: { id: true, updatedById: true, updatedAt: true, isActive: true },
        });
      const stock = await create("synthetic.stock", null);
      const chosen = await create("synthetic.selected", "synthetic-operator");
      deploy();
      deploy();
      for (const original of [stock, chosen]) {
        const current = await client.requestTemplate.findUniqueOrThrow({
          where: { id: original.id },
        });
        expect(current).toMatchObject({ ...original, hasOperatorPublication: null });
        expect(hasOperatorPublication(current)).toBe(original === chosen);
      }
      const legacyWrite = await create("synthetic.legacy", "synthetic-operator");
      const fresh = await client.requestTemplate.findUniqueOrThrow({
        where: { id: legacyWrite.id },
      });
      expect(hasOperatorPublication(fresh)).toBe(true);
    }
  );
}, 120_000);
