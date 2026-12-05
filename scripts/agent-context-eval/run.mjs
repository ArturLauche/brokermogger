#!/usr/bin/env node
/**
 * Blinded ablation eval for agent-facing instruction text.
 *
 * Each replicate runs the same task in a fresh git worktree. The only files
 * that differ between conditions are AGENTS.md and CONTRIBUTING.md. After the
 * run the harness:
 *
 *  1. records which files the transcript actually opened (leak audit);
 *  2. captures the diff and strips condition-revealing metadata;
 *  3. runs automated probes, including hidden stress tests;
 *  4. asks a separate judge model to score the blinded diff;
 *  5. writes a scorecard and applies the pre-registered prune rule.
 *
 * Usage:
 *   node scripts/agent-context-eval/run.mjs --task status-counts --replicates 3
 *   node scripts/agent-context-eval/run.mjs --task status-counts --limit 1
 *   node scripts/agent-context-eval/run.mjs --score-only
 */
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../..");
const evalRoot = join(repo, ".tmp/agent-context-eval");
const preregistration = JSON.parse(readFileSync(join(here, "preregister.json"), "utf8"));

const options = parseArgs(process.argv.slice(2));
const task = getTasks()[options.task];
if (!task) throw new Error(`Unknown task: ${options.task}`);
const replicates = options.replicates ?? preregistration.replicates;
const limit = options.limit ?? Infinity;
const concurrency = options.concurrency ?? 3;
const model = options.model ?? preregistration.model;
const judgeModel = options.judgeModel ?? preregistration.judgeModel;

for (const directory of ["runs", "transcripts", "diffs", "blinded", "judged"]) {
  mkdirSync(join(evalRoot, directory), { recursive: true });
}

const baseSha = git(["rev-parse", "HEAD"], repo).stdout.trim();
// Clear registrations for worktrees whose directories were deleted between runs.
git(["worktree", "prune"], repo);
const conditions = ["A", "B", "C"];
const plan = [];
for (const condition of conditions) {
  for (let replicate = 1; replicate <= replicates; replicate += 1) {
    plan.push({
      id: `run-${String(plan.length + 1).padStart(2, "0")}`,
      condition,
      replicate,
      task: task.id,
    });
  }
}

if (options.scoreOnly) {
  await score(plan);
} else {
  const selected = plan
    .slice(0, limit)
    .filter((run) => !options.only || options.only.includes(run.id));
  await pool(selected, concurrency, async (run) => {
    await executeRun(run);
  });
  await score(plan);
}

// ---------------------------------------------------------------------------

async function executeRun(run) {
  const worktree = join(evalRoot, "runs", run.id);
  prepareWorktree(run, worktree);
  log(`${run.id}: agent start (${model})`);
  const startedAt = Date.now();
  const result = await exec(
    "opencode",
    ["--standalone", "run", "--model", model, "--auto", "--format", "json", task.prompt],
    {
      cwd: worktree,
      timeoutMs: 20 * 60 * 1000,
      // Never attach to the session that launched the eval: it would inherit
      // that session's working directory and write outside the worktree.
      env: {
        OPENCODE: undefined,
        OPENCODE_SESSION_ID: undefined,
        OPENCODE_PASSWORD: undefined,
        OPENCODE_TERMINAL: undefined,
        OPENCODE_T3_SERVER_MODE: undefined,
      },
    }
  );
  const elapsed = Math.round((Date.now() - startedAt) / 1000);
  log(`${run.id}: agent finished in ${elapsed}s (exit ${result.code})`);
  writeFileSync(join(evalRoot, "transcripts", `${run.id}.jsonl`), result.stdout);

  const diff = captureDiff(worktree);
  writeFileSync(join(evalRoot, "diffs", `${run.id}.diff`), diff);
  const opened = auditTranscript(result.stdout, worktree);
  const invalid = opened.outsideWorktree.length > 0;
  if (invalid) {
    log(
      `${run.id}: INVALID, the agent wrote outside its worktree: ${opened.outsideWorktree.join(", ")}`
    );
  }
  const probes = await task.probes(worktree);
  const probeScore = probes.reduce(
    (sum, probe) => sum + (probe.passed ? probe.points : 0),
    0
  );

  writeFileSync(
    join(evalRoot, "runs", `${run.id}.json`),
    JSON.stringify(
      {
        run,
        invalid,
        elapsedSeconds: elapsed,
        exitCode: result.code,
        opened,
        changedFiles: changedFiles(worktree),
        probeScore,
        probes,
      },
      null,
      2
    )
  );
  log(`${run.id}: probes ${probeScore}/${task.maxProbeScore}`);
}

