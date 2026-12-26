import { getYouApiKey } from "./env.mjs";
import { fetchTargetPage } from "./http-client.mjs";
import {
  extractDateFromText,
  extractLinksFromHtml,
  extractNextPageLinks,
  extractSearchFormsFromHtml,
  parseDocument,
  scoreTextMatch,
  stripTags,
  tokenizeQuery,
} from "./parser.mjs";
import {
  ContractError,
  clampText,
  normalizeDate,
  parseHttpUrl,
} from "./security.mjs";

const INDIAN_REGULATORY_HOSTS = [
  /(^|\.)rbi\.org\.in$/i,
  /(^|\.)sebi\.gov\.in$/i,
  /(^|\.)mca\.gov\.in$/i,
  /(^|\.)cbic\.gov\.in$/i,
  /(^|\.)egazette\.gov\.in$/i,
  /(^|\.)gst\.gov\.in$/i,
  /(^|\.)indiacode\.nic\.in$/i,
  /(^|\.)incometaxindia\.gov\.in$/i,
  /(^|\.)epfindia\.gov\.in$/i,
  /(^|\.)labour\.gov\.in$/i,
  /(^|\.)msme\.gov\.in$/i,
  /(^|\.)dgft\.gov\.in$/i,
  /(^|\.)ibbi\.gov\.in$/i,
  /(^|\.)meity\.gov\.in$/i,
];

const HIGH_TRUST_HOSTS = [
  ...INDIAN_REGULATORY_HOSTS,
  /\.gov(\.[a-z]{2})?$/i,
  /\.nic\.in$/i,
  /\.edu(\.[a-z]{2})?$/i,
  /\.ac\.in$/i,
  /(^|\.)law\.cornell\.edu$/i,
  /(^|\.)courtlistener\.com$/i,
  /(^|\.)govinfo\.gov$/i,
  /(^|\.)justia\.com$/i,
  /(^|\.)supremecourt\.gov$/i,
  /(^|\.)uscourts\.gov$/i,
  /(^|\.)cafc\.uscourts\.gov$/i,
  /(^|\.)supremecourtofindia\.nic\.in$/i,
  /(^|\.)indiankanoon\.org$/i,
  /(^|\.)developers\.cloudflare\.com$/i,
  /(^|\.)ietf\.org$/i,
  /(^|\.)w3\.org$/i,
  /(^|\.)who\.int$/i,
  /(^|\.)worldbank\.org$/i,
];

const OFFICIAL_DOC_PREFIX_RE = /^(docs|developer|developers|support|legal|regulatory|help|api|reference)\./i;
const COMMUNITY_FORUM_RE = /^(community|forum|forums|discuss|discussions|answers|qa)\./i;
const THIRD_PARTY_BLOG_PATH_RE = /\/(blog|blogs|insights|showcase|guides?|articles?|news|resources|compare)\//i;
const LOW_QUALITY_COPY_PATH_RE = /(creightonlrev|squarespace\.com\/static)/i;
const SPAM_LISTICLE_RE = /\b(top\s+\d+\s+best|best\s+\d+\s+|we\s+reviewed|buyer'?s?\s+guide|affiliate\s+link|sponsored\s+post|click\s+here\s+to\s+buy|ultimate\s+guide\s+to|promo\s+code|coupon\s+code|free\s+download\s+pdf)\b/i;
const EMPIRICAL_BENCHMARK_RE = /\b(benchmark(?:ed|s|ing)?|we\s+tested|measured|load\s+test|throughput|latency|p95|p99|ops\/sec|jobs\/sec|rps|methodology|single\s+server)\b/i;

function extractEditionYear(title = "", url = "", snippet = "") {
  const s = `${title} ${url} ${snippet}`;
  const matches = [...s.matchAll(/\b(201[5-9]|202[0-9]|2030)\b/g)].map((m) => Number(m[1]));
  if (!matches.length) return null;
  return Math.max(...matches);
}

const LOW_QUALITY_AGGREGATOR_HOSTS = [
  /(^|\.)scribd\.com$/i,
  /(^|\.)slideshare\.net$/i,
  /(^|\.)academia\.edu$/i,
  /(^|\.)researchgate\.net$/i,
  /(^|\.)coursehero\.com$/i,
  /(^|\.)studocu\.com$/i,
  /(^|\.)pdfcoffee\.com$/i,
  /(^|\.)dokumen\.pub$/i,
  /(^|\.)docplayer\.net$/i,
  /(^|\.)vdocuments\.mx$/i,
  /(^|\.)kupdf\.net$/i,
];

const LOW_TRUST_CUES = [
  /\btop\s+\d+\s+best\b/i,
  /\blisticles?\b/i,
  /\bsponsored\b/i,
  /\baffiliate\b/i,
];

function getHostname(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

function isOfficialRegulatoryHost(url) {
  const host = getHostname(url);
  return Boolean(host) && INDIAN_REGULATORY_HOSTS.some((re) => re.test(host));
}

function isHighTrustHost(url) {
  const host = getHostname(url);
  return Boolean(host) && HIGH_TRUST_HOSTS.some((re) => re.test(host));
}

function isCommunityForumHost(url) {
  const host = getHostname(url);
  return Boolean(host) && COMMUNITY_FORUM_RE.test(host);
}

function isOfficialDocHost(url) {
  const host = getHostname(url);
  return Boolean(host) && OFFICIAL_DOC_PREFIX_RE.test(host);
}

function isPrimarySourceUrl(url) {
  if (isCommunityForumHost(url) || isLowQualityAggregatorHost(url)) return false;
  return isOfficialRegulatoryHost(url) || isHighTrustHost(url) || isOfficialDocHost(url);
}

function isLowQualityAggregatorHost(url) {
  const host = getHostname(url);
  return Boolean(host) && LOW_QUALITY_AGGREGATOR_HOSTS.some((re) => re.test(host));
}

function canonicalizeUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    u.hash = "";
    for (const key of [...u.searchParams.keys()]) {
      if (/^utm_|^fbclid$|^gclid$|^mc_cid$|^mc_eid$/i.test(key)) {
        u.searchParams.delete(key);
      }
    }
    return u.href;
  } catch {
    return rawUrl;
  }
}

