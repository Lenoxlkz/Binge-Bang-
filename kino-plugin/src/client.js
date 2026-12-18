import {
  BASE_URL,
  DEFAULT_UA,
  OPENSUBTITLES_BASE,
  STORAGE_CALENDAR_CACHE_KEY,
  STORAGE_CATALOG_CACHE_KEY,
  STORAGE_DETAIL_CACHE_KEY,
  STORAGE_HOME_CACHE_KEY,
  STORAGE_SEARCH_CACHE_KEY,
  STORAGE_SEARCH_TOKEN_KEY,
  STORAGE_SESSION_COOKIE_KEY,
  STORAGE_SESSION_UA_KEY,
  STORAGE_PLAY_TICKET_KEY,
  STORAGE_VERIFIED_PAGE_KEY,
} from "./constants.js";
import { extractSearchTokenFromHtml, extractTicketFromHtml } from "./mappers.js";

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const VERIFIED_PAGE_TTL_MS = 5 * 60 * 1000;
const PLAY_TICKET_TTL_MS = 10 * 60 * 1000;

export function logInfo(tag, detail) {
  try {
    if (typeof kino !== "undefined" && typeof kino.log === "function") {
      const msg = detail && typeof detail === "object" ? JSON.stringify(detail) : String(detail || "");
      kino.log(`[${tag}] ${msg.slice(0, 320)}`);
    }
  } catch {
    // ignore log failures
  }
}

export function storageGetJson(key) {
  try {
    const raw = kino.storage?.get(key);
    if (!raw) return null;
    if (typeof raw === "object") return raw;
    if (typeof raw === "string") {
      return JSON.parse(raw);
    }
  } catch {
    // ignore malformed json or storage failure
  }
  return null;
}

export function storageSetJson(key, value, opts) {
  try {
    if (typeof kino.storage?.set === "function") {
      kino.storage.set(key, JSON.stringify(value), opts);
      return true;
    }
  } catch {
    // ignore storage write failures (e.g. quota)
  }
  return false;
}

export function storageRemove(key) {
  try {
    if (typeof kino.storage?.remove === "function") {
      kino.storage.remove(key);
    } else if (typeof kino.storage?.delete === "function") {
      kino.storage.delete(key);
    }
  } catch {
    // ignore remove error
  }
}

export function condenseVerifiedHtml(html) {
  if (typeof html !== "string" || !html) return "";
  if (html.length <= 28000) return html;
  const parts = [];
  const metaMatches = html.match(/<meta\b[^>]*>/gi) || [];
  for (const m of metaMatches) {
    if (/bb-ticket|bb-st|csrf|title|og:/i.test(m)) parts.push(m);
  }
  const mediaTagMatches =
    html.match(/<(?:iframe|video|source)\b[^>]*>[\s\S]*?<\/(?:iframe|video)>|<(?:iframe|video|source)\b[^>]*>/gi) || [];
  for (const f of mediaTagMatches) {
    parts.push(f.slice(0, 1200));
  }
  const scriptMatches = html.match(/<script\b[^>]*>[\s\S]*?<\/script>/gi) || [];
  for (const s of scriptMatches) {
    if (/ticket|bb-ticket|x-bb-ticket|bbTicket|playerTicket|sources|resolve|iframe|m3u8|stream|data-download-config/i.test(s)) {
      if (s.length <= 6000) {
        parts.push(s);
      } else {
        parts.push(s.slice(0, 3000) + "\n/*...*/\n" + s.slice(-3000));
      }
    }
  }
  const combined = parts.join("\n").slice(0, 28000);
  return combined.length >= 40 ? combined : html.slice(0, 28000);
}

function acceptLanguageHeader() {
  const lang = typeof kino !== "undefined" && kino.lang ? String(kino.lang) : "es-CO";
  return lang.toLowerCase().startsWith("en")
    ? "en-US,en;q=0.9,es;q=0.7"
    : "es-CO,es-419;q=0.9,es;q=0.8,en;q=0.6";
}

function parseCookiePairs(input, jar) {
  if (!input) return;
  if (typeof input === "object" && !Array.isArray(input)) {
    for (const [k, v] of Object.entries(input)) {
      const name = String(k || "").trim();
      const val = String(v || "").trim();
      if (name && val) jar.set(name, val);
    }
    return;
  }
  const raw = String(input).trim();
  if (!raw) return;
  if (!raw.includes("=")) {
    jar.set("bb_session", raw);
    return;
  }
  for (const part of raw.split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const name = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (name && val) jar.set(name, val);
  }
}

