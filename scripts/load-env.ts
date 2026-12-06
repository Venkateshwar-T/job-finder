import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

function parseEnvLine(rawLine: string): [string, string] | null {
  let line = rawLine.trim();
  if (!line || line.startsWith("#")) {
    return null;
  }

  if (line.startsWith("export ")) {
    line = line.slice("export ".length).trimStart();
  }

  const eqIndex = line.indexOf("=");
  if (eqIndex <= 0) {
    return null;
  }

  const key = line.slice(0, eqIndex).trim();
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
    return null;
  }

  let value = line.slice(eqIndex + 1).trim();
  if (!value) {
    return [key, ""];
  }

  const quote = value[0];
  if ((quote === '"' || quote === "'") && value.length >= 2) {
    const closingIndex = value.indexOf(quote, 1);
    if (closingIndex !== -1) {
      let inner = value.slice(1, closingIndex);
      if (quote === '"') {
        inner = inner
          .replace(/\\n/g, "\n")
          .replace(/\\r/g, "\r")
          .replace(/\\t/g, "\t")
          .replace(/\\"/g, '"')
          .replace(/\\\\/g, "\\");
      }
      return [key, inner];
    }
  }

  // Strip inline comment on unquoted values: `KEY=val # comment`
  const commentMatch = /\s+#/.exec(value);
  if (commentMatch) {
    value = value.slice(0, commentMatch.index).trimEnd();
  }

  return [key, value];
}

/**
 * Loads `.env.local` and `.env` (in that priority order) into `process.env`
 * without overriding variables already defined in the process environment.
 */
export function loadEnvFiles(cwd: string = process.cwd()): void {
  for (const filename of [".env.local", ".env"]) {
    const filePath = resolve(cwd, filename);
    if (!existsSync(filePath)) {
      continue;
    }

    const content = readFileSync(filePath, "utf8");
    for (const line of content.split(/\r?\n/)) {
      const parsed = parseEnvLine(line);
      if (!parsed) {
        continue;
      }
      const [key, value] = parsed;
      if (process.env[key] === undefined) {
        process.env[key] = value;
      }
    }
  }
}
