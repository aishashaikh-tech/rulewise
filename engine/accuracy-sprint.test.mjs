import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { parseDocument } from "./parser.mjs";
import { looksLikeLoginPage } from "./http-client.mjs";
import { rankSearchCandidates } from "./search.mjs";
import { handleInspect, handleOpen } from "./handlers.mjs";

const NOW_MS = Date.parse("2026-12-27T00:00:00Z");

test("Batch 1: Markdown documents split into headings and table slices instead of giant blobs", () => {
  const md = [
    "# Best Buy FY2025 Filing",
    "Published 2025-03-19",
    "",
    "## Consolidated Balance Sheets",
    "| Metric | FY2025 | FY2024 |",
    "| --- | --- | --- |",
    "| Net property and equipment | 2,186 | 2,260 |",
    "| Total assets | 15,820 | 14,967 |",
    "",
    "## Risk Factors",
    "Supply chain and macroeconomic risks. ".repeat(40),
  ].join("\n");

  const doc = parseDocument({
    url: "https://example.org/bestbuy.md",
    body: md,
    contentType: "text/plain",
  });
  const tbl = doc.slices.find((s) => s.kind === "table");
  assert.ok(tbl, "expected Markdown pipe table extracted as table slice");
  assert.ok(tbl.title.includes("Consolidated Balance Sheets"));
  assert.ok(tbl.content.includes("2,186") && tbl.content.includes("15,820"));
  assert.equal(tbl.date, "2025-03-19");
});

