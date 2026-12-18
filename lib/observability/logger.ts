/**
 * Structured logging.
 *
 * Rules enforced here:
 *  - No raw personal data. Known sensitive keys are redacted automatically and
 *    `safeMeta()` drops anything that is not explicitly allow listed.
 *  - Every log line carries a component and, where available, a request id.
 *  - Tests run at level "silent" so that assertions stay readable.
 */
import pino, { type Logger, type LoggerOptions } from "pino";

import { env, type AppEnv } from "@/lib/config/env";

const REDACTED = "[redacted]";

/**
 * Keys that must never appear in logs, regardless of nesting depth.
 * pino applies these paths before serialisation.
 */
const SENSITIVE_KEYS = [
  "email",
  "emailAddress",
  "password",
  "token",
  "tokenHash",
  "sessionToken",
  "secret",
  "apiKey",
  "authorization",
  "cookie",
  "name",
  "fullName",
  "legalName",
  "phone",
  "address",
  "postalAddress",
  "valueEnc",
  "value",
  "body",
  "subject",
  "identifiers",
  // Auth.js debug messages can embed URLs or identifiers.
  "authMessage",
  // Environment secret names, so a logged config object is censored at any depth.
  "AUTH_SECRET",
  "ENCRYPTION_KEYS",
  "ENCRYPTION_ACTIVE_KEY_ID",
  "BLIND_INDEX_KEY",
  "DATABASE_URL",
  "TEST_DATABASE_URL",
  "RESEND_API_KEY",
  "RESEND_WEBHOOK_SECRET",
  "CRON_SECRET",
  "METRICS_TOKEN",
  "S3_ACCESS_KEY_ID",
  "S3_SECRET_ACCESS_KEY",
  "connectionString",
  "dsn",
] as const;

const SENSITIVE_KEY_SET = new Set(SENSITIVE_KEYS.map((key) => key.toLowerCase()));

const REDACT_PATHS = [
  ...SENSITIVE_KEYS,
  ...SENSITIVE_KEYS.map((key) => `*.${key}`),
  "req.headers.authorization",
  "req.headers.cookie",
];

const sanitizedErrors = new WeakSet<object>();

function redactDeep(value: unknown, seen = new WeakSet<object>()): unknown {
  if (!value || typeof value !== "object") return value;
  if (value instanceof Error) return safeError(value);
  if (sanitizedErrors.has(value)) return value;
  if (value instanceof Date || value instanceof RegExp) return value;
  if (seen.has(value)) return "[circular]";
  seen.add(value);
  if (Array.isArray(value)) {
    return value.map((item) => redactDeep(item, seen));
  }
  const output: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_SET.has(key.toLowerCase())) {
      output[key] = REDACTED;
    } else if (entry && typeof entry === "object") {
      output[key] = redactDeep(entry, seen);
    } else {
      output[key] = entry;
    }
  }
  return output;
}

export function shouldUsePrettyTransport(config: {
  APP_ENV: AppEnv["APP_ENV"];
  NODE_ENV: AppEnv["NODE_ENV"];
}): boolean {
  // pino-pretty is a local-dev convenience and a devDependency. Docker compose
  // and CI e2e run NODE_ENV=production with APP_ENV=development; pretty
  // transport would crash those processes if the package is omitted.
  return config.APP_ENV === "development" && config.NODE_ENV === "development";
}

export function buildLoggerOptions(diagnostic = false): LoggerOptions {
  const base: LoggerOptions = {
    level: diagnostic ? "info" : env.LOG_LEVEL,
    redact: { paths: REDACT_PATHS, censor: REDACTED },
    base: { app: "brokermogger", appEnv: diagnostic ? "unvalidated" : env.APP_ENV },
    timestamp: pino.stdTimeFunctions.isoTime,
    serializers: { err: safeError, error: safeError },
    formatters: {
      level(label) {
        return { level: label };
      },
      log(object) {
        return redactDeep(object) as Record<string, unknown>;
      },
    },
  };

  if (!diagnostic && shouldUsePrettyTransport(env)) {
    return {
      ...base,
      transport: {
        target: "pino-pretty",
        options: {
          colorize: true,
          translateTime: "HH:MM:ss.l",
          ignore: "pid,hostname,app",
        },
      },
    };
  }

  return base;
}

/** Error messages/stacks can contain SQL parameters, tokens or provider bodies. */
export function safeError(error: unknown): Record<string, unknown> {
  if (!error || typeof error !== "object") return { type: "Error" };
  if (sanitizedErrors.has(error)) return error as Record<string, unknown>;
  const name =
    "name" in error &&
    typeof error.name === "string" &&
    /^[A-Za-z][A-Za-z0-9_]{0,60}$/.test(error.name)
      ? error.name
      : "Error";
  const code =
    "code" in error &&
    typeof error.code === "string" &&
    /^[A-Z0-9_]{1,80}$/.test(error.code)
      ? error.code
      : undefined;
  const result = { type: name, ...(code ? { code } : {}) };
  sanitizedErrors.add(result);
  return result;
}

let rootLogger: Logger | undefined;

function getRootLogger(): Logger {
  rootLogger ??= pino(buildLoggerOptions());
  return rootLogger;
}

export function createLogger(
  component: string,
  bindings: Record<string, unknown> = {},
  options: {
    /** One-off CLI startup only: creates a separate logger per call; never use in request or worker loops. */
    diagnostic?: boolean;
  } = {}
): Logger {
  // CLI startup diagnostics must work before full environment validation. Keep
  // the same redaction/error serializers, without reconfiguring runtime logging.
  if (options.diagnostic)
    return pino(buildLoggerOptions(true)).child({ component, ...bindings });
  return getRootLogger().child({ component, ...bindings });
}

export const logger: Logger = new Proxy({} as Logger, {
  get(_target, property: string | symbol) {
    const value = getRootLogger()[property as keyof Logger];
    return typeof value === "function" ? value.bind(getRootLogger()) : value;
  },
});

/**
 * Allow list based metadata builder. Only primitive values survive and strings
 * are truncated, so an accidental identifier never ends up in the log stream.
 */
export function safeMeta(
  input: Record<string, unknown>,
  allowedKeys: readonly string[]
): Record<string, unknown> {
  const output: Record<string, unknown> = {};

  for (const key of allowedKeys) {
    const value = input[key];
    if (value === undefined || value === null) continue;

    if (typeof value === "string") {
      output[key] = value.length > 200 ? `${value.slice(0, 200)}...` : value;
    } else if (
      typeof value === "number" ||
      typeof value === "boolean" ||
      value instanceof Date
    ) {
      output[key] = value;
    } else if (Array.isArray(value) && value.every((item) => typeof item === "string")) {
      output[key] = value
        .slice(0, 20)
        .map((item) => (item.length > 200 ? `${item.slice(0, 200)}...` : item));
    }
  }

  return output;
}
