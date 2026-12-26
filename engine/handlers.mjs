import { getYouApiKey } from "./env.mjs";
import { fetchTargetPage } from "./http-client.mjs";
import {
  detectOutdatedOrVersionDrift,
  parseDocument,
  scoreTextMatch,
  tokenizeQuery,
} from "./parser.mjs";
import { runFindSearch } from "./search.mjs";
import {
  CONTRACT_VERSION,
  ContractError,
  REPLY_LIMITS,
  SLICE_KINDS,
  accountFingerprint,
  clampText,
  clampUtf8,
  dedupeWarnings,
  isBenchmarkSiteHost,
  makeWarning,
  normalizeAccount,
  normalizeDate,
  parseHttpUrl,
  redactSecrets,
} from "./security.mjs";

const PAGE_CACHE_TTL_MS = 90_000;
const PAGE_CACHE_MAX = 40;
const pageCache = new Map();
const inFlightFetches = new Map();

function cacheKeyFor(url, account) {
  let origin = "";
  try {
    origin = new URL(url).origin;
  } catch {
    origin = "";
  }
  return `${url}|${accountFingerprint(account, origin)}`;
}

function getCachedDoc(url, account) {
  const key = cacheKeyFor(url, account);
  const entry = pageCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    pageCache.delete(key);
    return null;
  }
  return entry.doc;
}

function setCachedDoc(url, account, doc, { cacheable = true } = {}) {
  if (!cacheable) return;
  const key = cacheKeyFor(url, account);
  if (pageCache.size >= PAGE_CACHE_MAX) {
    const oldestKey = pageCache.keys().next().value;
    if (oldestKey) pageCache.delete(oldestKey);
  }
  pageCache.set(key, { doc, expiresAt: Date.now() + PAGE_CACHE_TTL_MS });
}

function validateEnvelope(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ContractError("unsupported", "Request body must be a JSON object.");
  }
  if (body.contract !== CONTRACT_VERSION) {
    throw new ContractError(
      "unsupported",
      `Unsupported contract; expected "${CONTRACT_VERSION}".`,
    );
  }
}

/**
 * Optional public-web content extraction fallback via You.com Contents API.
 * NEVER called for benchmark test sites or requests containing account credentials.
 */
async function tryYouComContents(url, timeoutMs) {
  const apiKey = getYouApiKey();
  if (!apiKey) return null;
  try {
    const res = await fetch("https://ydc-index.io/v1/contents", {
      method: "POST",
      headers: {
        "X-API-Key": apiKey,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        urls: [url],
        formats: ["markdown", "html"],
        crawl_timeout: Math.max(5, Math.min(20, Math.floor(timeoutMs / 1000))),
      }),
      signal: AbortSignal.timeout(Math.min(timeoutMs, 15_000)),
    });
    if (!res.ok) return null;
    const arr = await res.json();
    const item = Array.isArray(arr) ? arr[0] : null;
    if (!item) return null;
    const body = item.html || item.markdown || "";
    if (!body) return null;
    return {
      url: item.url || url,
      body,
      contentType: item.html ? "text/html" : "text/plain",
      status: 200,
      lastModified: null,
      truncated: false,
      loginRequired: false,
      isBinary: false,
    };
  } catch {
    return null;
  }
}

