import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadEnvFiles } from "../load-env";

describe("loadEnvFiles", () => {
  const tempDirs: string[] = [];
  const createdEnvKeys: string[] = [];
  const originalValues = new Map<string, string | undefined>();

  function trackEnvKey(key: string) {
    if (!originalValues.has(key)) {
      originalValues.set(key, process.env[key]);
      createdEnvKeys.push(key);
    }
  }

  afterEach(() => {
    for (const key of createdEnvKeys) {
      const original = originalValues.get(key);
      if (original === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = original;
      }
    }
    createdEnvKeys.length = 0;
    originalValues.clear();

    for (const dir of tempDirs) {
      rmSync(dir, { recursive: true, force: true });
    }
    tempDirs.length = 0;
  });

  it("loads .env and .env.local without overwriting existing process.env variables", () => {
    const dir = mkdtempSync(join(tmpdir(), "job-finder-env-"));
    tempDirs.push(dir);

    trackEnvKey("TEST_EXISTING_SHELL_VAR");
    trackEnvKey("TEST_LOCAL_OVERRIDE_VAR");
    trackEnvKey("TEST_DOTENV_ONLY_VAR");
    trackEnvKey("TEST_QUOTED_VAR");
    trackEnvKey("TEST_EXPORT_VAR");

    delete process.env.TEST_LOCAL_OVERRIDE_VAR;
    delete process.env.TEST_DOTENV_ONLY_VAR;
    delete process.env.TEST_QUOTED_VAR;
    delete process.env.TEST_EXPORT_VAR;
    process.env.TEST_EXISTING_SHELL_VAR = "from-shell";

    writeFileSync(
      join(dir, ".env"),
      [
        "# Comment line",
        "TEST_EXISTING_SHELL_VAR=from-dotenv",
        "TEST_LOCAL_OVERRIDE_VAR=from-dotenv",
        "TEST_DOTENV_ONLY_VAR=dotenv-value # inline comment",
        'TEST_QUOTED_VAR="hello\\nworld"',
      ].join("\n"),
      "utf8",
    );

    writeFileSync(
      join(dir, ".env.local"),
      [
        "TEST_EXISTING_SHELL_VAR=from-env-local",
        "TEST_LOCAL_OVERRIDE_VAR=from-env-local",
        "export TEST_EXPORT_VAR='single quoted'",
      ].join("\n"),
      "utf8",
    );

    loadEnvFiles(dir);

    expect(process.env.TEST_EXISTING_SHELL_VAR).toBe("from-shell");
    expect(process.env.TEST_LOCAL_OVERRIDE_VAR).toBe("from-env-local");
    expect(process.env.TEST_DOTENV_ONLY_VAR).toBe("dotenv-value");
    expect(process.env.TEST_QUOTED_VAR).toBe("hello\nworld");
    expect(process.env.TEST_EXPORT_VAR).toBe("single quoted");
  });

  it("no-ops cleanly when neither .env nor .env.local exists", () => {
    const emptyDir = mkdtempSync(join(tmpdir(), "job-finder-empty-"));
    tempDirs.push(emptyDir);
    expect(() => loadEnvFiles(emptyDir)).not.toThrow();
  });
});