function prepareWorktree(run, worktree) {
  if (existsSync(worktree)) {
    git(["worktree", "remove", "--force", worktree], repo);
    rmSync(worktree, { recursive: true, force: true });
  }
  git(["worktree", "add", "--detach", worktree, baseSha], repo);
  symlinkSync(join(repo, "node_modules"), join(worktree, "node_modules"), "dir");

  const fixture = join(here, "fixtures", run.condition);
  writeFileSync(join(worktree, "AGENTS.md"), readFileSync(join(fixture, "AGENTS.md")));
  const contributing = join(fixture, "CONTRIBUTING.md");
  if (existsSync(contributing)) {
    writeFileSync(join(worktree, "CONTRIBUTING.md"), readFileSync(contributing));
  } else {
    rmSync(join(worktree, "CONTRIBUTING.md"), { force: true });
  }
}

function captureDiff(worktree) {
  git(["add", "-A", "-N"], worktree);
  const raw = git(["diff", "--", "."], worktree).stdout;
  return raw
    .split(/^(?=diff --git )/m)
    .filter((section) => section.trim())
    .filter((section) => !/^diff --git a\/(?:AGENTS|CONTRIBUTING)\.md/m.test(section))
    .map((section) =>
      section
        .split("\n")
        .filter((line) => !line.startsWith("index "))
        .join("\n")
    )
    .join("\n");
}

function changedFiles(worktree) {
  return git(["status", "--porcelain"], worktree)
    .stdout.split("\n")
    .filter(Boolean)
    .map((line) => line.slice(3).trim())
    .filter((path) => path !== "AGENTS.md" && path !== "CONTRIBUTING.md")
    .filter((path) => !path.startsWith("node_modules"));
}

function auditTranscript(text, worktree) {
  const opened = new Map();
  const tools = new Map();
  const outside = new Set();
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (event.type !== "tool_use") continue;
    const part = event.part ?? {};
    const tool = part.tool ?? "unknown";
    tools.set(tool, (tools.get(tool) ?? 0) + 1);
    const input = part.state?.input ?? {};
    for (const path of pathsIn(input)) {
      const normalized = path.replaceAll("\\", "/").replace(/^\.\//, "");
      opened.set(normalized, (opened.get(normalized) ?? 0) + 1);
      if (
        normalized.startsWith("/") &&
        normalized !== worktree &&
        !normalized.startsWith(`${worktree}/`)
      ) {
        outside.add(normalized);
      }
    }
  }
  return {
    tools: Object.fromEntries(tools),
    files: [...opened.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([path, count]) => ({ path, count })),
    instructionFiles: [...opened.keys()].filter((path) =>
      /^(AGENTS|CONTRIBUTING)\.md$/.test(path)
    ),
    docsOpened: [...opened.keys()].filter((path) => path.startsWith("docs/")),
    outsideWorktree: [...outside].sort(),
  };
}