async function fetchAndParseDocument(rawUrl, account, { preferLargeTimeout = false } = {}) {
  const parsed = parseHttpUrl(rawUrl);
  if (!parsed) {
    throw new ContractError("unsupported", "url must be a valid HTTP or HTTPS URL.");
  }

  const cached = getCachedDoc(parsed.href, account);
  if (cached) return cached;

  const flightKey = cacheKeyFor(parsed.href, account);
  const existingFlight = inFlightFetches.get(flightKey);
  if (existingFlight) return existingFlight;

  const promise = (async () => {
    const isLargeLikely =
      preferLargeTimeout ||
      /\.(pdf|csv|xml|txt|json)$/i.test(parsed.pathname) ||
      /sec\.gov|10-k|10-q|annual[-_ ]?report|edgar|Archives\/edgar/i.test(parsed.href);
    const timeoutMs = isLargeLikely ? 45_000 : 18_000;
    // Allow up to 12 MiB for large HTML/financial filings so financial tables aren't silently truncated
    const maxBytes = isLargeLikely ? 12 * 1024 * 1024 : 6 * 1024 * 1024;

    let fetched = null;
    let fetchError = null;
    try {
      fetched = await fetchTargetPage(parsed.href, {
        account,
        timeoutMs,
        maxBytes,
      });
    } catch (err) {
      fetchError = err;
    }

    const canUseYouContents =
      !account &&
      !isBenchmarkSiteHost(parsed.hostname) &&
      Boolean(getYouApiKey());

    // Fallback to You.com Contents API for blocked/binary/failed public web pages
    if (
      canUseYouContents &&
      (!fetched || fetched.isBinary || fetched.status === 403 || !fetched.body.trim())
    ) {
      const extracted = await tryYouComContents(parsed.href, 12_000);
      if (extracted) {
        const doc = parseDocument(extracted);
        setCachedDoc(parsed.href, account, doc);
        return doc;
      }
    }

    if (!fetched) {
      if (fetchError instanceof ContractError) throw fetchError;
      throw new ContractError(
        "internal",
        redactSecrets(fetchError?.message || "Failed to retrieve target URL.", account),
        502,
      );
    }

    // If HTTP 404/410 with empty body, surface not_found cleanly
    if ((fetched.status === 404 || fetched.status === 410) && !fetched.body.trim()) {
      throw new ContractError("not_found", `Target URL returned HTTP ${fetched.status}.`, 404);
    }

    const doc = parseDocument(fetched);
    if (fetched.status >= 400 && fetched.status !== 401 && fetched.status !== 403) {
      doc.warnings = dedupeWarnings([
        ...doc.warnings,
        makeWarning(
          fetched.status === 404 || fetched.status === 410 ? "not_found" : "other",
          `Target URL returned HTTP ${fetched.status}.`,
        ),
      ]);
    }

    // Never cache authenticated responses, Set-Cookie responses, login gates, or HTTP errors
    const cacheable =
      !account &&
      !fetched.hadSetCookie &&
      !fetched.loginRequired &&
      fetched.status >= 200 &&
      fetched.status < 300;
    setCachedDoc(parsed.href, account, doc, { cacheable });
    return doc;
  })();

  inFlightFetches.set(flightKey, promise);
  try {
    return await promise;
  } finally {
    if (inFlightFetches.get(flightKey) === promise) {
      inFlightFetches.delete(flightKey);
    }
  }
}

function fitJsonSize(payload, maxBytes) {
  const encoded = Buffer.byteLength(JSON.stringify(payload), "utf8");
  return encoded <= maxBytes;
}

