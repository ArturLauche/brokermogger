/**
 * Validates the agent disclosure block of a pull request description.
 *
 * The check can only prove that a disclosure exists and is well formed. It
 * cannot prove that the model slug is true, so the rule stays honest: an
 * unknown slug is allowed when it is labelled as unknown with a reason.
 */
export interface DisclosureReport {
  issues: string[];
  fields: Record<string, string>;
}

const REQUIRED = ["Model", "Scope"] as const;

export function checkPrDisclosure(body: string): DisclosureReport {
  const fields: Record<string, string> = {};
  for (const line of body.split("\n")) {
    const match = /^\s*([A-Za-z][A-Za-z ]*):\s*(.*?)\s*$/.exec(line);
    if (!match) continue;
    const key = (match[1] ?? "").trim();
    if (!(key in fields)) fields[key] = match[2] ?? "";
  }

  const issues: string[] = [];
  for (const field of REQUIRED) {
    const value = fields[field] ?? "";
    if (!value) issues.push(`${field}: is required`);
  }

  const model = fields.Model ?? "";
  if (/^unknown\b/i.test(model)) {
    if (!/^unknown\s*\(\s*\S.*\)$/i.test(model)) {
      issues.push(
        "Model: unknown needs a reason, for example `Model: unknown (slug not reported)`"
      );
    }
  } else if (model && !/^[a-z0-9][\w./-]*$/i.test(model)) {
    // A slug is a single token such as `gpt-5.1-codex` or `provider/model`.
    issues.push("Model: must be one slug token, or `unknown` with a reason");
  }

  const scope = fields.Scope ?? "";
  if (scope && scope.length < 8) issues.push("Scope: describe what changed");

  return { issues, fields };
}
