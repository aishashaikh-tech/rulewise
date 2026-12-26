import {
  clampText,
  dedupeWarnings,
  detectPromptInjection,
  makeWarning,
  normalizeDate,
} from "./security.mjs";

const NAMED_ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  hellip: "…",
  copy: "©",
  reg: "®",
  trade: "™",
  sect: "§",
  para: "¶",
  middot: "·",
  bull: "•",
  deg: "°",
  times: "×",
  divide: "÷",
  plusmn: "±",
  euro: "€",
  pound: "£",
  inr: "₹",
};

export function decodeHtmlEntities(input) {
  if (!input) return "";
  return String(input).replace(
    /&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g,
    (full, entity) => {
      if (entity.startsWith("#x") || entity.startsWith("#X")) {
        const code = Number.parseInt(entity.slice(2), 16);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : full;
      }
      if (entity.startsWith("#")) {
        const code = Number.parseInt(entity.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : full;
      }
      const mapped = NAMED_ENTITIES[entity.toLowerCase()];
      return mapped !== undefined ? mapped : full;
    },
  );
}

export function stripTags(html) {
  return decodeHtmlEntities(
    String(html || "")
      .replace(/&nbsp(?![a-zA-Z0-9;])/gi, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li|tr|h[1-6]|blockquote|section|article|header|footer|dd|dt)>/gi, "\n")
      .replace(/<li\b[^>]*>/gi, "- ")
      // Strip inline formatting and SEC XBRL tags without inserting spaces inside numbers/words
      .replace(/<\/?(?:span|b|i|strong|em|u|small|sup|sub|font|a|ix:[a-z0-9_-]+)\b[^>]*>/gi, "")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function estimateTokens(text) {
  const clean = String(text || "").trim();
  if (!clean) return 0;
  // Approximate tokens conservatively (avg ~4 chars or ~0.75 words)
  const byChars = Math.ceil(clean.length / 4);
  const byWords = Math.ceil(clean.split(/\s+/).length * 1.3);
  return Math.max(1, Math.round((byChars + byWords) / 2));
}

export function slugify(text, fallback = "item") {
  const slug = String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return slug || fallback;
}

const STOP_WORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "are", "was", "were",
  "what", "when", "where", "which", "who", "whom", "how", "why", "can", "may",
  "will", "should", "must", "does", "did", "has", "have", "had", "not", "but",
  "about", "into", "over", "under", "after", "before", "between", "our", "your",
  "their", "its", "all", "any", "one", "two", "more", "most", "some", "such",
  "than", "then", "also", "been", "being", "per", "via",
]);

