import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Loads key=value pairs from .env.local (and .env) into process.env
 * without overriding variables already present in the shell environment.
 * Never logs values.
 */
export function loadLocalEnv(cwd = process.cwd()) {
  const candidates = [resolve(cwd, ".env.local"), resolve(cwd, ".env")];
  for (const filePath of candidates) {
    if (!existsSync(filePath)) continue;
    let raw;
    try {
      raw = readFileSync(filePath, "utf8");
    } catch {
      continue;
    }
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
      if (process.env[key] !== undefined && process.env[key] !== "") continue;
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
        (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
      ) {
        val = val.slice(1, -1);
      }
      process.env[key] = val;
    }
  }
}

export function getYouApiKey() {
  return (
    process.env.YDC_API_KEY?.trim() ||
    process.env.YOU_API_KEY?.trim() ||
    ""
  );
}
