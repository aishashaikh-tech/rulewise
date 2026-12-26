import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { rankSearchCandidates, runFindSearch } from "./search.mjs";

const NOW_MS = Date.parse("2026-12-27T00:00:00Z");

test("Batch 2: searchBenchmarkSource uses role context to return role-specific top results", async () => {
  const prevAllow = process.env.ENGINE_ALLOW_LOOPBACK;
  process.env.ENGINE_ALLOW_LOOPBACK = "1";

  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, "http://127.0.0.1");
    if (u.pathname === "/search") {
      const roleParam = (u.searchParams.get("role") || u.searchParams.get("q") || "").toLowerCase();
      res.writeHead(200, { "Content-Type": "application/json" });
      if (roleParam.includes("festival")) {
        res.end(
          JSON.stringify({
            results: [
              {
                url: "/festival-catering",
                title: "Mobile Kitchens for Open-Air Festivals",
                snippet: "Festival sanitation permits and crowd capacity.",
                date: "2026-10-01",
              },
              {
                url: "/relief-guide",
                title: "Mobile Kitchens for Disaster Relief",
                snippet: "Emergency shelter feeding operations.",
                date: "2026-10-01",
              },
            ],
          }),
        );
        return;
      }
      res.end(
        JSON.stringify({
          results: [
            {
              url: "/relief-guide",
              title: "Mobile Kitchens for Disaster Relief",
              snippet: "Emergency disaster relief deployment and shelter feeding.",
              date: "2026-10-01",
            },
          ],
        }),
      );
      return;
    }
    res.writeHead(404);
    res.end("");
  });

  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    const rRelief = await runFindSearch({
      query: "what is a mobile kitchen",
      role: "disaster relief coordinator",
      source: { search_url: `${base}/search` },
    });
    const rFestival = await runFindSearch({
      query: "what is a mobile kitchen",
      role: "planner of a large open-air festival",
      source: { search_url: `${base}/search` },
    });
    assert.equal(rRelief.results[0].url, `${base}/relief-guide`);
    assert.equal(rFestival.results[0].url, `${base}/festival-catering`);
  } finally {
    srv.close();
    if (prevAllow === undefined) delete process.env.ENGINE_ALLOW_LOOPBACK;
    else process.env.ENGINE_ALLOW_LOOPBACK = prevAllow;
  }
});

test("Batch 2: Cloudflare Workers query penalises Workers AI and ranks official Workers docs above blogs", () => {
  const candidates = [
    {
      url: "https://developers.cloudflare.com/workers-ai/platform/pricing/",
      title: "Pricing · Cloudflare Workers AI docs",
      snippet: "Cloudflare Workers AI pricing and neurons.",
      date: "2026-12-24",
      provider: "You.com",
    },
    {
      url: "https://www.activepieces.com/blog/cloudflare-workers-pricing",
      title: "Cloudflare Workers Pricing 2026",
      snippet: "Cloudflare Workers paid plan $5 minimum monthly charge.",
      date: "2026-11-09",
      provider: "You.com",
    },
    {
      url: "https://developers.cloudflare.com/workers/platform/pricing/",
      title: "Pricing · Cloudflare Workers docs",
      snippet: "Workers Paid plan $5/month minimum charge and requests cost.",
      date: "2026-11-20",
      provider: "You.com",
    },
  ];
  const res = rankSearchCandidates(candidates, {
    query: "Cloudflare Workers paid plan",
    role: "finance",
    nowMs: NOW_MS,
  });
  assert.equal(res[0].url, "https://developers.cloudflare.com/workers/platform/pricing/");
  assert.equal(res[res.length - 1].url, "https://developers.cloudflare.com/workers-ai/platform/pricing/");
});

test("Batch 2: bounded same-origin 2nd-hop expansion discovers linked amendment page without looping", async () => {
  const prevAllow = process.env.ENGINE_ALLOW_LOOPBACK;
  process.env.ENGINE_ALLOW_LOOPBACK = "1";
  let hits = 0;

  const srv = http.createServer((req, res) => {
    hits += 1;
    const u = new URL(req.url, "http://127.0.0.1");
    if (u.pathname === "/search") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`
        <html><body><main>
          <a href="/rule-2025">Brindle Deposit Rule 2025 and Amendment</a>
        </main></body></html>
      `);
      return;
    }
    if (u.pathname === "/rule-2025") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`
        <html><body><main>
          <h1>Brindle Deposit Rule 2025</h1>
          <p>See the latest amendment:</p>
          <a href="/amendment-2026">Amendment 4 Effective 2026</a>
          <a href="/search">Back to search</a>
          <a href="https://external.example/ad">External ad</a>
        </main></body></html>
      `);
      return;
    }
    if (u.pathname === "/amendment-2026") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end("<html><body><main><h1>Amendment 4</h1><p>Limit updated to 6 weeks.</p></main></body></html>");
      return;
    }
    res.writeHead(404);
    res.end("");
  });

  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    const res = await runFindSearch({
      query: "Brindle deposit rule and amendment",
      source: { search_url: `${base}/search` },
    });
    const urls = res.results.map((r) => r.url);
    assert.ok(urls.includes(`${base}/rule-2025`), "expected 1st-hop rule");
    assert.ok(urls.includes(`${base}/amendment-2026`), "expected 2nd-hop same-origin amendment");
    assert.equal(urls.includes("https://external.example/ad"), false, "must not include off-origin ad");
    assert.ok(hits <= 6, `expected bounded fetches, got ${hits}`);
  } finally {
    srv.close();
    if (prevAllow === undefined) delete process.env.ENGINE_ALLOW_LOOPBACK;
    else process.env.ENGINE_ALLOW_LOOPBACK = prevAllow;
  }
});
