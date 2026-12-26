import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import {
  extractLinksFromHtml,
  extractNextPageLinks,
  extractSearchFormsFromHtml,
  parseDocument,
} from "./parser.mjs";
import { looksLikeLoginPage } from "./http-client.mjs";
import { rankSearchCandidates, runFindSearch } from "./search.mjs";
import { handleFind, handleInspect, handleOpen } from "./handlers.mjs";

const NOW_MS = Date.parse("2026-12-26T08:00:00Z");

test("extractLinksFromHtml preserves #fragments and prefers <main> over <nav>", () => {
  const html = `
    <html><body>
      <nav>
        <a href="/home">Home</a>
        <a href="/about">About</a>
      </nav>
      <main>
        <a href="/thread/42#reply-14">Pump fix reply</a>
        <a href="#skip-me">Skip anchor</a>
        <a href="javascript:void(0)">Ignore JS</a>
      </main>
      <footer><a href="/privacy">Privacy</a></footer>
    </body></html>
  `;
  const links = extractLinksFromHtml(html, "https://forum.example/", { preferMain: true });
  assert.equal(links.length, 1);
  assert.equal(links[0].url, "https://forum.example/thread/42#reply-14");
});

test("extractSearchFormsFromHtml and extractNextPageLinks parse benchmark HTML controls", () => {
  const html = `
    <form action="/results" method="get">
      <input type="hidden" name="scope" value="notices" />
      <input type="search" name="term" />
    </form>
    <a rel="next" href="/results?term=malt&page=2">Next</a>
  `;
  const forms = extractSearchFormsFromHtml(html, "https://site.example/");
  assert.equal(forms.length, 1);
  assert.equal(forms[0].actionUrl, "https://site.example/results");
  assert.equal(forms[0].paramName, "term");
  assert.deepEqual(forms[0].defaults, [["scope", "notices"]]);

  const next = extractNextPageLinks(html, "https://site.example/results?term=malt");
  assert.deepEqual(next, ["https://site.example/results?term=malt&page=2"]);
});

test("parseDocument preserves <aside> notices and extracts nested tables cleanly", () => {
  const html = `
    <html><head><title>Deposit Rules</title></head><body>
      <h1>Deposit Rules</h1>
      <p>Summary of furnished flat deposit rules effective from 15 December 2026 under Amendment 2.</p>
      <aside>
        <h2>Important Deadline</h2>
        <p>Landlords must transition deposits before 2027-01-15.</p>
      </aside>
      <table class="layout-wrapper">
        <tr><td>
          <table id="rates">
            <caption>Maximum weeks</caption>
            <tr><th>Type</th><th>Weeks</th></tr>
            <tr><td>Furnished</td><td>6</td></tr>
          </table>
        </td></tr>
      </table>
    </body></html>
  `;
  const doc = parseDocument({
    url: "https://brindle.example/rules",
    body: html,
    contentType: "text/html",
  });
  const asideSlice = doc.slices.find((s) => s.content.includes("2027-01-15"));
  assert.ok(asideSlice, "expected <aside> deadline notice to be preserved");

  const tableSlice = doc.slices.find((s) => s.kind === "table");
  assert.ok(tableSlice, "expected nested data table to be extracted");
  assert.ok(tableSlice.content.includes("Furnished") && tableSlice.content.includes("6"));

  // Active amendment wording alone should NOT trigger false-positive outdated warning
  assert.equal(
    doc.warnings.some((w) => w.code === "outdated"),
    false,
    "active amended page should not be falsely marked outdated",
  );
});

test("parseDocument still flags explicitly superseded/suspended pages as outdated", () => {
  const html = `<html><body><h1>Old Rule</h1><p>This guidance is superseded by Notice 2026-99.</p></body></html>`;
  const doc = parseDocument({
    url: "https://brindle.example/old",
    body: html,
    contentType: "text/html",
  });
  assert.equal(doc.warnings.some((w) => w.code === "outdated"), true);
});