export function mergeCookieHeaders(...sources) {
  const jar = new Map();
  for (const src of sources) {
    parseCookiePairs(src, jar);
  }
  const parts = [];
  for (const [k, v] of jar.entries()) {
    parts.push(`${k}=${v}`);
  }
  return parts.join("; ");
}

export function getStoredSessionCookie() {
  let fromSetting = "";
  let fromStorage = "";
  try {
    fromSetting = typeof kino.config?.get === "function" ? String(kino.config.get("bbSession") || "").trim() : "";
  } catch {
    fromSetting = "";
  }
  try {
    fromStorage = String(kino.storage.get(STORAGE_SESSION_COOKIE_KEY) || "").trim();
  } catch {
    fromStorage = "";
  }
  return mergeCookieHeaders(fromStorage, fromSetting);
}

export function isWebViewUserAgent(ua) {
  return /;\s*wv\b|Android WebView/i.test(String(ua || ""));
}

export function getStoredSessionUserAgent() {
  try {
    const ua = kino.storage?.get(STORAGE_SESSION_UA_KEY);
    if (typeof ua === "string" && ua.trim().length > 10) {
      return ua.trim();
    }
  } catch {
    // ignore storage read issues
  }
  return "";
}

export function getEffectiveUserAgent() {
  return getStoredSessionUserAgent() || DEFAULT_UA;
}

export function extractSetCookiePairs(setCookieHeader) {
  if (!setCookieHeader) return {};
  const list = Array.isArray(setCookieHeader) ? setCookieHeader : [String(setCookieHeader)];
  const out = {};
  const attrNames = new Set([
    "path",
    "domain",
    "expires",
    "max-age",
    "samesite",
    "secure",
    "httponly",
    "priority",
    "partitioned",
  ]);
  for (const rawLine of list) {
    const segments = String(rawLine || "").split(/,(?=\s*[A-Za-z0-9._~-]+=)/);
    for (const seg of segments) {
      const firstPart = seg.split(";")[0]?.trim() || "";
      const eq = firstPart.indexOf("=");
      if (eq <= 0) continue;
      const name = firstPart.slice(0, eq).trim();
      const val = firstPart.slice(eq + 1).trim();
      if (name && val && !attrNames.has(name.toLowerCase())) {
        out[name] = val;
      }
    }
  }
  return out;
}

export function mergeSetCookiesFromResponse(res) {
  try {
    const raw = res?.headers && (res.headers["set-cookie"] || res.headers["Set-Cookie"]);
    if (!raw) return false;
    const parsed = extractSetCookiePairs(raw);
    const names = Object.keys(parsed);
    if (!names.length) return false;
    const merged = mergeCookieHeaders(getStoredSessionCookie(), parsed);
    if (merged) {
      kino.storage.set(STORAGE_SESSION_COOKIE_KEY, merged, { ttlMs: SESSION_TTL_MS });
      return true;
    }
  } catch {
    // ignore set-cookie merge failures
  }
  return false;
}

function clearInternalCookieJar() {
  try {
    if (typeof kino.cookies?.clear === "function") {
      kino.cookies.clear();
    }
  } catch {
    // ignore jar clear errors
  }
}

