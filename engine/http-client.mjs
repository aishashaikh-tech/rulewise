import {
  ContractError,
  accountFingerprint,
  isBenchmarkSiteHost,
  isDisallowedHost,
  parseHttpUrl,
  redactSecrets,
} from "./security.mjs";

const DEFAULT_USER_AGENT =
  "Mozilla/5.0 (compatible; RulewiseSearchEngine/1.0; +https://github.com/rulewise)";

/**
 * Returns the configured User-Agent (e.g. an authentic team contact UA for SEC EDGAR
 * supplied privately via ENGINE_USER_AGENT) without inventing any fake contact email.
 */
function getUserAgent() {
  return process.env.ENGINE_USER_AGENT?.trim() || DEFAULT_USER_AGENT;
}

// Scoped in-memory cookie jar keyed by `${origin}|${accountFingerprint}`
// Cleared automatically on process exit. Never logged or persisted.
const sessionCookies = new Map();

function mergeCookies(existingHeader, setCookieHeaders) {
  const jar = new Map();
  const ingest = (pair) => {
    const first = String(pair || "").split(";")[0]?.trim();
    if (!first) return;
    const eq = first.indexOf("=");
    if (eq <= 0) return;
    const name = first.slice(0, eq).trim();
    const val = first.slice(eq + 1).trim();
    if (name) jar.set(name, val);
  };
  if (existingHeader) {
    for (const part of String(existingHeader).split(";")) ingest(part);
  }
  for (const sc of setCookieHeaders || []) ingest(sc);
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}

function getSetCookieList(headers) {
  if (typeof headers.getSetCookie === "function") {
    return headers.getSetCookie();
  }
  const single = headers.get("set-cookie");
  return single ? [single] : [];
}

function getCookieHeader(origin, account) {
  if (!account) return "";
  const key = `${origin}|${accountFingerprint(account, origin)}`;
  const stored = sessionCookies.get(key) || "";
  if (!account.cookie) return stored;
  return mergeCookies(account.cookie, stored ? stored.split(";") : []);
}

function storeCookies(origin, account, headers) {
  if (!account) return;
  const list = getSetCookieList(headers);
  if (!list.length) return;
  const key = `${origin}|${accountFingerprint(account, origin)}`;
  const prev = sessionCookies.get(key) || account.cookie || "";
  sessionCookies.set(key, mergeCookies(prev, list));
}

function resolveAccountForOrigin(targetUrl, account) {
  if (!account) return null;
  if (!account.login_url) return account;
  const loginParsed = parseHttpUrl(account.login_url);
  if (!loginParsed) return null;
  // Never leak cookies/credentials across unrelated origins
  if (targetUrl.origin !== loginParsed.origin) return null;
  return account;
}

/**
 * Checks whether an HTML body looks like a login form wall.
 */
