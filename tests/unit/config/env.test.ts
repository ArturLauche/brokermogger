import { afterEach, describe, expect, it, vi } from "vitest";

import { getEnv, resetEnvCacheForTests } from "@/lib/config/env";
import { randomBytes } from "node:crypto";

afterEach(() => {
  vi.unstubAllEnvs();
  resetEnvCacheForTests();
});

describe("environment cross-field checks", () => {
  it("refuses the build bypass at runtime", () => {
    vi.stubEnv("SKIP_ENV_VALIDATION", "true");
    vi.stubEnv("NEXT_PHASE", "phase-production-server");
    resetEnvCacheForTests();
    expect(() => getEnv()).toThrow(/only.*compil/i);
  });

  it.each([
    "bad.id:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
    "v1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=,v1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
    "v1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=!!!",
  ])("refuses malformed or ambiguous encryption keys", (keys) => {
    vi.stubEnv("ENCRYPTION_KEYS", keys);
    resetEnvCacheForTests();
    expect(() => getEnv()).toThrow(/ENCRYPTION_KEYS/);
  });

  it("refuses decoded example keys in production", () => {
    vi.stubEnv("APP_ENV", "production");
    vi.stubEnv("APP_BASE_URL", "https://privacy.example.org");
    vi.stubEnv("AUTH_SECRET", randomBytes(32).toString("base64"));
    vi.stubEnv("EMAIL_PROVIDER", "sandbox");
    vi.stubEnv("EMAIL_SANDBOX_REDIRECT_TO", "sandbox@example.org");
    vi.stubEnv("STORAGE_BACKEND", "local");
    vi.stubEnv("TRUSTED_PROXY_IP_HEADER", "x-real-ip");
    vi.stubEnv("ENCRYPTION_KEYS", "v1:ZGV2LW9ubHkta2V5LWRvLW5vdC11c2UtaW4tcHJvZAA=");
    resetEnvCacheForTests();
    expect(() => getEnv()).toThrow(/example|test|placeholder/);
  });

  it("accepts the CI e2e combination: Node production, APP_ENV development, mock email", () => {
    vi.stubEnv("APP_ENV", "development");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("EMAIL_PROVIDER", "mock");
    vi.stubEnv("STORAGE_BACKEND", "memory");
    vi.stubEnv("ALLOW_EXTERNAL_SENDING", "false");
    resetEnvCacheForTests();

    const parsed = getEnv();
    expect(parsed.isProduction).toBe(false);
    expect(parsed.NODE_ENV).toBe("production");
    expect(parsed.EMAIL_PROVIDER).toBe("mock");
  });

  it("refuses mock email when APP_ENV is production", () => {
    vi.stubEnv("APP_ENV", "production");
    vi.stubEnv("APP_BASE_URL", "https://example.invalid");
    vi.stubEnv("AUTH_SECRET", "production-auth-secret-value-32chars!");
    vi.stubEnv("EMAIL_PROVIDER", "mock");
    vi.stubEnv("STORAGE_BACKEND", "local");
    resetEnvCacheForTests();

    expect(() => getEnv()).toThrow(/EMAIL_PROVIDER=mock is not allowed in production/);
  });

  it("refuses memory storage when APP_ENV is production", () => {
    vi.stubEnv("APP_ENV", "production");
    vi.stubEnv("APP_BASE_URL", "https://example.invalid");
    vi.stubEnv("AUTH_SECRET", "production-auth-secret-value-32chars!");
    vi.stubEnv("EMAIL_PROVIDER", "sandbox");
    vi.stubEnv("EMAIL_SANDBOX_REDIRECT_TO", "sandbox@example.invalid");
    vi.stubEnv("STORAGE_BACKEND", "memory");
    resetEnvCacheForTests();

    expect(() => getEnv()).toThrow(/STORAGE_BACKEND=memory is not allowed in production/);
  });

  it("refuses http APP_BASE_URL when APP_ENV is production", () => {
    vi.stubEnv("APP_ENV", "production");
    vi.stubEnv("APP_BASE_URL", "http://example.invalid");
    vi.stubEnv("AUTH_SECRET", "production-auth-secret-value-32chars!");
    vi.stubEnv("EMAIL_PROVIDER", "sandbox");
    vi.stubEnv("EMAIL_SANDBOX_REDIRECT_TO", "sandbox@example.invalid");
    vi.stubEnv("STORAGE_BACKEND", "local");
    resetEnvCacheForTests();

    expect(() => getEnv()).toThrow(/APP_BASE_URL must use https in production/);
  });
});