test("official docs outrank community forums and SEO blogs for role queries", () => {
  const candidates = [
    {
      url: "https://www.activepieces.com/blog/cloudflare-workers-pricing-2026-free-vs-paid-plans",
      title: "Cloudflare Workers Pricing 2026: Free vs Paid Plans",
      snippet: "Cloudflare Workers paid plan pricing, monthly charge, memory, CPU time, and security.",
      date: "2026-11-09",
      provider: "You.com",
    },
    {
      url: "https://community.cloudflare.com/t/workers-isolation-for-enterprise/97629",
      title: "Workers isolation for Enterprise - Cloudflare Community",
      snippet: "Discussion about security isolation and V8 fixes.",
      date: "2019-07-09",
      provider: "You.com",
    },
    {
      url: "https://developers.cloudflare.com/workers/reference/security-model/",
      title: "Security model · Cloudflare Workers docs",
      snippet: "How isolates keep customers apart and V8 security patches are applied.",
      date: "2026-10-18",
      provider: "You.com",
    },
    {
      url: "https://developers.cloudflare.com/workers/platform/limits/",
      title: "Limits · Cloudflare Workers docs",
      snippet: "Memory and CPU time limits per request on Workers paid plan.",
      date: "2026-12-22",
      provider: "You.com",
    },
  ];

  const security = rankSearchCandidates(candidates, {
    query: "Cloudflare Workers paid plan",
    role: "security",
    nowMs: NOW_MS,
  });
  assert.equal(security[0].url, "https://developers.cloudflare.com/workers/reference/security-model/");
  assert.ok(security[0].trust > security.find((x) => x.url.includes("community.")).trust);

  const eng = rankSearchCandidates(candidates, {
    query: "Cloudflare Workers paid plan",
    role: "engineering",
    nowMs: NOW_MS,
  });
  assert.equal(eng[0].url, "https://developers.cloudflare.com/workers/platform/limits/");
});

test("primary legal opinion hosts outrank Squarespace law-review PDF copies", () => {
  const candidates = [
    {
      url: "https://static1.squarespace.com/static/54221163e4b0/49CreightonLRev523.pdf",
      title: "Being Deprived of the Right to Effective Counsel in Removal",
      snippet: "Discusses Rafiyev v. Mukasey, 536 F.3d 853 (8th Cir. 2008).",
      date: null,
      provider: "You.com",
    },
    {
      url: "https://www.courtlistener.com/opinion/12345/rafiyev-v-mukasey/",
      title: "Rafiyev v. Mukasey, 536 F.3d 853 (8th Cir. 2008)",
      snippet: "Full 8th Circuit opinion text.",
      date: "2008-08-01",
      provider: "You.com",
    },
  ];
  const res = rankSearchCandidates(candidates, {
    query: "Rafiyev v. Mukasey 536 F.3d 853",
    nowMs: NOW_MS,
  });
  assert.equal(res[0].url, "https://www.courtlistener.com/opinion/12345/rafiyev-v-mukasey/");
});

test("looksLikeLoginPage avoids false positive on article pages with header modal", () => {
  const articleHtml = `
    <html><body>
      <header><form><input type="password" name="pw"></form></header>
      <article><h1>Regulatory Bulletin</h1><p>${"Official update content. ".repeat(40)}</p></article>
    </body></html>
  `;
  assert.equal(looksLikeLoginPage(200, articleHtml, "https://example.org/bulletin"), false);
  assert.equal(
    looksLikeLoginPage(200, "<html><body><h1>Sign in</h1><input type='password'></body></html>", "https://example.org/login"),
    true,
  );
});

