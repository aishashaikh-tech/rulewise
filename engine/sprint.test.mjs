import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { parseDocument } from "./parser.mjs";
import { rankSearchCandidates } from "./search.mjs";
import { handleFind, handleInspect, handleOpen } from "./handlers.mjs";
import { REPLY_LIMITS } from "./security.mjs";

const NOW_MS = Date.parse("2026-12-26T08:00:00Z");

test("P1: response byte limits (64 KiB /find & /inspect, 256 KiB /open) are strictly enforced", async () => {
  // 1. /inspect + /open on a page with 260 sections and a giant 320 KiB slice
  const manySections = Array.from(
    { length: 240 },
    (_, i) => `<h2>Section ${i + 1}: Detailed Regulatory Provision ${"X".repeat(120)}</h2><p>Clause ${i + 1}: Detailed regulatory compliance requirement and applicability text.</p>`,
  ).join("\n");
  const giantSlice = `<h2>Giant Annex</h2><table><tr><th>Key</th><th>Data</th></tr><tr><td>annex</td><td>${"A".repeat(280 * 1024)}</td></tr></table>`;
  const html = `<html><body>${giantSlice}\n${manySections}</body></html>`;

  const prevAllow = process.env.ENGINE_ALLOW_LOOPBACK;
  process.env.ENGINE_ALLOW_LOOPBACK = "1";
  let upstreamHits = 0;
  const srv = http.createServer((_, res) => {
    upstreamHits += 1;
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end(html);
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${srv.address().port}/giant`;

  try {
    const ins = await handleInspect({
      contract: "agent-search/1",
      url,
      query: "Giant Annex",
    });
    const insBytes = Buffer.byteLength(JSON.stringify(ins), "utf8");
    assert.ok(insBytes <= REPLY_LIMITS["/inspect"], `inspect exceeded 64 KiB: ${insBytes}`);
    assert.ok(ins.outline.length <= 200);
    assert.ok(ins.warnings.some((w) => w.code === "partial"));

    const giantId = ins.outline.find((s) => s.title.includes("Giant Annex"))?.slice_id;
    assert.ok(giantId);
    const op = await handleOpen({ contract: "agent-search/1", url, slice_id: giantId });
    const opBytes = Buffer.byteLength(JSON.stringify(op), "utf8");
    assert.ok(opBytes <= REPLY_LIMITS["/open"], `open exceeded 256 KiB: ${opBytes}`);
    assert.ok(op.warnings.some((w) => w.code === "partial"));

    // Cache hit should avoid duplicate upstream fetch
    assert.equal(upstreamHits, 1);
  } finally {
    srv.close();
    if (prevAllow === undefined) delete process.env.ENGINE_ALLOW_LOOPBACK;
    else process.env.ENGINE_ALLOW_LOOPBACK = prevAllow;
  }

  // 2. /find cap <= 64 KiB
  const prevKey = process.env.YDC_API_KEY;
  const origFetch = globalThis.fetch;
  process.env.YDC_API_KEY = "test-key";
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        results: {
          web: Array.from({ length: 15 }, (_, i) => ({
            url: `https://example.org/doc-${i}?q=${"x".repeat(300)}`,
            title: `Long Regulatory Document Title ${i} ${"T".repeat(150)}`,
            description: `Description ${"D".repeat(300)}`,
            page_age: "2026-12-20T00:00:00",
          })),
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  try {
    const findRes = await handleFind({
      contract: "agent-search/1",
      query: "Regulatory Document",
      role: null,
      freshness: null,
    });
    const findBytes = Buffer.byteLength(JSON.stringify(findRes), "utf8");
    assert.ok(findBytes <= REPLY_LIMITS["/find"], `find exceeded 64 KiB: ${findBytes}`);
    assert.ok(findRes.results.length <= 10);
  } finally {
    globalThis.fetch = origFetch;
    if (prevKey === undefined) delete process.env.YDC_API_KEY;
    else process.env.YDC_API_KEY = prevKey;
  }
});

