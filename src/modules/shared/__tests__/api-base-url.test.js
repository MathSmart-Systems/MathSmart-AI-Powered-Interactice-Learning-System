/**
 * Where the API is, with and without a configured address.
 *
 * Locally the configured address is used and validated as before. On Vercel
 * same-origin requests use the browser's relative API path and the server's
 * trusted Vercel hosts, never an address a request supplies.
 */

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";

import {
  SAME_ORIGIN_API_PATH,
  apiBaseUrlFrom,
  sameOriginApiBaseUrl,
  trimmedBaseUrl,
  trustedDeploymentHost,
} from "../../../lib/api/base-url.js";
import { secureApiBaseUrl } from "../utils/api-url.js";

const SYSTEM_ENV_KEYS = ["VERCEL_URL", "VERCEL_ENV", "VERCEL_PROJECT_PRODUCTION_URL"];
const ORIGINAL_SYSTEM_ENV = Object.fromEntries(SYSTEM_ENV_KEYS.map((key) => [key, process.env[key]]));

beforeEach(() => {
  for (const key of SYSTEM_ENV_KEYS) delete process.env[key];
});

afterEach(() => {
  for (const key of SYSTEM_ENV_KEYS) {
    if (ORIGINAL_SYSTEM_ENV[key] === undefined) delete process.env[key];
    else process.env[key] = ORIGINAL_SYSTEM_ENV[key];
  }
  delete globalThis.window;
});

describe("the API address", () => {
  it("uses a configured address, through the caller's own rule", () => {
    assert.equal(apiBaseUrlFrom(" http://127.0.0.1:8000/api/v1/ ", trimmedBaseUrl), "http://127.0.0.1:8000/api/v1");
    assert.equal(apiBaseUrlFrom("https://evil.example/api/v1", secureApiBaseUrl), null);
  });

  it("in the browser, with nothing configured, is the same-origin path", () => {
    globalThis.window = {};
    assert.equal(apiBaseUrlFrom(undefined, trimmedBaseUrl), SAME_ORIGIN_API_PATH);
    assert.equal(apiBaseUrlFrom("", secureApiBaseUrl), "/api/v1");
  });

  it("on the server, is the current deployment and nothing else", () => {
    process.env.VERCEL_URL = "mathsmart-git-main-team.vercel.app";
    assert.equal(sameOriginApiBaseUrl(), "https://mathsmart-git-main-team.vercel.app/api/v1");
    assert.equal(apiBaseUrlFrom(undefined, secureApiBaseUrl), "https://mathsmart-git-main-team.vercel.app/api/v1");
  });

  it("resolves an explicitly configured same-origin path for server requests", () => {
    process.env.VERCEL_URL = "mathsmart-git-main-team.vercel.app";
    for (const validate of [secureApiBaseUrl, trimmedBaseUrl]) {
      assert.equal(apiBaseUrlFrom(" /api/v1/ ", validate), "https://mathsmart-git-main-team.vercel.app/api/v1");
    }
  });

  it("keeps an explicitly configured same-origin path relative in the browser", () => {
    globalThis.window = { location: { origin: "https://mathsmart.example" } };
    assert.equal(apiBaseUrlFrom("/api/v1", secureApiBaseUrl), "/api/v1");
    assert.equal(apiBaseUrlFrom("https://mathsmart.example/api/v1/", secureApiBaseUrl), "/api/v1");
  });

  it("rejects a relative server address when no trusted deployment host exists", () => {
    delete process.env.VERCEL_URL;
    assert.equal(apiBaseUrlFrom("/api/v1", secureApiBaseUrl), null);
  });

  it("uses the canonical project host for production server requests", () => {
    process.env.VERCEL_ENV = "production";
    process.env.VERCEL_URL = "mathsmart-deployment-team.vercel.app";
    process.env.VERCEL_PROJECT_PRODUCTION_URL = "mathsmart.example";
    for (const configured of [undefined, "/api/v1", "https://mathsmart.example/api/v1"]) {
      assert.equal(apiBaseUrlFrom(configured, secureApiBaseUrl), "https://mathsmart.example/api/v1");
    }
    assert.equal(
      apiBaseUrlFrom("https://mathsmart-deployment-team.vercel.app/api/v1", secureApiBaseUrl),
      "https://mathsmart-deployment-team.vercel.app/api/v1",
    );
  });

  it("keeps preview server requests isolated from the production host", () => {
    process.env.VERCEL_ENV = "preview";
    process.env.VERCEL_URL = "mathsmart-preview-team.vercel.app";
    process.env.VERCEL_PROJECT_PRODUCTION_URL = "mathsmart.example";
    assert.equal(apiBaseUrlFrom(undefined, secureApiBaseUrl), "https://mathsmart-preview-team.vercel.app/api/v1");
    assert.equal(apiBaseUrlFrom("/api/v1", secureApiBaseUrl), "https://mathsmart-preview-team.vercel.app/api/v1");
    assert.equal(apiBaseUrlFrom("https://mathsmart.example/api/v1", secureApiBaseUrl), null);
  });

  it("ignores a malformed canonical host and uses the generated deployment host", () => {
    process.env.VERCEL_ENV = "production";
    process.env.VERCEL_URL = "mathsmart-deployment-team.vercel.app";
    for (const host of ["https://mathsmart.example", "mathsmart.example/path", "mathsmart.example:443", "user@mathsmart.example"]) {
      process.env.VERCEL_PROJECT_PRODUCTION_URL = host;
      assert.equal(apiBaseUrlFrom("/api/v1", secureApiBaseUrl), "https://mathsmart-deployment-team.vercel.app/api/v1", host);
    }
  });

  it("fails safe when there is no trusted deployment host", () => {
    delete process.env.VERCEL_URL;
    assert.equal(sameOriginApiBaseUrl(), null);
    for (const bad of ["evil.example/path", "evil.example:8080", "https://evil.example", "localhost", "a b.c"]) {
      process.env.VERCEL_URL = bad;
      assert.equal(trustedDeploymentHost(), null, bad);
      assert.equal(sameOriginApiBaseUrl(), null, bad);
    }
  });
});

