import test from "node:test";
import assert from "node:assert/strict";
import { isWithinFreshness, rankSearchCandidates } from "./search.mjs";

const NOW_ISO = "2026-12-26T08:00:00Z";
const NOW_MS = Date.parse(NOW_ISO);

test("strict freshness excludes stale and undated results", () => {
  const candidates = [
    {
      url: "https://www.rbi.org.in/fresh",
      title: "RBI Circular MSME Credit",
      snippet: "Updated MSME lending norms.",
      date: "2026-12-22",
      provider: "You.com",
    },
    {
      url: "https://www.rbi.org.in/stale",
      title: "RBI Circular MSME Credit Old",
      snippet: "Legacy MSME lending norms.",
      date: "2025-11-01",
      provider: "You.com",
    },
    {
      url: "https://example.com/undated",
      title: "RBI MSME Overview",
      snippet: "No publication date available.",
      date: null,
      provider: "You.com",
    },
  ];

  const results = rankSearchCandidates(candidates, {
    query: "RBI circular MSME",
    freshness: { max_age_days: 7 },
    nowMs: NOW_MS,
  });

  assert.equal(results.length, 1);
  assert.equal(results[0].url, "https://www.rbi.org.in/fresh");
  assert.equal(results[0].date, "2026-12-22");
});

test("strict freshness returns empty array when zero results qualify", () => {
  const candidates = [
    {
      url: "https://www.rbi.org.in/old",
      title: "RBI Circular MSME",
      snippet: "Published last year.",
      date: "2025-06-01",
      provider: "You.com",
    },
    {
      url: "https://www.mehta-mehta.com/undated",
      title: "RBI Circular MSME",
      snippet: "Undated blog summary.",
      date: null,
      provider: "You.com",
    },
  ];

  const results = rankSearchCandidates(candidates, {
    query: "RBI circular MSME",
    freshness: { max_age_days: 7 },
    nowMs: NOW_MS,
  });

  assert.deepEqual(results, []);
});

test("unknown dates are preserved when no freshness filter is requested", () => {
  const candidates = [
    {
      url: "https://www.mca.gov.in/notice",
      title: "MCA Filing Compliance Notice",
      snippet: "Annual return compliance update for companies.",
      date: null,
      provider: "You.com",
    },
  ];

  const results = rankSearchCandidates(candidates, {
    query: "MCA filing compliance",
    freshness: null,
    nowMs: NOW_MS,
  });

  assert.equal(results.length, 1);
  assert.equal(results[0].date, null);
});

test("isWithinFreshness handles timezone skew and rejects far-future dates", () => {
  assert.equal(isWithinFreshness("2026-12-26", 1, NOW_MS), true);
  assert.equal(isWithinFreshness("2026-12-27", 1, NOW_MS), true); // < 1d skew
  assert.equal(isWithinFreshness("2027-01-15", 7, NOW_MS), false);
  assert.equal(isWithinFreshness("2026-12-18", 7, NOW_MS), false);
  assert.equal(isWithinFreshness(null, 7, NOW_MS), false);
});

test("relevant Indian regulatory official sources outrank blogs and Scribd", () => {
  const candidates = [
    {
      url: "https://www.scribd.com/document/12345/RBI-MSME-Circular-Copy",
      title: "RBI MSME Circular Copy PDF",
      snippet: "Reserve Bank of India circular on MSME credit guidelines.",
      date: "2026-12-20",
      provider: "You.com",
    },
    {
      url: "https://someblog.example/rbi-msme-summary",
      title: "RBI MSME Circular Explained",
      snippet: "Summary of Reserve Bank of India circular on MSME credit.",
      date: "2026-12-20",
      provider: "You.com",
    },
    {
      url: "https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=999",
      title: "MSME Credit Circular",
      snippet: "Reserve Bank of India circular on MSME credit.",
      date: "2026-12-20",
      provider: "You.com",
    },
  ];

  const results = rankSearchCandidates(candidates, {
    query: "Reserve Bank of India circular MSME",
    freshness: null,
    nowMs: NOW_MS,
  });

  assert.equal(results[0].url, "https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=999");
  assert.equal(results[1].url, "https://someblog.example/rbi-msme-summary");
  assert.equal(results[2].url, "https://www.scribd.com/document/12345/RBI-MSME-Circular-Copy");
  assert.ok(results[0].trust > results[1].trust);
  assert.ok(results[1].trust > results[2].trust);
});