export function saveVisualBrowserSession(vbRes, opts = {}) {
  if (!vbRes || vbRes.status !== "done") {
    return { saved: false, names: [], hasClearance: false };
  }
  const cookiesObj = vbRes.cookies && typeof vbRes.cookies === "object" ? vbRes.cookies : {};
  const cleanCookies = {};
  for (const [k, v] of Object.entries(cookiesObj)) {
    const name = String(k || "").trim();
    const val = typeof v === "string" ? v.trim() : "";
    if (name && val) {
      cleanCookies[name] = val;
    }
  }
  const savedNames = Object.keys(cleanCookies);
  const hasClearance = Boolean(cleanCookies.cf_clearance || cleanCookies.bb_session);

  let existingStorage = "";
  try {
    existingStorage = String(kino.storage.get(STORAGE_SESSION_COOKIE_KEY) || "").trim();
  } catch {
    existingStorage = "";
  }
  const merged = mergeCookieHeaders(existingStorage, cleanCookies);
  if (merged) {
    try {
      kino.storage.set(STORAGE_SESSION_COOKIE_KEY, merged, { ttlMs: SESSION_TTL_MS });
    } catch {
      // ignore storage write failure
    }
  }
  if (typeof vbRes.userAgent === "string" && vbRes.userAgent.trim()) {
    try {
      kino.storage.set(STORAGE_SESSION_UA_KEY, vbRes.userAgent.trim(), { ttlMs: SESSION_TTL_MS });
    } catch {
      // ignore UA storage failure
    }
  } else {
    const existingUa = getStoredSessionUserAgent();
    if (existingUa && !isWebViewUserAgent(existingUa)) {
      storageRemove(STORAGE_SESSION_UA_KEY);
    }
  }
  if (!opts.pageStillBlocked && typeof vbRes.html === "string" && vbRes.html.length > 60) {
    const pageUrl = String(vbRes.finalUrl || opts.targetUrl || "");
    const foundTicket = extractTicketFromHtml(vbRes.html);
    if (foundTicket) {
      saveVerifiedPlayTicket(pageUrl, foundTicket);
    }
    storageSetJson(
      STORAGE_VERIFIED_PAGE_KEY,
      {
        url: pageUrl,
        html: condenseVerifiedHtml(vbRes.html),
      },
      { ttlMs: VERIFIED_PAGE_TTL_MS }
    );
  }
  clearInternalCookieJar();
  return {
    saved: savedNames.length > 0 || Boolean(merged),
    names: savedNames,
    hasClearance,
  };
}

export function mergeCapturedSession(cap) {
  if (!cap || typeof cap !== "object") return false;
  const cookiesObj = cap.cookies && typeof cap.cookies === "object" ? cap.cookies : {};
  const cleanCookies = {};
  for (const [k, v] of Object.entries(cookiesObj)) {
    const name = String(k || "").trim();
    const val = typeof v === "string" ? v.trim() : "";
    if (name && val) cleanCookies[name] = val;
  }
  const hasCookies = Object.keys(cleanCookies).length > 0;
  if (hasCookies) {
    let existingStorage = "";
    try {
      existingStorage = String(kino.storage.get(STORAGE_SESSION_COOKIE_KEY) || "").trim();
    } catch {
      existingStorage = "";
    }
    const merged = mergeCookieHeaders(existingStorage, cleanCookies);
    if (merged) {
      try {
        kino.storage.set(STORAGE_SESSION_COOKIE_KEY, merged, { ttlMs: SESSION_TTL_MS });
      } catch {
        // ignore storage write failure
      }
    }
  }
  const capUa = typeof cap.userAgent === "string" ? cap.userAgent.trim() : "";
  if (capUa.length > 10 && (cleanCookies.cf_clearance || !getStoredSessionUserAgent())) {
    try {
      kino.storage.set(STORAGE_SESSION_UA_KEY, capUa, { ttlMs: SESSION_TTL_MS });
    } catch {
      // ignore UA storage failure
    }
  }
  if (hasCookies) {
    clearInternalCookieJar();
  }
  return hasCookies;
}

function normUrlPath(u) {
  return String(u || "")
    .replace(/^https?:\/\/[^/]+/i, "")
    .split("?")[0]
    .replace(/\/+$/, "");
}

export function saveVerifiedPlayTicket(targetUrl, ticket) {
  const cleanTicket = typeof ticket === "string" ? ticket.trim() : "";
  if (!cleanTicket || cleanTicket.length < 16) return false;
  return storageSetJson(
    STORAGE_PLAY_TICKET_KEY,
    { url: String(targetUrl || ""), ticket: cleanTicket },
    { ttlMs: PLAY_TICKET_TTL_MS }
  );
}

export function getVerifiedPlayTicket(targetUrl) {
  try {
    const cached = storageGetJson(STORAGE_PLAY_TICKET_KEY);
    if (!cached || typeof cached.ticket !== "string" || !cached.ticket) return "";
    if (!targetUrl || !cached.url) return cached.ticket;
    const cachedPath = normUrlPath(cached.url);
    const targetPath = normUrlPath(targetUrl);
    if (
      cachedPath === targetPath ||
      (targetPath && cachedPath.endsWith(targetPath)) ||
      (cachedPath && targetPath.endsWith(cachedPath))
    ) {
      return cached.ticket;
    }
  } catch {
    // ignore storage read error
  }
  return "";
}

