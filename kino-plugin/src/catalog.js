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
  getVerifiedPlayHtml,
  logInfo,
  lookupTmdbId,
  mergeSetCookiesFromResponse,
} from "./client.js";
import {
  decodeRef,
  encodeRef,
  extractIframeUrlFromText,
  extractPlayableUrlFromText,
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
    const genre = parts[3] || "";
    const provider = parts[4] || "";
    const qs = [
      `page=${page}`,
      `sort=${encodeURIComponent(sort)}`,
      genre ? `genre=${encodeURIComponent(genre)}` : "",
      provider ? `provider=${encodeURIComponent(provider)}` : "",
    ]
      .filter(Boolean)
      .join("&");

    const data = await apiGetJson(`/api/discover/${kind}?${qs}`, {
      referer: `${BASE_URL}/explore`,
    });
    const items = mapListResults(data, kind);
    const totalPages = Number(data?.total_pages || data?.totalPages || 0);
    const hasMore = totalPages ? page < totalPages : items.length >= 18;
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

function pickCapturedMedia(cap, fallbackReferer, fallbackUa) {
  if (!cap || typeof cap !== "object") return null;
  const mediaList = Array.isArray(cap.media) ? cap.media : [];
  const firstMedia = mediaList.find((m) => m && typeof m.url === "string" && /^https?:\/\//i.test(m.url));
  if (firstMedia) {
    return {
      url: firstMedia.url,
      mime: firstMedia.mime || inferMime(firstMedia.url),
      headers:
        firstMedia.headers && Object.keys(firstMedia.headers).length
          ? firstMedia.headers
          : { Referer: fallbackReferer, "User-Agent": fallbackUa },
    };
  }
  const reqList = Array.isArray(cap.requests) ? cap.requests : [];
  const reqHit = reqList.find(
    (r) =>
      r &&
      typeof r.url === "string" &&
      /^https?:\/\//i.test(r.url) &&
      (/\.(m3u8|mpd|mp4)(\?|$)/i.test(r.url) || /master\.txt|workers\.dev\/[^\s]+\.txt/i.test(r.url))
  );
  if (reqHit) {
    return {
      url: reqHit.url,
      mime: inferMime(reqHit.url),
      headers:
        reqHit.headers && Object.keys(reqHit.headers).length
          ? reqHit.headers
          : { Referer: fallbackReferer, "User-Agent": fallbackUa },
    };
  }
  if (typeof cap.url === "string" && /^https?:\/\//i.test(cap.url)) {
    return {
      url: cap.url,
      mime: inferMime(cap.url),
      headers: cap.headers || { Referer: fallbackReferer, "User-Agent": fallbackUa },
    };
  }
  return null;
}

async function captureUrlWithHints(targetUrl, refererUrl, streamUa, { withCookieWait = false, alsoMatch = null } = {}) {
  if (typeof kino.browser?.capture !== "function") return null;
  if (typeof targetUrl !== "string" || !/^https?:\/\//i.test(targetUrl)) return null;
  const headers = {
    Referer: refererUrl || `${BASE_URL}/`,
    "User-Agent": streamUa || getEffectiveUserAgent(),
  };
  if (targetUrl.startsWith(BASE_URL)) {
    const cookie = getStoredSessionCookie();
    if (cookie) headers.Cookie = cookie;
  }
  const captureOpts = {
    headers,
    match: "\\.(m3u8|mpd|mp4)(\\?|$)|master\\.txt|/hls/|workers\\.dev/.*\\.txt",
    timeoutMs: 14000,
  };
  if (kino.browser.captureAll === true) {
    if (Array.isArray(alsoMatch) && alsoMatch.length) {
      captureOpts.captureAll = true;
      captureOpts.alsoMatch = alsoMatch;
    }
    if (withCookieWait) {
      captureOpts.captureAll = true;
      captureOpts.waitForCookie = "cf_clearance";
    }
  }
  return kino.browser.capture(targetUrl, captureOpts);
}

async function resolveBodyToStream(bodyText, refererUrl, streamUa) {
  const streamUrl = extractPlayableUrlFromText(bodyText);
  if (streamUrl) {
    const isTxtManifest = /\.txt(?:\?|$)/i.test(streamUrl);
    if (isTxtManifest) {
      try {
        const probeRes = await kino.fetch(streamUrl, {
          cookies: false,
          headers: buildHeaders({
            Accept: "*/*",
            Origin: BASE_URL,
            Referer: `${BASE_URL}/`,
          }),
          timeoutMs: 10000,
        });
        logInfo("resolve_txt_probe", { status: probeRes?.status, ok: Boolean(probeRes?.ok) });
        if (probeRes?.ok) {
          const probeText = probeRes.text();
          if (/#EXTM3U|#EXT-X-/i.test(probeText)) {
            return {
              url: streamUrl,
              mime: "application/x-mpegURL",
              headers: { Referer: `${BASE_URL}/`, "User-Agent": streamUa },
            };
          }
          const innerStream = extractPlayableUrlFromText(probeText);
          if (innerStream && !/\.txt(?:\?|$)/i.test(innerStream)) {
            return {
              url: innerStream,
              mime: inferMime(innerStream),
              headers: { Referer: streamUrl, "User-Agent": streamUa },
            };
          }
          const innerIframe = extractIframeUrlFromText(probeText);
          if (innerIframe && typeof kino.browser?.capture === "function") {
            logInfo("capture_txt_iframe", { host: innerIframe.split("/")[2] || "" });
            const cap = await captureUrlWithHints(innerIframe, refererUrl, streamUa, { withCookieWait: false });
            const picked = pickCapturedMedia(cap, innerIframe, streamUa);
            if (picked) return picked;
          }
        }
      } catch {
        // continúa con el enlace .txt como manifiesto HLS directo si aplica
      }
      if (/workers\.dev|master\.txt/i.test(streamUrl)) {
        return {
          url: streamUrl,
          mime: "application/x-mpegURL",
          headers: { Referer: `${BASE_URL}/`, "User-Agent": streamUa },
        };
      }
    } else {
      return {
        url: streamUrl,
        mime: inferMime(streamUrl),
        headers: { Referer: `${BASE_URL}/`, "User-Agent": streamUa },
      };
    }
  }

  const iframeUrl = extractIframeUrlFromText(bodyText);
  if (iframeUrl && typeof kino.browser?.capture === "function") {
    logInfo("capture_iframe", { host: iframeUrl.split("/")[2] || "" });
    const cap = await captureUrlWithHints(iframeUrl, refererUrl, streamUa, { withCookieWait: false });
    const picked = pickCapturedMedia(cap, iframeUrl, streamUa);
    if (picked) return picked;
  }

  return null;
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
          "El servidor pidió verificación de acceso. Reproduce desde BingeBang para verificar el video.",
          "Access verification requested. Start playback from BingeBang to verify this video."
        ),
      });
    }
    html = cachedHtml;
    usedCachedHtml = true;
  }

  const ticket = extractTicketFromHtml(html);
  const envOk = await ensurePlayerEnv(referer);
  const streamUa = getEffectiveUserAgent();
  logInfo("lazy_server", { status: pageRes.status, usedCachedHtml, hasTicket: Boolean(ticket), envOk });

  const q = `src=${encodeURIComponent(decoded.src)}${decoded.f ? `&f=${encodeURIComponent(decoded.f)}` : ""}${decoded.fn ? `&fn=${encodeURIComponent(decoded.fn)}` : ""}`;
  const res = await kino.fetch(`${BASE_URL}/api/player/resolve?${q}`, {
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
  const streamUa = getEffectiveUserAgent();
  let cap = null;
  try {
    cap = await captureUrlWithHints(embedUrl, `${BINGEAPI_BASE}/`, streamUa, { withCookieWait: false });
  } catch (err) {
    if (err?.code === "blocked" && kino.browser.captureAll === true) {
      cap = await captureUrlWithHints(embedUrl, `${BINGEAPI_BASE}/`, streamUa, { withCookieWait: true });
    } else {
      throw err;
    }
  }
  const picked = pickCapturedMedia(cap, `${BINGEAPI_BASE}/`, streamUa);
  if (!picked) {
    logInfo("bingeapi_empty", { tmdbId: decoded.tmdbId });
    throw kino.error("unavailable", "bingeapi capture returned no url");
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
      logInfo("resolve_blocked", { status: playRes.status, cached: false });
      // Nunca usar el navegador oculto para saltar Turnstile
      throw kino.error("auth_required", "turnstile_gate", {
        userMessage: pickText(
          "Se requiere verificación de acceso. Abre el título desde BingeBang para verificar este video.",
          "Access verification required. Open this title inside BingeBang to verify this video."
        ),
      });
    }
    html = cachedHtml;
    usedCachedHtml = true;
  }

  const ticket = extractTicketFromHtml(html);
  const { f, fn, subId } = pickSourceQueryParams(html);
  const envOk = await ensurePlayerEnv(playUrl);
  const streamUa = getEffectiveUserAgent();
  logInfo("resolve_page", {
    status: playRes.status,
    playBlocked,
    usedCachedHtml,
    hasTicket: Boolean(ticket),
    envOk,
  });

  const directHtmlUrl = extractPlayableUrlFromText(html);
  const directHtmlIframe = extractIframeUrlFromText(html);
  const alternatives = [];
  let primaryStream = null;

  if (ticket) {
    try {
      const playerHeaders = buildHeaders({
        Accept: "application/json, text/plain, */*",
        Referer: playUrl,
        "X-BB-Player": "1",
        "X-BB-Ticket": ticket,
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
      let parsed = srcRes.ok ? sortServerSources(parseSourcesPayload(srcRes.json()), preferredServer) : [];
      logInfo("resolve_sources_bare", { status: srcRes.status, count: parsed.length });

      if ((!srcRes.ok || parsed.length === 0) && qsParts) {
        srcRes = await kino.fetch(`${BASE_URL}/api/player/sources?${qsParts}`, {
          cookies: false,
          headers: playerHeaders,
          timeoutMs: 12000,
        });
        mergeSetCookiesFromResponse(srcRes);
        parsed = srcRes.ok ? sortServerSources(parseSourcesPayload(srcRes.json()), preferredServer) : [];
        logInfo("resolve_sources_qs", { status: srcRes.status, count: parsed.length });
      }

      for (let i = 0; i < parsed.length && i < 8; i++) {
        const srv = parsed[i];
        if (!primaryStream) {
          if (srv.direct) {
            primaryStream = {
              url: srv.direct,
              mime: inferMime(srv.direct),
              headers: { Referer: `${BASE_URL}/`, "User-Agent": streamUa },
              label: srv.label,
            };
            continue;
          }
          if (srv.src) {
            const rQs = `src=${encodeURIComponent(srv.src)}${srv.f ? `&f=${encodeURIComponent(srv.f)}` : ""}${srv.fn ? `&fn=${encodeURIComponent(srv.fn)}` : ""}`;
            const rRes = await kino.fetch(`${BASE_URL}/api/player/resolve?${rQs}`, {
              cookies: false,
              headers: buildHeaders({
                Accept: "*/*",
                Referer: playUrl,
                "X-BB-Player": "1",
                "X-BB-Ticket": ticket,
              }),
              timeoutMs: 10000,
            });
            mergeSetCookiesFromResponse(rRes);
            logInfo("resolve_srv", { idx: i, status: rRes.status, ok: rRes.ok, label: srv.label });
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
            alternatives.push({
              label: srv.label,
              ref: encodeRef([
                "srv",
                mediaKind,
                slug,
                season,
                episode,
                srv.src,
                srv.f,
                srv.fn,
                srv.label.slice(0, 40),
              ]).slice(0, 500),
            });
          }
        } else {
          alternatives.push({
            label: srv.label,
            ref: encodeRef([
              "srv",
              mediaKind,
              slug,
              season,
              episode,
              srv.src,
              srv.f,
              srv.fn,
              srv.label.slice(0, 40),
            ]).slice(0, 500),
          });
        }
      }
    } catch {
      // intenta extracción directa desde página o respaldo
    }
  }

  if (!primaryStream && directHtmlUrl) {
    primaryStream = {
      url: directHtmlUrl,
      mime: inferMime(directHtmlUrl),
      headers: { Referer: playUrl, "User-Agent": streamUa },
      label: `${PLUGIN_NAME} Directo`,
    };
  }

  if (!primaryStream && directHtmlIframe && typeof kino.browser?.capture === "function") {
    try {
      logInfo("resolve_html_iframe", { host: directHtmlIframe.split("/")[2] || "" });
      const cap = await captureUrlWithHints(directHtmlIframe, playUrl, streamUa, { withCookieWait: false });
      const picked = pickCapturedMedia(cap, directHtmlIframe, streamUa);
      if (picked) {
        primaryStream = {
          ...picked,
          label: `${PLUGIN_NAME} Directo`,
        };
      }
    } catch {
      // fallback abajo
    }
  }

  if (!primaryStream) {
    if (playBlocked && !ticket) {
      throw kino.error("auth_required", "turnstile_gate", {
        userMessage: pickText(
          "Se requiere verificación de acceso. Abre el título desde BingeBang para verificar este video.",
          "Access verification required. Open this title inside BingeBang to verify this video."
        ),
      });
    }
    if (tmdbId) {
      try {
        return await resolveBingeApiRef({ mediaKind, tmdbId, season, episode });
      } catch {
        // continúa al error informativo
      }
    }
    throw kino.error("unavailable", "no playable stream extracted", {
      userMessage: pickText(
        "No se pudo obtener el enlace de video desde los servidores activos.",
        "Could not extract a playable stream from active servers."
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
