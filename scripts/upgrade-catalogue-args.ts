import { parseArgs } from "node:util";

import {
  UPGRADE_CATALOGUE_PACK_IDS,
  upgradeCataloguePackIdSchema,
  type UpgradeCataloguePackId,
} from "@/lib/catalogue/packs/registry";

export const UPGRADE_CATALOGUE_USAGE = `Preview LiveRamp: npm run db:upgrade-catalogue
Preview a pack:   npm run db:upgrade-catalogue -- --pack <${UPGRADE_CATALOGUE_PACK_IDS.join("|")}>
Apply a pack:     npm run db:upgrade-catalogue -- --apply <${UPGRADE_CATALOGUE_PACK_IDS.join("|")}> --preview <preview>`;

export type UpgradeCatalogueArguments =
  | { kind: "help" }
  | { kind: "invalid" }
  | { kind: "run"; apply: false; pack: UpgradeCataloguePackId }
  | { kind: "run"; apply: true; pack: UpgradeCataloguePackId; preview: string };

export function parseUpgradeCatalogueArgs(
  args: readonly string[]
): UpgradeCatalogueArguments {
  const { values } = parseArgs({
    args: [...args],
    options: {
      pack: { type: "string", multiple: true },
      apply: { type: "string", multiple: true },
      preview: { type: "string", multiple: true },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) return { kind: "help" };

  const apply = values.apply !== undefined || values.preview !== undefined;
  const pack = (apply ? values.apply?.[0] : values.pack?.[0]) ?? "liveramp";
  const parsedPack = upgradeCataloguePackIdSchema.safeParse(pack);
  if (!parsedPack.success) return { kind: "invalid" };

  if (apply) {
    if (
      values.pack !== undefined ||
      values.apply?.length !== 1 ||
      values.preview?.length !== 1
    ) {
      return { kind: "invalid" };
    }
    const preview = values.preview[0]!;
    if (!/^[a-f0-9]{64}$/.test(preview)) return { kind: "invalid" };
    return { kind: "run", apply: true, pack: parsedPack.data, preview };
  }

  if (values.pack !== undefined && values.pack.length !== 1) {
    return { kind: "invalid" };
  }
  return { kind: "run", apply: false, pack: parsedPack.data };
}