test("handleFind tolerates source.search_url null/empty while rejecting invalid URLs", async () => {
  const prevKey = process.env.YDC_API_KEY;
  const origFetch = globalThis.fetch;
  process.env.YDC_API_KEY = "test-key";
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        results: {
          web: [
            {
              url: "https://www.rbi.org.in/notice",
              title: "RBI Notice",
              description: "Official RBI notice.",
              page_age: "2026-12-20T00:00:00",
              snippets: [],
            },
          ],
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  try {
    const okNull = await handleFind({
      contract: "agent-search/1",
      query: "RBI notice",
      role: null,
      freshness: null,
      source: { search_url: null },
    });
    assert.equal(okNull.results.length, 1);

    const okEmpty = await handleFind({
      contract: "agent-search/1",
      query: "RBI notice",
      role: null,
      freshness: null,
      source: { search_url: "" },
    });
    assert.equal(okEmpty.results.length, 1);

    await assert.rejects(
      () =>
        handleFind({
          contract: "agent-search/1",
          query: "RBI notice",
          role: null,
          freshness: null,
          source: { search_url: "not-a-url" },
        }),
      (err) => err.code === "unsupported",
    );
  } finally {
    globalThis.fetch = origFetch;
    if (prevKey === undefined) delete process.env.YDC_API_KEY;
    else process.env.YDC_API_KEY = prevKey;
  }
});

test("searchBenchmarkSource handles HTML form param, pagination, freshness lookup, and strict login failure", async () => {
  const prevAllow = process.env.ENGINE_ALLOW_LOOPBACK;
  process.env.ENGINE_ALLOW_LOOPBACK = "1";

  const mock = http.createServer((req, res) => {
    const u = new URL(req.url, "http://127.0.0.1");
    if (u.pathname === "/search-home") {
      const term = u.searchParams.get("term");
      const page = u.searchParams.get("page") || "1";
      res.writeHead(200, { "Content-Type": "text/html" });
      if (!term) {
        res.end(`
          <html><body>
            <nav><a href="/home">Home</a></nav>
            <main>
              <form action="/search-home" method="get">
                <input type="search" name="term" />
              </form>
            </main>
          </body></html>
        `);
        return;
      }
      if (page === "1") {
        res.end(`
          <html><body>
            <nav><a href="/home">Home</a></nav>
            <main>
              <a href="/doc/old">Brightwell Malt Extract Old Batch</a>
              <a rel="next" href="/search-home?term=${encodeURIComponent(term)}&page=2">Next</a>
            </main>
          </body></html>
        `);
        return;
      }
      res.end(`
        <html><body>
          <main>
            <a href="/doc/fresh#lot-b">Brightwell Malt Extract Recall Lot B</a>
          </main>
        </body></html>
      `);
      return;
    }
    if (u.pathname === "/doc/old") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`<html><head><meta property="article:published_time" content="2024-01-01" /></head><body><h1>Old Batch</h1><p>No recall.</p></body></html>`);
      return;
    }
    if (u.pathname === "/doc/fresh") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`<html><head><meta property="article:published_time" content="2026-12-24" /></head><body><h1>Recall Lot B</h1><p>Lot B recalled due to seal defect.</p></body></html>`);
      return;
    }
    if (u.pathname === "/login-fail" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`<html><body><form action="/login-fail" method="post"><input name="username"><input type="password" name="password"></form></body></html>`);
      return;
    }
    if (u.pathname === "/login-fail" && req.method === "POST") {
      res.writeHead(401, { "Content-Type": "text/plain" });
      res.end("Bad credentials");
      return;
    }
    if (u.pathname === "/private") {
      res.writeHead(401, { "Content-Type": "text/html" });
      res.end(`<html><body><h1>Sign in</h1><input type="password" name="password"></body></html>`);
      return;
    }
    res.writeHead(404);
    res.end("");
  });

  await new Promise((r) => mock.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${mock.address().port}`;

  try {
    const freshRes = await runFindSearch({
      query: "Brightwell Malt Extract",
      freshness: { max_age_days: 7 },
      source: { search_url: `${base}/search-home` },
    });
    assert.equal(freshRes.results.length, 1);
    assert.equal(freshRes.results[0].url, `${base}/doc/fresh`);
    assert.equal(freshRes.results[0].date, "2026-12-24");

    // Inspect + Open on discovered doc
    const ins = await handleInspect({
      contract: "agent-search/1",
      url: freshRes.results[0].url,
      query: "Lot B recall",
    });
    assert.ok(ins.outline.length >= 1);
    const op = await handleOpen({
      contract: "agent-search/1",
      url: freshRes.results[0].url,
      slice_id: ins.outline[0].slice_id,
    });
    assert.ok(op.content.includes("seal defect"));

    // Failed login with stale pre-existing cookie must still warn login_required
    const priv = await handleInspect({
      contract: "agent-search/1",
      url: `${base}/private`,
      query: "anything",
      account: {
        username: "u",
        password: "wrong-password-123",
        login_url: `${base}/login-fail`,
        cookie: "stale=1",
      },
    });
    assert.equal(priv.warnings.some((w) => w.code === "login_required"), true);
  } finally {
    mock.close();
    if (prevAllow === undefined) delete process.env.ENGINE_ALLOW_LOOPBACK;
    else process.env.ENGINE_ALLOW_LOOPBACK = prevAllow;
  }
});
