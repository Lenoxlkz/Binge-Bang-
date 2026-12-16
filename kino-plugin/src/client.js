import {
  BASE_URL,
  DEFAULT_UA,
  OPENSUBTITLES_BASE,
  STORAGE_SEARCH_TOKEN_KEY,
  STORAGE_SESSION_COOKIE_KEY,
  STORAGE_SESSION_UA_KEY,
} from "./constants.js";
import { extractSearchTokenFromHtml } from "./mappers.js";

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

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

export function saveVisualBrowserSession(vbRes) {
  if (!vbRes || vbRes.status !== "done") return { saved: false, names: [] };
  const cookiesObj = vbRes.cookies && typeof vbRes.cookies === "object" ? vbRes.cookies : {};
  const savedNames = Object.keys(cookiesObj).filter((k) => typeof cookiesObj[k] === "string" && cookiesObj[k].trim());

  let existingStorage = "";
  try {
    existingStorage = String(kino.storage.get(STORAGE_SESSION_COOKIE_KEY) || "").trim();
  } catch {
    existingStorage = "";
  }
  const merged = mergeCookieHeaders(existingStorage, cookiesObj);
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
  }
  return { saved: savedNames.length > 0 || Boolean(merged), names: savedNames };
}

export function clearStoredSession() {
  try {
    kino.storage.delete(STORAGE_SESSION_COOKIE_KEY);
    kino.storage.delete(STORAGE_SESSION_UA_KEY);
    kino.storage.delete(STORAGE_SEARCH_TOKEN_KEY);
  } catch {
    // ignore
  }
}

export function buildHeaders(extra = {}) {
  const cookie = getStoredSessionCookie();
  const headers = {
    "User-Agent": getEffectiveUserAgent(),
    "Accept-Language": acceptLanguageHeader(),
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
    headers: buildHeaders({
      Accept: "text/html,application/xhtml+xml",
      Referer: `${BASE_URL}/`,
    }),
    timeoutMs: 10000,
  });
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

  let res = await kino.fetch(fullUrl, { headers, timeoutMs });
  if (isSearch && res.status === 403) {
    const freshToken = await getSearchToken(true);
    headers = { ...headers, "X-BB-Search": freshToken };
    res = await kino.fetch(fullUrl, { headers, timeoutMs });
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
      headers: buildHeaders({
        "Content-Type": "application/json",
        Accept: "*/*",
        Origin: BASE_URL,
        Referer: refererUrl || `${BASE_URL}/`,
      }),
      body: JSON.stringify({ k: "b" }),
      timeoutMs: 8000,
    });
    const setCookie = res.headers && (res.headers["set-cookie"] || res.headers["Set-Cookie"]);
    if (typeof setCookie === "string") {
      const m = /bb_session=([^;\s]+)/i.exec(setCookie);
      if (m && m[1]) {
        const merged = mergeCookieHeaders(getStoredSessionCookie(), `bb_session=${m[1]}`);
        kino.storage.set(STORAGE_SESSION_COOKIE_KEY, merged, { ttlMs: SESSION_TTL_MS });
      }
    }
    return res.ok;
  } catch {
    return false;
  }
}

export async function lookupTmdbId({ title, year, kind }) {
  await Promise.resolve();
  if (typeof kino.tmdb !== "function" || !title) return undefined;
  const cacheKey = `tmdb_map_${kind}_${title.toLowerCase().slice(0, 40)}_${year || ""}`;
  const cached = kino.storage.get(cacheKey);
  if (typeof cached === "number" && cached > 0) return cached;

  try {
    const endpoint = kind === "series" ? "/search/tv" : "/search/movie";
    const params = { query: title };
    if (year) {
      params[kind === "series" ? "first_air_date_year" : "year"] = String(year);
    }
    const res = await kino.tmdb(endpoint, params);
    const first = Array.isArray(res?.results) ? res.results[0] : null;
    if (first && Number.isFinite(Number(first.id))) {
      kino.storage.set(cacheKey, Number(first.id), { ttlMs: 7 * 24 * 60 * 60 * 1000 });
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