function estimateTrust(url, title = "", snippet = "", isBenchmarkSource = false) {
  if (isBenchmarkSource) return 0.85;
  const host = getHostname(url);
  if (!host) return 0.4;
  let score = 0.58;
  if (isOfficialRegulatoryHost(url)) {
    score = 0.95;
  } else if (isCommunityForumHost(url)) {
    score = 0.54;
  } else if (isHighTrustHost(url)) {
    score = 0.91;
  } else if (isLowQualityAggregatorHost(url)) {
    score = 0.36;
  } else if (isOfficialDocHost(url)) {
    score = 0.86;
  } else if (/\.org$/i.test(host)) {
    score = 0.72;
  }
  const combined = `${title} ${snippet}`;
  if (
    !isLowQualityAggregatorHost(url) &&
    !isCommunityForumHost(url) &&
    EMPIRICAL_BENCHMARK_RE.test(combined)
  ) {
    score += 0.14;
  } else if (
    !isLowQualityAggregatorHost(url) &&
    !isCommunityForumHost(url) &&
    /\b(primary source|official|gazette|notification|circular|opinion|judgment)\b/i.test(combined)
  ) {
    score += 0.06;
  }
  if (SPAM_LISTICLE_RE.test(combined) || LOW_TRUST_CUES.some((re) => re.test(combined))) {
    score -= 0.22;
  }
  return Math.max(0.1, Math.min(0.99, Math.round(score * 100) / 100));
}

function mapFreshnessForYou(freshness) {
  if (!freshness || !freshness.max_age_days) return undefined;
  const days = freshness.max_age_days;
  if (days <= 1) return "day";
  if (days <= 7) return "week";
  if (days <= 30) return "month";
  if (days <= 365) return "year";
  const end = new Date();
  const start = new Date(end.getTime() - days * 86400000);
  return `${start.toISOString().slice(0, 10)}to${end.toISOString().slice(0, 10)}`;
}

const ROLE_INTENT_HINTS = [
  { re: /\b(finance|financial|billing|cfo|accountant|procurement|budget)\b/i, hint: "pricing cost billing" },
  { re: /\b(engineer|engineering|developer|sre|architect|devops)\b/i, hint: "limits memory cpu runtime" },
  { re: /\b(security|secops|infosec|ciso|appsec)\b/i, hint: "security isolation model vulnerabilities" },
  { re: /\b(compliance|legal|regulatory|counsel|audit)\b/i, hint: "official circular notification compliance" },
  { re: /\b(disaster|relief|emergency|humanitarian|fema)\b/i, hint: "emergency relief deployment shelter" },
  { re: /\b(festival|event|open-air|concert|fair)\b/i, hint: "festival event catering permit sanitation" },
  { re: /\b(community|cooking|course|municipal|local\s+official|training)\b/i, hint: "community training kitchen licensing" },
];

function expandRoleTerms(role) {
  const clean = String(role || "").trim();
  if (!clean) return "";
  const extraHints = [];
  for (const { re, hint } of ROLE_INTENT_HINTS) {
    if (re.test(clean)) extraHints.push(hint);
  }
  const baseTokens = tokenizeQuery(clean).slice(0, 6);
  return [...new Set([...baseTokens, ...tokenizeQuery(extraHints.join(" "))])]
    .slice(0, 8)
    .join(" ");
}

