import {
  BASE_URL,
  BINGEAPI_BASE,
  BINGEAPI_SERVERS,
  DEFAULT_UA,
  PLUGIN_NAME,
  PROVIDERS,
  pickText,
} from "./constants.js";
import {
  apiGetJson,
  buildHeaders,
  ensurePlayerEnv,
  fetchSpanishSubtitles,
  getEffectiveUserAgent,
  getSearchToken,
  getStoredSessionCookie,
  getStoredSessionUserAgent,
  getVerifiedPlayHtml,
  getVerifiedPlayTicket,
  isWebViewUserAgent,
  logInfo,
  lookupTmdbId,
  mergeCapturedSession,
  mergeSetCookiesFromResponse,
  saveVerifiedPlayTicket,
} from "./client.js";
import {
  decodeRef,
  encodeRef,
  extractAllIframeUrlsFromText,
  extractAllPlayableUrlsFromText,
  extractIframeUrlFromText,
  extractPlayableUrlFromText,
  extractTicketFromCapturedRequests,
  extractTicketFromHtml,
  isPlayResponseBlocked,
  mapCalendarEpisodeToItem,
  mapToKinoItem,
  sanitizeSlug,
  tmdbImageUrl,
} from "./mappers.js";

function mapListResults(data, fallbackKind) {
  const arr = Array.isArray(data?.results)
    ? data.results
    : Array.isArray(data?.items)
      ? data.items
      : Array.isArray(data)
        ? data
        : [];
  const out = [];
  const seen = new Set();
  for (const row of arr) {
    const item = mapToKinoItem(row, fallbackKind);
    if (item && !seen.has(item.id)) {
      seen.add(item.id);
      out.push(item);
    }
  }
  return out;
}

function getConfigBool(key, fallback = false) {
  try {
    if (typeof kino.config?.get === "function") {
      const v = kino.config.get(key);
      if (typeof v === "boolean") return v;
    }
  } catch {
    // ignore
  }
  return fallback;
}

function getConfigStr(key, fallback = "") {
  try {
    if (typeof kino.config?.get === "function") {
      const v = kino.config.get(key);
      if (typeof v === "string") return v;
    }
  } catch {
    // ignore
  }
  return fallback;
}

function normalizeDiscoverGenreForKind(genreId, apiKind) {
  const g = String(genreId || "").trim();
  if (!g) return "";
  if (apiKind === "tv") {
    if (g === "28" || g === "12") return "10759";
    if (g === "878" || g === "14") return "10765";
    if (g === "10752") return "10768";
  } else {
    if (g === "10759") return "28";
    if (g === "10765") return "878";
  }
  return g;
}

function inferMime(url) {
  const raw = String(url || "");
  const clean = raw.split("?")[0].toLowerCase();
  if (clean.endsWith(".m3u8") || clean.endsWith("master.txt") || /\/hls\//i.test(clean) || /workers\.dev\/.+\.txt$/i.test(clean)) {
    return "application/x-mpegURL";
  }
  if (clean.endsWith(".mpd")) return "application/dash+xml";
  if (clean.endsWith(".webm")) return "video/webm";
  if (clean.endsWith(".mkv")) return "video/x-matroska";
  return "video/mp4";
}

function sortServerSources(sources, preferred) {
  const list = Array.isArray(sources) ? [...sources] : [];
  if (!preferred || preferred === "auto" || preferred === "bingeapi") {
    return list;
  }
  const needle = preferred.toLowerCase();
  return list.sort((a, b) => {
    const al = String(a?.label || a?.name || a?.server || "").toLowerCase();
    const bl = String(b?.label || b?.name || b?.server || "").toLowerCase();
    const am = al.includes(needle) ? 0 : 1;
    const bm = bl.includes(needle) ? 0 : 1;
    return am - bm;
  });
}

function normalizeServerSource(raw, idx) {
  if (!raw || typeof raw !== "object") return null;
  const label = String(raw.label || raw.name || raw.server || `Servidor ${idx + 1}`).trim().slice(0, 48);
  const src = String(raw.src || raw.id || raw.token || raw.url || "").trim();
  const f = String(raw.f || raw.provider || "").trim();
  const fn = String(raw.fn || raw.file || "").trim();
  const direct = typeof raw.url === "string" && raw.url.startsWith("https://") && (raw.url.includes(".m3u8") || raw.url.includes(".mp4"))
    ? raw.url
    : "";
  if (!src && !direct) return null;
  return { label, src, f, fn, direct };
}

