/**
 * Vercel runs api/*.js in plain Node. Vite can import .ts from those
 * handlers, so a bundler test stays green while production returns
 * FUNCTION_INVOCATION_FAILED. This loads the two routes that crashed
 * after the symbol-count change, with no transform step.
 */

import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function javascriptUnder(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) files.push(...javascriptUnder(full));
    else if (entry.endsWith(".js")) files.push(full);
  }
  return files;
}

describe("api handlers load in plain Node", () => {
  it("does not import a TypeScript file from api JavaScript", () => {
    const offenders = javascriptUnder(path.join(root, "api")).filter(file => {
      const source = readFileSync(file, "utf8");
      return /(?:from|import)\s*(?:\(\s*)?["'][^"']+\.ts["']/.test(source);
    }).map(file => path.relative(root, file));
    expect(offenders).toEqual([]);
  });

  it("imports the scan routes with node --input-type=module", () => {
    execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        "await import('./api/beta/scans.js'); await import('./api/beta/symbol-counts.js')",
      ],
      { cwd: root, encoding: "utf8", stdio: "pipe" },
    );
  });
});