export function looksLikeLoginPage(status, html, finalUrl = "") {
  if (status === 401 || status === 403) return true;
  if (/\/(login|signin|sign-in|auth)\b/i.test(finalUrl)) {
    if (/<input[^>]+type=["']password["']/i.test(html || "")) return true;
  }
  if (!html) return false;
  const plainText = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const hasPasswordInput = /<input[^>]+type=["']password["']/i.test(html);
  // HTTP-200 soft login gates (e.g. forums hiding replies behind sign-in text)
  const softGateMatch =
    /\b(sign\s*in|log\s*in|register|create\s+an?\s+account)\s+(to\s+(view|read|see|unlock|access)\s+(the\s+)?(\d+\s+)?(replies|comments|answers|posts|thread|content|full\s+article)|required\s+to\s+(view|read|see))\b/i.test(
      plainText,
    ) ||
    /\b\d+\s+(replies|comments|answers)\s+(hidden|behind\s+(a\s+)?login|require\s+(sign\s*in|login))\b/i.test(
      plainText,
    ) ||
    (/\b(you\s+must\s+(?:be\s+)?(?:logged|signed)\s+in|please\s+log\s*in\s+to\s+continue|members?\s+only|account\s+required|access\s+denied)\b/i.test(
      plainText,
    ) &&
      plainText.length < 1800);
  if (softGateMatch) return true;
  if (!hasPasswordInput) return false;
  // Require a sign-in cue AND short visible content so a header login modal doesn't false-positive
  const hasSignInCue = /\b(sign\s*in|log\s*in|password|authentication\s+required|please\s+login|members?\s+only)\b/i.test(plainText);
  return hasSignInCue && plainText.length < 1500 && !/<article\b/i.test(html);
}

/**
 * Detects HTTP-200 pages that appear to require JavaScript or dynamic loading
 * to reveal replies/content.
 */
export function detectDynamicOrGatedNotice(html) {
  if (!html) return null;
  const plainText = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const noscriptCue = /<noscript\b[^>]*>([\s\S]*?)<\/noscript>/i.exec(html)?.[1] || "";
  if (
    /\b(enable\s+javascript|requires?\s+javascript|javascript\s+is\s+disabled)\b/i.test(
      `${noscriptCue} ${plainText}`,
    ) &&
    plainText.length < 1500
  ) {
    return "Page appears to require JavaScript to render full content or replies.";
  }
  if (
    /\b(loading\s+(replies|comments|answers|posts|data)\.{0,3}|click\s+to\s+load\s+(more\s+)?(replies|comments))\b/i.test(
      plainText,
    )
  ) {
    return "Page references dynamically loaded replies/comments that may not be present in static HTML.";
  }
  return null;
}

/**
 * Performs a scoped form or JSON login ONLY against account.login_url when cookies are
 * missing/expired. Verifies that the server actually accepted credentials (2xx/3xx and/or
 * newly issued Set-Cookie) rather than assuming a pre-existing stale cookie succeeded.
 * Never logs credentials or follows redirects off-origin.
 */
async function attemptScopedLogin(account, targetOrigin, timeoutMs) {
  if (!account?.login_url || !account?.username || !account?.password) {
    return false;
  }
  const loginUrl = parseHttpUrl(account.login_url);
  if (!loginUrl || loginUrl.origin !== targetOrigin) return false;
  if (isDisallowedHost(loginUrl.hostname)) return false;

  const beforeCookie = getCookieHeader(targetOrigin, account);
  try {
    const getRes = await fetch(loginUrl.href, {
      method: "GET",
      headers: {
        "User-Agent": getUserAgent(),
        Accept: "text/html,application/xhtml+xml,application/json,*/*;q=0.8",
        ...(beforeCookie && { Cookie: beforeCookie }),
      },
      redirect: "manual",
      signal: AbortSignal.timeout(Math.min(timeoutMs, 6000)),
    });
    const getSetCookies = getSetCookieList(getRes.headers);
    storeCookies(targetOrigin, account, getRes.headers);
    const loginHtml = await getRes.text().catch(() => "");

    // Extract form action and field names if present
    let actionUrl = loginUrl.href;
    let userField = "username";
    let passField = "password";
    let hasHtmlForm = false;
    const extraFields = new URLSearchParams();

    const formMatch = loginHtml.match(/<form\b[^>]*>([\s\S]*?)<\/form>/i);
    if (formMatch) {
      hasHtmlForm = true;
      const formTag = formMatch[0].match(/<form\b[^>]*>/i)?.[0] || "";
      const actionAttr = formTag.match(/\baction\s*=\s*["']([^"']*)["']/i)?.[1];
      if (actionAttr) {
        try {
          const resolved = new URL(actionAttr, loginUrl.href);
          if (resolved.origin === targetOrigin) actionUrl = resolved.href;
        } catch {
          // Keep loginUrl
        }
      }
      const inputRe = /<input\b[^>]*>/gi;
      let match;
      while ((match = inputRe.exec(formMatch[1])) !== null) {
        const tag = match[0];
        const name = tag.match(/\bname\s*=\s*["']([^"']+)["']/i)?.[1];
        if (!name) continue;
        const type = (tag.match(/\btype\s*=\s*["']([^"']+)["']/i)?.[1] || "text").toLowerCase();
        const value = tag.match(/\bvalue\s*=\s*["']([^"']*)["']/i)?.[1] || "";
        if (type === "password") {
          passField = name;
        } else if (type === "hidden") {
          extraFields.set(name, value);
        } else if (type === "email" || /user|email|login|id/i.test(name)) {
          userField = name;
        }
      }
    }

    extraFields.set(userField, account.username);
    extraFields.set(passField, account.password);

    const postRes = await fetch(actionUrl, {
      method: "POST",
      headers: {
        "User-Agent": getUserAgent(),
        "Content-Type": hasHtmlForm
          ? "application/x-www-form-urlencoded"
          : "application/json",
        Accept: "text/html,application/json,*/*;q=0.8",
        ...(getCookieHeader(targetOrigin, account) && {
          Cookie: getCookieHeader(targetOrigin, account),
        }),
      },
      body: hasHtmlForm
        ? extraFields.toString()
        : JSON.stringify({ username: account.username, password: account.password }),
      redirect: "manual",
      signal: AbortSignal.timeout(Math.min(timeoutMs, 6000)),
    });
    const postSetCookies = getSetCookieList(postRes.headers);
    storeCookies(targetOrigin, account, postRes.headers);
    const postLocation = postRes.headers.get("location") || "";
    const postStatus = postRes.status;
    await postRes.body?.cancel().catch(() => {});

    // Consider login successful only if POST issued a new cookie or returned a non-login 2xx/3xx
    if (postSetCookies.length > 0 && postStatus < 400) return true;
    const redirectedBackToLogin =
      postStatus >= 300 && postStatus < 400 && /\/(login|signin|sign-in|auth)\b/i.test(postLocation);
    if (postStatus >= 200 && postStatus < 400 && !redirectedBackToLogin && getSetCookies.length > 0) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Reads a response body up to maxBytes without blowing memory.
 */
async function readBoundedText(response, maxBytes) {
  const reader = response.body?.getReader();
  if (!reader) return { text: "", truncated: false, byteLength: 0 };
  const chunks = [];
  let total = 0;
  let truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    if (total + value.byteLength > maxBytes) {
      const keep = Math.max(0, maxBytes - total);
      if (keep > 0) chunks.push(value.subarray(0, keep));
      total += keep;
      truncated = true;
      await reader.cancel().catch(() => {});
      break;
    }
    chunks.push(value);
    total += value.byteLength;
  }
  const merged = Buffer.concat(chunks.map((c) => Buffer.from(c)));
  return { text: merged.toString("utf8"), truncated, byteLength: total };
}

/**
 * Fetches a target URL safely with redirect tracking, byte limits,
 * optional scoped account cookie/login support, and clean error mapping.
 */
export async function fetchTargetPage(
  rawUrl,
  {
    account = null,
    timeoutMs = 15000,
    maxBytes = 2 * 1024 * 1024, // 2 MiB HTML/text cap
    maxRedirects = 5,
  } = {},
) {
  const parsed = parseHttpUrl(rawUrl);
  if (!parsed) {
    throw new ContractError("unsupported", "URL must be a valid HTTP or HTTPS URL.");
  }
  if (isDisallowedHost(parsed.hostname)) {
    throw new ContractError("blocked", "Fetching local or private network URLs is blocked.", 403);
  }

  let current = parsed;
  let triedLogin = false;

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const scopedAccount = resolveAccountForOrigin(current, account);
    const cookieHeader = getCookieHeader(current.origin, scopedAccount);
    const started = Date.now();
    let res;
    try {
      res = await fetch(current.href, {
        method: "GET",
        headers: {
          "User-Agent": getUserAgent(),
          Accept: "text/html,application/xhtml+xml,application/json,text/plain;q=0.9,*/*;q=0.5",
          "Accept-Language": "en-US,en;q=0.8",
          ...(cookieHeader && { Cookie: cookieHeader }),
        },
        redirect: "manual",
        signal: AbortSignal.timeout(Math.max(1500, timeoutMs)),
      });
    } catch (err) {
      const msg = redactSecrets(err?.message || "Upstream fetch failed", account);
      if (err?.name === "TimeoutError") {
        throw new ContractError("internal", `Timed out fetching target page (${msg}).`, 504);
      }
      throw new ContractError("internal", `Could not fetch target page: ${msg}`, 502);
    }

    storeCookies(current.origin, scopedAccount, res.headers);

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      await res.body?.cancel().catch(() => {});
      if (!location) {
        return {
          status: res.status,
          url: current.href,
          contentType: "",
          lastModified: null,
          body: "",
          truncated: false,
          loginRequired: false,
          redirected: true,
        };
      }
      let next;
      try {
        next = new URL(location, current.href);
      } catch {
        throw new ContractError("internal", "Upstream returned an invalid redirect location.", 502);
      }
      if (next.protocol !== "http:" && next.protocol !== "https:") {
        throw new ContractError("blocked", "Redirected to a non-HTTP(S) URL.", 403);
      }
      if (isDisallowedHost(next.hostname)) {
        throw new ContractError("blocked", "Redirect to private/local host blocked.", 403);
      }
      // If redirected to a login page and we have scoped credentials, log in once
      if (
        !triedLogin &&
        scopedAccount?.login_url &&
        /login|signin|sign-in|auth/i.test(next.pathname)
      ) {
        triedLogin = true;
        const ok = await attemptScopedLogin(
          scopedAccount,
          current.origin,
          Math.max(2000, timeoutMs - (Date.now() - started)),
        );
        if (ok) {
          current = parsed;
          continue;
        }
      }
      current = next;
      continue;
    }

    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    const lastModified = res.headers.get("last-modified");
    const isTextLike =
      !contentType ||
      contentType.includes("html") ||
      contentType.includes("xml") ||
      contentType.includes("json") ||
      contentType.includes("text/") ||
      contentType.includes("javascript") ||
      contentType.includes("csv");

    if (!isTextLike) {
      await res.body?.cancel().catch(() => {});
      return {
        status: res.status,
        url: current.href,
        contentType,
        lastModified,
        body: "",
        truncated: false,
        loginRequired: res.status === 401 || res.status === 403,
        isBinary: true,
        isBenchmark: isBenchmarkSiteHost(current.hostname),
      };
    }

    const { text, truncated } = await readBoundedText(res, maxBytes);
    const loginWall = looksLikeLoginPage(res.status, text, current.href);
    const dynamicGate = detectDynamicOrGatedNotice(text);
    const hadSetCookie = getSetCookieList(res.headers).length > 0;

    if (loginWall && !triedLogin && scopedAccount?.login_url && scopedAccount?.password) {
      triedLogin = true;
      const elapsed = Date.now() - started;
      const remaining = Math.max(2000, timeoutMs - elapsed);
      const ok = await attemptScopedLogin(scopedAccount, current.origin, remaining);
      if (ok) {
        hop -= 1;
        continue;
      }
    }

    return {
      status: res.status,
      url: current.href,
      contentType,
      lastModified,
      body: text,
      truncated,
      loginRequired: loginWall,
      dynamicGate,
      hadSetCookie,
      isBinary: false,
      isBenchmark: isBenchmarkSiteHost(current.hostname),
    };
  }

  throw new ContractError("internal", "Exceeded maximum redirects while fetching URL.", 502);
}