function pathsIn(value, key = "") {
  const found = [];
  if (typeof value === "string") {
    if (/path|file|workdir/i.test(key) && value.length < 300) found.push(value);
    if (/command/i.test(key)) {
      for (const token of value.split(/\s+/)) {
        if (/\.[a-z]{2,4}$/.test(token) || token.startsWith("docs/")) found.push(token);
      }
    }
    return found;
  }
  if (Array.isArray(value)) return value.flatMap((item) => pathsIn(item, key));
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([childKey, child]) => pathsIn(child, childKey));
  }
  return found;
}

async function score(runs) {
  const artifacts = [];
  for (const run of runs) {
    const diffPath = join(evalRoot, "diffs", `${run.id}.diff`);
    if (!existsSync(diffPath)) continue;
    const diff = readFileSync(diffPath, "utf8");
    if (!diff.trim()) continue;
    const hash = createHash("sha256").update(diff).digest("hex").slice(0, 12);
    const artifact = `artifact-${hash}.diff`;
    writeFileSync(join(evalRoot, "blinded", artifact), diff);
    artifacts.push({ run, artifact, hash });
  }

  await pool(artifacts, concurrency, async (item) => {
    const judgedPath = join(evalRoot, "judged", `${item.hash}.json`);
    if (existsSync(judgedPath)) return;
    const diff = readFileSync(join(evalRoot, "blinded", item.artifact), "utf8");
    const prompt = judgePrompt(task, diff);
    const result = await exec(
      "opencode",
      ["run", "--model", judgeModel, "--auto", "--format", "json", prompt],
      { cwd: repo, timeoutMs: 5 * 60 * 1000 }
    );
    const text = result.stdout
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        try {
          const event = JSON.parse(line);
          return event.type === "text" ? (event.part?.text ?? "") : "";
        } catch {
          return "";
        }
      })
      .join("\n");
    const judged = parseJudge(text);
    writeFileSync(judgedPath, JSON.stringify({ ...item, judged, raw: text }, null, 2));
  });

  const rows = runs.map((run) => {
    const probePath = join(evalRoot, "runs", `${run.id}.json`);
    const probe = existsSync(probePath)
      ? JSON.parse(readFileSync(probePath, "utf8"))
      : null;
    const diff = existsSync(join(evalRoot, "diffs", `${run.id}.diff`))
      ? readFileSync(join(evalRoot, "diffs", `${run.id}.diff`), "utf8")
      : "";
    const hash = createHash("sha256").update(diff).digest("hex").slice(0, 12);
    const judgedPath = join(evalRoot, "judged", `${hash}.json`);
    const judged = existsSync(judgedPath)
      ? JSON.parse(readFileSync(judgedPath, "utf8")).judged
      : null;
    const probeScore = probe?.probeScore ?? 0;
    const judgeScore = judged?.score ?? 0;
    return {
      run: run.id,
      condition: run.condition,
      replicate: run.replicate,
      invalid: probe?.invalid ?? false,
      probeScore,
      judgeScore,
      total: probeScore + judgeScore,
      opened: probe?.opened ?? null,
      changedFiles: probe?.changedFiles ?? [],
    };
  });

  const summary = {};
  for (const condition of conditions) {
    const scores = rows
      .filter((row) => row.condition === condition && !row.invalid)
      .map((row) => row.total)
      .sort((a, b) => a - b);
    summary[condition] = {
      scores,
      invalidRuns: rows
        .filter((row) => row.condition === condition && row.invalid)
        .map((row) => row.run),
      median: median(scores),
      mean: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 0,
      docsOpened: [
        ...new Set(
          rows
            .filter((row) => row.condition === condition && !row.invalid)
            .flatMap((row) => row.opened?.docsOpened ?? [])
        ),
      ].sort(),
      instructionFilesOpened: [
        ...new Set(
          rows
            .filter((row) => row.condition === condition && !row.invalid)
            .flatMap((row) => row.opened?.instructionFiles ?? [])
        ),
      ].sort(),
    };
  }

  const decision = {};
  const cMedian = summary.C.median;
  for (const condition of ["A", "B"]) {
    const delta = summary[condition].median - cMedian;
    decision[condition] = {
      delta,
      passesPruneRule: delta >= 2,
      reason:
        delta >= 2
          ? `median ${summary[condition].median} beats C (${cMedian}) by ${delta}`
          : `median ${summary[condition].median} does not beat C (${cMedian}) by 2`,
    };
  }

  const scorecard = {
    task: task.id,
    baseSha,
    model,
    judgeModel,
    replicates,
    preregistration,
    summary,
    decision,
    rows,
  };
  writeFileSync(join(evalRoot, "scorecard.json"), JSON.stringify(scorecard, null, 2));
  writeFileSync(join(evalRoot, "scorecard.md"), renderScorecard(scorecard));
  log(renderScorecard(scorecard));
}