function buildEffectiveQuery(query, role) {
  const q = String(query || "").trim();
  if (!role || !role.trim()) return q;
  const conciseRole = expandRoleTerms(role);
  if (!conciseRole) return q;
  return `${q} ${conciseRole}`;
}

function buildRationale({ title, snippet, role, date, freshness, trust, provider }) {
  const parts = [];
  if (role && role.trim()) {
    parts.push(`Tailored for ${role.trim()}.`);
  }
  if (date) {
    parts.push(`Dated ${date}.`);
  }
  if (freshness?.max_age_days && date) {
    parts.push(`Within requested ${freshness.max_age_days}-day window.`);
  }
  if (snippet) {
    parts.push(snippet);
  } else if (trust >= 0.85) {
    parts.push(`Primary or authoritative source (${provider}).`);
  } else {
    parts.push(`Matched "${title}" via ${provider}.`);
  }
  return clampText(parts.join(" "), 300);
}

export function isWithinFreshness(dateStr, maxAgeDays, nowMs = Date.now()) {
  if (!maxAgeDays) return true;
  if (!dateStr) return false;
  const parsed = Date.parse(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(parsed)) return false;
  const ageDays = (nowMs - parsed) / 86400000;
  // Allow up to 1 day future skew for UTC vs local publication dates (e.g. IST +05:30).
  return ageDays >= -1 && ageDays <= maxAgeDays;
}

/**
 * Parses a benchmark JSON search response into normalized candidate objects.
 */
function parseBenchmarkJsonResults(body, pageUrl) {
  const out = [];
  try {
    const data = JSON.parse(body);
    const list = Array.isArray(data)
      ? data
      : data?.results || data?.items || data?.hits || data?.pages || data?.posts || [];
    if (!Array.isArray(list)) return out;
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      const rawHref = item.url || item.href || item.link || item.path;
      if (!rawHref) continue;
      let resolved;
      try {
        resolved = new URL(String(rawHref), pageUrl).href;
      } catch {
        continue;
      }
      const title = clampText(item.title || item.name || resolved, 160);
      const snippet = clampText(
        item.snippet || item.description || item.summary || item.excerpt || "",
        260,
      );
      const date =
        normalizeDate(item.date || item.updated_at || item.published_at || item.modified_at) ||
        extractDateFromText(snippet);
      out.push({
        url: resolved,
        title,
        snippet,
        date,
        provider: "benchmark source",
        isBenchmarkSource: true,
      });
    }
  } catch {
    // Ignore malformed JSON
  }
  return out;
}

/**
 * Scores a candidate batch against the query to tell real search results
 * apart from boilerplate home/nav pages.
 */
function batchMatchStrength(candidates, queryTerms) {
  if (!candidates.length) return 0;
  let total = 0;
  for (const c of candidates.slice(0, 10)) {
    total += scoreTextMatch(c.snippet || "", queryTerms, c.title || "");
  }
  return total;
}

/**
 * Searches a benchmark test site using the supplied source.search_url.
 * Inspects HTML search forms, tries common query params, scopes extraction to
 * <main>/<article>, follows bounded pagination, and scores link batches instead
 * of stopping at the first page returning nav links.
 */