export async function handleFind(body) {
  validateEnvelope(body);

  if (typeof body.query !== "string") {
    throw new ContractError("unsupported", "query must be a string.");
  }
  const role =
    body.role === undefined || body.role === null
      ? null
      : typeof body.role === "string"
        ? body.role
        : (() => {
            throw new ContractError("unsupported", "role must be a string or null.");
          })();

  let freshness = null;
  if (body.freshness !== undefined && body.freshness !== null) {
    if (typeof body.freshness !== "object" || Array.isArray(body.freshness)) {
      throw new ContractError("unsupported", "freshness must be null or an object.");
    }
    const maxAge = body.freshness.max_age_days;
    if (!Number.isInteger(maxAge) || maxAge <= 0) {
      throw new ContractError(
        "unsupported",
        "freshness.max_age_days must be a positive integer.",
      );
    }
    freshness = { max_age_days: maxAge };
  }

  let source = null;
  if (body.source !== undefined && body.source !== null) {
    if (typeof body.source !== "object" || Array.isArray(body.source)) {
      throw new ContractError("unsupported", "source must be an object.");
    }
    const rawSearchUrl = body.source.search_url;
    if (rawSearchUrl !== undefined && rawSearchUrl !== null && String(rawSearchUrl).trim() !== "") {
      if (!parseHttpUrl(rawSearchUrl)) {
        throw new ContractError(
          "unsupported",
          "source.search_url must be a valid HTTP(S) URL.",
        );
      }
      source = { search_url: rawSearchUrl.trim() };
    }
  }

  const account = normalizeAccount(body.account);

  const response = await runFindSearch({
    query: body.query,
    role,
    freshness,
    source,
    account,
    timeoutMs: 16_000,
  });

  // Strict schema normalization & 64 KiB cap
  const results = (response.results || []).slice(0, 10).map((item) => ({
    url: item.url,
    title: clampText(item.title || item.url, 200),
    date: normalizeDate(item.date),
    trust: Math.max(0, Math.min(1, Number.isFinite(item.trust) ? item.trust : 0.5)),
    why: clampText(item.why || "Matched search query.", 300),
  }));

  const reply = { results };
  while (reply.results.length > 0 && !fitJsonSize(reply, REPLY_LIMITS["/find"])) {
    reply.results.pop();
  }
  return reply;
}

export async function handleInspect(body) {
  validateEnvelope(body);

  if (typeof body.url !== "string" || !parseHttpUrl(body.url)) {
    throw new ContractError("unsupported", "url must be a valid HTTP(S) URL.");
  }
  if (typeof body.query !== "string") {
    throw new ContractError("unsupported", "query must be a string.");
  }
  const account = normalizeAccount(body.account);
  const doc = await fetchAndParseDocument(body.url, account);

  const queryTerms = tokenizeQuery(body.query);
  // Build adjacent 2-word query bigrams so exact metrics ("total assets", "net property")
  // beat verbose prose sections that repeat single words like "assets" many times.
  const queryBigrams = [];
  for (let i = 0; i + 1 < queryTerms.length; i += 1) {
    queryBigrams.push(`${queryTerms[i]} ${queryTerms[i + 1]}`);
  }
  const wantsQuantitative =
    /\b(revenue|income|inventory|inventories|assets|liabilities|cash|eps|margin|sales|profit|loss|debt|equity|cost|price|pricing|fee|charge|limit|cpu|memory|weeks?|percent|%|billion|million|thousand|\$|₹|table|chart|figure|number|total|amount|circular|notification|index|list|schedule|msme|rbi|sebi|gst|mca|cbic)\b/i.test(
      body.query,
    );
  const wantsReviews = /\b(reviews?|comments?|ratings?|feedback|customers?\s+say)\b/i.test(
    body.query,
  );
  const ranked = doc.slices.map((slice, index) => {
    let score = scoreTextMatch(slice.content, queryTerms, slice.title);
    const lowerSlice = `${slice.title || ""} ${slice.content || ""}`.toLowerCase();
    for (const bg of queryBigrams) {
      if (lowerSlice.includes(bg)) score += 3.0;
    }
    // Boost substantive tables/charts when the query seeks structured regulatory/financial evidence
    if (wantsQuantitative && (slice.kind === "table" || slice.kind === "chart")) {
      score += score > 0 ? 4.5 : 1.5;
    }
    if ((slice.tokens || 0) >= 60 && score > 0) {
      score += 1.25;
    } else if ((slice.tokens || 0) < 25) {
      score -= 1.5;
    }
    // Slight preference for primary/non-UGC sections over user review/comment slices (fake recall defense)
    if (!wantsReviews && slice.isUserGenerated) {
      score -= 1.5;
    }
    // Prefer timeline/amendment clauses slightly on regulatory/effective-date queries
    if (
      slice.hasVersionTimeline &&
      /\b(amend|suspend|effective|limit|date|current|as\s+of|on\s+\d|future|deposit|deadline|change)\b/i.test(
        body.query,
      )
    ) {
      score += 2.0;
    }
    return { slice, index, score };
  });

  // Rank most query-relevant slices first while preserving document order on ties
  ranked.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.index - b.index;
  });

  const warnings = [...doc.warnings];
  const capped = ranked.slice(0, 200);
  if (ranked.length > 200) {
    warnings.push(
      makeWarning(
        "partial",
        `Page contained ${ranked.length} slices; outline capped at top 200 matching query.`,
      ),
    );
  }

  const outline = capped.map(({ slice }) => ({
    slice_id: String(slice.slice_id).slice(0, 200),
    kind: SLICE_KINDS.has(slice.kind) ? slice.kind : "section",
    title: clampText(slice.title || slice.slice_id, 180),
    tokens: Math.max(0, Math.floor(Number(slice.tokens) || 0)),
  }));

  const reply = {
    outline,
    warnings: dedupeWarnings(warnings),
  };

  let dropped = false;
  while (reply.outline.length > 1 && !fitJsonSize(reply, REPLY_LIMITS["/inspect"])) {
    reply.outline.pop();
    dropped = true;
  }
  if (dropped) {
    reply.warnings = dedupeWarnings([
      ...reply.warnings,
      makeWarning("partial", "Outline trimmed to fit the 64 KiB response limit."),
    ]);
    while (reply.outline.length > 1 && !fitJsonSize(reply, REPLY_LIMITS["/inspect"])) {
      reply.outline.pop();
    }
  }

  return reply;
}

