import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const eslint = new ESLint();

async function diagnostics(code: string) {
  const [result] = await eslint.lintText(code, { filePath: "app/lint-probe.tsx" });
  return result!.messages.map(({ ruleId, severity }) => ({ ruleId, severity }));
}

describe("ESLint framework diagnostics", () => {
  it("retains separate Next, image-alt and ARIA diagnostics", async () => {
    const issues = await diagnostics(`
      import Image from "next/image";
      export const probe = <><img src="/photo.png" aria-flub="yes" /><Image src="/logo.png" width={10} height={10} /></>;
    `);
    expect(issues).toContainEqual({ ruleId: "@next/next/no-img-element", severity: 1 });
    expect(issues.filter(({ ruleId }) => ruleId === "jsx-a11y/alt-text")).toEqual([
      { ruleId: "jsx-a11y/alt-text", severity: 1 },
      { ruleId: "jsx-a11y/alt-text", severity: 1 },
    ]);
    expect(issues).toContainEqual({ ruleId: "jsx-a11y/aria-props", severity: 1 });
  }, 30_000);

  it("rejects conditional hooks and missing list keys", async () => {
    const issues = await diagnostics(`
      import { useEffect } from "react";
      export function List({ show }: { show: boolean }) {
        if (show) useEffect(() => {}, []);
        return <ul>{[1, 2].map(n => <li>{n}</li>)}</ul>;
      }
    `);
    expect(issues).toContainEqual({ ruleId: "react-hooks/rules-of-hooks", severity: 2 });
    expect(issues).toContainEqual({ ruleId: "react-x/no-missing-key", severity: 2 });
  }, 30_000);

  it("reports unescaped JSX punctuation but accepts escaped text and expressions", async () => {
    expect(await diagnostics("export const probe = <p>Don't</p>;")).toContainEqual({
      ruleId: "no-restricted-syntax",
      severity: 2,
    });
    expect(
      await diagnostics(
        `export const probe = <p>Don&apos;t &gt; {"don't"} <span key="x">OK</span></p>;`
      )
    ).toEqual([]);
  }, 30_000);
  it("reports legacy React APIs even when imported under an alias", async () => {
    const issues = await diagnostics(`
      import { renderToNodeStream as render } from "react-dom/server";
      import ReactDOM from "react-dom";
      export const legacy = [render, ReactDOM.unmountComponentAtNode];
    `);
    expect(issues.filter(({ ruleId }) => ruleId === "no-restricted-syntax")).toEqual([
      { ruleId: "no-restricted-syntax", severity: 2 },
      { ruleId: "no-restricted-syntax", severity: 2 },
    ]);
  }, 30_000);
});
