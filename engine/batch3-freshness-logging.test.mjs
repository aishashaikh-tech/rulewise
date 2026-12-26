import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { runFindSearch } from "./search.mjs";
import { logEndpointSummary } from "./logger.mjs";

test("Batch 3: dual-freshness You.com query merges year-filtered candidates and ranks newer edition first", async () => {
  const prevKey = process.env.YDC_API_KEY;
  const origFetch = globalThis.fetch;
  process.env.YDC_API_KEY = "test-ydc-key-secret";

  const seenBodies = [];
  globalThis.fetch = async (_, opts) => {
    const body = JSON.parse(opts.body);
    seenBodies.push(body);
    if (body.freshness === "year") {
      return new Response(
        JSON.stringify({
          results: {
            web: [
              {
                url: "https://conf.example/2026/schedule",
                title: "Systems Conference 2026",
                description: "Systems conference 2026 schedule.",
                page_age: "2026-10-15T00:00:00",
              },
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    return new Response(
      JSON.stringify({
        results: {
          web: [
            {
              url: "https://conf.example/2019/schedule",
              title: "Systems Conference 2019",
              description: "Systems conference 2019 schedule.",
              page_age: "2019-05-01T00:00:00",
            },
          ],
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  try {
    const res = await runFindSearch({
      query: "Systems Conference schedule",
      role: null,
      freshness: null,
    });
    assert.equal(seenBodies.length, 2, "expected base + year-freshness You.com queries");
    assert.ok(seenBodies.some((b) => b.freshness === "year"));
    assert.equal(res.results[0].url, "https://conf.example/2026/schedule");
  } finally {
    globalThis.fetch = origFetch;
    if (prevKey === undefined) delete process.env.YDC_API_KEY;
    else process.env.YDC_API_KEY = prevKey;
  }
});

test("Batch 3: logEndpointSummary writes valid JSONL with zero secrets, queries, or URLs", () => {
  const logPath = resolve(process.cwd(), "logs", "engine-events.jsonl");
  if (existsSync(logPath)) rmSync(logPath);

  logEndpointSummary({
    endpoint: "/inspect",
    status: 200,
    ms: 42.3,
    count: 12,
    date: "2026-12-22",
    warnings: [{ code: "outdated", detail: "secret-detail-should-not-appear" }],
    bytes: 2048,
  });

  const raw = readFileSync(logPath, "utf8").trim();
  const parsed = JSON.parse(raw.split("\n").pop());
  assert.equal(parsed.endpoint, "/inspect");
  assert.equal(parsed.status, 200);
  assert.equal(parsed.count, 12);
  assert.equal(parsed.date, "2026-12-22");
  assert.deepEqual(parsed.warnings, ["outdated"]);
  assert.equal(raw.includes("secret-detail-should-not-appear"), false);
  assert.equal("query" in parsed, false);
  assert.equal("url" in parsed, false);
  assert.equal("account" in parsed, false);
});
