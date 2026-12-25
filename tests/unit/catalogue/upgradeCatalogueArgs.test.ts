import { describe, expect, it } from "vitest";

import {
  UPGRADE_CATALOGUE_USAGE,
  parseUpgradeCatalogueArgs,
} from "@/scripts/upgrade-catalogue-args";

const preview = "a".repeat(64);

describe("upgrade-catalogue argument contract", () => {
  it("keeps LiveRamp as the default dry run", () => {
    expect(parseUpgradeCatalogueArgs([])).toEqual({
      kind: "run",
      apply: false,
      pack: "liveramp",
    });
  });

  it("accepts each existing pack for preview", () => {
    for (const pack of ["liveramp", "germany", "germany-postal-rights"] as const) {
      expect(parseUpgradeCatalogueArgs(["--pack", pack])).toEqual({
        kind: "run",
        apply: false,
        pack,
      });
    }
  });

  it("requires one valid preview token for apply", () => {
    expect(
      parseUpgradeCatalogueArgs(["--apply", "germany", "--preview", preview])
    ).toEqual({ kind: "run", apply: true, pack: "germany", preview });
  });

  it("keeps help precedence and the exact existing usage text", () => {
    expect(parseUpgradeCatalogueArgs(["-h"])).toEqual({ kind: "help" });
    expect(parseUpgradeCatalogueArgs(["--help", "--pack", "core"])).toEqual({
      kind: "help",
    });
    expect(UPGRADE_CATALOGUE_USAGE).toBe(`Preview LiveRamp: npm run db:upgrade-catalogue
Preview a pack:   npm run db:upgrade-catalogue -- --pack <liveramp|germany|germany-postal-rights>
Apply a pack:     npm run db:upgrade-catalogue -- --apply <liveramp|germany|germany-postal-rights> --preview <preview>`);
  });

  it.each([
    [["--pack", "core"]],
    [["--pack", "unknown"]],
    [["--pack", "germany", "--pack", "liveramp"]],
    [["--apply", "germany"]],
    [["--preview", preview]],
    [["--apply", "germany", "--preview", "A".repeat(64)]],
    [["--apply", "germany", "--preview", "short"]],
    [["--apply", "germany", "--preview", preview, "--pack", "germany"]],
    [["--apply", "germany", "--apply", "liveramp", "--preview", preview]],
    [["--apply", "germany", "--preview", preview, "--preview", preview]],
  ])("rejects semantic invalid arguments %j", (args) => {
    expect(parseUpgradeCatalogueArgs(args)).toEqual({ kind: "invalid" });
  });

  it("leaves parser failures to the existing operational error handler", () => {
    expect(() => parseUpgradeCatalogueArgs(["--pack"])).toThrow();
    expect(() => parseUpgradeCatalogueArgs(["--unknown"])).toThrow();
  });
});