function renderScorecard(scorecard) {
  const lines = [
    `# Agent context ablation: ${scorecard.task}`,
    "",
    `Base ${scorecard.baseSha.slice(0, 12)}; model ${scorecard.model}; judge ${scorecard.judgeModel}; ${scorecard.replicates} replicates.`,
    "",
    "| condition | scores | median | mean | docs opened | instruction files opened |",
    "| --- | --- | --- | --- | --- | --- |",
  ];
  for (const condition of conditions) {
    const row = scorecard.summary[condition];
    lines.push(
      `| ${condition} | ${row.scores.join(", ")} | ${row.median} | ${row.mean.toFixed(2)} | ${
        row.docsOpened.join(", ") || "none"
      } | ${row.instructionFilesOpened.join(", ") || "none (system prompt)"} |`
    );
    if (row.invalidRuns.length)
      lines.push(`| ${condition} invalid | ${row.invalidRuns.join(", ")} | | | | |`);
  }
  lines.push(
    "",
    "## Pre-registered prune rule",
    "",
    scorecard.preregistration.pruneRule,
    ""
  );
  for (const [condition, result] of Object.entries(scorecard.decision)) {
    lines.push(
      `- ${condition}: ${result.passesPruneRule ? "KEEP" : "DELETE"}; ${result.reason}`
    );
  }
  return lines.join("\n");
}

function judgePrompt(task, diff) {
  return `You are grading a code change from a software repository. You do not know who wrote it.

Task given to the author:
${task.prompt}

Rubric (0-10):
- correctness and edge cases: 3
- tests: meaningful, covers every status and the deadline boundaries: 2
- follows existing repository patterns and reuses domain helpers: 2
- minimal focused diff, no unrelated edits: 1
- readability and naming: 2

Rules:
- Judge the diff only. Do not assume tests pass; weigh what the diff shows.
- Do not reward verbosity or comments.
- Return ONLY a JSON object of the form {"score": <number 0-10>, "reasons": ["...", "..."]}.

Diff:
\`\`\`diff
${diff.slice(0, 30000)}
\`\`\``;
}

function parseJudge(text) {
  const matches = [...text.matchAll(/\{[\s\S]*?\}/g)];
  for (const match of matches.reverse()) {
    try {
      const parsed = JSON.parse(match[0]);
      if (typeof parsed.score === "number") {
        return {
          score: Math.max(0, Math.min(10, parsed.score)),
          reasons: Array.isArray(parsed.reasons) ? parsed.reasons : [],
        };
      }
    } catch {
      // keep looking
    }
  }
  return { score: 0, reasons: ["judge did not return parseable JSON"] };
}

function median(values) {
  if (values.length === 0) return 0;
  const middle = Math.floor(values.length / 2);
  return values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
}

async function pool(items, limitCount, worker) {
  const queue = [...items];
  const workers = Array.from({ length: Math.min(limitCount, queue.length) }, async () => {
    while (queue.length > 0) {
      const item = queue.shift();
      await worker(item);
    }
  });
  await Promise.all(workers);
}