function pickSourceQueryParams(html) {
  const fMatch = /["']f["']\s*[:=]\s*["']([^"']+)["']/.exec(html) || /\bf=([^&"'\s]+)/.exec(html);
  const fnMatch = /["']fn["']\s*[:=]\s*["']([^"']+)["']/.exec(html) || /\bfn=([^&"'\s]+)/.exec(html);
  const subMatch = /["']sub(?:title)?Id["']\s*[:=]\s*["']([^"']+)["']/.exec(html);
  return {
    f: fMatch ? decodeURIComponent(fMatch[1]) : "",
    fn: fnMatch ? decodeURIComponent(fnMatch[1]) : "",
    subId: subMatch ? subMatch[1] : "",
  };
}

function parseSourcesPayload(payload) {
  const arr = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.sources)
      ? payload.sources
      : Array.isArray(payload?.servers)
        ? payload.servers
        : Array.isArray(payload?.data)
          ? payload.data
          : [];
  const out = [];
  for (let i = 0; i < arr.length; i++) {
    const s = normalizeServerSource(arr[i], i);
    if (s) out.push(s);
  }
  return out;
}

export async function home() {
  await Promise.resolve();
  const prefer4k = getConfigBool("prefer4k", false);

  const specs = [
    {
      id: "trending_movies",
      title: pickText("Películas en tendencia", "Trending Movies"),
      ref: "list:trending_movie_week",
      genre: "peliculas",
      path: "/api/list/trending_movie_week?page=1",
      kind: "movie",
    },
    {
      id: "trending_tv",
      title: pickText("Series en tendencia", "Trending Series"),
      ref: "list:trending_tv_week",
      genre: "series",
      path: "/api/list/trending_tv_week?page=1",
      kind: "series",
    },
    {
      id: "popular_movies",
      title: pickText("Películas populares", "Popular Movies"),
      ref: "discover:movie:popularity.desc",
      genre: "peliculas",
      path: "/api/list/movie_popular?page=1",
      kind: "movie",
    },
    {
      id: "popular_tv",
      title: pickText("Series populares", "Popular Series"),
      ref: "discover:tv:popularity.desc",
      genre: "series",
      path: "/api/list/tv_popular?page=1",
      kind: "series",
    },
    {
      id: "top_4k",
      title: pickText("Estrenos en 4K", "4K Releases"),
      ref: "list:movie_4k",
      genre: "peliculas",
      path: "/api/list/movie_4k?page=1",
      kind: "movie",
    },
  ];

  const ordered = prefer4k ? [specs[4], specs[0], specs[1], specs[2], specs[3]] : specs;
  const results = await Promise.allSettled(
    ordered.map((s) => apiGetJson(s.path, { referer: `${BASE_URL}/` }))
  );

  const rows = [];
  for (let i = 0; i < ordered.length; i++) {
    const r = results[i];
    if (r.status !== "fulfilled") continue;
    const items = mapListResults(r.value, ordered[i].kind).slice(0, 20);
    if (!items.length) continue;
    rows.push({
      id: ordered[i].id,
      title: ordered[i].title,
      ref: ordered[i].ref,
      genre: ordered[i].genre,
      items,
    });
  }

  if (!rows.length) {
    throw kino.error("unavailable", "bingebang home empty", {
      userMessage: pickText(
        "No se pudo cargar el catálogo principal en este momento.",
        "Could not load the main catalog right now."
      ),
    });
  }
  return rows;
}

export async function search(query) {
  await Promise.resolve();
  const q = String(query?.q || "").trim();
  const within = typeof query?.within === "string" ? query.within : "";

  if (within) {
    if (within.startsWith("list:") || within === "calendar") {
      // Kino filtra localmente los títulos ya cargados en estas páginas "Ver más"
      return null;
    }
    if (within.startsWith("discover:tv")) {
      const page = Number(query?.cursor) || 1;
      const data = await apiGetJson(
        `/api/search/tv?query=${encodeURIComponent(q)}&page=${page}`,
        { isSearch: true, referer: `${BASE_URL}/` }
      );
      return mapListResults(data, "series");
    }
    if (within.startsWith("discover:movie")) {
      const page = Number(query?.cursor) || 1;
      const data = await apiGetJson(
        `/api/search/multi?query=${encodeURIComponent(q)}&page=${page}`,
        { isSearch: true, referer: `${BASE_URL}/` }
      );
      return mapListResults(data, "movie").filter((it) => it.kind === "movie");
    }
  }

  if (!q) return [];
  const page = Number(query?.cursor) || 1;
  const endpoint =
    query?.type === "series"
      ? `/api/search/tv?query=${encodeURIComponent(q)}&page=${page}`
      : `/api/search/multi?query=${encodeURIComponent(q)}&page=${page}`;

  const data = await apiGetJson(endpoint, { isSearch: true, referer: `${BASE_URL}/` });
  let items = mapListResults(data, query?.type === "series" ? "series" : "movie");

  if (query?.year && items.length > 1) {
    const targetYear = Number(query.year);
    items = items.sort((a, b) => {
      const am = a.year === targetYear ? 0 : 1;
      const bm = b.year === targetYear ? 0 : 1;
      return am - bm;
    });
  }
  return items;
}

export async function browse(ref, cursor) {
  await Promise.resolve();
  const rawRef = String(ref || "list:trending_movie_week");
  const page = Math.max(1, Number(cursor) || 1);

  if (rawRef === "calendar") {
    const week = Math.max(0, page - 1);
    const data = await apiGetJson(`/api/tv/calendar?week=${week}&tz=America/Bogota`, {
      referer: `${BASE_URL}/`,
    });
    const days = Array.isArray(data?.days) ? data.days : [];
    const seen = new Set();
    const items = [];
    for (const day of days) {
      const eps = Array.isArray(day?.episodes) ? day.episodes : [];
      for (const ep of eps) {
        const mapped = mapCalendarEpisodeToItem(ep, day?.date || "");
        if (mapped && !seen.has(mapped.id)) {
          seen.add(mapped.id);
          items.push(mapped);
          if (items.length >= 100) break;
        }
      }
      if (items.length >= 100) break;
    }
    return {
      items,
      next: data?.has_more && week < 6 ? String(page + 1) : undefined,
    };
  }

  if (rawRef.startsWith("discover:")) {
    const parts = rawRef.split(":");
    const kind = parts[1] === "tv" || parts[1] === "series" ? "tv" : "movie";
    const sort = parts[2] || "popularity.desc";
    const rawGenre = parts[3] || "";
    const apiGenre = normalizeDiscoverGenreForKind(rawGenre, kind);
    const provider = parts[4] && parts[4] !== "all" ? parts[4] : "";
    const qs = [
      `page=${page}`,
      `sort=${encodeURIComponent(sort)}`,
      apiGenre ? `genres=${encodeURIComponent(apiGenre)}` : "",
      provider ? `provider=${encodeURIComponent(provider)}` : "",
    ]
      .filter(Boolean)
      .join("&");

    const data = await apiGetJson(`/api/discover/${kind}?${qs}`, {
      referer: `${BASE_URL}/explore`,
    });
    const rawResults = Array.isArray(data?.results) ? data.results : Array.isArray(data?.items) ? data.items : [];
    const items = mapListResults(data, kind);
    const totalPages = Number(
      data?.total_pages ?? data?.totalPages ?? data?.pages ?? data?.pagination?.total_pages ?? data?.pagination?.totalPages ?? 0
    );
    const explicitMore =
      typeof data?.has_more === "boolean"
        ? data.has_more
        : typeof data?.hasMore === "boolean"
          ? data.hasMore
          : null;
    const hasMore =
      totalPages > 0
        ? page < totalPages
        : explicitMore !== null
          ? explicitMore
          : rawResults.length >= 10 || items.length >= 10;
    return {
      items,
      next: hasMore && page < 25 ? String(page + 1) : undefined,
    };
  }

  const listSlug = rawRef.startsWith("list:") ? rawRef.slice(5) : rawRef;
  const fallbackKind = listSlug.includes("tv") ? "series" : "movie";
  const data = await apiGetJson(`/api/list/${encodeURIComponent(listSlug)}?page=${page}`, {
    referer: `${BASE_URL}/`,
  });
  const items = mapListResults(data, fallbackKind);
  const totalPages = Number(data?.total_pages || data?.totalPages || 0);
  const hasMore = totalPages > 0 && page < totalPages;
  return {
    items,
    next: hasMore && page < 25 ? String(page + 1) : undefined,
  };
}

export async function episodes(ref) {
  await Promise.resolve();
  const decoded = decodeRef(ref);
  if (!decoded || !decoded.bbId) {
    throw kino.error("not_found", "invalid series ref");
  }

  const show = await apiGetJson(`/api/tv/${encodeURIComponent(decoded.bbId)}`, {
    referer: `${BASE_URL}/`,
  });
  const slug = decoded.slug || sanitizeSlug(show.play_url || show.url || "");
  const tmdbId =
    decoded.tmdbId ||
    (show.tmdb_id && Number.isFinite(Number(show.tmdb_id)) ? Number(show.tmdb_id) : undefined);

  const rawSeasons = Array.isArray(show.seasons) ? show.seasons : [];
  const validSeasons = rawSeasons
    .filter((s) => Number(s?.season_number) >= 1)
    .sort((a, b) => Number(a.season_number) - Number(b.season_number))
    .slice(0, 20);

  const episodesOut = [];
  for (let i = 0; i < validSeasons.length; i += 5) {
    const batch = validSeasons.slice(i, i + 5);
    const settled = await Promise.allSettled(
      batch.map((s) =>
        apiGetJson(`/api/tv/${encodeURIComponent(decoded.bbId)}/season/${s.season_number}`, {
          referer: `${BASE_URL}/`,
        })
      )
    );
    for (let j = 0; j < batch.length; j++) {
      const sNum = Number(batch[j].season_number);
      const r = settled[j];
      if (r.status !== "fulfilled") continue;
      const eps = Array.isArray(r.value?.episodes) ? r.value.episodes : [];
      for (const ep of eps) {
        const epNum = Number(ep?.episode_number || ep?.number);
        if (!Number.isFinite(epNum) || epNum < 1) continue;
        const epSlug = sanitizeSlug(ep?.play_url || "") || slug;
        const epObj = {
          season: sNum,
          number: epNum,
          ref: encodeRef([
            "e",
            decoded.bbId,
            epSlug,
            sNum,
            epNum,
            tmdbId || "",
            String(show.name || show.title || "").slice(0, 50),
          ]).slice(0, 480),
        };
        if (ep.name) epObj.title = String(ep.name).slice(0, 200);
        if (ep.still_path) {
          const still = tmdbImageUrl(ep.still_path, "w500");
          if (still) epObj.still = still;
        }
        if (ep.overview) epObj.overview = String(ep.overview).slice(0, 800);
        if (typeof ep.air_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(ep.air_date)) {
          epObj.airDate = ep.air_date;
        }
        const rt = Number(ep.runtime);
        if (Number.isFinite(rt) && rt >= 1 && rt <= 1000) epObj.runtimeMinutes = Math.round(rt);
        episodesOut.push(epObj);
      }
    }
  }

  const series = {
    title: String(show.name || show.title || decoded.title || "").slice(0, 200),
  };
  const poster = tmdbImageUrl(show.poster_path, "w500");
  const backdrop = tmdbImageUrl(show.backdrop_path, "w1280");
  if (poster) series.poster = poster;
  if (backdrop) series.backdrop = backdrop;
  if (show.overview) series.overview = String(show.overview).slice(0, 1200);
  if (typeof show.vote_average === "number" && show.vote_average > 0) {
    series.rating = Math.round(show.vote_average * 10) / 10;
  }
  const y = Number(String(show.first_air_date || "").slice(0, 4));
  if (Number.isFinite(y) && y > 1900) series.year = y;
  if (tmdbId || show.imdb_id) {
    series.ids = {};
    if (tmdbId) series.ids.tmdb = tmdbId;
    if (typeof show.imdb_id === "string" && /^tt\d{5,10}$/.test(show.imdb_id)) {
      series.ids.imdb = show.imdb_id;
    }
  }

  return { series, episodes: episodesOut };
}

export async function prepare() {
  await Promise.resolve();
  try {
    await getSearchToken(false);
    await ensurePlayerEnv(`${BASE_URL}/`);
  } catch {
    // prepare es opcional y silencioso: no gasta cuota ni falla la ficha
  }
}

const DISALLOWED_STREAM_EXT_RE =
  /\.(?:ts|m4s|mp3|aac|js|mjs|css|html?|png|jpe?g|webp|gif|svg|ico|woff2?|ttf|vtt|srt|ass|json)(?:\?|$)/i;
const AD_HOST_RE =
  /(?:doubleclick|googlesyndication|google-analytics|googletagmanager|facebook\.net|histats|popads|exoclick|adservice)/i;

function isCandidateStreamUrl(url) {
  if (typeof url !== "string" || !/^https?:\/\//i.test(url)) return false;
  if (DISALLOWED_STREAM_EXT_RE.test(url)) return false;
  if (AD_HOST_RE.test(url)) return false;
  return (
    /\.(?:m3u8|mpd|mp4|webm|mkv)(?:\?|$)/i.test(url) ||
    /master\.txt(?:\?|$)/i.test(url) ||
    /workers\.dev\/[^\s]+\.txt(?:\?|$)/i.test(url) ||
    /videoplayback/i.test(url) ||
    /\/hls\//i.test(url)
  );
}

function scoreCandidateUrl(url) {
  const low = String(url || "").split("?")[0].toLowerCase();
  if (low.endsWith(".m3u8")) {
    if (/(?:master|index|playlist)\.m3u8$/i.test(low)) return 100;
    return 90;
  }
  if (low.endsWith(".mpd")) return 85;
  if (low.endsWith(".mp4") || low.endsWith(".webm") || /videoplayback/i.test(url)) return 80;
  if (low.endsWith("master.txt")) return 60;
  if (/workers\.dev\/.+\.txt$/i.test(low)) return 55;
  if (/\/hls\//i.test(low)) return 40;
  return 10;
}

function originOfUrl(url) {
  const m = /^(https?:\/\/[^/]+)/i.exec(String(url || ""));
  return m ? m[1] : "";
}

function normalizeCandidateHeaders(rawHeaders, fallbackReferer, fallbackUa) {
  const base = {};
  if (rawHeaders && typeof rawHeaders === "object") {
    for (const [k, v] of Object.entries(rawHeaders)) {
      if (typeof v === "string" && v.trim()) {
        base[k] = v.trim();
      }
    }
  }
  if (!base.Referer && !base.referer && fallbackReferer) {
    base.Referer = fallbackReferer;
  }
  if (!base["User-Agent"] && !base["user-agent"] && fallbackUa) {
    base["User-Agent"] = fallbackUa;
  }
  return base;
}

function collectCapturedCandidates(cap, fallbackReferer, fallbackUa) {
  if (!cap || typeof cap !== "object") return [];
  const list = [];
  const seen = new Set();
  const pushCandidate = (url, mime, rawHeaders) => {
    if (!isCandidateStreamUrl(url) || seen.has(url)) return;
    seen.add(url);
    list.push({
      url,
      mime: mime || inferMime(url),
      headers: normalizeCandidateHeaders(rawHeaders, fallbackReferer, fallbackUa),
      score: scoreCandidateUrl(url),
    });
  };

  const mediaList = Array.isArray(cap.media) ? cap.media : [];
  for (const m of mediaList) {
    if (m && typeof m.url === "string") {
      pushCandidate(m.url, m.mime, m.headers);
    }
  }

  const reqList = Array.isArray(cap.requests) ? cap.requests : [];
  for (const r of reqList) {
    if (r && typeof r.url === "string") {
      pushCandidate(r.url, undefined, r.headers);
    }
  }

  if (typeof cap.url === "string") {
    pushCandidate(cap.url, cap.mime, cap.headers);
  }

  return list.sort((a, b) => b.score - a.score);
}

function looksLikeHtmlOrError(text) {
  if (typeof text !== "string") return false;
  const trimmed = text.trim().toLowerCase();
  if (!trimmed) return false;
  return (
    trimmed.startsWith("<!doctype") ||
    trimmed.startsWith("<html") ||
    trimmed.startsWith("<head") ||
    trimmed.startsWith("<body") ||
    trimmed.includes("just a moment") ||
    trimmed.includes("attention required") ||
    trimmed.includes("<title>404") ||
    trimmed.includes("<title>403")
  );
}

async function verifyStreamCandidate(candidate, fallbackReferer, streamUa, depth = 0) {
  if (!candidate || typeof candidate.url !== "string") return { ok: false, explicitReject: true };
  const url = candidate.url;
  const mime = candidate.mime || inferMime(url);
  const headers = normalizeCandidateHeaders(candidate.headers, fallbackReferer, streamUa);

  if (typeof kino?.fetch !== "function") {
    return { ok: true, verified: true, stream: { url, mime, headers } };
  }

  const isManifestLike =
    mime === "application/x-mpegURL" ||
    mime === "application/dash+xml" ||
    /\.(?:m3u8|mpd|txt)(?:\?|$)/i.test(url) ||
    /\/hls\//i.test(url);

  if (!isManifestLike) {
    return { ok: true, verified: false, stream: { url, mime, headers } };
  }

  const refHeader = headers.Referer || headers.referer || fallbackReferer || `${BASE_URL}/`;
  const originHeader = headers.Origin || headers.origin || originOfUrl(refHeader);
  const hadExplicitOrigin = Boolean(headers.Origin || headers.origin);
  const headersNoOrigin = { Accept: "*/*", ...headers };
  delete headersNoOrigin.Origin;
  delete headersNoOrigin.origin;
  const attemptHeadersList = [
    { Accept: "*/*", ...headers },
    ...(originHeader && !hadExplicitOrigin
      ? [{ Accept: "*/*", ...headers, Origin: originHeader, Referer: refHeader }]
      : []),
    ...(hadExplicitOrigin ? [headersNoOrigin] : []),
  ];

  let lastStatus = 0;
  let explicitReject = false;

  for (let i = 0; i < attemptHeadersList.length; i++) {
    try {
      const res = await kino.fetch(url, {
        cookies: false,
        headers: attemptHeadersList[i],
        timeoutMs: 7000,
      });
      lastStatus = Number(res?.status) || 0;
      if (!res?.ok) {
        if (lastStatus === 404 || lastStatus === 410) {
          explicitReject = true;
          break;
        }
        continue;
      }

      const contentType = String(res?.headers?.["content-type"] || "").toLowerCase();
      const body = typeof res.text === "function" ? String(res.text() || "") : "";

      if (/#EXTM3U|#EXT-X-/i.test(body)) {
        return {
          ok: true,
          verified: true,
          stream: {
            url,
            mime: "application/x-mpegURL",
            headers: attemptHeadersList[i],
          },
        };
      }

      if (/<MPD\b/i.test(body)) {
        return {
          ok: true,
          verified: true,
          stream: {
            url,
            mime: "application/dash+xml",
            headers: attemptHeadersList[i],
          },
        };
      }

      if (depth < 1) {
        const innerUrl = extractPlayableUrlFromText(body);
        if (innerUrl && innerUrl !== url && isCandidateStreamUrl(innerUrl)) {
          const innerCheck = await verifyStreamCandidate(
            {
              url: innerUrl,
              mime: inferMime(innerUrl),
              headers: { Referer: refHeader, "User-Agent": streamUa },
            },
            refHeader,
            streamUa,
            depth + 1
          );
          if (innerCheck.ok) return innerCheck;
        }
      }

      // HTTP 200 pero el cuerpo es HTML o texto sin #EXTM3U / <MPD: jamás entregarlo a ExoPlayer como HLS
      if (contentType.includes("text/html") || looksLikeHtmlOrError(body) || body.trim().length > 0) {
        logInfo("stream_probe_malformed", {
          status: lastStatus,
          contentType: contentType.slice(0, 40),
          sample: body.trim().slice(0, 60),
        });
        explicitReject = true;
        break;
      }
    } catch {
      // network error / timeout during probe
    }
  }

  return { ok: false, explicitReject, status: lastStatus, candidate: { url, mime, headers } };
}

async function selectBestCapturedStream(cap, fallbackReferer, streamUa) {
  const candidates = collectCapturedCandidates(cap, fallbackReferer, streamUa);
  if (!candidates.length) return null;

  let backupExplicit = null;
  for (let i = 0; i < candidates.length && i < 8; i++) {
    const c = candidates[i];
    const check = await verifyStreamCandidate(c, fallbackReferer, streamUa);
    if (check.ok && check.verified) {
      return check.stream;
    }
    if (check.ok && !backupExplicit) {
      backupExplicit = check.stream;
    } else if (
      !check.explicitReject &&
      !backupExplicit &&
      /\.(?:m3u8|mpd|mp4|webm|mkv)(?:\?|$)/i.test(c.url) &&
      check.status !== 404 &&
      check.status !== 410
    ) {
      backupExplicit = { url: c.url, mime: c.mime, headers: c.headers };
    }
  }
  return backupExplicit;
}

function pickCapturedMedia(cap, fallbackReferer, fallbackUa) {
  const list = collectCapturedCandidates(cap, fallbackReferer, fallbackUa);
  if (!list.length) return null;
  return { url: list[0].url, mime: list[0].mime, headers: list[0].headers };
}

const STREAM_MATCH_RE = "\\.(m3u8|mpd|mp4|webm|mkv)(\\?|$)|/hls/|videoplayback";
const TXT_ALSO_MATCH = ["workers\\.dev/.*\\.txt", "master\\.txt"];

async function captureUrlWithHints(
  targetUrl,
  refererUrl,
  streamUa,
  {
    withCookieWait = false,
    alsoMatch = null,
    match = null,
    timeoutMs = 14000,
    returnCookiesOnTimeout = false,
    omitStoredAuthHeaders = false,
  } = {}
) {
  if (typeof kino.browser?.capture !== "function") return null;
  if (typeof targetUrl !== "string" || !/^https?:\/\//i.test(targetUrl)) return null;
  const headers = {
    Referer: refererUrl || `${BASE_URL}/`,
  };
  if (!omitStoredAuthHeaders) {
    const ua = streamUa || (targetUrl.startsWith(BASE_URL) ? getEffectiveUserAgent() : "");
    if (ua) headers["User-Agent"] = ua;
    if (targetUrl.startsWith(BASE_URL)) {
      const cookie = getStoredSessionCookie();
      if (cookie) headers.Cookie = cookie;
    }
  }
  const captureOpts = {
    headers,
    match: typeof match === "string" && match ? match : STREAM_MATCH_RE,
    timeoutMs,
  };
  if (kino.browser.captureAll === true) {
    captureOpts.captureAll = true;
    const mergedAlso = [];
    for (const p of [...TXT_ALSO_MATCH, ...(Array.isArray(alsoMatch) ? alsoMatch : [])]) {
      if (typeof p === "string" && p && !mergedAlso.includes(p)) {
        mergedAlso.push(p);
      }
    }
    if (mergedAlso.length) {
      captureOpts.alsoMatch = mergedAlso.slice(0, 10);
    }
    if (returnCookiesOnTimeout) {
      captureOpts.returnCookiesOnTimeout = true;
    }
    if (withCookieWait) {
      captureOpts.waitForCookie = "cf_clearance";
    }
  }
  return kino.browser.capture(targetUrl, captureOpts);
}

async function resolveBodyToStream(bodyText, refererUrl, streamUa) {
  const playableUrls = extractAllPlayableUrlsFromText(bodyText);
  const txtUrls = [];
  for (let i = 0; i < playableUrls.length && i < 6; i++) {
    const streamUrl = playableUrls[i];
    const check = await verifyStreamCandidate(
      {
        url: streamUrl,
        mime: inferMime(streamUrl),
        headers: { Origin: BASE_URL, Referer: `${BASE_URL}/`, "User-Agent": streamUa },
      },
      `${BASE_URL}/`,
      streamUa
    );
    if (check.ok) return check.stream;
    if (/\.txt(?:\?|$)/i.test(streamUrl)) {
      txtUrls.push(streamUrl);
    }
  }

  for (let i = 0; i < txtUrls.length && i < 2; i++) {
    try {
      const probeRes = await kino.fetch(txtUrls[i], {
        cookies: false,
        headers: buildHeaders({
          Accept: "*/*",
          Origin: BASE_URL,
          Referer: `${BASE_URL}/`,
        }),
        timeoutMs: 8000,
      });
      if (probeRes?.ok) {
        const innerIframes = extractAllIframeUrlsFromText(probeRes.text());
        for (const innerIframe of innerIframes.slice(0, 2)) {
          if (typeof kino.browser?.capture === "function") {
            logInfo("capture_txt_iframe", { host: innerIframe.split("/")[2] || "" });
            const cap = await captureUrlWithHints(innerIframe, refererUrl, streamUa, { withCookieWait: false });
            const picked = await selectBestCapturedStream(cap, cap?.finalUrl || innerIframe, cap?.userAgent || streamUa);
            if (picked) return picked;
          }
        }
      }
    } catch {
      // continúa al iframe directo si existe
    }
  }

  const iframeUrls = extractAllIframeUrlsFromText(bodyText);
  for (const iframeUrl of iframeUrls.slice(0, 2)) {
    if (typeof kino.browser?.capture === "function") {
      logInfo("capture_iframe", { host: iframeUrl.split("/")[2] || "" });
      const cap = await captureUrlWithHints(iframeUrl, refererUrl, streamUa, { withCookieWait: false });
      const picked = await selectBestCapturedStream(cap, cap?.finalUrl || iframeUrl, cap?.userAgent || streamUa);
      if (picked) return picked;
    }
  }

  return null;
}

function summarizeHtmlMeta(html) {
  if (typeof html !== "string" || !html) return { htmlLen: 0, title: "", metaNames: [] };
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, " ").trim().slice(0, 48) : "";
  const allMetas = [];
  const re = /<meta\b[^>]*\bname=["']([^"']{1,40})["'][^>]*>/gi;
  let m;
  while ((m = re.exec(html)) !== null && allMetas.length < 30) {
    if (!allMetas.includes(m[1])) allMetas.push(m[1]);
  }
  const priorityMetas = allMetas.filter((n) => /^(?:bb|x-bb|csrf|player|ticket)/i.test(n));
  const otherMetas = allMetas.filter((n) => !/^(?:bb|x-bb|csrf|player|ticket)/i.test(n));
  const metaNames = [...priorityMetas, ...otherMetas].slice(0, 12);

  const scriptTags = html.match(/<script\b[^>]*>[\s\S]*?<\/script>/gi) || [];
  let maxScriptLen = 0;
  for (const s of scriptTags) {
    if (s.length > maxScriptLen) maxScriptLen = s.length;
  }
  const iframeCount = (html.match(/<iframe\b/gi) || []).length;
  return {
    htmlLen: html.length,
    title,
    metaNames,
    scripts: scriptTags.length,
    maxScript: maxScriptLen,
    iframes: iframeCount,
    hasSrcUrl: html.includes("/api/player/sources"),
    hasEnvUrl: html.includes("/api/player/env"),
    hasGateUrl: html.includes("/api/player/gate"),
    hasWelcome: /pl-welcome|data-welcome/i.test(html),
    hasTs: /turnstile/i.test(html),
  };
}

function safeResJson(res) {
  try {
    return typeof res?.json === "function" ? res.json() : null;
  } catch {
    return null;
  }
}

function summarizeCapUrls(requests) {
  if (!Array.isArray(requests)) return [];
  const out = [];
  for (const r of requests) {
    if (typeof r?.url !== "string") continue;
    const clean = r.url.split("?")[0].replace(/^https?:\/\//i, "").slice(0, 64);
    if (clean && !out.includes(clean)) out.push(clean);
    if (out.length >= 6) break;
  }
  return out;
}

function findCapturedEmbedUrl(requests) {
  if (!Array.isArray(requests)) return "";
  for (const r of requests) {
    if (typeof r?.url === "string" && r.url.startsWith(`${BINGEAPI_BASE}/embed/`)) {
      return r.url;
    }
  }
  return "";
}

const PLAY_CAPTURE_ALSO_MATCH = [
  "/api/player/sources",
  "/api/player/env",
  "/api/player/resolve",
  "/api/player/gate",
  "cdn-cgi",
  "bingeapi\\.st",
];

function hasPlayableCaptureMedia(cap) {
  return (
    Array.isArray(cap?.media) &&
    cap.media.some((m) => typeof m?.url === "string" && !/\.txt(?:\?|$)/i.test(m.url))
  );
}

function hasCapturedPlayerApiCall(cap) {
  return (
    Array.isArray(cap?.requests) &&
    cap.requests.some(
      (r) => typeof r?.url === "string" && /\/api\/player\/(?:sources|resolve)\b/i.test(r.url)
    )
  );
}

function hasCapturedChallengeTraffic(cap) {
  return (
    Array.isArray(cap?.requests) &&
    cap.requests.some(
      (r) =>
        typeof r?.url === "string" &&
        /cdn-cgi\/challenge|challenges\.cloudflare\.com/i.test(r.url)
    )
  );
}

async function capturePlayPageSession(playUrl, streamUa) {
  const match =
    kino.browser?.captureAll === true
      ? `${STREAM_MATCH_RE}|/api/player/resolve`
      : STREAM_MATCH_RE;
  const storedUa = getStoredSessionUserAgent();
  const startCleanWebView = !storedUa || isWebViewUserAgent(storedUa);

  let cap = await captureUrlWithHints(playUrl, `${BASE_URL}/`, startCleanWebView ? "" : streamUa, {
    match,
    alsoMatch: PLAY_CAPTURE_ALSO_MATCH,
    timeoutMs: startCleanWebView ? 12000 : 9000,
    returnCookiesOnTimeout: true,
    omitStoredAuthHeaders: startCleanWebView,
  });
  mergeCapturedSession(cap);
  let capTicket = extractTicketFromCapturedRequests(cap?.requests);
  let capEmbedUrl = findCapturedEmbedUrl(cap?.requests);
  logInfo("capture_play_done", {
    pass: 1,
    cleanStart: startCleanWebView,
    timedOut: Boolean(cap?.timedOut),
    media: Array.isArray(cap?.media) ? cap.media.length : 0,
    reqs: Array.isArray(cap?.requests) ? cap.requests.length : 0,
    reqPaths: summarizeCapUrls(cap?.requests),
    cookieKeys: cap?.cookies ? Object.keys(cap.cookies).slice(0, 6) : [],
    hasTicket: Boolean(capTicket),
    hasEmbed: Boolean(capEmbedUrl),
  });

  const p1NoResult =
    !capTicket &&
    !capEmbedUrl &&
    !hasPlayableCaptureMedia(cap) &&
    !hasCapturedPlayerApiCall(cap);
  const p1SawChallenge = hasCapturedChallengeTraffic(cap);
  const shouldRetryClean =
    p1NoResult &&
    kino.browser?.captureAll === true &&
    getStoredSessionCookie() &&
    (!startCleanWebView || p1SawChallenge);

  if (shouldRetryClean) {
    const cap2 = await captureUrlWithHints(playUrl, `${BASE_URL}/`, "", {
      match,
      alsoMatch: PLAY_CAPTURE_ALSO_MATCH,
      timeoutMs: 10000,
      returnCookiesOnTimeout: true,
      omitStoredAuthHeaders: true,
      withCookieWait: p1SawChallenge,
    });
    if (cap2) {
      mergeCapturedSession(cap2);
      const t2 = extractTicketFromCapturedRequests(cap2.requests);
      const e2 = findCapturedEmbedUrl(cap2.requests);
      logInfo("capture_play_done", {
        pass: 2,
        timedOut: Boolean(cap2.timedOut),
        media: Array.isArray(cap2.media) ? cap2.media.length : 0,
        reqs: Array.isArray(cap2.requests) ? cap2.requests.length : 0,
        reqPaths: summarizeCapUrls(cap2.requests),
        cookieKeys: cap2.cookies ? Object.keys(cap2.cookies).slice(0, 6) : [],
        hasTicket: Boolean(t2),
        hasEmbed: Boolean(e2),
      });
      if (
        t2 ||
        e2 ||
        hasPlayableCaptureMedia(cap2) ||
        hasCapturedPlayerApiCall(cap2) ||
        (cap2.requests && cap2.requests.length > 0 && (!cap?.requests || cap.requests.length === 0))
      ) {
        cap = cap2;
        capTicket = t2;
        capEmbedUrl = e2;
      }
    }
  }

  if (capTicket) {
    saveVerifiedPlayTicket(playUrl, capTicket);
  }
  const capBlocked =
    !capTicket &&
    !capEmbedUrl &&
    !hasPlayableCaptureMedia(cap) &&
    !hasCapturedPlayerApiCall(cap) &&
    hasCapturedChallengeTraffic(cap);
  return { cap, capTicket, capEmbedUrl, capBlocked };
}

async function resolveLazyServerRef(decoded) {
  const referer =
    decoded.mediaKind === "series"
      ? `${BASE_URL}/tv/play/${decoded.slug}/${decoded.season}/${decoded.episode}`
      : `${BASE_URL}/movie/play/${decoded.slug}`;

  const pageRes = await kino.fetch(referer, {
    cookies: false,
    headers: buildHeaders({ Accept: "text/html,application/xhtml+xml", Referer: `${BASE_URL}/` }),
    timeoutMs: 12000,
  });
  mergeSetCookiesFromResponse(pageRes);
  let html = pageRes.text();
  let usedCachedHtml = false;
  if (isPlayResponseBlocked(pageRes, html)) {
    const cachedHtml = getVerifiedPlayHtml(referer);
    if (!cachedHtml) {
      logInfo("lazy_blocked", { status: pageRes.status, cached: false });
      throw kino.error("auth_required", "turnstile_gate", {
        userMessage: pickText(
          "El servidor pidió verificación de acceso. Ve a Ajustes en BingeBang para verificar y guardar tus cookies.",
          "Access verification requested. Go to BingeBang Settings to verify and save your cookies."
        ),
      });
    }
    html = cachedHtml;
    usedCachedHtml = true;
  }

  let ticket = extractTicketFromHtml(html) || getVerifiedPlayTicket(referer);
  const envOk = await ensurePlayerEnv(referer);
  let streamUa = getEffectiveUserAgent();
  logInfo("lazy_server", { status: pageRes.status, usedCachedHtml, hasTicket: Boolean(ticket), envOk });

  const q = `src=${encodeURIComponent(decoded.src)}${decoded.f ? `&f=${encodeURIComponent(decoded.f)}` : ""}${decoded.fn ? `&fn=${encodeURIComponent(decoded.fn)}` : ""}`;
  let res = await kino.fetch(`${BASE_URL}/api/player/resolve?${q}`, {
    cookies: false,
    headers: buildHeaders({
      Accept: "*/*",
      Referer: referer,
      "X-BB-Player": "1",
      ...(ticket ? { "X-BB-Ticket": ticket } : {}),
    }),
    timeoutMs: 12000,
  });
  mergeSetCookiesFromResponse(res);
  logInfo("lazy_resolve_res", { status: res.status, ok: res.ok });

  if (!res.ok && (res.status === 403 || res.status === 401 || !ticket) && typeof kino.browser?.capture === "function") {
    try {
      const { cap, capTicket } = await capturePlayPageSession(referer, streamUa);
      streamUa = getEffectiveUserAgent();
      if (capTicket) {
        ticket = capTicket;
        res = await kino.fetch(`${BASE_URL}/api/player/resolve?${q}`, {
          cookies: false,
          headers: buildHeaders({
            Accept: "*/*",
            Referer: referer,
            "X-BB-Player": "1",
            "X-BB-Ticket": ticket,
          }),
          timeoutMs: 12000,
        });
        mergeSetCookiesFromResponse(res);
        logInfo("lazy_resolve_retry", { status: res.status, ok: res.ok, hasTicket: true });
      } else if (cap) {
        const directCap = await selectBestCapturedStream(cap, cap?.finalUrl || referer, cap?.userAgent || streamUa);
        if (directCap) {
          return {
            ...directCap,
            label: decoded.label,
            expiresInSeconds: 7200,
          };
        }
      }
    } catch {
      // sigue al error controlado abajo
    }
  }

  if (!res.ok) throw kino.error("unavailable", `server resolve ${res.status}`);

  const picked = await resolveBodyToStream(res.text(), referer, streamUa);
  if (picked) {
    return {
      ...picked,
      label: decoded.label,
      expiresInSeconds: 7200,
    };
  }

  throw kino.error("unavailable", "no playable url on server");
}

async function resolveBingeApiRef(decoded) {
  if (!decoded.tmdbId) {
    throw kino.error("not_found", "missing tmdb id for bingeapi");
  }
  const embedUrl =
    decoded.mediaKind === "series"
      ? `${BINGEAPI_BASE}/embed/tv/${decoded.tmdbId}/${decoded.season}/${decoded.episode}?sub_lang=es`
      : `${BINGEAPI_BASE}/embed/movie/${decoded.tmdbId}?sub_lang=es`;

  if (typeof kino.browser?.capture !== "function") {
    throw kino.error("unavailable", "browser capture unavailable", {
      userMessage: pickText(
        "El respaldo externo necesita navegador integrado en este dispositivo.",
        "The backup source requires the built-in browser on this device."
      ),
    });
  }

  logInfo("bingeapi_capture", { kind: decoded.mediaKind, tmdbId: decoded.tmdbId });
  const fallbackUa = getEffectiveUserAgent();
  let cap = null;
  try {
    cap = await captureUrlWithHints(embedUrl, `${BASE_URL}/`, "", {
      withCookieWait: false,
      timeoutMs: 12000,
      returnCookiesOnTimeout: true,
    });
  } catch (err) {
    if (err?.code === "blocked" && kino.browser.captureAll === true) {
      cap = await captureUrlWithHints(embedUrl, `${BASE_URL}/`, "", {
        withCookieWait: true,
        timeoutMs: 12000,
        returnCookiesOnTimeout: true,
      });
    } else {
      throw err;
    }
  }
  const picked = await selectBestCapturedStream(cap, cap?.finalUrl || `${BINGEAPI_BASE}/`, cap?.userAgent || fallbackUa);
  if (!picked) {
    logInfo("bingeapi_empty", {
      tmdbId: decoded.tmdbId,
      timedOut: Boolean(cap?.timedOut),
      mediaCount: Array.isArray(cap?.media) ? cap.media.length : 0,
      reqCount: Array.isArray(cap?.requests) ? cap.requests.length : 0,
      reqPaths: summarizeCapUrls(cap?.requests),
    });
    throw kino.error("unavailable", "bingeapi capture returned no valid stream", {
      userMessage: pickText(
        "Este título aún no tiene una fuente de video válida disponible.",
        "No valid playable video stream is available for this title yet."
      ),
    });
  }

  const subs = Array.isArray(cap?.subtitles)
    ? cap.subtitles.map((s) => ({
        lang: s.lang || "es",
        label: s.label || "Español",
        url: s.url,
      }))
    : [];

  return {
    ...picked,
    label: `BingeAPI (${BINGEAPI_SERVERS[0].name})`,
    ...(subs.length ? { subtitles: subs } : {}),
    expiresInSeconds: 3600,
  };
}

export async function resolve(ref) {
  await Promise.resolve();
  const decoded = decodeRef(ref);
  if (!decoded) {
    throw kino.error("not_found", "invalid resolve ref", {
      userMessage: pickText("No se encontró la referencia de reproducción.", "Playback reference not found."),
    });
  }

  if (decoded.kind === "server") return resolveLazyServerRef(decoded);
  if (decoded.kind === "bingeapi") return resolveBingeApiRef(decoded);

  const isSeries = decoded.kind === "episode" || decoded.kind === "series";
  const mediaKind = isSeries ? "series" : "movie";
  const season = decoded.season || 1;
  const episode = decoded.episode || 1;

  let slug = decoded.slug || "";
  let tmdbId = decoded.tmdbId;
  let imdbId = "";
  let title = decoded.title || "";
  let year = decoded.year;

  if ((!slug || !imdbId) && decoded.bbId) {
    try {
      const detail = await apiGetJson(
        isSeries ? `/api/tv/${encodeURIComponent(decoded.bbId)}` : `/api/movie/${encodeURIComponent(decoded.bbId)}`,
        { referer: `${BASE_URL}/` }
      );
      if (!slug) slug = sanitizeSlug(detail?.play_url || detail?.url || "");
      if (!tmdbId && detail?.tmdb_id) tmdbId = Number(detail.tmdb_id);
      if (detail?.imdb_id) imdbId = String(detail.imdb_id);
      if (!title) title = String(detail?.title || detail?.name || "");
      if (!year) {
        const y = Number(String(detail?.release_date || detail?.first_air_date || "").slice(0, 4));
        if (Number.isFinite(y) && y > 1900) year = y;
      }
    } catch {
      // sigue si al menos ya tenemos el slug o tmdbId
    }
  }

  if (!tmdbId && title) {
    tmdbId = await lookupTmdbId({ title, year, kind: mediaKind });
  }

  const preferredServer = getConfigStr("preferredServer", "auto");
  const wantSubs = getConfigBool("includeSubtitles", true);

  if (preferredServer === "bingeapi" && tmdbId) {
    return resolveBingeApiRef({ mediaKind, tmdbId, season, episode });
  }

  if (!slug) {
    if (tmdbId) {
      return resolveBingeApiRef({ mediaKind, tmdbId, season, episode });
    }
    throw kino.error("not_found", "missing play slug", {
      userMessage: pickText(
        "Este título no tiene enlace de reproducción disponible.",
        "This title has no playback link available."
      ),
    });
  }

  const playUrl = isSeries
    ? `${BASE_URL}/tv/play/${encodeURIComponent(slug)}/${season}/${episode}`
    : `${BASE_URL}/movie/play/${encodeURIComponent(slug)}`;

  logInfo("resolve_start", {
    kind: mediaKind,
    slug,
    tmdbId: tmdbId || 0,
    hasCookie: Boolean(getStoredSessionCookie()),
  });

  const playRes = await kino.fetch(playUrl, {
    cookies: false,
    headers: buildHeaders({
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      Referer: `${BASE_URL}/`,
    }),
    timeoutMs: 14000,
  });
  mergeSetCookiesFromResponse(playRes);

  if (playRes.status === 404) {
    logInfo("resolve_404", { playUrl, tmdbId: tmdbId || 0 });
    if (tmdbId) return resolveBingeApiRef({ mediaKind, tmdbId, season, episode });
    throw kino.error("not_found", "play page 404");
  }

  const rawPlayHtml = playRes.text();
  const playBlocked = isPlayResponseBlocked(playRes, rawPlayHtml);
  let html = rawPlayHtml;
  let usedCachedHtml = false;
  if (playBlocked) {
    const cachedHtml = getVerifiedPlayHtml(playUrl);
    if (!cachedHtml) {
      const storedUa = getStoredSessionUserAgent();
      const canRecoverViaWebView =
        Boolean(getStoredSessionCookie()) &&
        typeof kino.browser?.capture === "function" &&
        (!storedUa || isWebViewUserAgent(storedUa));
      if (!canRecoverViaWebView) {
        logInfo("resolve_blocked", { status: playRes.status, cached: false });
        // Nunca usar el navegador oculto sin verificación previa para saltar Turnstile
        throw kino.error("auth_required", "turnstile_gate", {
          userMessage: pickText(
            "Se requiere verificación de acceso. Ve a Ajustes en BingeBang para verificar y guardar tus cookies.",
            "Access verification required. Go to BingeBang Settings to verify and save your cookies."
          ),
        });
      }
      logInfo("resolve_blocked_webview_try", { status: playRes.status });
    } else {
      html = cachedHtml;
      usedCachedHtml = true;
    }
  }

  let ticket = extractTicketFromHtml(html) || getVerifiedPlayTicket(playUrl);
  if (!ticket && !playBlocked) {
    const cachedHtml = getVerifiedPlayHtml(playUrl);
    if (cachedHtml) {
      const cachedTicket = extractTicketFromHtml(cachedHtml);
      if (cachedTicket) {
        ticket = cachedTicket;
        html = cachedHtml;
        usedCachedHtml = true;
      }
    }
  }
  const { f, fn, subId } = pickSourceQueryParams(html);
  const envOk = await ensurePlayerEnv(playUrl);
  let streamUa = getEffectiveUserAgent();
  logInfo("resolve_page", {
    status: playRes.status,
    playBlocked,
    usedCachedHtml,
    hasTicket: Boolean(ticket),
    envOk,
    ...(ticket ? {} : summarizeHtmlMeta(html)),
  });

  const directHtmlUrls = extractAllPlayableUrlsFromText(html);
  const directHtmlIframes = extractAllIframeUrlsFromText(html);
  const alternatives = [];
  const seenAltRefs = new Set();
  let primaryStream = null;
  let sourcesOk = false;
  let sourcesStatus = 0;

  async function runSourcesPipeline(currentTicket, logTag = "resolve") {
    const playerHeaders = buildHeaders({
      Accept: "*/*",
      Referer: playUrl,
      "X-BB-Player": "1",
      ...(currentTicket ? { "X-BB-Ticket": currentTicket } : {}),
    });
    const qsParts = [
      `slug=${encodeURIComponent(slug)}`,
      `type=${isSeries ? "tv" : "movie"}`,
      isSeries ? `season=${season}&episode=${episode}` : "",
      f ? `f=${encodeURIComponent(f)}` : "",
      fn ? `fn=${encodeURIComponent(fn)}` : "",
    ]
      .filter(Boolean)
      .join("&");

    let srcRes = await kino.fetch(`${BASE_URL}/api/player/sources`, {
      cookies: false,
      headers: playerHeaders,
      timeoutMs: 12000,
    });
    mergeSetCookiesFromResponse(srcRes);
    let parsed = srcRes.ok ? sortServerSources(parseSourcesPayload(safeResJson(srcRes)), preferredServer) : [];
    logInfo(`${logTag}_sources_bare`, { status: srcRes.status, count: parsed.length, withTicket: Boolean(currentTicket) });

    if ((!srcRes.ok || parsed.length === 0) && qsParts) {
      srcRes = await kino.fetch(`${BASE_URL}/api/player/sources?${qsParts}`, {
        cookies: false,
        headers: playerHeaders,
        timeoutMs: 12000,
      });
      mergeSetCookiesFromResponse(srcRes);
      parsed = srcRes.ok ? sortServerSources(parseSourcesPayload(safeResJson(srcRes)), preferredServer) : [];
      logInfo(`${logTag}_sources_qs`, { status: srcRes.status, count: parsed.length, withTicket: Boolean(currentTicket) });
    }

    sourcesOk = Boolean(srcRes?.ok);
    sourcesStatus = Number(srcRes?.status) || 0;

    for (let i = 0; i < parsed.length && i < 8; i++) {
      const srv = parsed[i];
      if (!primaryStream) {
        if (srv.direct) {
          const directCheck = await verifyStreamCandidate(
            {
              url: srv.direct,
              mime: inferMime(srv.direct),
              headers: { Referer: `${BASE_URL}/`, "User-Agent": streamUa },
            },
            `${BASE_URL}/`,
            streamUa
          );
          if (directCheck.ok || !directCheck.explicitReject) {
            primaryStream = {
              ...(directCheck.stream || {
                url: srv.direct,
                mime: inferMime(srv.direct),
                headers: { Referer: `${BASE_URL}/`, "User-Agent": streamUa },
              }),
              label: srv.label,
            };
            continue;
          }
        }
        if (srv.src) {
          const rQs = `src=${encodeURIComponent(srv.src)}${srv.f ? `&f=${encodeURIComponent(srv.f)}` : ""}${srv.fn ? `&fn=${encodeURIComponent(srv.fn)}` : ""}`;
          const rRes = await kino.fetch(`${BASE_URL}/api/player/resolve?${rQs}`, {
            cookies: false,
            headers: buildHeaders({
              Accept: "*/*",
              Referer: playUrl,
              "X-BB-Player": "1",
              ...(currentTicket ? { "X-BB-Ticket": currentTicket } : {}),
            }),
            timeoutMs: 10000,
          });
          mergeSetCookiesFromResponse(rRes);
          logInfo(`${logTag}_srv`, { idx: i, status: rRes.status, ok: rRes.ok, label: srv.label });
          if (rRes.ok) {
            try {
              const picked = await resolveBodyToStream(rRes.text(), playUrl, streamUa);
              if (picked) {
                primaryStream = {
                  ...picked,
                  label: srv.label,
                };
                continue;
              }
            } catch {
              // continúa con el siguiente servidor o alternativa
            }
          }
        }
      }
      if (srv.src) {
        const altRef = encodeRef([
          "srv",
          mediaKind,
          slug,
          season,
          episode,
          srv.src,
          srv.f,
          srv.fn,
          srv.label.slice(0, 40),
        ]).slice(0, 500);
        if (!seenAltRefs.has(altRef)) {
          seenAltRefs.add(altRef);
          alternatives.push({
            label: srv.label,
            ref: altRef,
          });
        }
      }
    }
  }

  if (!playBlocked || ticket) {
    try {
      await runSourcesPipeline(ticket, "resolve");
    } catch {
      // intenta extracción directa o captura autenticada abajo
    }
  }

  if (!primaryStream && directHtmlUrls.length) {
    for (const directUrl of directHtmlUrls.slice(0, 4)) {
      const htmlCheck = await verifyStreamCandidate(
        {
          url: directUrl,
          mime: inferMime(directUrl),
          headers: { Referer: playUrl, "User-Agent": streamUa },
        },
        playUrl,
        streamUa
      );
      if (htmlCheck.ok) {
        primaryStream = {
          ...htmlCheck.stream,
          label: `${PLUGIN_NAME} Directo`,
        };
        break;
      }
    }
  }

  if (!primaryStream && directHtmlIframes.length && typeof kino.browser?.capture === "function") {
    for (const iframeUrl of directHtmlIframes.slice(0, 2)) {
      try {
        logInfo("resolve_html_iframe", { host: iframeUrl.split("/")[2] || "" });
        const cap = await captureUrlWithHints(iframeUrl, playUrl, "", { withCookieWait: false });
        const picked = await selectBestCapturedStream(cap, cap?.finalUrl || iframeUrl, cap?.userAgent || streamUa);
        if (picked) {
          primaryStream = {
            ...picked,
            label: `${PLUGIN_NAME} Directo`,
          };
          break;
        }
      } catch {
        // fallback abajo
      }
    }
  }

  let captureSawBlock = false;
  if (
    !primaryStream &&
    typeof kino.browser?.capture === "function" &&
    (!sourcesOk || (usedCachedHtml && !ticket) || (playBlocked && !usedCachedHtml))
  ) {
    try {
      logInfo("resolve_play_capture", { kind: mediaKind, playBlocked, sourcesStatus, hasTicket: Boolean(ticket) });
      const { cap, capTicket, capEmbedUrl, capBlocked } = await capturePlayPageSession(playUrl, streamUa);
      captureSawBlock = Boolean(capBlocked);
      streamUa = getEffectiveUserAgent();
      const capStream = await selectBestCapturedStream(cap, cap?.finalUrl || playUrl, cap?.userAgent || streamUa);
      if (capStream) {
        primaryStream = {
          ...capStream,
          label: PLUGIN_NAME,
        };
      }
      if (!primaryStream && capTicket) {
        ticket = capTicket;
        await runSourcesPipeline(ticket, "resolve_cap");
      }
      if (!primaryStream && capEmbedUrl) {
        try {
          logInfo("capture_play_embed", { host: capEmbedUrl.split("/")[2] || "" });
          const embCap = await captureUrlWithHints(capEmbedUrl, playUrl, "", {
            timeoutMs: 12000,
            returnCookiesOnTimeout: true,
          });
          const embPicked = await selectBestCapturedStream(
            embCap,
            embCap?.finalUrl || capEmbedUrl,
            embCap?.userAgent || streamUa
          );
          if (embPicked) {
            primaryStream = {
              ...embPicked,
              label: PLUGIN_NAME,
            };
          }
        } catch {
          // sigue a BingeAPI o error
        }
      }
    } catch (err) {
      logInfo("resolve_play_capture_err", { code: err?.code || "unknown" });
      if (err?.code === "blocked") {
        captureSawBlock = true;
        if (!tmdbId) {
          throw kino.error("auth_required", "turnstile_gate", {
            userMessage: pickText(
              "Se requiere verificación de acceso. Ve a Ajustes en BingeBang para verificar y guardar tus cookies.",
              "Access verification required. Go to BingeBang Settings to verify and save your cookies."
            ),
          });
        }
      }
    }
  }

  if (!primaryStream) {
    if (playBlocked && !ticket) {
      throw kino.error("auth_required", "turnstile_gate", {
        userMessage: pickText(
          "Se requiere verificación de acceso. Ve a Ajustes en BingeBang para verificar y guardar tus cookies.",
          "Access verification required. Go to BingeBang Settings to verify and save your cookies."
        ),
      });
    }
    if (tmdbId) {
      try {
        return await resolveBingeApiRef({ mediaKind, tmdbId, season, episode });
      } catch (err) {
        if (err?.code === "auth_required") throw err;
        // continúa al error informativo
      }
    }
    if (captureSawBlock) {
      throw kino.error("auth_required", "turnstile_gate", {
        userMessage: pickText(
          "El sitio pidió verificación de acceso nuevamente. Ve a Ajustes en BingeBang, reproduce un título en la ventana visual, toca «Listo» y «Guardar».",
          "The site asked for access verification again. Go to BingeBang Settings, play a title in the visual window, tap Done and Save."
        ),
      });
    }
    throw kino.error("unavailable", "no playable stream extracted", {
      userMessage: pickText(
        "No se pudo obtener un enlace de video reproducible desde los servidores activos.",
        "Could not extract a valid playable stream from active servers."
      ),
    });
  }

  if (tmdbId && alternatives.length < 8) {
    alternatives.push({
      label: "BingeAPI (4K/HD Respaldo)",
      ref: encodeRef(["bingeapi", mediaKind, tmdbId, season, episode, "87"]).slice(0, 500),
    });
  }

  let subtitles = [];
  if (wantSubs) {
    subtitles = await fetchSpanishSubtitles({
      imdbId,
      bingeSubtitleId: subId,
      ticket,
      referer: playUrl,
    });
  }

  return {
    ...primaryStream,
    ...(alternatives.length ? { alternatives: alternatives.slice(0, 8) } : {}),
    ...(subtitles.length ? { subtitles } : {}),
    expiresInSeconds: 7200,
  };
}

export async function categories() {
  await Promise.resolve();
  return [
    { id: "cat_4k", title: pickText("Estrenos en 4K", "4K Releases"), ref: "list:movie_4k", genre: "peliculas" },
    { id: "cat_trending_movies", title: pickText("Películas en tendencia", "Trending Movies"), ref: "list:trending_movie_week", genre: "peliculas" },
    { id: "cat_trending_tv", title: pickText("Series en tendencia", "Trending Series"), ref: "list:trending_tv_week", genre: "series" },
    { id: "cat_netflix", title: "Netflix", ref: "discover:movie:popularity.desc::netflix", genre: "peliculas" },
    { id: "cat_max", title: "Max / HBO", ref: "discover:series:popularity.desc::hbo-max", genre: "series" },
    { id: "cat_disney", title: "Disney+", ref: "discover:movie:popularity.desc::disney-plus", genre: "peliculas" },
    { id: "cat_prime", title: "Prime Video", ref: "discover:movie:popularity.desc::prime-video", genre: "peliculas" },
    { id: "cat_anime", title: "Anime", ref: "list:anime", genre: "anime" },
    { id: "cat_calendar", title: pickText("Calendario de estrenos", "Episode Calendar"), ref: "calendar", genre: "series" },
  ];
}

export async function section() {
  await Promise.resolve();
  const [movRes, tvRes] = await Promise.allSettled([
    apiGetJson("/api/list/trending_movie_week?page=1", { referer: `${BASE_URL}/` }),
    apiGetJson("/api/list/trending_tv_week?page=1", { referer: `${BASE_URL}/` }),
  ]);

  const rows = [];
  if (movRes.status === "fulfilled") {
    const items = mapListResults(movRes.value, "movie").slice(0, 15);
    if (items.length) {
      rows.push({
        id: "sec_movies",
        title: pickText("Películas destacadas", "Featured Movies"),
        ref: "list:trending_movie_week",
        genre: "peliculas",
        items,
      });
    }
  }
  if (tvRes.status === "fulfilled") {
    const items = mapListResults(tvRes.value, "series").slice(0, 15);
    if (items.length) {
      rows.push({
        id: "sec_tv",
        title: pickText("Series destacadas", "Featured Series"),
        ref: "list:trending_tv_week",
        genre: "series",
        items,
      });
    }
  }

  return {
    rows,
    chips: PROVIDERS.filter((p) => p.slug).slice(0, 6).map((p) => ({
      label: pickText(p.labelEs, p.labelEn),
      ref: `discover:movie:popularity.desc::${p.slug}`,
    })),
  };
}