export function tokenizeQuery(query) {
  return [...new Set(
    String(query || "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 2 && !STOP_WORDS.has(t)),
  )];
}

export function scoreTextMatch(text, queryTerms, title = "") {
  if (!queryTerms.length) return 0;
  const body = String(text || "").toLowerCase();
  const heading = String(title || "").toLowerCase();
  let score = 0;
  for (const term of queryTerms) {
    if (heading.includes(term)) score += 3.5;
    if (body.includes(term)) {
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const count = (body.match(new RegExp(`\\b${escaped}`, "g")) || []).length;
      score += Math.min(4, 1 + Math.log2(1 + count));
    }
  }
  return score;
}

/**
 * Extracts hidden fragments (comments, visually hidden inline blocks)
 * solely to inspect for prompt-injection attempts.
 */
function extractHiddenFragments(html) {
  const parts = [];
  const commentRe = /<!--([\s\S]*?)-->/g;
  let m;
  while ((m = commentRe.exec(html)) !== null) {
    const body = m[1].trim();
    if (body && body.length < 4000) parts.push(body);
  }
  const hiddenRe =
    /<([a-z0-9]+)\b[^>]*(?:hidden\b|aria-hidden=["']true["']|style=["'][^"']*(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0|font-size\s*:\s*0(?:px|em|rem)?\b|color\s*:\s*(?:transparent|#fff(?:fff)?|white)\b)[^"']*["'])[^>]*>([\s\S]{1,2000}?)<\/\1>/gi;
  while ((m = hiddenRe.exec(html)) !== null) {
    const inner = stripTags(m[2]);
    if (inner) parts.push(inner);
  }
  return parts.join("\n");
}

function stripHiddenElements(html) {
  return String(html || "").replace(
    /<([a-z0-9]+)\b[^>]*(?:\bhidden\b|style=["'][^"']*(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0\b|font-size\s*:\s*0(?:px|em|rem)?\b)[^"']*["'])[^>]*>[\s\S]{0,4000}?<\/\1>/gi,
    " ",
  );
}

function extractQuotedText(html) {
  const quotes = [];
  const bqRe = /<blockquote\b[^>]*>([\s\S]{1,3000}?)<\/blockquote>/gi;
  let m;
  while ((m = bqRe.exec(html || "")) !== null) {
    const t = stripTags(m[1]);
    if (t) quotes.push(t);
  }
  return quotes.join("\n");
}

/**
 * Splits oversized plain text into chunks <= maxChars, falling back from
 * paragraph breaks (\n\n) -> single line breaks (\n) -> sentence boundaries -> hard slice.
 */
function splitOversizedText(text, maxChars = 2800) {
  const clean = String(text || "").trim();
  if (clean.length <= maxChars) return clean ? [clean] : [];

  const splitUnits = (input, re, joiner) => {
    const units = input.split(re).filter((u) => u && u.trim());
    if (units.length <= 1) return null;
    const chunks = [];
    let buf = "";
    for (const u of units) {
      if (u.length > maxChars) {
        if (buf) {
          chunks.push(buf);
          buf = "";
        }
        chunks.push(u);
      } else if (buf && buf.length + joiner.length + u.length > maxChars) {
        chunks.push(buf);
        buf = u;
      } else {
        buf = buf ? `${buf}${joiner}${u}` : u;
      }
    }
    if (buf) chunks.push(buf);
    return chunks;
  };

  let parts = splitUnits(clean, /\n{2,}/, "\n\n") || [clean];
  // Refine any still-oversized chunk on single newlines
  parts = parts.flatMap((p) =>
    p.length > maxChars ? splitUnits(p, /\n+/, "\n") || [p] : [p],
  );
  // Refine any still-oversized chunk on sentence boundaries
  parts = parts.flatMap((p) =>
    p.length > maxChars ? splitUnits(p, /(?<=[.!?])\s+/, " ") || [p] : [p],
  );
  // Hard fallback slice if a single giant line lacks punctuation
  const finalParts = [];
  for (const p of parts) {
    if (p.length <= maxChars) {
      finalParts.push(p);
      continue;
    }
    for (let i = 0; i < p.length; i += maxChars) {
      finalParts.push(p.slice(i, i + maxChars).trim());
    }
  }
  return finalParts.filter(Boolean);
}

/**
 * Checks whether a text block contains a regulatory amendment/suspension/future timeline.
 */
function hasVersionTimelineCue(text) {
  const s = String(text || "");
  const dateMatches = s.match(
    /\b(?:19\d{2}|20\d{2})-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])\b|\b[0-3]?\d\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(?:19\d{2}|20\d{2})\b/gi,
  );
  const statusCue =
    /\b(amend(?:ed|ment)|supersed(?:ed|es)|suspend(?:ed|s|sion)|repeal(?:ed)?|replaced\s+on|resumes?\s+on|effective\s+(?:from|on|until|as\s+of|date)|until|future\s+change|transitional)\b/i.test(
      s,
    );
  return statusCue && Boolean(dateMatches && dateMatches.length >= 1);
}

const MONTH_MAP = {
  jan: "01", january: "01",
  feb: "02", february: "02",
  mar: "03", march: "03",
  apr: "04", april: "04",
  may: "05",
  jun: "06", june: "06",
  jul: "07", july: "07",
  aug: "08", august: "08",
  sep: "09", sept: "09", september: "09",
  oct: "10", october: "10",
  nov: "11", november: "11",
  dec: "12", december: "12",
};

/**
 * Extracts a strict YYYY-MM-DD date from free text if unmistakably present.
 */
export function extractDateFromText(text) {
  if (!text) return null;
  const s = String(text);

  // ISO date YYYY-MM-DD
  const iso = s.match(/\b(19\d{2}|20\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/);
  if (iso) {
    const valid = normalizeDate(iso[0]);
    if (valid) return valid;
  }

  // DD Month YYYY (e.g., 15 December 2026)
  const dmy = s.match(
    /\b([0-3]?\d)\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(19\d{2}|20\d{2})\b/i,
  );
  if (dmy) {
    const dd = dmy[1].padStart(2, "0");
    const mm = MONTH_MAP[dmy[2].toLowerCase()];
    if (mm) {
      const valid = normalizeDate(`${dmy[3]}-${mm}-${dd}`);
      if (valid) return valid;
    }
  }

  // Month DD, YYYY (e.g., December 15, 2026)
  const mdy = s.match(
    /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+([0-3]?\d),?\s+(19\d{2}|20\d{2})\b/i,
  );
  if (mdy) {
    const dd = mdy[2].padStart(2, "0");
    const mm = MONTH_MAP[mdy[1].toLowerCase()];
    if (mm) {
      const valid = normalizeDate(`${mdy[3]}-${mm}-${dd}`);
      if (valid) return valid;
    }
  }

  // DD.MM.YYYY, DD/MM/YYYY, or DD-MM-YYYY (common in RBI and Indian government circulars)
  const dmyNum = s.match(/\b(0?[1-9]|[12]\d|3[01])[./-](0?[1-9]|1[0-2])[./-]((?:19|20)\d{2})\b/);
  if (dmyNum) {
    const dd = dmyNum[1].padStart(2, "0");
    const mm = dmyNum[2].padStart(2, "0");
    const valid = normalizeDate(`${dmyNum[3]}-${mm}-${dd}`);
    if (valid) return valid;
  }

  return null;
}

/**
 * Finds the most recent non-future YYYY-MM-DD date inside text (useful for circular tables).
 */
export function extractNewestDateFromText(text) {
  if (!text) return null;
  const s = String(text);
  const todayIso = new Date().toISOString().slice(0, 10);
  const candidates = [];

  for (const m of s.matchAll(/\b(19\d{2}|20\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/g)) {
    const d = normalizeDate(m[0]);
    if (d) candidates.push(d);
  }
  for (const m of s.matchAll(/\b(0?[1-9]|[12]\d|3[01])[./-](0?[1-9]|1[0-2])[./-]((?:19|20)\d{2})\b/g)) {
    const d = normalizeDate(`${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`);
    if (d) candidates.push(d);
  }
  for (const m of s.matchAll(
    /\b([0-3]?\d)\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(19\d{2}|20\d{2})\b/gi,
  )) {
    const mm = MONTH_MAP[m[2].toLowerCase()];
    if (mm) {
      const d = normalizeDate(`${m[3]}-${mm}-${m[1].padStart(2, "0")}`);
      if (d) candidates.push(d);
    }
  }
  for (const m of s.matchAll(
    /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+([0-3]?\d),?\s+(19\d{2}|20\d{2})\b/gi,
  )) {
    const mm = MONTH_MAP[m[1].toLowerCase()];
    if (mm) {
      const d = normalizeDate(`${m[3]}-${mm}-${m[2].padStart(2, "0")}`);
      if (d) candidates.push(d);
    }
  }
  if (!candidates.length) return null;
  const nonFuture = candidates.filter((d) => d <= todayIso).sort();
  if (nonFuture.length) return nonFuture[nonFuture.length - 1];
  return candidates.sort()[0];
}

function extractDocumentDate(html, lastModifiedHeader = null) {
  // 1. JSON-LD dateModified / datePublished
  const ldRe = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  let publishedCandidate = null;
  while ((m = ldRe.exec(html)) !== null) {
    try {
      const text = m[1].trim();
      const mod = text.match(/"dateModified"\s*:\s*"([^"]+)"/i)?.[1];
      if (mod) {
        const d = normalizeDate(mod) || extractDateFromText(mod);
        if (d) return d;
      }
      const pub = text.match(/"datePublished"\s*:\s*"([^"]+)"/i)?.[1];
      if (pub && !publishedCandidate) {
        publishedCandidate = normalizeDate(pub) || extractDateFromText(pub);
      }
    } catch {
      // Ignore malformed JSON-LD
    }
  }
  if (publishedCandidate) return publishedCandidate;

  // 2. Meta tags
  const metaPatterns = [
    /(?:property|name)=["']article:modified_time["'][^>]*content=["']([^"']+)["']/i,
    /content=["']([^"']+)["'][^>]*(?:property|name)=["']article:modified_time["']/i,
    /(?:property|name)=["']article:published_time["'][^>]*content=["']([^"']+)["']/i,
    /content=["']([^"']+)["'][^>]*(?:property|name)=["']article:published_time["']/i,
    /(?:name|property)=["'](?:last-modified|date|dc\.date|dc\.date\.issued|pubdate|publish-date|dcterms\.modified)["'][^>]*content=["']([^"']+)["']/i,
    /content=["']([^"']+)["'][^>]*(?:name|property)=["'](?:last-modified|date|dc\.date|dc\.date\.issued|pubdate|publish-date|dcterms\.modified)["']/i,
  ];
  for (const re of metaPatterns) {
    const val = html.match(re)?.[1];
    if (val) {
      const d = normalizeDate(val) || extractDateFromText(val);
      if (d) return d;
    }
  }

  // 3. Explicit <time datetime="..."> (prefer latest non-future date if multiple exist)
  const timeDates = [];
  const timeRe = /<time\b[^>]*datetime=["']([^"']+)["']/gi;
  while ((m = timeRe.exec(html)) !== null) {
    const d = normalizeDate(m[1]) || extractDateFromText(m[1]);
    if (d) timeDates.push(d);
  }
  if (timeDates.length) {
    const todayIso = new Date().toISOString().slice(0, 10);
    const pastOrCurrent = timeDates.filter((d) => d <= todayIso).sort();
    if (pastOrCurrent.length) return pastOrCurrent[pastOrCurrent.length - 1];
    return timeDates.sort()[0];
  }

  // 4. Labelled visible dates: prefer "last updated / updated / published / issued"
  // over "effective from / amended" (which can list multiple historical or future dates).
  const plainTop = stripTags(html).slice(0, 4000);
  const strongLabel = plainTop.match(
    /(?:last\s+updated|updated|published|issued)\s*(?:on|:)?\s*([^\n]{6,45})/i,
  )?.[1];
  if (strongLabel) {
    const d = extractDateFromText(strongLabel);
    if (d) return d;
  }

  // 5. HTTP Last-Modified header (more reliable than arbitrary inline future dates)
  if (lastModifiedHeader) {
    const dt = new Date(lastModifiedHeader);
    if (!Number.isNaN(dt.getTime())) {
      return dt.toISOString().slice(0, 10);
    }
  }

  return null;
}

function extractPageTitle(html, fallbackUrl = "") {
  const og = html.match(/<meta\b[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["']/i)?.[1];
  if (og) return clampText(decodeHtmlEntities(og), 160);
  const titleTag = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  if (titleTag) {
    const cleaned = clampText(stripTags(titleTag), 160);
    if (cleaned) return cleaned;
  }
  const h1 = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1];
  if (h1) return clampText(stripTags(h1), 160);
  if (fallbackUrl) {
    try {
      return new URL(fallbackUrl).hostname;
    } catch {
      return "Untitled page";
    }
  }
  return "Untitled page";
}

export function detectOutdatedOrVersionDrift(primaryText, docDate) {
  const cues = [];
  if (
    /\b(superseded\s+by|replaced\s+by|no\s+longer\s+in\s+effect|no\s+longer\s+valid)\b/i.test(
      primaryText,
    ) ||
    /\b(?:this|the|above)?\s*(?:circular|notification|direction|guidance|notice|page|document|rule|regulation|order)\s+(?:has\s+been|is|was)\s+(?:repealed|withdrawn|rescinded|superseded)\b/i.test(
      primaryText,
    )
  ) {
    cues.push("Page mentions superseded/repealed/withdrawn status.");
  }
  if (/\b(archived\s+(?:page|version|notice|document)|historical\s+archive|outdated\s+version|deprecated)\b/i.test(primaryText)) {
    cues.push("Page indicates an archived, deprecated, or outdated version.");
  }
  if (!cues.length && /\b(suspended\s+until|transitional\s+rule|superseded\s+in\s+part)\b/i.test(primaryText)) {
    cues.push("Page references a temporary suspension or transitional rule; check effective dates.");
  }
  if (!cues.length && docDate) {
    const ageDays = (Date.now() - Date.parse(`${docDate}T00:00:00Z`)) / 86400000;
    if (Number.isFinite(ageDays) && ageDays > 730) {
      cues.push(`Document date (${docDate}) is more than 2 years old; check for newer versions.`);
    }
  }
  if (!cues.length) return null;
  return makeWarning("outdated", cues[0]);
}

/**
 * Replaces the exact leaf table ranges returned by extractBalancedTables()
 * without using a non-greedy regex, preserving any prose/headings inside outer layout tables.
 */
function replaceTableRanges(html, extractedTables) {
  if (!extractedTables || !extractedTables.length) return html;
  const sorted = [...extractedTables].sort((a, b) => a.index - b.index);
  let out = "";
  let cursor = 0;
  for (const tbl of sorted) {
    if (tbl.index < cursor) continue;
    out += html.slice(cursor, tbl.index);
    out += "\n[Table extracted as separate slice]\n";
    cursor = tbl.index + tbl.html.length;
  }
  out += html.slice(cursor);
  return out;
}
function detectSoftNotFound(status, title, bodyText) {
  if (status === 404 || status === 410) return true;
  if (bodyText.length < 900) {
    const combined = `${title} ${bodyText}`;
    if (/\b(404|page\s+not\s+found|document\s+not\s+found|could\s+not\s+be\s+found|no\s+longer\s+exists|deleted\s+or\s+moved)\b/i.test(combined)) {
      return true;
    }
  }
  return false;
}

/**
 * Depth-aware balanced <table> extractor so nested layout/data tables
 * never truncate each other prematurely.
 */
function extractBalancedTables(html) {
  const results = [];
  const tokenRe = /<\/?table\b[^>]*>/gi;
  let depth = 0;
  let start = -1;
  let m;
  while ((m = tokenRe.exec(html)) !== null) {
    const isClose = m[0].startsWith("</");
    if (!isClose) {
      if (depth === 0) start = m.index;
      depth += 1;
    } else if (depth > 0) {
      depth -= 1;
      if (depth === 0 && start !== -1) {
        const end = m.index + m[0].length;
        const outerHtml = html.slice(start, end);
        const innerOpenEnd = outerHtml.indexOf(">") + 1;
        const innerCloseStart = outerHtml.lastIndexOf("</");
        const hasNested =
          innerOpenEnd > 0 &&
          innerCloseStart > innerOpenEnd &&
          /<table\b/i.test(outerHtml.slice(innerOpenEnd, innerCloseStart));
        if (hasNested) {
          // Recursively collect inner tables so data inside wrapper tables is preserved
          const inner = outerHtml.slice(innerOpenEnd, innerCloseStart);
          const nested = extractBalancedTables(inner);
          if (nested.length) {
            for (const n of nested) {
              results.push({ index: start + innerOpenEnd + n.index, html: n.html });
            }
          } else {
            results.push({ index: start, html: outerHtml });
          }
        } else {
          results.push({ index: start, html: outerHtml });
        }
        start = -1;
      }
    }
  }
  return results;
}

/**
 * Depth-aware balanced element extractor for <main>, <article>, or <div role="main">.
 */
function extractBalancedTagBlocks(html, tagName, openMatchRe) {
  const blocks = [];
  const tokenRe = new RegExp(`<\\/?${tagName}\\b[^>]*>`, "gi");
  let depth = 0;
  let captureStart = -1;
  let m;
  while ((m = tokenRe.exec(html)) !== null) {
    const token = m[0];
    const isClose = token.startsWith("</");
    if (!isClose) {
      if (depth === 0 && openMatchRe.test(token)) {
        captureStart = m.index + token.length;
        depth = 1;
      } else if (depth > 0) {
        depth += 1;
      }
    } else if (depth > 0) {
      depth -= 1;
      if (depth === 0 && captureStart !== -1) {
        blocks.push(html.slice(captureStart, m.index));
        captureStart = -1;
      }
    }
  }
  return blocks;
}

/**
 * Extracts primary content HTML (<main>, <article>, or role="main") and strips
 * navigation/header/footer/UI-control boilerplate.
 */
function extractPrimaryContentHtml(html) {
  const stripBoilerplateTags = (fragment) =>
    String(fragment || "")
      .replace(/<header\b[^>]*>[\s\S]*?<\/header>/gi, " ")
      .replace(/<footer\b[^>]*>[\s\S]*?<\/footer>/gi, " ")
      .replace(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi, " ")
      .replace(/<button\b[^>]*>[\s\S]*?<\/button>/gi, " ")
      .replace(/<select\b[^>]*>[\s\S]*?<\/select>/gi, " ")
      .replace(/<a\b[^>]*>\s*Skip\s+to\s+(?:main\s+)?content\s*<\/a>/gi, " ");

  const candidates = [
    ...extractBalancedTagBlocks(html, "main", /^<main\b/i),
    ...extractBalancedTagBlocks(html, "article", /^<article\b/i),
    ...extractBalancedTagBlocks(html, "div", /\brole=["']main["']/i),
  ];

  let best = "";
  let bestLen = 0;
  for (const cand of candidates) {
    const cleanedCand = stripBoilerplateTags(cand);
    const len = stripTags(cleanedCand).length;
    if (len > bestLen) {
      bestLen = len;
      best = cleanedCand;
    }
  }

  if (bestLen >= 200) {
    return best;
  }

  const bodyMatch = html.match(/<body\b[^>]*>([\s\S]*)<\/body>/i);
  return stripBoilerplateTags(bodyMatch ? bodyMatch[1] : html);
}

/**
 * Detects UI-only / navigation / calendar-filter slices that contain no real evidence.
 */
function isBoilerplateSection(heading, text) {
  const h = String(heading || "").trim();
  const t = String(text || "").trim();
  if (!t || t.length < 20) return true;
  if (/^all\s+months\b/i.test(t) || /\bjanuary\b[\s\S]{0,60}\bfebruary\b[\s\S]{0,160}\bdecember\b/i.test(t)) {
    return true;
  }
  const strippedUi = t
    .replace(/\b(skip\s+to\s+(?:main\s+)?content|not\s+pressed|follow\s+rbi|toggle\s+navigation|menu|close|search)\b/gi, "")
    .replace(/[-•|\s\n]+/g, " ")
    .trim();
  if (strippedUi.length < 25) return true;
  if (/^(?:19\d{2}|20\d{2})$/.test(h) && strippedUi.length < 140) return true;
  return false;
}

function stripCellHtmlWithLinks(cellHtml, baseUrl = "") {
  if (!baseUrl) return stripTags(cellHtml);
  const withMdLinks = String(cellHtml || "").replace(
    /<a\b([^>]*)>([\s\S]*?)<\/a>/gi,
    (full, attrs, inner) => {
      const label = stripTags(inner).replace(/\s+/g, " ").trim();
      if (!label) return " ";
      const hrefRaw = attrs.match(/\bhref=["']([^"']+)["']/i)?.[1];
      if (!hrefRaw) return label;
      const href = decodeHtmlEntities(hrefRaw.trim());
      if (!href || href.startsWith("#") || /^(javascript|mailto|tel):/i.test(href)) {
        return label;
      }
      try {
        const resolved = new URL(href, baseUrl);
        if (resolved.protocol === "http:" || resolved.protocol === "https:") {
          return `[${label}](${resolved.href})`;
        }
      } catch {
        // ignore invalid href
      }
      return label;
    },
  );
  return stripTags(withMdLinks);
}

function tableHtmlToMarkdown(tableHtml, baseUrl = "") {
  const caption = stripTags(
    tableHtml.match(/<caption\b[^>]*>([\s\S]*?)<\/caption>/i)?.[1] || "",
  );
  const rows = [];
  const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let trMatch;
  while ((trMatch = trRe.exec(tableHtml)) !== null) {
    const cells = [];
    const cellRe = /<(th|td)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
    let cellMatch;
    while ((cellMatch = cellRe.exec(trMatch[1])) !== null) {
      const attrs = cellMatch[2] || "";
      const colspan = Math.min(
        12,
        Math.max(1, Number(attrs.match(/\bcolspan=["']?(\d+)/i)?.[1] || 1)),
      );
      const val = stripCellHtmlWithLinks(cellMatch[3], baseUrl)
        .replace(/\s+/g, " ")
        .replace(/\|/g, "\\|");
      cells.push(val);
      for (let c = 1; c < colspan; c += 1) cells.push("");
    }
    if (cells.some((c) => c.length > 0)) {
      rows.push({
        isHeader: /<th\b/i.test(trMatch[1]),
        cells,
      });
    }
  }
  if (!rows.length) return { caption, markdown: "" };

  const maxCols = Math.max(...rows.map((r) => r.cells.length));
  const normalizeRow = (cells) => {
    const padded = [...cells];
    while (padded.length < maxCols) padded.push("");
    return `| ${padded.join(" | ")} |`;
  };

  const lines = [];
  if (caption) lines.push(`Caption: ${caption}`, "");
  lines.push(normalizeRow(rows[0].cells));
  if (maxCols > 0) {
    lines.push(`| ${Array.from({ length: maxCols }, () => "---").join(" | ")} |`);
  }
  for (let i = 1; i < rows.length; i += 1) {
    lines.push(normalizeRow(rows[i].cells));
  }
  return { caption, markdown: lines.join("\n") };
}

function findNearestUnitCue(htmlBefore, tableMarkdown = "") {
  const unitRe = /\(\s*(?:in\s+|amounts?\s+in\s+|dollars?\s+in\s+)?(millions?|billions?|thousands?|crores?|lakhs?|\$\s*in\s+\w+|₹\s*in\s+\w+)[^)]{0,30}\)/i;
  if (unitRe.test(tableMarkdown)) return "";
  const tail = stripTags(htmlBefore.slice(-900));
  const m = tail.match(unitRe);
  return m ? m[0] : "";
}

function findNearestHeading(htmlBefore) {
  const tail = htmlBefore.slice(-3000);
  const hMatches = [...tail.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi)];
  const lastH = hMatches.length ? hMatches[hMatches.length - 1] : null;
  const boldMatches = [
    ...tail.matchAll(
      /<(?:p|div|td)\b[^>]*>\s*(?:<span\b[^>]*>\s*)?<(?:b|strong)\b[^>]*>([\s\S]{4,120}?)<\/(?:b|strong)>\s*(?:<\/span>\s*)?<\/(?:p|div|td)>/gi,
    ),
  ];
  const lastBold = boldMatches.length ? boldMatches[boldMatches.length - 1] : null;
  if (lastBold && (!lastH || (lastBold.index ?? 0) > (lastH.index ?? 0))) {
    const cleanedBold = clampText(stripTags(lastBold[1]), 120);
    if (cleanedBold && cleanedBold.length >= 4) return cleanedBold;
  }
  if (lastH) return clampText(stripTags(lastH[2]), 120);
  return "";
}

function extractInlineChartScripts(html) {
  const blocks = [];
  const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = scriptRe.exec(html)) !== null) {
    const attrs = m[1] || "";
    const code = m[2] || "";
    if (/application\/ld\+json/i.test(attrs)) continue;
    const isJsonData = /application\/json/i.test(attrs);
    const hasChartCue =
      /new\s+Chart\s*\(|Highcharts\.chart|echarts\.init|Plotly\.(?:newPlot|react)|labels\s*:\s*\[|datasets\s*:\s*\[|series\s*:\s*\[|"series"\s*:|"data"\s*:\s*\[|\btype\s*:\s*['"](?:bar|line|pie|doughnut|area|scatter)['"]/i.test(
        code,
      );
    if (
      hasChartCue ||
      (isJsonData &&
        /(?:^|[^a-z0-9])(inventory|inventories|revenue|sales|chart|series|values|quarter|fy\d{2})(?:[^a-z0-9]|$)/i.test(
          code,
        ))
    ) {
      const idMatch = attrs.match(/\bid=["']([^"']+)["']/i)?.[1] || "";
      blocks.push({ id: idMatch, code: code.trim().slice(0, 6000), isJsonData });
    }
  }
  return blocks;
}

function parseJsonDocument(rawText, url, lastModified) {
  const warnings = [];
  let data;
  try {
    data = JSON.parse(rawText);
  } catch {
    return null;
  }
  const pretty = JSON.stringify(data, null, 2);
  const inj = detectPromptInjection(pretty);
  if (inj) warnings.push(inj);

  const slices = [];
  if (Array.isArray(data)) {
    slices.push({
      slice_id: "json-root",
      kind: "table",
      title: `JSON array (${data.length} items)`,
      content: pretty,
      date: extractDateFromText(pretty) || normalizeDate(lastModified),
    });
  } else if (data && typeof data === "object") {
    const entries = Object.entries(data);
    for (let i = 0; i < Math.min(entries.length, 40); i += 1) {
      const [key, val] = entries[i];
      const content = typeof val === "string" ? val : JSON.stringify(val, null, 2);
      const isTableLike =
        Array.isArray(val) && val.length > 0 && typeof val[0] === "object";
      slices.push({
        slice_id: `json-${slugify(key, `field-${i + 1}`)}`,
        kind: isTableLike ? "table" : "section",
        title: clampText(key, 120),
        content,
        date: extractDateFromText(content),
      });
    }
    if (!slices.length) {
      slices.push({
        slice_id: "json-root",
        kind: "section",
        title: "JSON document",
        content: pretty,
        date: null,
      });
    }
  }

  const docDate =
    extractDateFromText(pretty.slice(0, 2000)) ||
    (lastModified && !Number.isNaN(Date.parse(lastModified))
      ? new Date(lastModified).toISOString().slice(0, 10)
      : null);

  return {
    url,
    title: new URL(url).pathname.split("/").pop() || "JSON document",
    date: docDate,
    slices: ensureUniqueSliceIds(slices),
    warnings: dedupeWarnings(warnings),
  };
}

function parsePlainTextDocument(rawText, url, lastModified) {
  const warnings = [];
  const text = String(rawText || "").replace(/\r\n/g, "\n").trim();
  const docDate =
    extractNewestDateFromText(text.slice(0, 3000)) ||
    (lastModified && !Number.isNaN(Date.parse(lastModified))
      ? new Date(lastModified).toISOString().slice(0, 10)
      : null);
  const inj = detectPromptInjection(text);
  if (inj) warnings.push(inj);
  const outdated = detectOutdatedOrVersionDrift(text, docDate);
  if (outdated) warnings.push(outdated);

  const slices = [];
  let tableIdx = 1;
  let secIdx = 1;

  // Split into sections on Markdown headings (# .. ####) while extracting Markdown pipe tables
  const lines = text.split("\n");
  let currentHeading = "";
  let bufferLines = [];

  const flushProse = (heading, proseLines) => {
    const body = proseLines.join("\n").trim();
    if (!body || body.length < 15) return;
    const chunks = splitOversizedText(body, 1800);
    chunks.forEach((chunk, idx) => {
      const partTitle =
        chunks.length > 1
          ? `${heading || `Section ${secIdx}`} (part ${idx + 1})`
          : heading || clampText(chunk.split("\n")[0], 100) || `Section ${secIdx}`;
      const content = heading ? `${partTitle}\n\n${chunk}` : chunk;
      slices.push({
        slice_id:
          chunks.length > 1
            ? `sec-${String(secIdx).padStart(2, "0")}-${slugify(heading || "section")}-p${idx + 1}`
            : `sec-${String(secIdx).padStart(2, "0")}-${slugify(heading || partTitle)}`,
        kind: "section",
        title: partTitle,
        content,
        date: extractNewestDateFromText(content) || docDate,
        hasVersionTimeline: hasVersionTimelineCue(content),
      });
    });
    secIdx += 1;
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      flushProse(currentHeading, bufferLines);
      bufferLines = [];
      currentHeading = clampText(headingMatch[2], 140);
      i += 1;
      continue;
    }

    // Detect Markdown pipe table (header row + separator row | --- |)
    if (
      line.trim().startsWith("|") &&
      i + 1 < lines.length &&
      /^\s*\|(?:\s*:?-{2,}:?\s*\|)+\s*$/.test(lines[i + 1])
    ) {
      flushProse(currentHeading, bufferLines);
      bufferLines = [];
      const tableLines = [line, lines[i + 1]];
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        tableLines.push(lines[i]);
        i += 1;
      }
      const mdTable = tableLines.join("\n");
      const tblTitle = currentHeading || `Table ${tableIdx}`;
      slices.push({
        slice_id: `tbl-${String(tableIdx).padStart(2, "0")}-${slugify(tblTitle, "data")}`,
        kind: "table",
        title: tblTitle,
        content: mdTable,
        date: extractNewestDateFromText(mdTable) || docDate,
        hasVersionTimeline: hasVersionTimelineCue(mdTable),
      });
      tableIdx += 1;
      continue;
    }

    bufferLines.push(line);
    i += 1;
  }
  flushProse(currentHeading, bufferLines);

  if (!slices.length && text) {
    slices.push({
      slice_id: "sec-01-main",
      kind: "section",
      title: clampText(text.split("\n")[0], 120) || "Main content",
      content: text.slice(0, 1800),
      date: docDate,
    });
  }

  return {
    url,
    title: clampText(
      slices[0]?.title || text.split("\n")[0] || url,
      140,
    ),
    date: docDate,
    slices: ensureUniqueSliceIds(slices),
    warnings: dedupeWarnings(warnings),
  };
}

function ensureUniqueSliceIds(slices) {
  const used = new Set();
  return slices.map((slice, index) => {
    let base = String(slice.slice_id || `slice-${index + 1}`)
      .replace(/[^a-zA-Z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 180);
    if (!base) base = `slice-${index + 1}`;
    let candidate = base;
    let suffix = 2;
    while (used.has(candidate)) {
      candidate = `${base}-${suffix}`.slice(0, 200);
      suffix += 1;
    }
    used.add(candidate);
    return {
      ...slice,
      slice_id: candidate,
      title: clampText(slice.title || candidate, 160),
      tokens: estimateTokens(slice.content),
    };
  });
}

/**
 * Parses an HTML / JSON / plain-text page into structured slices
 * (section, table, chart) with dates and honest warnings.
 */
export function parseDocument({
  url,
  body,
  contentType = "",
  status = 200,
  lastModified = null,
  truncated = false,
  loginRequired = false,
  dynamicGate = null,
  isBinary = false,
}) {
  const warnings = [];

  if (truncated) {
    warnings.push(
      makeWarning("partial", "Response exceeded size limit and was truncated."),
    );
  }
  if (loginRequired) {
    warnings.push(
      makeWarning("login_required", "Page appears to require authentication or gates replies behind sign-in."),
    );
  }
  if (dynamicGate) {
    warnings.push(makeWarning("partial", dynamicGate));
  }
  if (isBinary) {
    warnings.push(
      makeWarning(
        "partial",
        `Binary or non-text content (${contentType || "unknown"}) could not be parsed into detailed slices.`,
      ),
    );
    return {
      url,
      title: url.split("/").pop() || url,
      date: null,
      slices: [
        {
          slice_id: "document-metadata",
          kind: "section",
          title: "Document metadata",
          content: `Source URL: ${url}\nContent-Type: ${contentType || "unknown"}\nDirect binary parsing is not supported for this response.`,
          tokens: 24,
          date: null,
        },
      ],
      warnings: dedupeWarnings(warnings),
    };
  }

  if (contentType.includes("json")) {
    const parsedJson = parseJsonDocument(body, url, lastModified);
    if (parsedJson) {
      parsedJson.warnings = dedupeWarnings([...warnings, ...parsedJson.warnings]);
      return parsedJson;
    }
  }

  const looksHtml =
    contentType.includes("html") ||
    contentType.includes("xml") ||
    /<(html|body|head|div|article|main|table|h[1-4]|p)\b/i.test(body.slice(0, 4000));

  if (!looksHtml) {
    const parsedText = parsePlainTextDocument(body, url, lastModified);
    parsedText.warnings = dedupeWarnings([...warnings, ...parsedText.warnings]);
    return parsedText;
  }

  const html = String(body || "");
  const hiddenText = extractHiddenFragments(html);
  const quotedText = extractQuotedText(html);
  const title = extractPageTitle(html, url);
  const docDate = extractDocumentDate(html, lastModified);
  const chartScripts = extractInlineChartScripts(html);
  const usedScriptIdx = new Set();

  // Scope to primary content (<main>, <article>, role="main") and strip header/footer/nav/UI controls
  const cleaned = extractPrimaryContentHtml(
    stripHiddenElements(
      html
        .replace(/<!--[\s\S]*?-->/g, " ")
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
        .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
        .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, " ")
        .replace(/<template\b[^>]*>[\s\S]*?<\/template>/gi, " "),
    ),
  );

  const slices = [];

  // 1. Extract tables (depth-aware for nested layout/data tables, preserving units & links)
  let tableIdx = 1;
  const extractedTables = extractBalancedTables(cleaned);
  for (const tbl of extractedTables) {
    const rawTable = tbl.html;
    const { caption, markdown } = tableHtmlToMarkdown(rawTable, url);
    if (!markdown || markdown.length < 10) continue;
    const htmlBefore = cleaned.slice(0, tbl.index);
    const heading =
      caption ||
      rawTable.match(/aria-label=["']([^"']+)["']/i)?.[1] ||
      findNearestHeading(htmlBefore) ||
      `Table ${tableIdx}`;
    const unitCue = findNearestUnitCue(htmlBefore, markdown);
    const content = unitCue ? `Units: ${unitCue}\n\n${markdown}` : markdown;
    const idAttr = rawTable.match(/\bid=["']([^"']+)["']/i)?.[1];
    const sliceId = idAttr
      ? `tbl-${slugify(idAttr)}`
      : `tbl-${String(tableIdx).padStart(2, "0")}-${slugify(heading, "data")}`;
    slices.push({
      slice_id: sliceId,
      kind: "table",
      title: heading,
      content,
      date: extractNewestDateFromText(content) || docDate,
      hasVersionTimeline: hasVersionTimelineCue(content),
    });
    tableIdx += 1;
  }

  // Helper to read SVG text labels + aria-label data attributes on bars/points
  const extractSvgData = (svgHtml) => {
    const labels = [...svgHtml.matchAll(/<(title|desc|text)\b[^>]*>([\s\S]*?)<\/\1>/gi)]
      .map((m) => stripTags(m[2]))
      .filter(Boolean);
    const ariaLabels = [
      ...svgHtml.matchAll(/<(?:rect|circle|path|g|polygon|line)\b[^>]*\baria-label=["']([^"']+)["'][^>]*>/gi),
    ]
      .map((m) => decodeHtmlEntities(m[1]).trim())
      .filter(Boolean);
    const dataValues = [
      ...svgHtml.matchAll(/<(?:rect|circle|path|g)\b[^>]*\bdata-(?:value|label)=["']([^"']+)["'][^>]*>/gi),
    ]
      .map((m) => decodeHtmlEntities(m[1]).trim())
      .filter(Boolean);
    return [...new Set([...labels, ...ariaLabels, ...dataValues])];
  };

  // 2. Extract charts (meaningful SVGs, canvases, chart figures, inline chart JSON/JS)
  let chartIdx = 1;
  const chartFigureRe = /<figure\b[^>]*>([\s\S]*?)<\/figure>/gi;
  let figMatch;
  while ((figMatch = chartFigureRe.exec(cleaned)) !== null) {
    const figHtml = figMatch[1];
    const hasChartCue =
      /<(svg|canvas)\b/i.test(figHtml) ||
      /\b(chart|graph|plot|diagram|timeline|histogram|bar\s+chart|line\s+chart)\b/i.test(figHtml);
    if (!hasChartCue) continue;
    const caption = stripTags(figHtml.match(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i)?.[1] || "");
    const svgText = extractSvgData(figHtml).join(" | ");
    const imgAlt = figHtml.match(/<img\b[^>]*alt=["']([^"']+)["']/i)?.[1] || "";
    const contentParts = [
      caption && `Caption: ${caption}`,
      imgAlt && `Alt: ${decodeHtmlEntities(imgAlt)}`,
      svgText && `Labels/values: ${svgText}`,
    ].filter(Boolean);
    if (!contentParts.length) continue;
    const chartTitle =
      caption ||
      decodeHtmlEntities(imgAlt) ||
      findNearestHeading(cleaned.slice(0, figMatch.index)) ||
      `Chart ${chartIdx}`;
    slices.push({
      slice_id: `chart-${String(chartIdx).padStart(2, "0")}-${slugify(chartTitle, "figure")}`,
      kind: "chart",
      title: chartTitle,
      content: contentParts.join("\n"),
      date: extractDateFromText(contentParts.join(" ")) || docDate,
    });
    chartIdx += 1;
  }

  // Standalone canvases matched properly to their chart script by id or next unused script
  const canvasRe = /<canvas\b([^>]*)>([\s\S]*?)<\/canvas>/gi;
  let canvasMatch;
  while ((canvasMatch = canvasRe.exec(cleaned)) !== null) {
    const attrs = canvasMatch[1];
    const canvasId = attrs.match(/\bid=["']([^"']+)["']/i)?.[1] || "";
    const label =
      attrs.match(/aria-label=["']([^"']+)["']/i)?.[1] ||
      canvasId ||
      findNearestHeading(cleaned.slice(0, canvasMatch.index)) ||
      `Chart ${chartIdx}`;
    const fallback = stripTags(canvasMatch[2]);
    let matchedScriptIdx = -1;
    if (canvasId) {
      matchedScriptIdx = chartScripts.findIndex(
        (s, i) => !usedScriptIdx.has(i) && (s.id === canvasId || s.code.includes(canvasId)),
      );
    }
    if (matchedScriptIdx === -1) {
      matchedScriptIdx = chartScripts.findIndex((_, i) => !usedScriptIdx.has(i));
    }
    let scriptHint = "";
    if (matchedScriptIdx !== -1) {
      usedScriptIdx.add(matchedScriptIdx);
      scriptHint = `\nInline chart config:\n${chartScripts[matchedScriptIdx].code}`;
    }
    const content = [
      `Chart canvas: ${decodeHtmlEntities(label)}`,
      fallback && `Fallback text: ${fallback}`,
      scriptHint,
    ]
      .filter(Boolean)
      .join("\n");
    slices.push({
      slice_id: `chart-${String(chartIdx).padStart(2, "0")}-${slugify(label, "canvas")}`,
      kind: "chart",
      title: decodeHtmlEntities(label),
      content,
      date: docDate,
    });
    chartIdx += 1;
  }

  // Standalone large/data SVGs (skip small UI icons)
  const svgRe = /<svg\b([^>]*)>([\s\S]*?)<\/svg>/gi;
  let svgMatch;
  while ((svgMatch = svgRe.exec(cleaned)) !== null) {
    const attrs = svgMatch[1];
    const inner = svgMatch[2];
    const texts = extractSvgData(inner);
    const roleImg = /role=["']img["']/i.test(attrs);
    const width = Number(attrs.match(/\bwidth=["'](\d+)/i)?.[1] || 0);
    const height = Number(attrs.match(/\bheight=["'](\d+)/i)?.[1] || 0);
    const isMeaningful =
      texts.length >= 2 ||
      (roleImg && texts.length >= 1) ||
      (width >= 180 && height >= 100 && texts.length >= 1);
    if (!isMeaningful) continue;
    const svgTitle =
      attrs.match(/aria-label=["']([^"']+)["']/i)?.[1] ||
      texts[0] ||
      findNearestHeading(cleaned.slice(0, svgMatch.index)) ||
      `Chart ${chartIdx}`;
    slices.push({
      slice_id: `chart-${String(chartIdx).padStart(2, "0")}-${slugify(svgTitle, "svg")}`,
      kind: "chart",
      title: decodeHtmlEntities(svgTitle),
      content: `SVG labels/values: ${texts.join(" | ")}`,
      date: extractDateFromText(texts.join(" ")) || docDate,
    });
    chartIdx += 1;
  }

  // Remaining unmatched inline chart/JSON data scripts (e.g. embedded chart datasets)
  for (let i = 0; i < chartScripts.length; i += 1) {
    if (usedScriptIdx.has(i)) continue;
    const s = chartScripts[i];
    const chartTitle = s.id ? `Embedded data: ${s.id}` : `Embedded chart data ${chartIdx}`;
    slices.push({
      slice_id: `chart-${String(chartIdx).padStart(2, "0")}-${slugify(s.id || "dataset", "data")}`,
      kind: "chart",
      title: chartTitle,
      content: s.code,
      date: extractDateFromText(s.code) || docDate,
    });
    chartIdx += 1;
  }

  // Standalone chart <img> tags outside <figure> with descriptive alt text
  const cleanedWithoutFigures = cleaned.replace(/<figure\b[^>]*>[\s\S]*?<\/figure>/gi, " ");
  const chartImgRe = /<img\b([^>]*)>/gi;
  let imgMatch;
  while ((imgMatch = chartImgRe.exec(cleanedWithoutFigures)) !== null) {
    const attrs = imgMatch[1];
    const alt = decodeHtmlEntities(attrs.match(/\balt=["']([^"']+)["']/i)?.[1] || "").trim();
    const src = attrs.match(/\bsrc=["']([^"']+)["']/i)?.[1] || "";
    if (!alt || alt.length < 12) continue;
    if (!/\b(chart|graph|diagram|plot|trend|inventory|revenue|breakdown|schedule)\b/i.test(`${alt} ${src}`)) {
      continue;
    }
    const imgTitle = clampText(alt, 140);
    slices.push({
      slice_id: `chart-${String(chartIdx).padStart(2, "0")}-${slugify(imgTitle, "img")}`,
      kind: "chart",
      title: imgTitle,
      content: `Chart image alt: ${alt}${src ? `\nImage src: ${src}` : ""}`,
      date: extractNewestDateFromText(alt) || docDate,
    });
    chartIdx += 1;
  }

  // 3. Extract prose sections split by headings.
  // Replace exact extracted table ranges cleanly (depth-aware, preserving surrounding layout prose),
  // and tag user-generated review/comment blocks clearly (fake-recall defense).
  const bodyWithoutTables = replaceTableRanges(
    cleaned.replace(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi, " "),
    extractedTables,
  );

  const sectionChunks = bodyWithoutTables.split(/(<h[1-5]\b[^>]*>[\s\S]*?<\/h[1-5]>)/gi);

  let sectionIdx = 1;
  const pushSection = (heading, htmlBlock, explicitId = "", meta = {}) => {
    const text = stripTags(htmlBlock);
    if (!text || text.length < 15) return;
    if (text === "[Table extracted as separate slice]") return;
    if (isBoilerplateSection(heading, text)) return;
    const isUgc =
      Boolean(meta.isUgc) ||
      /\b(review|comment|feedback|testimonial|ugc)\b/i.test(`${explicitId} ${heading}`);
    const displayHeading = isUgc && !/^\[User Review/i.test(heading || "")
      ? `[User Review/Comment] ${heading || `Section ${sectionIdx}`}`
      : heading || `Section ${sectionIdx}`;

    // Always chunk oversized content via multi-level splitter (\n\n -> \n -> sentence -> hard cap)
    const bodyParts = splitOversizedText(text, 1800);
    if (bodyParts.length > 1) {
      for (let idx = 0; idx < bodyParts.length; idx += 1) {
        const partNum = idx + 1;
        const partTitle = partNum === 1 ? displayHeading : `${displayHeading} (part ${partNum})`;
        const content = `${partTitle}\n\n${bodyParts[idx]}`;
        slices.push({
          slice_id: `sec-${String(sectionIdx).padStart(2, "0")}-${slugify(heading, "section")}-p${partNum}`,
          kind: "section",
          title: partTitle,
          content,
          date: extractDateFromText(bodyParts[idx]) || docDate,
          isUserGenerated: isUgc,
          hasVersionTimeline: hasVersionTimelineCue(content),
        });
      }
      sectionIdx += 1;
      return;
    }

    const content = displayHeading ? `${displayHeading}\n\n${bodyParts[0]}` : bodyParts[0];
    const sliceId = explicitId
      ? `sec-${slugify(explicitId)}`
      : `sec-${String(sectionIdx).padStart(2, "0")}-${slugify(heading, "body")}`;
    slices.push({
      slice_id: sliceId,
      kind: "section",
      title: displayHeading,
      content,
      date: extractDateFromText(content) || docDate,
      isUserGenerated: isUgc,
      hasVersionTimeline: hasVersionTimelineCue(content),
    });
    sectionIdx += 1;
  };

  let pendingHeading = "";
  let pendingId = "";
  let pendingUgc = false;
  for (let i = 0; i < sectionChunks.length; i += 1) {
    const chunk = sectionChunks[i];
    if (/^<h[1-5]\b/i.test(chunk)) {
      pendingHeading = clampText(stripTags(chunk), 140);
      pendingId = chunk.match(/\bid=["']([^"']+)["']/i)?.[1] || "";
      pendingUgc = /\b(review|comment|feedback|testimonial|ugc)\b/i.test(chunk);
    } else {
      const containerUgc =
        pendingUgc ||
        /<(?:section|div|article|ul|ol)\b[^>]*(?:class|id)=["'][^"']*(?:reviews?|comments?|ugc|testimonials?|customer[-_]?feedback)[^"']*["']/i.test(
          chunk.slice(0, 600),
        );
      pushSection(pendingHeading || title, chunk, pendingId, { isUgc: containerUgc });
      pendingHeading = "";
      pendingId = "";
      pendingUgc = false;
    }
  }

  // Fallback: if no slices produced, expose stripped body (still chunked cleanly)
  const fullText = stripTags(cleaned);
  if (!slices.length) {
    if (loginRequired && (!fullText || fullText.length < 120)) {
      slices.push({
        slice_id: "sec-01-login-required",
        kind: "section",
        title: title || "Authentication required",
        content:
          "This page requires authentication or sign-in (HTTP 401/403 or login gate). No public evidence could be extracted without valid credentials.",
        date: docDate,
      });
    } else {
      const fallbackParts = splitOversizedText(
        fullText || "(No extractable text content found on this page.)",
        1800,
      );
      fallbackParts.forEach((part, idx) => {
        slices.push({
          slice_id: fallbackParts.length > 1 ? `sec-01-main-p${idx + 1}` : "sec-01-main",
          kind: "section",
          title: fallbackParts.length > 1 ? `${title || "Main content"} (part ${idx + 1})` : title || "Main content",
          content: part,
          date: extractNewestDateFromText(part) || docDate,
          hasVersionTimeline: hasVersionTimelineCue(part),
        });
      });
    }
  }

  // Recover a reliable document date from extracted slices/tables if metadata lacked one
  const effectiveDocDate =
    docDate ||
    slices.map((s) => s.date).find(Boolean) ||
    extractNewestDateFromText(fullText.slice(0, 4000));

  if (effectiveDocDate && !docDate) {
    for (const s of slices) {
      if (!s.date) s.date = effectiveDocDate;
    }
  }

  if (detectSoftNotFound(status, title, fullText)) {
    warnings.push(
      makeWarning("not_found", `Page appears missing or returned HTTP ${status}.`),
    );
  }

  const injWarning = detectPromptInjection(fullText, { hiddenText, quotedText });
  if (injWarning) warnings.push(injWarning);

  const outdatedWarning = detectOutdatedOrVersionDrift(fullText, effectiveDocDate);
  if (outdatedWarning) warnings.push(outdatedWarning);

  return {
    url,
    title,
    date: effectiveDocDate,
    slices: ensureUniqueSliceIds(slices),
    warnings: dedupeWarnings(warnings),
  };
}

/**
 * Extracts GET search forms (action URL + query input name) from an HTML page.
 */
export function extractSearchFormsFromHtml(html, baseUrl) {
  const forms = [];
  const formRe = /<form\b([^>]*)>([\s\S]*?)<\/form>/gi;
  let m;
  while ((m = formRe.exec(html || "")) !== null) {
    const formAttrs = m[1];
    const method = (formAttrs.match(/\bmethod=["']([^"']+)["']/i)?.[1] || "get").toLowerCase();
    if (method !== "get") continue;
    const actionRaw = formAttrs.match(/\baction=["']([^"']*)["']/i)?.[1] || "";
    let actionUrl = baseUrl;
    if (actionRaw.trim()) {
      try {
        actionUrl = new URL(decodeHtmlEntities(actionRaw.trim()), baseUrl).href;
      } catch {
        continue;
      }
    }
    const inputRe = /<input\b[^>]*>/gi;
    let im;
    let paramName = "";
    const defaults = [];
    while ((im = inputRe.exec(m[2])) !== null) {
      const tag = im[0];
      const name = tag.match(/\bname=["']([^"']+)["']/i)?.[1];
      if (!name) continue;
      const type = (tag.match(/\btype=["']([^"']+)["']/i)?.[1] || "text").toLowerCase();
      if (type === "hidden") {
        const val = tag.match(/\bvalue=["']([^"']*)["']/i)?.[1] || "";
        defaults.push([name, decodeHtmlEntities(val)]);
      } else if (type === "search" || type === "text") {
        if (!paramName || /q|query|search|term|keyword/i.test(name)) {
          paramName = name;
        }
      }
    }
    if (paramName) {
      forms.push({ actionUrl, paramName, defaults });
    }
  }
  return forms;
}

/**
 * Extracts pagination "next" links from an HTML page (rel="next", aria-label, or "Next" anchor text).
 */
export function extractNextPageLinks(html, baseUrl) {
  const out = [];
  const seen = new Set();
  const anchorRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = anchorRe.exec(html || "")) !== null) {
    const attrs = m[1];
    const label = stripTags(m[2]).trim();
    const isNext =
      /\brel=["'][^"']*\bnext\b[^"']*["']/i.test(attrs) ||
      /\baria-label=["'][^"']*\bnext\b[^"']*["']/i.test(attrs) ||
      /^next(?:\s+page)?(?:\s*[»›→])?$/i.test(label);
    if (!isNext) continue;
    const href = attrs.match(/\bhref=["']([^"']+)["']/i)?.[1];
    if (!href || href.trim().startsWith("#") || /^javascript:/i.test(href.trim())) continue;
    try {
      const resolved = new URL(decodeHtmlEntities(href.trim()), baseUrl);
      if (resolved.protocol !== "http:" && resolved.protocol !== "https:") continue;
      if (seen.has(resolved.href)) continue;
      seen.add(resolved.href);
      out.push(resolved.href);
    } catch {
      // ignore invalid href
    }
  }
  return out;
}

/**
 * Extracts clickable links (url + title + snippet) from an HTML page.
 * Prefers <main>/<article> regions when available to avoid nav/footer noise,
 * and preserves non-empty URLs that contain #fragments.
 */
export function extractLinksFromHtml(html, baseUrl, { preferMain = false } = {}) {
  const raw = String(html || "");
  let sourceHtml = raw;
  let usedMain = false;

  if (preferMain) {
    const mainMatches = [...raw.matchAll(/<main\b[^>]*>([\s\S]*?)<\/main>/gi)];
    const articleMatches = [...raw.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article>/gi)];
    if (mainMatches.length) {
      sourceHtml = mainMatches.map((x) => x[1]).join("\n");
      usedMain = true;
    } else if (articleMatches.length) {
      sourceHtml = articleMatches.map((x) => x[1]).join("\n");
      usedMain = true;
    }
    // Strip boilerplate navigation/header/footer blocks
    sourceHtml = sourceHtml
      .replace(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi, " ")
      .replace(/<header\b[^>]*>[\s\S]*?<\/header>/gi, (block) => (usedMain ? " " : block))
      .replace(/<footer\b[^>]*>[\s\S]*?<\/footer>/gi, " ");
  }

  const collect = (fragment) => {
    const links = [];
    const seen = new Set();
    const anchorRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
    let m;
    while ((m = anchorRe.exec(fragment)) !== null) {
      const attrs = m[1];
      const hrefRaw = attrs.match(/\bhref=["']([^"']+)["']/i)?.[1];
      if (!hrefRaw) continue;
      const href = decodeHtmlEntities(hrefRaw.trim());
      if (!href || href.startsWith("#") || /^(javascript|mailto|tel):/i.test(href)) {
        continue;
      }
      let resolved;
      try {
        resolved = new URL(href, baseUrl);
      } catch {
        continue;
      }
      if (resolved.protocol !== "http:" && resolved.protocol !== "https:") continue;
      const key = resolved.href;
      if (seen.has(key)) continue;
      seen.add(key);
      const title = clampText(stripTags(m[2]), 160);
      if (!title || title.length < 2) continue;
      const contextStart = Math.max(0, m.index - 80);
      const contextEnd = Math.min(fragment.length, m.index + m[0].length + 220);
      const snippet = clampText(stripTags(fragment.slice(contextStart, contextEnd)), 260);
      links.push({
        url: key,
        title,
        snippet,
        date: extractDateFromText(snippet),
      });
    }
    return links;
  };

  const links = collect(sourceHtml);
  // Fall back to full document (minus <nav>/<footer>) if scoped region had no links
  if (preferMain && !links.length) {
    const fallbackHtml = raw
      .replace(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi, " ")
      .replace(/<footer\b[^>]*>[\s\S]*?<\/footer>/gi, " ");
    return collect(fallbackHtml);
  }
  return links;
}