export function getVerifiedPlayHtml(targetUrl) {
  try {
    const cached = storageGetJson(STORAGE_VERIFIED_PAGE_KEY);
    if (!cached || typeof cached.html !== "string" || !cached.html) return "";
    if (!targetUrl || !cached.url) return cached.html;
    const cachedPath = normUrlPath(cached.url);
    const targetPath = normUrlPath(targetUrl);
    if (
      cachedPath === targetPath ||
      (targetPath && cachedPath.endsWith(targetPath)) ||
      (cachedPath && targetPath.endsWith(cachedPath))
    ) {
      return cached.html;
    }
  } catch {
    // ignore storage read error
  }
  return "";
}

export function clearStoredSession() {
  storageRemove(STORAGE_SESSION_COOKIE_KEY);
  storageRemove(STORAGE_SESSION_UA_KEY);
  storageRemove(STORAGE_SEARCH_TOKEN_KEY);
  storageRemove(STORAGE_VERIFIED_PAGE_KEY);
  storageRemove(STORAGE_PLAY_TICKET_KEY);
  storageRemove(STORAGE_HOME_CACHE_KEY);
  storageRemove(STORAGE_CATALOG_CACHE_KEY);
  storageRemove(STORAGE_CALENDAR_CACHE_KEY);
  storageRemove(STORAGE_SEARCH_CACHE_KEY);
  storageRemove(STORAGE_DETAIL_CACHE_KEY);
  clearInternalCookieJar();
}

export function buildHeaders(extra = {}) {
  const cookie = getStoredSessionCookie();
  const ua = getEffectiveUserAgent();
  const chromeMatch = /Chrome\/(\d+)/i.exec(ua);
  const chromeMajor = chromeMatch ? chromeMatch[1] : "";
  const isMobile = /Mobile/i.test(ua);
  const headers = {
    "User-Agent": ua,
    "Accept-Language": acceptLanguageHeader(),
    ...(chromeMajor
      ? {
          "Sec-CH-UA": `"Chromium";v="${chromeMajor}", "Google Chrome";v="${chromeMajor}", "Not=A?Brand";v="24"`,
          "Sec-CH-UA-Mobile": isMobile ? "?1" : "?0",
          "Sec-CH-UA-Platform": '"Android"',
        }
      : {}),
    ...extra,
  };
  if (cookie && !headers.Cookie) {
    headers.Cookie = cookie;
  }
  return headers;
}

export async function getSearchToken(forceRefresh = false) {
  await Promise.resolve();
  if (!forceRefresh) {
    const cached = kino.storage.get(STORAGE_SEARCH_TOKEN_KEY);
    if (typeof cached === "string" && cached.length > 8) {
      return cached;
    }
  }
  const url = `${BASE_URL}/help`;
  const res = await kino.fetch(url, {
    cookies: false,
    headers: buildHeaders({
      Accept: "text/html,application/xhtml+xml",
      Referer: `${BASE_URL}/`,
    }),
    timeoutMs: 10000,
  });
  mergeSetCookiesFromResponse(res);
  if (!res.ok) {
    if (res.status === 429) {
      throw kino.error("rate_limited", "help 429");
    }
    throw kino.error("unavailable", `help ${res.status}`);
  }
  const token = extractSearchTokenFromHtml(res.text());
  if (!token) {
    throw kino.error("unavailable", "missing bb-st");
  }
  kino.storage.set(STORAGE_SEARCH_TOKEN_KEY, token, { ttlMs: 25 * 60 * 1000 });
  return token;
}

export async function apiGetJson(path, { isSearch = false, referer = `${BASE_URL}/`, timeoutMs = 14000 } = {}) {
  await Promise.resolve();
  const fullUrl = path.startsWith("https://") ? path : `${BASE_URL}${path.startsWith("/") ? path : `/${path}`}`;

  let headers = buildHeaders({
    Accept: "application/json, text/plain, */*",
    Referer: referer,
    "X-Requested-With": "XMLHttpRequest",
  });

  if (isSearch) {
    const token = await getSearchToken(false);
    headers["X-BB-Search"] = token;
  }

  let res = await kino.fetch(fullUrl, { cookies: false, headers, timeoutMs });
  mergeSetCookiesFromResponse(res);
  if (isSearch && res.status === 403) {
    const freshToken = await getSearchToken(true);
    headers = { ...headers, "X-BB-Search": freshToken };
    res = await kino.fetch(fullUrl, { cookies: false, headers, timeoutMs });
    mergeSetCookiesFromResponse(res);
  }

  if (res.status === 429) {
    throw kino.error("rate_limited", `429 ${path}`);
  }
  if (res.status === 404) {
    throw kino.error("not_found", `404 ${path}`);
  }
  if (!res.ok) {
    throw kino.error("unavailable", `http ${res.status} ${path}`);
  }

  try {
    return res.json();
  } catch {
    throw kino.error("unavailable", `invalid json ${path}`);
  }
}

