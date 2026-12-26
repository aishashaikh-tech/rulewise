import { appendFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";

const LOG_DIR = resolve(process.cwd(), "logs");
const LOG_FILE = resolve(LOG_DIR, "engine-events.jsonl");
let dirReady = false;

/**
 * Appends a strictly secret-free, PII-free endpoint summary record to logs/engine-events.jsonl.
 * Never logs API keys, emails, passwords, cookies, authorization headers, URLs, or queries.
 */
export function logEndpointSummary({
  endpoint,
  status,
  ms,
  count = null,
  date = null,
  warnings = [],
  bytes = 0,
  errorCode = null,
}) {
  if (process.env.ENGINE_DISABLE_LOGS === "1") return;
  try {
    if (!dirReady) {
      mkdirSync(LOG_DIR, { recursive: true });
      dirReady = true;
    }
    const record = {
      ts: new Date().toISOString(),
      endpoint: String(endpoint || ""),
      status: Number(status || 0),
      ms: Math.max(0, Math.round(Number(ms || 0))),
      ...(count !== null && { count }),
      ...(date !== null && { date }),
      ...(Array.isArray(warnings) && warnings.length > 0 && {
        warnings: warnings.map((w) => String(w.code || "other")),
      }),
      bytes: Number(bytes || 0),
      ...(errorCode && { errorCode: String(errorCode) }),
    };
    appendFileSync(LOG_FILE, `${JSON.stringify(record)}\n`, "utf8");
  } catch {
    // Logging must never break engine responses
  }
}