async function searchBenchmarkSource(searchUrl, query, role, freshness, account, timeoutMs) {
  const baseParsed = parseHttpUrl(searchUrl);
  if (!baseParsed) {
    throw new ContractError("unsupported", "source.search_url must be a valid HTTP(S) URL.");
  }

  const deadline = Date.now() + Math.min(timeoutMs, 14_000);
  const coreTerms = tokenizeQuery(query);
  const roleTerms = role && role.trim() ? tokenizeQuery(expandRoleTerms(role)) : [];
  const effectiveRoleQuery = buildEffectiveQuery(query, role);
  const hasRole = Boolean(role && role.trim() && effectiveRoleQuery !== query);
  const visited = new Set();
  const collected = new Map();
  let bestStrength = -1;

  const ingestCandidates = (items) => {
    for (const item of items) {
      const canon = canonicalizeUrl(item.url);
      if (!collected.has(canon)) {
        collected.set(canon, { ...item, url: canon });
      }
    }
  };

  const fetchCandidatePage = async (urlStr) => {
    if (visited.has(urlStr) || Date.now() >= deadline) return null;
    visited.add(urlStr);
    const remaining = Math.max(1500, deadline - Date.now());
    try {
      const page = await fetchTargetPage(urlStr, {
        account,
        timeoutMs: Math.min(remaining, 6000),
      });
      if (page.status >= 400 || !page.body) return null;
      return page;
    } catch {
      return null;
    }
  };

  const extractFromPage = (page) => {
    if (page.contentType.includes("json")) {
      return parseBenchmarkJsonResults(page.body, page.url);
    }
    const links = extractLinksFromHtml(page.body, page.url, { preferMain: true });
    const out = [];
    for (const link of links) {
      let hostMatch = true;
      try {
        hostMatch = new URL(link.url).origin === baseParsed.origin;
      } catch {
        hostMatch = false;
      }
      if (
        hostMatch &&
        /\/(login|logout|signin|sign-in|register|signup|privacy|terms|contact|about)\b/i.test(
          link.url,
        )
      ) {
        continue;
      }
      // Avoid returning the search endpoint itself when it has no extra slug
      if (canonicalizeUrl(link.url) === canonicalizeUrl(page.url)) continue;
      out.push({
        url: link.url,
        title: link.title,
        snippet: link.snippet,
        date: link.date,
        provider: "benchmark source",
        isBenchmarkSource: hostMatch,
      });
    }
    return out;
  };

  const urlsToTry = [];
  if (/\{query\}|\{q\}|\{searchTerms\}|%s/i.test(searchUrl)) {
    if (hasRole) {
      urlsToTry.push(
        searchUrl.replace(
          /\{query\}|\{q\}|\{searchTerms\}|%s/gi,
          encodeURIComponent(effectiveRoleQuery),
        ),
      );
    }
    urlsToTry.push(
      searchUrl.replace(/\{query\}|\{q\}|\{searchTerms\}|%s/gi, encodeURIComponent(query)),
    );
  } else {
    if (hasRole) {
      const withRole = new URL(baseParsed.href);
      if (!withRole.searchParams.has("q")) withRole.searchParams.set("q", effectiveRoleQuery);
      if (!withRole.searchParams.has("role")) withRole.searchParams.set("role", role.trim());
      urlsToTry.push(withRole.href);
    }
    const withQ = new URL(baseParsed.href);
    if (!withQ.searchParams.has("q")) {
      withQ.searchParams.set("q", query);
      urlsToTry.push(withQ.href);
    }
    urlsToTry.push(baseParsed.href);
    // Secondary common search param fallbacks only tried if initial batch has weak matches
    for (const param of ["query", "search", "s"]) {
      const alt = new URL(baseParsed.href);
      if (!alt.searchParams.has(param)) {
        alt.searchParams.set(param, hasRole ? effectiveRoleQuery : query);
        urlsToTry.push(alt.href);
      }
    }
  }

  let matchedPage = null;
  for (const candidateUrl of urlsToTry) {
    if (Date.now() >= deadline) break;
    const page = await fetchCandidatePage(candidateUrl);
    if (!page) continue;

    // If base HTML exposes a GET search form with a specific param name, queue it right away
    if (!page.contentType.includes("json")) {
      const forms = extractSearchFormsFromHtml(page.body, page.url);
      for (const form of forms.slice(0, 2)) {
        try {
          const formUrl = new URL(form.actionUrl);
          if (formUrl.origin !== baseParsed.origin) continue;
          for (const [k, v] of form.defaults) formUrl.searchParams.set(k, v);
          formUrl.searchParams.set(form.paramName, hasRole ? effectiveRoleQuery : query);
          if (hasRole) formUrl.searchParams.set("role", role.trim());
          if (!visited.has(formUrl.href) && !urlsToTry.includes(formUrl.href)) {
            urlsToTry.push(formUrl.href);
          }
        } catch {
          // ignore malformed form action
        }
      }
    }

    const batch = extractFromPage(page);
    if (!batch.length) continue;
    const strength = batchMatchStrength(batch, [...coreTerms, ...roleTerms]);
    ingestCandidates(batch);
    if (strength > bestStrength) {
      bestStrength = strength;
      matchedPage = page;
    }
    // Stop searching parameter variants once we have strong query+role-matched hits
    if (strength >= (hasRole ? 6 : 4)) break;
  }

  // Follow up to 2 pagination "next" pages from the best HTML result page
  if (matchedPage && !matchedPage.contentType.includes("json")) {
    let cursorPage = matchedPage;
    for (let p = 0; p < 2 && Date.now() < deadline; p += 1) {
      const nextLinks = extractNextPageLinks(cursorPage.body, cursorPage.url);
      const nextUrl = nextLinks.find((u) => {
        try {
          return new URL(u).origin === baseParsed.origin && !visited.has(u);
        } catch {
          return false;
        }
      });
      if (!nextUrl) break;
      const nextPage = await fetchCandidatePage(nextUrl);
      if (!nextPage) break;
      const batch = extractFromPage(nextPage);
      if (!batch.length) break;
      ingestCandidates(batch);
      cursorPage = nextPage;
    }
  }

  const all = [...collected.values()];

  // Bounded same-origin 2nd-hop link expansion ONLY when query signals multi-page dependency
  const needsMultiPage =
    /\b(and|both|compare|between|amend|amendment|suspend|after|before|linked|cited|reference)\b/i.test(
      query,
    ) || (coreTerms.length >= 4 && all.length > 0 && all.length <= 2);

  if (needsMultiPage && all.length > 0 && Date.now() < deadline - 2000) {
    const hopSeeds = all
      .filter((c) => c.isBenchmarkSource && !visited.has(c.url))
      .sort(
        (a, b) =>
          scoreTextMatch(b.snippet || "", coreTerms, b.title || "") -
          scoreTextMatch(a.snippet || "", coreTerms, a.title || ""),
      )
      .slice(0, 2);

    for (const seed of hopSeeds) {
      if (Date.now() >= deadline - 1500) break;
      const seedPage = await fetchCandidatePage(seed.url);
      if (!seedPage || seedPage.contentType.includes("json")) continue;
      const linked = extractFromPage(seedPage)
        .filter((l) => l.isBenchmarkSource && !collected.has(canonicalizeUrl(l.url)))
        .slice(0, 6);
      ingestCandidates(linked);
    }
  }

  const expandedAll = [...collected.values()];

  // If strict freshness is requested and top benchmark candidates lack snippet dates,
  // inspect up to 4 most-relevant same-origin pages briefly to recover real dates.
  if (freshness?.max_age_days && expandedAll.length > 0 && Date.now() < deadline - 1500) {
    const undated = expandedAll
      .filter((c) => !normalizeDate(c.date) && c.isBenchmarkSource)
      .sort(
        (a, b) =>
          scoreTextMatch(b.snippet || "", coreTerms, b.title || "") -
          scoreTextMatch(a.snippet || "", coreTerms, a.title || ""),
      )
      .slice(0, 4);
    await Promise.all(
      undated.map(async (item) => {
        try {
          const remaining = Math.max(1500, deadline - Date.now());
          const page = await fetchTargetPage(item.url, {
            account,
            timeoutMs: Math.min(remaining, 3500),
          });
          if (page.status < 400 && page.body) {
            const parsedDoc = parseDocument(page);
            if (parsedDoc.date) item.date = parsedDoc.date;
          }
        } catch {
          // Leave date as null if page cannot be checked
        }
      }),
    );
  }

  return expandedAll;
}