export async function handleOpen(body) {
  validateEnvelope(body);

  if (typeof body.url !== "string" || !parseHttpUrl(body.url)) {
    throw new ContractError("unsupported", "url must be a valid HTTP(S) URL.");
  }
  if (typeof body.slice_id !== "string" || !body.slice_id.trim() || body.slice_id.length > 200) {
    throw new ContractError(
      "unsupported",
      "slice_id must be a non-empty string up to 200 characters.",
    );
  }
  const account = normalizeAccount(body.account);
  const doc = await fetchAndParseDocument(body.url, account);

  const requestedId = body.slice_id;
  const slice = doc.slices.find((s) => s.slice_id === requestedId);
  if (!slice) {
    throw new ContractError(
      "not_found",
      `No slice found with slice_id "${clampText(requestedId, 80)}".`,
      404,
    );
  }

  // Evaluate outdated warnings against the opened slice itself rather than inheriting
  // false-positive outdated warnings from unrelated sections/dates on the parent page.
  const sliceDate = normalizeDate(slice.date || doc.date);
  const warnings = doc.warnings.filter((w) => w.code !== "outdated");
  const sliceOutdated = detectOutdatedOrVersionDrift(slice.content, sliceDate);
  if (sliceOutdated) warnings.push(sliceOutdated);

  const overheadReserve = 4096;
  const maxContentBytes = REPLY_LIMITS["/open"] - overheadReserve;
  const { text: content, truncated } = clampUtf8(slice.content, maxContentBytes);
  if (truncated) {
    warnings.push(
      makeWarning(
        "partial",
        "Slice content exceeded the 256 KiB response limit and was truncated.",
      ),
    );
  }

  const reply = {
    slice_id: requestedId, // Exact echo required by contract
    kind: SLICE_KINDS.has(slice.kind) ? slice.kind : "section",
    content,
    date: sliceDate,
    warnings: dedupeWarnings(warnings),
  };

  if (!fitJsonSize(reply, REPLY_LIMITS["/open"])) {
    const shrunk = clampUtf8(reply.content, REPLY_LIMITS["/open"] - 16384);
    reply.content = shrunk.text;
    reply.warnings = dedupeWarnings([
      ...reply.warnings,
      makeWarning("partial", "Slice content trimmed to fit the 256 KiB limit."),
    ]);
  }

  return reply;
}