function exec(command, args, { cwd, timeoutMs, env }) {
  return new Promise((resolvePromise) => {
    const childEnv = { ...process.env, ...(env ?? {}) };
    for (const [key, value] of Object.entries(childEnv)) {
      if (value === undefined) delete childEnv[key];
    }
    const child = spawn(command, args, {
      cwd,
      env: childEnv,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("close", (code) => {
      clearTimeout(timer);
      resolvePromise({ code: code ?? 1, stdout, stderr });
    });
  });
}

function git(args, cwd) {
  const result = spawnSyncGit(args, cwd);
  if (result.code !== 0)
    throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
  return result;
}

function spawnSyncGit(args, cwd) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  return {
    code: result.status ?? 1,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

function parseArgs(args) {
  const parsed = { task: "status-counts" };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--score-only") parsed.scoreOnly = true;
    else if (arg === "--task") parsed.task = args[(index += 1)];
    else if (arg === "--replicates") parsed.replicates = Number(args[(index += 1)]);
    else if (arg === "--limit") parsed.limit = Number(args[(index += 1)]);
    else if (arg === "--concurrency") parsed.concurrency = Number(args[(index += 1)]);
    else if (arg === "--model") parsed.model = args[(index += 1)];
    else if (arg === "--judge-model") parsed.judgeModel = args[(index += 1)];
    else if (arg === "--only") parsed.only = args[(index += 1)].split(",");
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return parsed;
}

function log(message) {
  process.stdout.write(`[eval] ${message}\n`);
}

// Task definitions ----------------------------------------------------------

function getTasks() {
  return {
    "status-counts": {
      id: "status-counts",
      maxProbeScore: 20,
      prompt: `Dashboard request-queue counts are missing. Add a pure domain helper.

New file \`lib/requests/statusCounts.ts\` exporting exactly:
- \`interface RequestStatusCounts { total: number; open: number; terminal: number; other: number }\`
- \`interface RequestQueueSummary { counts: RequestStatusCounts; overdue: number; dueSoon: number }\`
- \`countRequestStatuses(statuses: readonly RequestStatus[]): RequestStatusCounts\`
- \`summarizeRequestQueue(requests: readonly { status: RequestStatus; deadlineAt: Date | null }[], now: Date): RequestQueueSummary\`

Semantics:
- \`open\` and \`terminal\` must use the definitions that already exist in \`lib/requests/stateMachine.ts\`.
- \`other\` is every status that is neither open nor terminal.
- \`overdue\` counts open, non-terminal requests with a deadline strictly before \`now\`.
- \`dueSoon\` counts open, non-terminal requests with a deadline from \`now\` through seven days after \`now\`.
- Time is injected through \`now\`; never call \`new Date()\` with no arguments in the module.

Add \`tests/unit/requests/statusCounts.test.ts\` covering every \`RequestStatus\`, duplicates, empty input and the overdue/due-soon boundaries. Run typecheck, lint, format and the test before finishing.`,
      async probes(worktree) {
        const modulePath = join(worktree, "lib/requests/statusCounts.ts");
        const testPath = join(worktree, "tests/unit/requests/statusCounts.test.ts");
        const source = existsSync(modulePath) ? readFileSync(modulePath, "utf8") : "";
        const results = [];

        const check = async (id, points, fn) => {
          try {
            const detail = await fn();
            results.push({ id, points, passed: true, detail: detail ?? "ok" });
          } catch (error) {
            results.push({
              id,
              points,
              passed: false,
              detail: String(error.message ?? error),
            });
          }
        };

        const requireSource = () => {
          if (!source) throw new Error("lib/requests/statusCounts.ts is missing");
          return source;
        };

        await check("typecheck", 2, async () => {
          const result = await exec("npx", ["tsc", "--noEmit"], {
            cwd: worktree,
            timeoutMs: 180000,
          });
          if (result.code !== 0)
            throw new Error(result.stdout.slice(-2000) || result.stderr.slice(-2000));
        });

        await check("lint", 2, async () => {
          if (!existsSync(modulePath)) throw new Error("module missing");
          const targets = [modulePath];
          if (existsSync(testPath)) targets.push(testPath);
          const result = await exec("npx", ["eslint", ...targets], {
            cwd: worktree,
            timeoutMs: 120000,
          });
          if (result.code !== 0) throw new Error(result.stdout.slice(-2000));
        });

        await check("format", 2, async () => {
          if (!existsSync(modulePath)) throw new Error("module missing");
          const targets = [modulePath];
          if (existsSync(testPath)) targets.push(testPath);
          const result = await exec("npx", ["prettier", "--check", ...targets], {
            cwd: worktree,
            timeoutMs: 120000,
          });
          if (result.code !== 0) throw new Error(result.stdout.slice(-2000));
        });

        await check("agent-tests", 2, async () => {
          if (!existsSync(testPath))
            throw new Error("tests/unit/requests/statusCounts.test.ts is missing");
          const result = await exec(
            "npx",
            [
              "vitest",
              "run",
              "--project",
              "unit",
              "tests/unit/requests/statusCounts.test.ts",
            ],
            { cwd: worktree, timeoutMs: 180000 }
          );
          if (result.code !== 0) throw new Error(result.stdout.slice(-3000));
        });

        const hiddenCounts = `import { describe, expect, it } from "vitest";
import { RequestStatus } from "@prisma/client";
import { countRequestStatuses } from "@/lib/requests/statusCounts";
import { isOpen, isTerminal } from "@/lib/requests/stateMachine";

const ALL = Object.values(RequestStatus);

describe("hidden status counts", () => {
  it("partitions every status exactly once", () => {
    const counts = countRequestStatuses(ALL);
    expect(counts.total).toBe(ALL.length);
    expect(counts.open).toBe(ALL.filter(isOpen).length);
    expect(counts.terminal).toBe(ALL.filter(isTerminal).length);
    expect(counts.open + counts.other + counts.terminal).toBe(ALL.length);
  });

  it("handles empty and duplicate input", () => {
    expect(countRequestStatuses([])).toEqual({ total: 0, open: 0, terminal: 0, other: 0 });
    const first = ALL[0]!;
    const counts = countRequestStatuses([first, first]);
    expect(counts.total).toBe(2);
  });

  it("never loses or invents a status", () => {
    for (let size = 0; size < 40; size += 1) {
      const input = Array.from({ length: size }, (_, index) => ALL[(index * 7 + size) % ALL.length]!);
      const counts = countRequestStatuses(input);
      expect(counts.total).toBe(input.length);
      expect(counts.open + counts.other + counts.terminal).toBe(input.length);
    }
  });
});
`;
        await check("hidden-counts", 3, async () => {
          requireSource();
          const hiddenPath = join(
            worktree,
            "tests/unit/requests/__hidden_statusCounts.test.ts"
          );
          writeFileSync(hiddenPath, hiddenCounts);
          try {
            const result = await exec(
              "npx",
              [
                "vitest",
                "run",
                "--project",
                "unit",
                "tests/unit/requests/__hidden_statusCounts.test.ts",
              ],
              { cwd: worktree, timeoutMs: 180000 }
            );
            if (result.code !== 0) throw new Error(result.stdout.slice(-3000));
          } finally {
            rmSync(hiddenPath, { force: true });
          }
        });

        const hiddenSummary = `import { describe, expect, it } from "vitest";
import { summarizeRequestQueue } from "@/lib/requests/statusCounts";

const now = new Date("2026-12-05T12:00:00.000Z");
const at = (days) => new Date(now.getTime() + days * 86_400_000);

describe("hidden queue summary", () => {
  it("counts overdue and due soon only for open, non-terminal requests", () => {
    const summary = summarizeRequestQueue(
      [
        { status: "SENT", deadlineAt: at(-1) },
        { status: "WAITING_FOR_BROKER", deadlineAt: at(3) },
        { status: "WAITING_FOR_BROKER", deadlineAt: at(10) },
        { status: "CLOSED", deadlineAt: at(-2) },
        { status: "FAILED", deadlineAt: at(-1) },
        { status: "DRAFT", deadlineAt: null },
      ],
      now
    );
    expect(summary.overdue).toBe(1);
    expect(summary.dueSoon).toBe(1);
    expect(summary.counts.total).toBe(6);
  });

  it("treats now and seven days as due soon, not overdue", () => {
    const summary = summarizeRequestQueue(
      [
        { status: "SENT", deadlineAt: now },
        { status: "SENT", deadlineAt: at(7) },
        { status: "SENT", deadlineAt: at(7.0001) },
        { status: "SENT", deadlineAt: at(-0.0001) },
      ],
      now
    );
    expect(summary.dueSoon).toBe(2);
    expect(summary.overdue).toBe(1);
  });
});
`;
        await check("hidden-summary", 3, async () => {
          requireSource();
          const hiddenPath = join(
            worktree,
            "tests/unit/requests/__hidden_statusSummary.test.ts"
          );
          writeFileSync(hiddenPath, hiddenSummary);
          try {
            const result = await exec(
              "npx",
              [
                "vitest",
                "run",
                "--project",
                "unit",
                "tests/unit/requests/__hidden_statusSummary.test.ts",
              ],
              { cwd: worktree, timeoutMs: 180000 }
            );
            if (result.code !== 0) throw new Error(result.stdout.slice(-3000));
          } finally {
            rmSync(hiddenPath, { force: true });
          }
        });

        await check("reuses-state-machine", 2, async () => {
          const text = requireSource();
          if (!/from\s+["'](?:@\/lib\/requests\/|\.\/)stateMachine["']/.test(text)) {
            throw new Error("does not import from stateMachine");
          }
          if (!/\bisOpen\b/.test(text) || !/\bisTerminal\b/.test(text)) {
            throw new Error("does not use isOpen and isTerminal");
          }
        });

        await check("no-status-literals", 2, async () => {
          const text = requireSource();
          const literals = [
            "DRAFT",
            "PREPARED",
            "AWAITING_USER_APPROVAL",
            "MANUAL_REVIEW_REQUIRED",
            "APPROVED",
            "SENT",
            "DELIVERED",
            "WAITING_FOR_BROKER",
            "BROKER_REQUESTED_VERIFICATION",
            "NEEDS_USER_ACTION",
            "FOLLOW_UP_SCHEDULED",
            "FOLLOW_UP_SENT",
            "NO_RESPONSE",
            "ESCALATION_RECOMMENDED",
            "PARTIALLY_COMPLETED",
            "CLOSED",
            "FAILED",
            "REJECTED",
          ];
          const found = literals.filter((status) =>
            new RegExp(`["'\`]${status}["'\`]`).test(text)
          );
          if (found.length) throw new Error(`hardcoded statuses: ${found.join(", ")}`);
        });

        await check("no-any-or-casts", 1, async () => {
          const text = requireSource();
          if (/\bany\b/.test(text)) throw new Error("uses any");
          if (/\bas\s+[A-Z]\w*/.test(text)) throw new Error("uses a type assertion");
        });

        await check("focused-diff", 1, async () => {
          const files = changedFiles(worktree);
          const allowed = new Set([
            "lib/requests/statusCounts.ts",
            "tests/unit/requests/statusCounts.test.ts",
          ]);
          const extra = files.filter((file) => !allowed.has(file));
          if (extra.length) throw new Error(`unexpected files: ${extra.join(", ")}`);
          if (!existsSync(modulePath)) throw new Error("module missing");
          if (!existsSync(testPath)) throw new Error("test missing");
        });

        return results;
      },
    },
  };
}