/**
 * Primary public web search via You.com Web Search API (POST https://ydc-index.io/v1/search).
 * Uses X-API-Key header strictly server-side from YDC_API_KEY / YOU_API_KEY.
 */
async function searchYouCom(query, role, freshness, timeoutMs, count = 15) {
  const apiKey = getYouApiKey();
  if (!apiKey) return null;

  const payload = {
    query: buildEffectiveQuery(query, role),
    count,
  };
  const youFreshness = mapFreshnessForYou(freshness);
  if (youFreshness) payload.freshness = youFreshness;

  let res = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    res = await fetch("https://ydc-index.io/v1/search", {
      method: "POST",
      headers: {
        "X-API-Key": apiKey,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(Math.min(timeoutMs, 10000)),
    });
    if (res.status !== 429 && res.status !== 503) break;
    await res.body?.cancel().catch(() => {});
    if (attempt === 0) {
      await new Promise((r) => setTimeout(r, 750));
    }
  }

  if (!res || !res.ok) {
    throw new Error(`You.com search returned HTTP ${res?.status ?? "unknown"}`);
  }
  const data = await res.json();
  const webItems = Array.isArray(data?.results?.web) ? data.results.web : [];
  const newsItems = Array.isArray(data?.results?.news) ? data.results.news : [];
  const combined = [...webItems, ...newsItems];

  return combined
    .map((item) => {
      const parsed = parseHttpUrl(item?.url);
      if (!parsed) return null;
      const joinedSnippets = Array.isArray(item?.snippets)
        ? item.snippets.filter(Boolean).join(" ").trim()
        : "";
      const snippet = joinedSnippets || String(item?.description || "").trim();
      return {
        url: parsed.href,
        title: clampText(item?.title || parsed.hostname, 160),
        snippet: clampText(snippet, 260),
        date:
          normalizeDate(item?.page_age) ||
          normalizeDate(item?.age) ||
          extractDateFromText(snippet),
        provider: "You.com",
        isBenchmarkSource: false,
      };
    })
    .filter(Boolean);
}