function productionConfiguration() {
  vi.stubEnv("APP_ENV", "production");
  vi.stubEnv("APP_BASE_URL", "https://privacy.example.org");
  vi.stubEnv("AUTH_SECRET", randomBytes(32).toString("base64"));
  vi.stubEnv("EMAIL_PROVIDER", "sandbox");
  vi.stubEnv("EMAIL_SANDBOX_REDIRECT_TO", "sandbox@example.org");
  vi.stubEnv("STORAGE_BACKEND", "local");
  vi.stubEnv("ENCRYPTION_KEYS", `v1:${randomBytes(32).toString("base64")}`);
  vi.stubEnv("BLIND_INDEX_KEY", randomBytes(32).toString("base64"));
  vi.stubEnv("TRUSTED_PROXY_IP_HEADER", "none");
  vi.stubEnv("ALLOW_SHARED_AUTH_NETWORK_BUCKET", "false");
  vi.stubEnv("RATE_LIMIT_ENABLED", "true");
  resetEnvCacheForTests();
}

it("rejects unattributed production login unless shared-bucket use is acknowledged", () => {
  productionConfiguration();
  expect(() => getEnv()).toThrow(/ALLOW_SHARED_AUTH_NETWORK_BUCKET/);
});

it("permits an explicitly acknowledged private production shared bucket", () => {
  productionConfiguration();
  vi.stubEnv("ALLOW_SHARED_AUTH_NETWORK_BUCKET", "true");
  expect(getEnv().TRUSTED_PROXY_IP_HEADER).toBe("none");
});

it("accepts production attribution selected for an independently verified ingress", () => {
  productionConfiguration();
  vi.stubEnv("TRUSTED_PROXY_IP_HEADER", "x-real-ip");
  expect(getEnv().TRUSTED_PROXY_IP_HEADER).toBe("x-real-ip");
});

it("never permits disabled production abuse controls, including private instances", () => {
  productionConfiguration();
  vi.stubEnv("ALLOW_SHARED_AUTH_NETWORK_BUCKET", "true");
  vi.stubEnv("RATE_LIMIT_ENABLED", "false");
  expect(() => getEnv()).toThrow(/RATE_LIMIT_ENABLED/);
});

it("trims trailing slashes from APP_BASE_URL and rejects embedded credentials", () => {
  productionConfiguration();
  vi.stubEnv("TRUSTED_PROXY_IP_HEADER", "x-real-ip");
  vi.stubEnv("APP_BASE_URL", "https://privacy.example.org///");
  expect(getEnv().APP_BASE_URL).toBe("https://privacy.example.org");

  vi.stubEnv("APP_BASE_URL", "https://user:pass@privacy.example.org");
  resetEnvCacheForTests();
  expect(() => getEnv()).toThrow(/embedded credentials/i);
});

it("rejects short or placeholder CRON_SECRET and METRICS_TOKEN in production", () => {
  productionConfiguration();
  vi.stubEnv("TRUSTED_PROXY_IP_HEADER", "x-real-ip");
  vi.stubEnv("CRON_SECRET", "short-secret");
  expect(() => getEnv()).toThrow(/CRON_SECRET/);

  productionConfiguration();
  vi.stubEnv("TRUSTED_PROXY_IP_HEADER", "x-real-ip");
  vi.stubEnv("METRICS_TOKEN", "replace-me-with-something-over-32-chars!!");
  expect(() => getEnv()).toThrow(/METRICS_TOKEN/);
});

it("enforces HTTPS, rate limits and strong secrets in staging when live email sending is enabled", () => {
  vi.stubEnv("APP_ENV", "staging");
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("APP_BASE_URL", "http://staging.example.org");
  vi.stubEnv("AUTH_SECRET", "short");
  vi.stubEnv("EMAIL_PROVIDER", "resend");
  vi.stubEnv("RESEND_API_KEY", "re_test_key");
  vi.stubEnv("ALLOW_EXTERNAL_SENDING", "true");
  vi.stubEnv("RATE_LIMIT_ENABLED", "false");
  resetEnvCacheForTests();
  expect(() => getEnv()).toThrow(/RATE_LIMIT_ENABLED|https|AUTH_SECRET/);
});

it("accepts an unconfigured receiving domain from the example environment", () => {
  vi.stubEnv("RESEND_RECEIVING_DOMAIN", "");
  resetEnvCacheForTests();
  expect(getEnv().RESEND_RECEIVING_DOMAIN).toBeFalsy();
});

it("refuses a short AUTH_SECRET in staging even without live email sending", () => {
  vi.stubEnv("APP_ENV", "staging");
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("AUTH_SECRET", "a".repeat(20));
  resetEnvCacheForTests();
  expect(() => getEnv()).toThrow(/AUTH_SECRET must be at least 32/);
});

it("refuses placeholder AUTH_SECRET patterns outside development", () => {
  vi.stubEnv("APP_ENV", "staging");
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("AUTH_SECRET", `test-${"x".repeat(40)}`);
  resetEnvCacheForTests();
  expect(() => getEnv()).toThrow(/placeholder/);
});

it("keeps the permissive schema floor in development so local setups keep booting", () => {
  vi.stubEnv("APP_ENV", "development");
  vi.stubEnv("AUTH_SECRET", "a".repeat(16));
  resetEnvCacheForTests();
  expect(getEnv().AUTH_SECRET).toBe("a".repeat(16));
});