test("irrelevant official source does not automatically outrank relevant page", () => {
  const candidates = [
    {
      url: "https://www.rbi.org.in/museum-hours",
      title: "Monetary Museum Visitor Hours",
      snippet: "Open Tuesday through Sunday with free admission.",
      date: "2026-12-25",
      provider: "You.com",
    },
    {
      url: "https://taxbrief.example/gst-hotel-tariff",
      title: "GST Council Hotel Tariff Notification Guide",
      snippet: "GST Council revised hotel room tariff slabs for SME hospitality.",
      date: "2026-12-20",
      provider: "You.com",
    },
  ];

  const results = rankSearchCandidates(candidates, {
    query: "GST Council hotel tariff",
    freshness: null,
    nowMs: NOW_MS,
  });

  assert.equal(results[0].url, "https://taxbrief.example/gst-hotel-tariff");
});

test("lookalike regulator hostname does not receive official trust boost", () => {
  const candidates = [
    {
      url: "https://fakerbi.org.in/circular",
      title: "SEBI Disclosure Norms",
      snippet: "SEBI disclosure norms for listed SMEs.",
      date: "2026-12-20",
      provider: "You.com",
    },
    {
      url: "https://www.sebi.gov.in/legal/circular",
      title: "SEBI Disclosure Norms",
      snippet: "SEBI disclosure norms for listed SMEs.",
      date: "2026-12-20",
      provider: "You.com",
    },
  ];

  const results = rankSearchCandidates(candidates, {
    query: "SEBI disclosure norms",
    freshness: null,
    nowMs: NOW_MS,
  });

  assert.equal(results[0].url, "https://www.sebi.gov.in/legal/circular");
  assert.ok(results[0].trust > results[1].trust);
});

test("role-aware ranking promotes matching role perspective", () => {
  const candidates = [
    {
      url: "https://docs.example/workers-security",
      title: "Cloudflare Workers Plan Guide",
      snippet: "Isolate architecture, sandboxing, and V8 security patch timelines.",
      date: "2026-12-01",
      provider: "You.com",
    },
    {
      url: "https://docs.example/workers-finance",
      title: "Cloudflare Workers Plan Guide",
      snippet: "Monthly billing charge, pricing per million requests, invoice cost.",
      date: "2026-12-01",
      provider: "You.com",
    },
  ];

  const financeResults = rankSearchCandidates(candidates, {
    query: "Cloudflare Workers plan",
    role: "finance billing pricing cost",
    freshness: null,
    nowMs: NOW_MS,
  });
  assert.equal(financeResults[0].url, "https://docs.example/workers-finance");

  const securityResults = rankSearchCandidates(candidates, {
    query: "Cloudflare Workers plan",
    role: "security isolate V8 patch",
    freshness: null,
    nowMs: NOW_MS,
  });
  assert.equal(securityResults[0].url, "https://docs.example/workers-security");
});

test("official domains egazette, mca, cbic all receive regulatory authority trust", () => {
  const candidates = [
    { url: "https://egazette.gov.in/doc/1", title: "Gazette Notification", snippet: "Official notification text.", date: "2026-12-20", provider: "You.com" },
    { url: "https://www.mca.gov.in/doc/2", title: "MCA Notification", snippet: "Official notification text.", date: "2026-12-20", provider: "You.com" },
    { url: "https://www.cbic.gov.in/doc/3", title: "CBIC Notification", snippet: "Official notification text.", date: "2026-12-20", provider: "You.com" },
  ];

  const results = rankSearchCandidates(candidates, {
    query: "official notification",
    freshness: null,
    nowMs: NOW_MS,
  });

  assert.equal(results.length, 3);
  for (const r of results) {
    assert.ok(r.trust >= 0.95, `expected high trust for ${r.url}, got ${r.trust}`);
    assert.ok(r.why.length <= 300);
  }
});