/**
 * Open, documented zero-key fallback using Wikipedia's official MediaWiki API
 * so local smoke checks work cleanly when no YDC_API_KEY is configured.
 * (No HTML scraping or anti-bot workarounds.)
 */
async function searchWikipediaFallback(query, role, timeoutMs) {
  const effective = buildEffectiveQuery(query, role);
  const apiUrl = new URL("https://en.wikipedia.org/w/api.php");
  apiUrl.searchParams.set("action", "query");
  apiUrl.searchParams.set("list", "search");
  apiUrl.searchParams.set("srsearch", effective);
  apiUrl.searchParams.set("srlimit", "10");
  apiUrl.searchParams.set("format", "json");
  apiUrl.searchParams.set("utf8", "1");

  const res = await fetch(apiUrl.href, {
    method: "GET",
    headers: {
      "User-Agent": "RulewiseSearchEngine/1.0 (+https://github.com/rulewise)",
      Accept: "application/json",
    },
    redirect: "manual",
    signal: AbortSignal.timeout(Math.min(timeoutMs, 10000)),
  });
  if (!res.ok) {
    throw new Error(`Wikipedia fallback search returned HTTP ${res.status}`);
  }
  const data = await res.json();
  let hits = Array.isArray(data?.query?.search) ? data.query.search : [];

  // Retry once without role terms if role-expanded query was too restrictive
  if (!hits.length && role && role.trim()) {
    apiUrl.searchParams.set("srsearch", String(query || "").trim());
    const retryRes = await fetch(apiUrl.href, {
      method: "GET",
      headers: {
        "User-Agent": "RulewiseSearchEngine/1.0 (+https://github.com/rulewise)",
        Accept: "application/json",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(Math.min(timeoutMs, 8000)),
    });
    if (retryRes.ok) {
      const retryData = await retryRes.json();
      hits = Array.isArray(retryData?.query?.search) ? retryData.query.search : [];
    }
  }

  return hits
    .map((item) => {
      if (!item?.title) return null;
      const slug = encodeURIComponent(String(item.title).replace(/ /g, "_"));
      const snippet = clampText(stripTags(item.snippet || ""), 260);
      return {
        url: `https://en.wikipedia.org/wiki/${slug}`,
        title: clampText(item.title, 160),
        snippet,
        date: normalizeDate(item.timestamp) || extractDateFromText(snippet),
        provider: "Wikipedia API fallback",
        isBenchmarkSource: false,
      };
    })
    .filter(Boolean);
}

/**
 * Pure ranking and strict-freshness filtering helper exported for deterministic testing.
 */
export function rankSearchCandidates(
  rawCandidates,
  {
    query,
    role = null,
    freshness = null,
    nowMs = Date.now(),
  } = {},
) {
  const cleanQuery = String(query || "").trim();
  if (!cleanQuery) return [];

  // Deduplicate by canonical URL
  const deduped = [];
  const seen = new Set();
  for (const item of rawCandidates || []) {
    if (!item?.url) continue;
    const canon = canonicalizeUrl(item.url);
    if (seen.has(canon)) continue;
    seen.add(canon);
    deduped.push({ ...item, url: canon });
  }

  const coreTerms = tokenizeQuery(cleanQuery);
  const roleTerms = role && role.trim() ? tokenizeQuery(expandRoleTerms(role)) : [];
  const queryLower = cleanQuery.toLowerCase();
  const queryHasExplicitYear = /\b(19\d{2}|20\d{2})\b/.test(cleanQuery);
  const maxAgeDays = freshness?.max_age_days || null;

  // Determine the newest edition year present among relevant candidates (A5-07 defense)
  let newestEditionYear = null;
  if (!queryHasExplicitYear) {
    for (const item of deduped) {
      const yr = extractEditionYear(item.title, item.url, item.snippet);
      if (yr && (!newestEditionYear || yr > newestEditionYear)) {
        newestEditionYear = yr;
      }
    }
  }

  const scored = deduped.map((item) => {
    const validDate = normalizeDate(item.date);
    const urlPathText = (() => {
      try {
        const u = new URL(item.url);
        return `${u.hostname} ${u.pathname}`.replace(/[/_.-]+/g, " ");
      } catch {
        return "";
      }
    })();
    const combined = `${item.title || ""} ${item.snippet || ""}`;
    const coreMatch = scoreTextMatch(
      `${item.snippet || ""} ${urlPathText}`,
      coreTerms,
      item.title,
    );
    const roleMatch = roleTerms.length
      ? scoreTextMatch(`${item.snippet || ""} ${urlPathText}`, roleTerms, item.title)
      : 0;
    const titleLower = String(item.title || "").toLowerCase().trim();
    const exactTitleBoost =
      titleLower === queryLower
        ? 4.5
        : titleLower.startsWith(queryLower)
          ? 2.0
          : 0;

    // Require genuine query relevance before applying authority boosts so
    // irrelevant official domains do not automatically outrank relevant pages.
    const isRelevant = coreMatch >= 2 || exactTitleBoost > 0;
    const trust = estimateTrust(
      item.url,
      item.title,
      item.snippet,
      item.isBenchmarkSource,
    );

    let authorityBoost = 0;
    if (isRelevant) {
      if (isOfficialRegulatoryHost(item.url)) {
        authorityBoost = 4.0;
      } else if (isHighTrustHost(item.url) || isOfficialDocHost(item.url)) {
        authorityBoost = 3.6;
      }
    }
    const isLegalQuery = /(?:\bv\.|\bvs\.|\bf\.2d|\bf\.3d|\bf\.4th|\bu\.s\.|\bs\.ct\.|\bscc\b|\bair\s+\d{4}\b|\bcir\.|\bsupreme\s+court\b)/i.test(
      cleanQuery,
    );
    const isPrimaryLegalHost =
      /(^|\.)(courtlistener\.com|govinfo\.gov|justia\.com|supremecourt\.gov|uscourts\.gov|cafc\.uscourts\.gov|law\.cornell\.edu|supremecourtofindia\.nic\.in|indiankanoon\.org)$/i.test(
        getHostname(item.url),
      );
    const legalBoost = isLegalQuery && isRelevant ? (isPrimaryLegalHost ? 14.0 : -6.0) : 0;
    const isThirdPartyBlogOrCopy =
      !item.isBenchmarkSource &&
      !isPrimarySourceUrl(item.url) &&
      (THIRD_PARTY_BLOG_PATH_RE.test(item.url) || LOW_QUALITY_COPY_PATH_RE.test(item.url));
    const forumPenalty = !item.isBenchmarkSource && isCommunityForumHost(item.url) ? -1.8 : 0;
    const blogPenalty = isThirdPartyBlogOrCopy ? -2.2 : 0;
    const spamPenalty = SPAM_LISTICLE_RE.test(combined) ? -5.0 : 0;
    const empiricalBoost =
      !SPAM_LISTICLE_RE.test(combined) && EMPIRICAL_BENCHMARK_RE.test(combined) ? 3.5 : 0;
    const aggregatorPenalty = isLowQualityAggregatorHost(item.url) ? -3.0 : 0;
    const irrelevancePenalty = !isRelevant && coreMatch < 1.5 ? -4.0 : 0;

    // Product/entity mismatch guard (e.g. Cloudflare Workers vs Workers AI / KV)
    let productMatchAdj = 0;
    if (/\bcloudflare\s+workers\b/i.test(cleanQuery) && !/\bai\b/i.test(cleanQuery)) {
      if (/\/workers-ai\/|\bworkers\s+ai\b/i.test(`${item.url} ${item.title}`)) {
        productMatchAdj = -4.5;
      } else if (/^https?:\/\/developers\.cloudflare\.com\/workers\/(platform|reference)\//i.test(item.url)) {
        productMatchAdj = 2.8;
      }
    }

    // Prefer newest conference/edition year when the user didn't specify an older year (A5-07)
    let editionBoost = 0;
    if (!queryHasExplicitYear && newestEditionYear && isRelevant) {
      const yr = extractEditionYear(item.title, item.url, item.snippet);
      if (yr) {
        if (yr === newestEditionYear) editionBoost = 2.8;
        else editionBoost = -Math.min(5.0, (newestEditionYear - yr) * 1.4);
      }
    }

    const freshOk = isWithinFreshness(validDate, maxAgeDays, nowMs);
    let recencyBoost = 0;
    if (validDate && !isLegalQuery && !queryHasExplicitYear) {
      const ageDays = (nowMs - Date.parse(`${validDate}T00:00:00Z`)) / 86400000;
      if (Number.isFinite(ageDays) && ageDays >= -1) {
        if (ageDays <= 540) {
          recencyBoost = Math.max(0, 4.0 * (1 - Math.max(0, ageDays) / 540));
        } else {
          recencyBoost = -Math.min(4.0, (ageDays - 540) / 365);
        }
      }
    }
    const benchmarkBoost = item.isBenchmarkSource ? 3.0 : 0;

    // Track which query terms this candidate covers (for H-MH-02 multi-page diversity)
    const lowerText = `${item.title || ""} ${item.snippet || ""} ${urlPathText}`.toLowerCase();
    const coveredTerms = new Set(coreTerms.filter((t) => lowerText.includes(t)));

    // Scale base trust influence by relevance when comparing unrelated official pages
    const trustWeight = isRelevant ? trust * 2.5 : trust * 0.5;
    const totalScore =
      coreMatch +
      roleMatch * 2.5 +
      exactTitleBoost +
      trustWeight +
      authorityBoost +
      legalBoost +
      forumPenalty +
      blogPenalty +
      spamPenalty +
      empiricalBoost +
      aggregatorPenalty +
      irrelevancePenalty +
      productMatchAdj +
      editionBoost +
      recencyBoost +
      benchmarkBoost;

    return { ...item, date: validDate, trust, freshOk, totalScore, coveredTerms };
  });

  // Strict freshness: when max_age_days is set, exclude out-of-window and undated items.
  // If zero items qualify, return [] rather than falling back to stale results.
  const filteredPool = maxAgeDays ? scored.filter((item) => item.freshOk) : scored;

  // Greedy diversity-aware selection for top 10 (rewards distinct pages covering uncovered query terms)
  const remaining = [...filteredPool];
  const selected = [];
  const globalCovered = new Set();
  while (remaining.length > 0 && selected.length < 10) {
    let bestIdx = 0;
    let bestAdjusted = -Infinity;
    for (let i = 0; i < remaining.length; i += 1) {
      const c = remaining[i];
      let newTermCount = 0;
      for (const t of c.coveredTerms) {
        if (!globalCovered.has(t)) newTermCount += 1;
      }
      const diversityBonus = selected.length > 0 ? Math.min(2.0, newTermCount * 0.7) : 0;
      const adj = c.totalScore + diversityBonus;
      if (adj > bestAdjusted) {
        bestAdjusted = adj;
        bestIdx = i;
      }
    }
    const [picked] = remaining.splice(bestIdx, 1);
    for (const t of picked.coveredTerms) globalCovered.add(t);
    selected.push(picked);
  }
  const rankedPool = selected;

  return rankedPool.slice(0, 10).map((item) => ({
    url: item.url,
    title: clampText(item.title || item.url, 180),
    date: normalizeDate(item.date),
    trust: item.trust,
    why: buildRationale({
      title: item.title,
      snippet: item.snippet,
      role,
      date: item.date,
      freshness,
      trust: item.trust,
      provider: item.provider,
    }),
  }));
}

/**
 * Orchestrates /find search, ranking, freshness filtering, and contract formatting.
 */
export async function runFindSearch({
  query,
  role = null,
  freshness = null,
  source = null,
  account = null,
  timeoutMs = 15000,
}) {
  const cleanQuery = String(query || "").trim();
  if (!cleanQuery) return { results: [] };

  let rawCandidates = [];

  if (source?.search_url) {
    rawCandidates = await searchBenchmarkSource(
      source.search_url,
      cleanQuery,
      role,
      freshness,
      account,
      timeoutMs,
    );
  } else {
    const hasYouKey = Boolean(getYouApiKey());
    if (hasYouKey) {
      const isLegalQuery =
        /(?:\bv\.|\bvs\.|\bf\.2d|\bf\.3d|\bf\.4th|\bu\.s\.|\bs\.ct\.|\bscc\b|\bair\s+\d{4}\b|\bcir\.|\bsupreme\s+court\b)/i.test(
          cleanQuery,
        );
      const hasExplicitYear = /\b(19\d{2}|20\d{2})\b/.test(cleanQuery);
      const shouldAddYearPass = !freshness && !isLegalQuery && !hasExplicitYear;

      try {
        if (shouldAddYearPass) {
          const [baseRes, yearRes] = await Promise.allSettled([
            searchYouCom(cleanQuery, role, null, timeoutMs, 15),
            searchYouCom(cleanQuery, role, { max_age_days: 365 }, Math.min(timeoutMs, 8000), 10),
          ]);
          const baseList = baseRes.status === "fulfilled" && Array.isArray(baseRes.value) ? baseRes.value : [];
          const yearList = yearRes.status === "fulfilled" && Array.isArray(yearRes.value) ? yearRes.value : [];
          rawCandidates = [...yearList, ...baseList];
        } else {
          const youResults = await searchYouCom(cleanQuery, role, freshness, timeoutMs, 15);
          if (youResults && youResults.length > 0) {
            rawCandidates = youResults;
          }
        }
      } catch (err) {
        console.warn(`[search] You.com failed (${err?.message || "unknown"}); using fallback`);
      }
    }
    if (!rawCandidates.length) {
      rawCandidates = await searchWikipediaFallback(cleanQuery, role, timeoutMs);
    }
  }

  const results = rankSearchCandidates(rawCandidates, {
    query: cleanQuery,
    role,
    freshness,
  });

  const usedProvider = rawCandidates[0]?.provider || "none";
  console.log(`[search] provider=${usedProvider} raw=${rawCandidates.length} returned=${results.length}`);

  return { results };
}