test("P1: concurrent /inspect requests for the same URL coalesce into a single upstream fetch", async () => {
  const prevAllow = process.env.ENGINE_ALLOW_LOOPBACK;
  process.env.ENGINE_ALLOW_LOOPBACK = "1";
  let hits = 0;
  const srv = http.createServer(async (_, res) => {
    hits += 1;
    await new Promise((r) => setTimeout(r, 40));
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end("<html><body><h1>Coalesced Page</h1><p>Exact evidence text here.</p></body></html>");
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${srv.address().port}/coalesce`;

  try {
    const [a, b] = await Promise.all([
      handleInspect({ contract: "agent-search/1", url, query: "evidence" }),
      handleInspect({ contract: "agent-search/1", url, query: "evidence" }),
    ]);
    assert.equal(hits, 1, "expected concurrent requests to share 1 upstream fetch");
    assert.equal(a.outline[0].slice_id, b.outline[0].slice_id);
  } finally {
    srv.close();
    if (prevAllow === undefined) delete process.env.ENGINE_ALLOW_LOOPBACK;
    else process.env.ENGINE_ALLOW_LOOPBACK = prevAllow;
  }
});

test("P2: inline <span> and XBRL <ix:nonFraction> tags preserve exact financial numbers without spaces", () => {
  const html = `
    <html><body>
      <h2>Consolidated Statements of Earnings</h2>
      <p>Amounts below are reported <span>(in millions)</span>.</p>
      <table>
        <tr><th>Line Item</th><th>FY2025</th></tr>
        <tr>
          <td>Total Revenue</td>
          <td>$<span>4<ix:nonFraction name="us-gaap:Revenues">1,528</ix:nonFraction></span></td>
        </tr>
      </table>
    </body></html>
  `;
  const doc = parseDocument({ url: "https://sec.gov/10k.htm", body: html, contentType: "text/html" });
  const tbl = doc.slices.find((s) => s.kind === "table");
  assert.ok(tbl);
  assert.ok(tbl.content.includes("$41,528"), `expected $41,528 intact, got: ${tbl.content}`);
  assert.ok(tbl.content.includes("(in millions)"), "expected unit cue preserved");
});

test("P3: legal citation query boosts primary court repositories over newer third-party blogs", () => {
  const candidates = [
    {
      url: "https://lawfirm.example/blog/rafiyev-v-mukasey-analysis",
      title: "Rafiyev v. Mukasey 536 F.3d 853 Analysis",
      snippet: "Detailed commentary on Rafiyev v. Mukasey, 536 F.3d 853 Fifth Amendment counsel.",
      date: "2026-12-20",
      provider: "You.com",
    },
    {
      url: "https://www.courtlistener.com/opinion/1400508/rafiyev-v-mukasey/",
      title: "Rafiyev v. Mukasey – CourtListener.com",
      snippet: "8th Cir. 2008 opinion on Fifth Amendment removal proceedings.",
      date: "2008-08-01",
      provider: "You.com",
    },
  ];
  const res = rankSearchCandidates(candidates, {
    query: "Rafiyev v. Mukasey 536 F.3d 853",
    nowMs: NOW_MS,
  });
  assert.equal(res[0].url, "https://www.courtlistener.com/opinion/1400508/rafiyev-v-mukasey/");
});

test("P4: version timeline detects effective-until and resumes-on clauses", () => {
  const html = `
    <html><body>
      <h1>Deposit Cap Order</h1>
      <p>Cap of 6 weeks is suspended from 2026-10-01 effective until 2026-12-01 and resumes on 2026-12-15 at 5 weeks.</p>
    </body></html>
  `;
  const doc = parseDocument({ url: "https://brindle.example/order", body: html, contentType: "text/html" });
  assert.equal(doc.slices[0].hasVersionTimeline, true);
});