export async function ensurePlayerEnv(refererUrl) {
  await Promise.resolve();
  try {
    const res = await kino.fetch(`${BASE_URL}/api/player/env`, {
      method: "POST",
      cookies: false,
      headers: buildHeaders({
        "Content-Type": "application/json",
        Accept: "*/*",
        Origin: BASE_URL,
        Referer: refererUrl || `${BASE_URL}/`,
      }),
      body: JSON.stringify({ k: "b" }),
      timeoutMs: 8000,
    });
    mergeSetCookiesFromResponse(res);
    return res.ok;
  } catch {
    return false;
  }
}

export async function lookupTmdbId({ title, year, kind }) {
  await Promise.resolve();
  if (typeof kino.tmdb !== "function" || !title) return undefined;
  const cacheKey = `tmdb_map_${kind}_${title.toLowerCase().slice(0, 40)}_${year || ""}`;
  const cached = Number(kino.storage?.get(cacheKey));
  if (Number.isFinite(cached) && cached > 0) return cached;

  try {
    const endpoint = kind === "series" ? "/search/tv" : "/search/movie";
    const params = { query: title };
    if (year) {
      params[kind === "series" ? "first_air_date_year" : "year"] = String(year);
    }
    const res = await kino.tmdb(endpoint, params);
    const first = Array.isArray(res?.results) ? res.results[0] : null;
    if (first && Number.isFinite(Number(first.id))) {
      kino.storage?.set(cacheKey, String(Number(first.id)), { ttlMs: 7 * 24 * 60 * 60 * 1000 });
      return Number(first.id);
    }
  } catch {
    // Graceful fallback if no_tmdb_key or quota hit
  }
  return undefined;
}

export async function fetchSpanishSubtitles({ imdbId, bingeSubtitleId, ticket, referer }) {
  await Promise.resolve();
  const subs = [];

  if (bingeSubtitleId && ticket) {
    try {
      const res = await kino.fetch(`${BASE_URL}/api/player/subtitle?id=${encodeURIComponent(bingeSubtitleId)}`, {
        headers: buildHeaders({
          Accept: "*/*",
          Referer: referer || `${BASE_URL}/`,
          "X-BB-Player": "1",
          "X-BB-Ticket": ticket,
        }),
        timeoutMs: 6000,
      });
      if (res.ok) {
        const text = res.text().trim();
        if (text.startsWith("https://")) {
          subs.push({ lang: "es", label: "Español (BingeBang)", url: text.split(/\s+/)[0] });
        } else {
          const data = JSON.parse(text);
          if (data?.url && String(data.url).startsWith("https://")) {
            subs.push({ lang: "es", label: "Español (BingeBang)", url: data.url });
          }
        }
      }
    } catch {
      // ignore subtitle fetch error
    }
  }

  if (imdbId) {
    const cleanImdb = String(imdbId).replace(/^tt/i, "").replace(/[^0-9]/g, "");
    if (cleanImdb) {
      try {
        const res = await kino.fetch(`${OPENSUBTITLES_BASE}/search/imdbid-${cleanImdb}/sublanguageid-spa`, {
          headers: {
            "User-Agent": "TemporaryUserAgent",
            "X-User-Agent": "TemporaryUserAgent",
            Accept: "application/json",
          },
          timeoutMs: 6000,
        });
        if (res.ok) {
          const list = res.json();
          if (Array.isArray(list)) {
            for (const item of list.slice(0, 3)) {
              const dl = item?.SubDownloadLink || item?.ZipDownloadLink;
              const fmt = String(item?.SubFormat || "").toLowerCase();
              if (typeof dl === "string" && dl.startsWith("http") && (fmt === "srt" || fmt === "vtt" || !dl.endsWith(".zip"))) {
                const httpsUrl = dl.replace(/^http:\/\//i, "https://").replace(/\.gz$/i, "");
                subs.push({
                  lang: "es",
                  label: `Español · OpenSubtitles${item?.SubDownloadsCnt ? "" : ""}`,
                  url: httpsUrl,
                });
              }
            }
          }
        }
      } catch {
        // ignore OpenSubtitles timeout
      }
    }
  }

  return subs.slice(0, 5);
}