describe("secureApiBaseUrl", () => {
  it("accepts the same-origin path", () => {
    assert.equal(secureApiBaseUrl("/api/v1"), "/api/v1");
    assert.equal(secureApiBaseUrl("/api/v1/"), "/api/v1");
    assert.equal(secureApiBaseUrl("/somewhere-else"), null);
  });

  it("accepts HTTPS only to an approved host or the current deployment", () => {
    process.env.VERCEL_URL = "mathsmart.vercel.app";
    assert.equal(secureApiBaseUrl("https://mathsmart.vercel.app/api/v1"), "https://mathsmart.vercel.app/api/v1");
    assert.equal(secureApiBaseUrl("https://api.mathsmart.test/api/v1"), "https://api.mathsmart.test/api/v1");
    assert.equal(secureApiBaseUrl("https://attacker.example/api/v1"), null);
    assert.equal(secureApiBaseUrl("http://mathsmart.vercel.app/api/v1"), null);
  });

  it("with no deployment, trusts no extra host", () => {
    delete process.env.VERCEL_URL;
    assert.equal(secureApiBaseUrl("https://mathsmart.vercel.app/api/v1"), null);
    assert.equal(secureApiBaseUrl("http://localhost:8000/api/v1"), "http://localhost:8000/api/v1");
  });

  it("normalizes only the browser's own HTTPS API origin", () => {
    process.env.VERCEL_URL = "mathsmart.example";
    globalThis.window = { location: { origin: "https://mathsmart.example" } };
    assert.equal(secureApiBaseUrl("https://mathsmart.example/api/v1"), "/api/v1");
    for (const value of [
      "https://attacker.example/api/v1",
      "https://mathsmart.example.attacker.example/api/v1",
      "https://mathsmart.example:444/api/v1",
      "http://mathsmart.example/api/v1",
      "https://mathsmart.example/other",
      "https://user:password@mathsmart.example/api/v1",
      "https://mathsmart.example/api/v1?redirect=other",
      "https://mathsmart.example/api/v1#fragment",
    ]) {
      assert.equal(secureApiBaseUrl(value), null, value);
    }
  });

  it("rejects userinfo even on otherwise trusted hosts", () => {
    process.env.VERCEL_ENV = "production";
    process.env.VERCEL_URL = "mathsmart-deployment-team.vercel.app";
    process.env.VERCEL_PROJECT_PRODUCTION_URL = "mathsmart.example";
    for (const host of ["api.mathsmart.test", "mathsmart-deployment-team.vercel.app", "mathsmart.example"]) {
      assert.equal(secureApiBaseUrl(`https://user:password@${host}/api/v1`), null);
    }
  });
});