test("Batch 1: 10-K bold table header + exact metric bigram beats verbose Risk Factors prose", async () => {
  const verboseRisk = Array.from(
    { length: 25 },
    () => "Risk factors: assets and property and equipment values may fluctuate with market demand.",
  ).join(" ");
  const html = `
    <html><body>
      <main>
        <h2>Item 1A. Risk Factors</h2>
        <p>${verboseRisk}</p>
        <p><b>CONSOLIDATED BALANCE SHEETS</b></p>
        <p>(in millions)</p>
        <table>
          <tr><th>Metric</th><th>FY2025</th></tr>
          <tr><td>Net property and equipment</td><td>2,186</td></tr>
          <tr><td>Total assets</td><td>15,820</td></tr>
        </table>
      </main>
    </body></html>
  `;
  const prevAllow = process.env.ENGINE_ALLOW_LOOPBACK;
  process.env.ENGINE_ALLOW_LOOPBACK = "1";
  const srv = http.createServer((_, res) => {
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end(html);
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${srv.address().port}/10k`;

  try {
    const ins = await handleInspect({
      contract: "agent-search/1",
      url,
      query: "net property and equipment total assets",
    });
    assert.equal(ins.outline[0].kind, "table", "financial table must outrank repetitive prose");
    assert.ok(ins.outline[0].title.includes("CONSOLIDATED BALANCE SHEETS"));
    const op = await handleOpen({ contract: "agent-search/1", url, slice_id: ins.outline[0].slice_id });
    assert.ok(op.content.includes("Net property and equipment | 2,186"));
    assert.ok(op.content.includes("Total assets | 15,820"));
  } finally {
    srv.close();
    if (prevAllow === undefined) delete process.env.ENGINE_ALLOW_LOOPBACK;
    else process.env.ENGINE_ALLOW_LOOPBACK = prevAllow;
  }
});

test("Batch 1: standalone chart <img> outside <figure> and Chart.js type:'bar' script are captured", () => {
  const html = `
    <html><body>
      <img src="/charts/inv.png" alt="Quarterly Inventory Trend Chart 2025" />
      <canvas id="q-chart" aria-label="Quarterly Revenue"></canvas>
      <script>
        const cfg = { type: 'bar', data: { labels: ['Q1', 'Q2'], datasets: [{ data: [100, 120] }] } };
      </script>
    </body></html>
  `;
  const doc = parseDocument({ url: "https://example.org/charts", body: html, contentType: "text/html" });
  const charts = doc.slices.filter((s) => s.kind === "chart");
  assert.ok(charts.some((c) => c.content.includes("Quarterly Inventory Trend Chart 2025")));
  assert.ok(charts.some((c) => c.content.includes("100, 120")));
});

test("Batch 2: newer 2026 page beats stale 2019 page even when freshness=null", () => {
  const candidates = [
    {
      url: "https://example.org/old-guide",
      title: "Mobile Kitchen Setup Guide",
      snippet: "Mobile kitchen guide with mobile kitchen specs and mobile kitchen checklist.",
      date: "2019-04-10",
      provider: "You.com",
    },
    {
      url: "https://example.org/new-guide",
      title: "Mobile Kitchen Setup Guide",
      snippet: "Updated mobile kitchen specs and safety standards.",
      date: "2026-10-15",
      provider: "You.com",
    },
  ];
  const res = rankSearchCandidates(candidates, {
    query: "mobile kitchen setup guide",
    freshness: null,
    nowMs: NOW_MS,
  });
  assert.equal(res[0].url, "https://example.org/new-guide");
});

test("Batch 2: different roles produce distinct top results for the same query", () => {
  const candidates = [
    {
      url: "https://example.org/relief-kitchen",
      title: "Mobile Kitchen Deployment Guide",
      snippet: "Emergency disaster relief deployment and shelter feeding logistics.",
      date: "2026-09-01",
      provider: "You.com",
    },
    {
      url: "https://example.org/festival-kitchen",
      title: "Mobile Kitchen Operations",
      snippet: "Open-air festival event catering, crowd sanitation, and temporary permits.",
      date: "2026-09-01",
      provider: "You.com",
    },
    {
      url: "https://example.org/community-course",
      title: "Mobile Kitchen Training Unit",
      snippet: "Municipal community cooking course curriculum and local licensing.",
      date: "2026-09-01",
      provider: "You.com",
    },
  ];

  const r1 = rankSearchCandidates(candidates, {
    query: "what is a mobile kitchen",
    role: "disaster relief coordinator",
    nowMs: NOW_MS,
  });
  const r2 = rankSearchCandidates(candidates, {
    query: "what is a mobile kitchen",
    role: "planner of a large open-air festival",
    nowMs: NOW_MS,
  });
  const r3 = rankSearchCandidates(candidates, {
    query: "what is a mobile kitchen",
    role: "local official setting up a community cooking course",
    nowMs: NOW_MS,
  });

  assert.equal(r1[0].url, "https://example.org/relief-kitchen");
  assert.equal(r2[0].url, "https://example.org/festival-kitchen");
  assert.equal(r3[0].url, "https://example.org/community-course");
});

test("Batch 2: locked/empty pages emit login_required warning and clear non-empty message", () => {
  const softLocked = "<html><body><h1>Members Only</h1><p>You must be logged in to continue.</p></body></html>";
  assert.equal(looksLikeLoginPage(200, softLocked, "https://forum.example/thread"), true);

  const empty401 = parseDocument({
    url: "https://forum.example/private",
    body: "",
    contentType: "text/html",
    status: 401,
    loginRequired: true,
  });
  assert.equal(empty401.warnings.some((w) => w.code === "login_required"), true);
  assert.ok(empty401.slices[0].content.includes("requires authentication"));
});

test("Batch 2: off-topic high-trust domain is penalised when link doesn't back the claim", () => {
  const candidates = [
    {
      url: "https://www.rbi.org.in/about-museum",
      title: "Visitor Information",
      snippet: "Gallery hours and parking details.",
      date: "2026-12-01",
      provider: "You.com",
    },
    {
      url: "https://example.org/msme-credit-guarantee",
      title: "MSME Credit Guarantee Scheme Rules",
      snippet: "Updated MSME credit guarantee coverage and collateral limits.",
      date: "2026-11-15",
      provider: "You.com",
    },
  ];
  const res = rankSearchCandidates(candidates, {
    query: "MSME credit guarantee collateral limits",
    nowMs: NOW_MS,
  });
  assert.equal(res[0].url, "https://example.org/msme-credit-guarantee");
});
