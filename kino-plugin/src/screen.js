import {
  BASE_URL,
  GENRES,
  PLUGIN_NAME,
  PROVIDERS,
  SOCIAL_REPO,
  SORTS,
  STORAGE_CALENDAR_CACHE_KEY,
  STORAGE_CATALOG_CACHE_KEY,
  STORAGE_DETAIL_CACHE_KEY,
  STORAGE_HOME_CACHE_KEY,
  STORAGE_SEARCH_CACHE_KEY,
  pickText,
} from "./constants.js";
import {
  apiGetJson,
  buildHeaders,
  ensurePlayerEnv,
  getStoredSessionCookie,
  logInfo,
  mergeSetCookiesFromResponse,
  storageGetJson,
  storageRemove,
  storageSetJson,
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
} from "./mappers.js";
import { openVisualVerificationWindow } from "./settings.js";
import {
  SHARE_SHEET_KEY,
  buildDefaultShareText,
  buildShareSheet,
  handleSendShare,
} from "./share.js";

const GENRE_SHEET_KEY = "genre_sheet";
const SCREEN_CACHE_TTL_MS = 5 * 60 * 1000;
const SCREEN_DATA_TTL_MS = 30 * 60 * 1000;
const CATALOG_PAGE_LIMIT = 48;
const CATALOG_MAX_ITEMS = 96;
const GRID_CHUNK_SIZE = 48;
const MAX_CALENDAR_WEEK = 4;
const MAX_CALENDAR_DAYS = 24;
const MAX_CALENDAR_ITEMS_PER_DAY = 8;

const HEAVY_STATE_KEYS = [
  "trendingMovies",
  "trendingTv",
  "movies4k",
  "movies4kRef",
  "searchResults",
  "catalogItems",
  "calendarDays",
  "detail",
  "homeData",
];

function trimItemForState(item, { keepBackdrop = true } = {}) {
  if (!item || typeof item !== "object") return null;
  const out = {
    id: item.id,
    ref: item.ref,
    title: item.title,
    kind: item.kind,
  };
  if (item.year) out.year = item.year;
  if (item.poster) out.poster = item.poster;
  if (item.backdrop && (keepBackdrop || !item.poster)) out.backdrop = item.backdrop;
  if (item.rating) out.rating = item.rating;
  if (item.ids) out.ids = item.ids;
  if (Array.isArray(item.genres) && item.genres.length) out.genres = item.genres.slice(0, 2);
  if (Array.isArray(item.badges) && item.badges.length) out.badges = item.badges.slice(0, 2);
  if (item.calSeason) out.calSeason = item.calSeason;
  if (item.calEpisode) out.calEpisode = item.calEpisode;
  return out;
}

function compactScreenState(state, patch = {}) {
  const merged = {
    ...(state && typeof state === "object" ? state : {}),
    ...patch,
  };
  for (const k of HEAVY_STATE_KEYS) {
    delete merged[k];
  }
  merged.rev = (Number(state?.rev) || 0) + 1;
  return merged;
}

function readHomeCache(state) {
  if (Array.isArray(state?.trendingMovies) || Array.isArray(state?.trendingTv) || Array.isArray(state?.movies4k)) {
    return {
      trendingMovies: Array.isArray(state.trendingMovies) ? state.trendingMovies : [],
      trendingTv: Array.isArray(state.trendingTv) ? state.trendingTv : [],
      movies4k: Array.isArray(state.movies4k) ? state.movies4k : [],
      movies4kRef: state.movies4kRef || "list:movie_4k",
    };
  }
  const cached = storageGetJson(STORAGE_HOME_CACHE_KEY);
  if (cached && typeof cached === "object") {
    return {
      trendingMovies: Array.isArray(cached.trendingMovies) ? cached.trendingMovies : [],
      trendingTv: Array.isArray(cached.trendingTv) ? cached.trendingTv : [],
      movies4k: Array.isArray(cached.movies4k) ? cached.movies4k : [],
      movies4kRef: cached.movies4kRef || "list:movie_4k",
    };
  }
  return null;
}

function writeHomeCache(bundle) {
  if (!bundle || typeof bundle !== "object") return;
  storageSetJson(STORAGE_HOME_CACHE_KEY, bundle, { ttlMs: SCREEN_CACHE_TTL_MS });
}

function normalizeProvider(val) {
  const s = String(val || "").trim();
  return !s || s === "all" ? "" : s;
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

function readCatalogCache(state) {
  if (Array.isArray(state?.catalogItems)) {
    return {
      kind: state.catKind || "movie",
      provider: normalizeProvider(state.catProvider),
      sort: state.catSort || "popularity.desc",
      genre: String(state.catGenre || ""),
      page: Number(state.catalogPage) || 1,
      hasMore:
        typeof state.catalogHasMore === "boolean"
          ? state.catalogHasMore
          : state.catalogItems.length > 0 && state.catalogItems.length < CATALOG_MAX_ITEMS,
      items: state.catalogItems,
    };
  }
  const cached = storageGetJson(STORAGE_CATALOG_CACHE_KEY);
  if (cached && Array.isArray(cached.items)) {
    return {
      kind: cached.kind || "movie",
      provider: normalizeProvider(cached.provider),
      sort: cached.sort || "popularity.desc",
      genre: String(cached.genre || ""),
      page: Number(cached.page) || 1,
      hasMore:
        typeof cached.hasMore === "boolean"
          ? cached.hasMore
          : cached.items.length > 0 && cached.items.length < CATALOG_MAX_ITEMS,
      items: cached.items,
    };
  }
  return null;
}

function writeCatalogCache({ kind, provider, sort, genre, page = 1, hasMore = false, items }) {
  const cleanItems = (Array.isArray(items) ? items : [])
    .slice(0, CATALOG_MAX_ITEMS)
    .map((it) => trimItemForState(it, { keepBackdrop: false }))
    .filter(Boolean);
  storageSetJson(
    STORAGE_CATALOG_CACHE_KEY,
    {
      kind: kind || "movie",
      provider: normalizeProvider(provider),
      sort: sort || "popularity.desc",
      genre: String(genre || ""),
      page: Math.max(1, Number(page) || 1),
      hasMore: Boolean(hasMore) && cleanItems.length < CATALOG_MAX_ITEMS,
      items: cleanItems,
    },
    { ttlMs: SCREEN_DATA_TTL_MS }
  );
  return cleanItems;
}

function readCalendarCache(state) {
  if (Array.isArray(state?.calendarDays)) return state.calendarDays;
  const cached = storageGetJson(STORAGE_CALENDAR_CACHE_KEY);
  if (Array.isArray(cached)) return cached;
  if (cached && Array.isArray(cached.days)) return cached.days;
  return [];
}

function readCalendarMeta(state) {
  const cached = storageGetJson(STORAGE_CALENDAR_CACHE_KEY);
  const week = Number(
    state?.calendarWeek ?? (cached && !Array.isArray(cached) ? cached.week : undefined) ?? 0
  );
  const cachedHasMore =
    typeof state?.calendarHasMore === "boolean"
      ? state.calendarHasMore
      : cached && !Array.isArray(cached) && typeof cached.hasMore === "boolean"
        ? cached.hasMore
        : undefined;
  return {
    week: Number.isFinite(week) ? week : 0,
    hasMore: cachedHasMore,
  };
}

function writeCalendarCache(days, meta = {}) {
  const cleanDays = (Array.isArray(days) ? days : [])
    .slice(0, MAX_CALENDAR_DAYS)
    .map((d) => ({
      isoDate: d.isoDate,
      date: d.date,
      items: (Array.isArray(d.items) ? d.items : [])
        .slice(0, MAX_CALENDAR_ITEMS_PER_DAY)
        .map((it) => trimItemForState(it, { keepBackdrop: false }))
        .filter(Boolean),
    }))
    .filter((d) => d.items.length > 0);
  const payload =
    meta && (meta.week !== undefined || meta.hasMore !== undefined)
      ? {
          days: cleanDays,
          week: Number(meta.week) || 0,
          hasMore: typeof meta.hasMore === "boolean" ? meta.hasMore : true,
        }
      : cleanDays;
  storageSetJson(STORAGE_CALENDAR_CACHE_KEY, payload, { ttlMs: SCREEN_DATA_TTL_MS });
  return cleanDays;
}

function readSearchCache(state) {
  if (Array.isArray(state?.searchResults)) return state.searchResults;
  const cached = storageGetJson(STORAGE_SEARCH_CACHE_KEY);
  return Array.isArray(cached) ? cached : [];
}

function writeSearchCache(items) {
  const cleanItems = (Array.isArray(items) ? items : [])
    .slice(0, 15)
    .map((it) => trimItemForState(it, { keepBackdrop: false }))
    .filter(Boolean);
  storageSetJson(STORAGE_SEARCH_CACHE_KEY, cleanItems, { ttlMs: SCREEN_DATA_TTL_MS });
  return cleanItems;
}

function readDetailCache(state, routeArgs) {
  if (state?.detail && typeof state.detail === "object") return state.detail;
  const cached = storageGetJson(STORAGE_DETAIL_CACHE_KEY);
  if (!cached || typeof cached !== "object") return null;
  if (routeArgs?.bbId && cached.id && !String(cached.id).endsWith(`-${routeArgs.bbId}`)) {
    return null;
  }
  return cached;
}

function writeDetailCache(detail) {
  if (!detail || typeof detail !== "object") return;
  storageSetJson(STORAGE_DETAIL_CACHE_KEY, detail, { ttlMs: SCREEN_DATA_TTL_MS });
}

function buildCardOpenArgs(item) {
  const decoded = decodeRef(item?.ref);
  const args = {
    bbId: decoded?.bbId || String(item?.id || "").replace(/^[ms]-/, ""),
    kind: item?.kind === "series" ? "series" : "movie",
    title: String(item?.title || "").slice(0, 120),
  };
  if (decoded?.slug) args.slug = decoded.slug;
  if (item?.year) args.year = item.year;
  if (item?.ids?.tmdb) args.tmdb = item.ids.tmdb;
  if (item?.calSeason && item?.calEpisode) {
    args.season = item.calSeason;
    args.episode = item.calEpisode;
  }
  return args;
}

function toScreenCardItem(item) {
  if (!item || typeof item !== "object") return null;
  const card = {
    id: item.id,
    ref: item.ref,
    title: item.title,
    kind: item.kind,
    open: {
      screen: {
        args: buildCardOpenArgs(item),
      },
    },
  };
  if (item.year) card.year = item.year;
  if (item.poster) card.poster = item.poster;
  if (item.backdrop) card.backdrop = item.backdrop;
  if (item.rating) card.rating = item.rating;
  if (item.ids) card.ids = item.ids;
  if (Array.isArray(item.genres) && item.genres.length) card.genres = item.genres.slice(0, 3);
  if (Array.isArray(item.badges) && item.badges.length) card.badges = item.badges.slice(0, 2);
  return card;
}

function mapStateItems(rawList, fallbackKind, limit = 16, { keepBackdrop = false } = {}) {
  const arr = Array.isArray(rawList) ? rawList : [];
  const out = [];
  const seen = new Set();
  for (let i = 0; i < arr.length; i++) {
    const item = mapToKinoItem(arr[i], fallbackKind);
    if (item && !seen.has(item.id)) {
      seen.add(item.id);
      const keepHeroBg = keepBackdrop && out.length === 0;
      out.push(trimItemForState(item, { keepBackdrop: keepHeroBg }));
      if (out.length >= limit) break;
    }
  }
  return out;
}

function normalizeRouteArgs(args) {
  if (!args || typeof args !== "object" || Array.isArray(args)) return {};
  const out = {};
  if (typeof args.bbId === "string" && /^\d{1,12}$/.test(args.bbId)) out.bbId = args.bbId;
  else if (typeof args.id === "string" && /^[ms]-?\d{1,12}$/.test(args.id)) out.bbId = args.id.replace(/^[ms]-/, "");
  if (typeof args.kind === "string" && (args.kind === "movie" || args.kind === "series" || args.kind === "tv")) {
    out.kind = args.kind === "tv" ? "series" : args.kind;
  }
  if (typeof args.slug === "string" && /^[A-Za-z0-9._-]{1,120}$/.test(args.slug)) out.slug = args.slug;
  if (typeof args.tmdb === "number" && Number.isInteger(args.tmdb) && args.tmdb > 0) out.tmdb = args.tmdb;
  if (typeof args.season === "number" && Number.isInteger(args.season) && args.season >= 1 && args.season <= 999) {
    out.season = args.season;
  }
  if (typeof args.episode === "number" && Number.isInteger(args.episode) && args.episode >= 1 && args.episode <= 9999) {
    out.episode = args.episode;
  }
  if (typeof args.title === "string") out.title = args.title.slice(0, 120);
  if (typeof args.q === "string") out.q = args.q.slice(0, 120);
  if (typeof args.tab === "string" && ["explore", "catalog", "calendar", "settings"].includes(args.tab)) {
    out.tab = args.tab;
  }
  return out;
}

async function fetchExploreBundle() {
  const [movRes, tvRes, f4kRes, recentRes] = await Promise.allSettled([
    apiGetJson("/api/list/trending_movie_week?page=1", { referer: `${BASE_URL}/`, timeoutMs: 8000 }),
    apiGetJson("/api/list/trending_tv_week?page=1", { referer: `${BASE_URL}/`, timeoutMs: 8000 }),
    apiGetJson("/api/list/movie_4k?page=1", { referer: `${BASE_URL}/`, timeoutMs: 8000 }),
    apiGetJson("/api/discover/movie?page=1&sort=popularity.desc", { referer: `${BASE_URL}/explore`, timeoutMs: 8000 }),
  ]);

  const raw4k = f4kRes.status === "fulfilled" ? mapStateItems(f4kRes.value?.results, "movie", 10, { keepBackdrop: false }) : [];
  const rawPop = recentRes.status === "fulfilled" ? mapStateItems(recentRes.value?.results, "movie", 10, { keepBackdrop: false }) : [];

  return {
    trendingMovies: movRes.status === "fulfilled" ? mapStateItems(movRes.value?.results, "movie", 12, { keepBackdrop: true }) : [],
    trendingTv: tvRes.status === "fulfilled" ? mapStateItems(tvRes.value?.results, "series", 12, { keepBackdrop: false }) : [],
    movies4k: raw4k.length > 0 ? raw4k : rawPop,
    movies4kRef: raw4k.length > 0 ? "list:movie_4k" : "discover:movie:popularity.desc",
  };
}

async function fetchCatalogResults({ kind, sort, genre, provider, page = 1 }) {
  const k = kind === "series" || kind === "tv" ? "tv" : "movie";
  const currentPage = Math.max(1, Number(page) || 1);
  const cleanProvider = normalizeProvider(provider);
  const apiGenre = normalizeDiscoverGenreForKind(genre, k);
  const qs = [
    `page=${currentPage}`,
    `sort=${encodeURIComponent(sort || "popularity.desc")}`,
    apiGenre ? `genres=${encodeURIComponent(apiGenre)}` : "",
    cleanProvider ? `provider=${encodeURIComponent(cleanProvider)}` : "",
  ]
    .filter(Boolean)
    .join("&");

  const data = await apiGetJson(`/api/discover/${k}?${qs}`, {
    referer: `${BASE_URL}/explore`,
    timeoutMs: 10000,
  });
  const rawResults = Array.isArray(data?.results) ? data.results : Array.isArray(data?.items) ? data.items : [];
  const totalPages = Number(
    data?.total_pages ?? data?.totalPages ?? data?.pages ?? data?.pagination?.total_pages ?? data?.pagination?.totalPages ?? 0
  );
  const explicitMore =
    typeof data?.has_more === "boolean"
      ? data.has_more
      : typeof data?.hasMore === "boolean"
        ? data.hasMore
        : null;
  const items = mapStateItems(rawResults, k, CATALOG_PAGE_LIMIT, { keepBackdrop: false });
  const hasMore =
    totalPages > 0
      ? currentPage < totalPages
      : explicitMore !== null
        ? explicitMore
        : rawResults.length >= 10 || items.length >= 10;
  return {
    items,
    page: currentPage,
    hasMore,
  };
}

async function fetchCalendarDays(week = 0) {
  const safeWeek = Math.max(0, Number(week) || 0);
  const data = await apiGetJson(`/api/tv/calendar?week=${safeWeek}&tz=America/Bogota`, {
    referer: `${BASE_URL}/`,
    timeoutMs: 9000,
  });
  const days = Array.isArray(data?.days) ? data.days : [];
  const mappedDays = days
    .slice(0, 7)
    .map((d) => {
      const label = String(d?.label || "").trim();
      const sub = String(d?.sub || "").trim();
      const isoDate = String(d?.date || "").trim();
      const titleDate = label && sub ? `${label} · ${sub}` : label || isoDate;
      return {
        isoDate: isoDate || titleDate,
        date: titleDate,
        items: (Array.isArray(d?.episodes) ? d.episodes : [])
          .slice(0, MAX_CALENDAR_ITEMS_PER_DAY)
          .map((ep) => mapCalendarEpisodeToItem(ep, isoDate || titleDate))
          .filter(Boolean)
          .map((it) => trimItemForState(it, { keepBackdrop: false })),
      };
    })
    .filter((d) => d.items.length > 0);

  return {
    days: mappedDays,
    week: Number.isFinite(Number(data?.week)) ? Number(data.week) : safeWeek,
    hasMore: Boolean(data?.has_more) && mappedDays.length > 0 && safeWeek < MAX_CALENDAR_WEEK,
  };
}

async function fetchDetailByArgs(args) {
  if (!args.bbId && !args.q) return null;
  let bbId = args.bbId;
  let kind = args.kind || "movie";

  if (!bbId && args.q) {
    const res = await apiGetJson(`/api/search/multi?query=${encodeURIComponent(args.q)}&page=1`, {
      isSearch: true,
      referer: `${BASE_URL}/`,
      timeoutMs: 9000,
    });
    const first = Array.isArray(res?.results) ? res.results.find((r) => r?.media_type !== "person") : null;
    if (!first) return null;
    bbId = String(first.id);
    kind = first.media_type === "tv" ? "series" : "movie";
  }

  const endpoint = kind === "series" ? `/api/tv/${encodeURIComponent(bbId)}` : `/api/movie/${encodeURIComponent(bbId)}`;
  const raw = await apiGetJson(endpoint, { referer: `${BASE_URL}/`, timeoutMs: 9000 });
  const mapped = mapToKinoItem({ ...raw, media_type: kind === "series" ? "tv" : "movie" }, kind);
  if (!mapped) return null;

  const trimmed = trimItemForState(mapped);
  if (args.season && args.episode && kind === "series") {
    trimmed.calSeason = args.season;
    trimmed.calEpisode = args.episode;
    trimmed.badges = [`T${args.season}·E${args.episode}`];
  }
  return {
    ...trimmed,
    overview: String(raw?.overview || "").slice(0, 600),
    tmdbId: mapped.ids?.tmdb,
  };
}

function buildFallbackDetailFromArgs(args) {
  if (!args?.bbId) return null;
  const kind = args.kind === "series" ? "series" : "movie";
  const prefix = kind === "series" ? "s" : "m";
  const title = args.title || PLUGIN_NAME;
  const ref = encodeRef([
    prefix,
    args.bbId,
    args.slug || "",
    args.tmdb || "",
    title.slice(0, 60),
    args.year || "",
  ]);
  return {
    id: `${prefix}-${args.bbId}`,
    ref,
    title,
    kind,
    ...(args.year ? { year: args.year } : {}),
    ...(args.tmdb ? { tmdbId: args.tmdb, ids: { tmdb: args.tmdb } } : {}),
    ...(args.season && args.episode ? { calSeason: args.season, calEpisode: args.episode } : {}),
  };
}

function encodePlayArg(item) {
  const decoded = decodeRef(item?.ref);
  return encodeRef([
    item?.kind === "series" ? "series" : "movie",
    decoded?.bbId || String(item?.id || "").replace(/^[ms]-/, ""),
    decoded?.slug || "",
    item?.calSeason || decoded?.season || 1,
    item?.calEpisode || decoded?.episode || 1,
    item?.ids?.tmdb || item?.tmdbId || decoded?.tmdbId || "",
    String(item?.title || "").slice(0, 60),
    item?.id || "",
    item?.ref || "",
  ]);
}

function decodePlayArg(rawArg) {
  if (!rawArg || typeof rawArg !== "string") return null;
  const segs = rawArg.split("|");
  const kind = segs[0] === "series" ? "series" : "movie";
  const bbId = segs[1] || "";
  const slug = segs[2] || "";
  const season = Math.max(1, Number(segs[3]) || 1);
  const episode = Math.max(1, Number(segs[4]) || 1);
  const tmdbId = segs[5] ? Number(segs[5]) : undefined;
  const title = segs[6] || PLUGIN_NAME;
  const id = segs[7] || `${kind === "series" ? "s" : "m"}-${bbId || "0"}`;
  const ref = segs.slice(8).join("|") || encodeRef([kind === "series" ? "s" : "m", bbId, slug, tmdbId || "", title, ""]);
  return { kind, bbId, slug, season, episode, tmdbId, title, id, ref };
}

async function resolvePlayProbeInfo(rawArg) {
  const parsed = decodePlayArg(rawArg);
  if (!parsed) return null;

  let slug = parsed.slug;
  if (!slug && parsed.bbId) {
    try {
      const endpoint =
        parsed.kind === "series"
          ? `/api/tv/${encodeURIComponent(parsed.bbId)}`
          : `/api/movie/${encodeURIComponent(parsed.bbId)}`;
      const detail = await apiGetJson(endpoint, { referer: `${BASE_URL}/`, timeoutMs: 9000 });
      slug = sanitizeSlug(detail?.play_url || detail?.url || "");
    } catch {
      // ignore fallback fetch issue
    }
  }

  const playUrl = slug
    ? parsed.kind === "series"
      ? `${BASE_URL}/tv/play/${encodeURIComponent(slug)}/${parsed.season}/${parsed.episode}`
      : `${BASE_URL}/movie/play/${encodeURIComponent(slug)}`
    : "";

  const goKind = parsed.kind === "movie" ? "play" : "title";
  const safeRef =
    slug && !decodeRef(parsed.ref)?.slug
      ? encodeRef([
          parsed.kind === "series" ? "s" : "m",
          parsed.bbId,
          slug,
          parsed.tmdbId || "",
          parsed.title,
          "",
        ])
      : parsed.ref;

  return {
    ref: safeRef,
    id: parsed.id,
    kind: parsed.kind,
    title: parsed.title,
    slug,
    playUrl,
    goKind,
  };
}

function buildVerificationDialog(pending, lang, retryNotice = false) {
  const shortUrl = pending.playUrl ? pending.playUrl.replace(/^https:\/\//i, "") : "bingebang.sx";
  const bodyEs = retryNotice
    ? `El sitio sigue pidiendo verificación para «${pending.title}» (${shortUrl}).\n\nAbre de nuevo la ventana, espera a que termine de cargar el reproductor y luego toca «Listo» arriba.`
    : `Para reproducir «${pending.title}», abre la página exacta del video (${shortUrl}) y completa la verificación de seguridad.\n\nCuando cargue el video, toca «Listo» arriba para guardar las cookies de esta y futuras reproducciones.`;
  const bodyEn = retryNotice
    ? `The site still requires verification for "${pending.title}" (${shortUrl}).\n\nOpen the window again, wait for the player page to finish loading, and then tap "Done" at the top.`
    : `To play "${pending.title}", open the exact video page (${shortUrl}) and complete the security check.\n\nOnce the player loads, tap "Done" at the top to save cookies for this and future playbacks.`;

  return {
    title: pickText("Verificación de acceso", "Access verification", lang),
    body: pickText(bodyEs, bodyEn, lang),
    buttons: [
      {
        label: "Verificar video ahora",
        labelEn: "Verify video now",
        event: "verifyPendingPlay",
        variant: "primary",
      },
      {
        label: "Reproducir igual",
        labelEn: "Try playback anyway",
        event: "forcePendingPlay",
        variant: "text",
      },
      {
        label: "Cancelar",
        labelEn: "Cancel",
        event: "dismissPendingPlay",
        variant: "text",
      },
    ],
  };
}

function buildExploreBody({ data, loading, device, lang }) {
  const isTv = device === "tv";
  const movies = Array.isArray(data.trendingMovies) ? data.trendingMovies : [];
  const tv = Array.isArray(data.trendingTv) ? data.trendingTv : [];
  const m4k = Array.isArray(data.movies4k) ? data.movies4k : [];
  const hero = movies[0] || m4k[0] || tv[0] || null;

  const nodes = [];

  if (loading && !movies.length && !tv.length) {
    nodes.push({ type: "Skeleton", shape: "card" });
    nodes.push({ type: "Spacer", height: 16 });
    nodes.push({ type: "Skeleton", shape: "line", lines: 4 });
    return nodes;
  }

  if (!movies.length && !tv.length && !m4k.length) {
    nodes.push({
      type: "emptyState",
      icon: "movie",
      title: "Explora el catálogo de BingeBang",
      titleEn: "Explore the BingeBang catalog",
      text: "Pulsa para cargar películas en 4K, series en tendencia y estrenos.",
      textEn: "Tap to load 4K movies, trending series, and new releases.",
    });
    nodes.push({ type: "Spacer", height: 16 });
    nodes.push({
      type: "ElevatedButton",
      labelText: "Cargar catálogo",
      labelTextEn: "Load catalog",
      icon: "refresh",
      autofocus: isTv,
      onPressed: { event: "reload" },
    });
    return nodes;
  }

  if (hero) {
    const heroButtons = [
      {
        type: "ElevatedButton",
        labelText: "Ver ahora",
        labelTextEn: "Watch now",
        icon: "play",
        autofocus: isTv,
        onPressed: {
          event: "preparePlay",
          arg: encodePlayArg(hero),
        },
      },
      {
        type: "TextButton",
        labelText: "Compartir",
        labelTextEn: "Share",
        icon: "share",
        onPressed: {
          event: "openShare",
          arg: encodeRef([hero.title, hero.kind, hero.ids?.tmdb || ""]),
        },
      },
    ];

    nodes.push({
      type: "heroCard",
      key: "hero_featured",
      title: hero.title,
      text: pickText(
        `${hero.year ? `${hero.year} · ` : ""}${hero.rating ? `★ ${hero.rating} · ` : ""}Disponible en BingeBang`,
        `${hero.year ? `${hero.year} · ` : ""}${hero.rating ? `★ ${hero.rating} · ` : ""}Available on BingeBang`,
        lang
      ),
      ...(hero.backdrop || hero.poster ? { image: hero.backdrop || hero.poster } : {}),
      buttons: heroButtons,
    });
    nodes.push({ type: "Spacer", height: 16 });
  }

  nodes.push({
    type: "TextField",
    key: "explore_search_input",
    kind: "search",
    labelText: "Buscar película o serie",
    labelTextEn: "Search movie or series",
    hintText: "Ej: Inception, Breaking Bad...",
    hintTextEn: "e.g., Inception, Breaking Bad...",
    trailingIcon: "search",
    trailingLabel: "Buscar",
    trailingLabelEn: "Search",
    onTrailingTap: { event: "submitSearch" },
    onSubmitted: { event: "submitSearch" },
  });
  nodes.push({ type: "Spacer", height: 16 });

  if (data.searchResults && data.searchResults.length > 0) {
    nodes.push({
      type: "Row",
      mainAxisAlignment: "spaceBetween",
      crossAxisAlignment: "center",
      children: [
        {
          type: "Text",
          text: `Resultados (${data.searchResults.length})`,
          textEn: `Results (${data.searchResults.length})`,
          style: "h4",
        },
        {
          type: "TextButton",
          labelText: "Limpiar",
          labelTextEn: "Clear",
          onPressed: { event: "clearSearch" },
        },
      ],
    });
    nodes.push({
      type: "titleGrid",
      key: "explore_search_grid",
      columns: isTv ? 5 : 3,
      items: data.searchResults.slice(0, 15).map(toScreenCardItem),
    });
    nodes.push({ type: "Spacer", height: 16 });
  } else if (data.searchEmpty) {
    nodes.push({
      type: "MaterialBanner",
      key: "search_empty_banner",
      role: "info",
      text: "No se encontraron títulos con ese término.",
      textEn: "No titles matched that query.",
      action: {
        label: "Limpiar",
        labelEn: "Clear",
        onTap: { event: "clearSearch" },
      },
    });
    nodes.push({ type: "Spacer", height: 16 });
  }

  if (m4k.length > 0) {
    nodes.push({
      type: "titleRail",
      key: "rail_4k",
      title: data.movies4kRef === "list:movie_4k" ? "Estrenos en 4K" : "Películas populares",
      titleEn: data.movies4kRef === "list:movie_4k" ? "4K Releases" : "Popular Movies",
      ref: data.movies4kRef || "discover:movie:popularity.desc",
      items: m4k.slice(0, 12).map(toScreenCardItem),
    });
    nodes.push({ type: "Spacer", height: 16 });
  }

  if (movies.length > 0) {
    nodes.push({
      type: "titleRail",
      key: "rail_trending_movies",
      title: "Películas en tendencia",
      titleEn: "Trending Movies",
      ref: "list:trending_movie_week",
      items: movies.slice(0, 12).map(toScreenCardItem),
    });
    nodes.push({ type: "Spacer", height: 16 });
  }

  if (tv.length > 0) {
    nodes.push({
      type: "titleRail",
      key: "rail_trending_tv",
      title: "Series en tendencia",
      titleEn: "Trending Series",
      ref: "list:trending_tv_week",
      items: tv.slice(0, 12).map(toScreenCardItem),
    });
  }

  return nodes;
}

function buildCatalogBody({ data, loading, device, lang }) {
  const isTv = device === "tv";
  const kind = data.catKind || "movie";
  const provider = normalizeProvider(data.catProvider) || "all";
  const sort = data.catSort || "popularity.desc";
  const genre = data.catGenre || "";
  const genreLabel = genre
    ? GENRES.find((g) => String(g.id) === String(genre))
    : null;

  const nodes = [
    {
      type: "Row",
      wrap: true,
      gap: 8,
      children: [
        {
          type: "DropdownButton",
          key: "cat_kind",
          span: { compact: 6, medium: 3, expanded: 3 },
          labelText: "Tipo",
          labelTextEn: "Type",
          value: kind,
          options: [
            { value: "movie", label: "Películas", labelEn: "Movies" },
            { value: "series", label: "Series", labelEn: "Series" },
          ],
          onChanged: { event: "catChange" },
        },
        {
          type: "DropdownButton",
          key: "cat_provider",
          span: { compact: 6, medium: 4, expanded: 3 },
          labelText: "Plataforma",
          labelTextEn: "Platform",
          value: provider,
          options: PROVIDERS.map((p) => ({
            value: p.slug || "all",
            label: p.labelEs,
            labelEn: p.labelEn,
          })),
          onChanged: { event: "catChange" },
        },
        {
          type: "DropdownButton",
          key: "cat_sort",
          span: { compact: 12, medium: 5, expanded: 3 },
          labelText: "Ordenar",
          labelTextEn: "Sort",
          value: sort,
          options: SORTS.map((s) => ({
            value: s.value,
            label: s.labelEs,
            labelEn: s.labelEn,
          })),
          onChanged: { event: "catChange" },
        },
        {
          type: "ElevatedButton",
          span: { compact: 12, medium: 12, expanded: 3 },
          icon: "filter_list",
          labelText: genreLabel
            ? `Género: ${pickText(genreLabel.es, genreLabel.en, lang)}`
            : pickText("Elegir género", "Choose genre", lang),
          onPressed: { ui: [{ open: GENRE_SHEET_KEY }] },
        },
      ],
    },
    { type: "Spacer", height: 16 },
  ];

  if (loading) {
    nodes.push({ type: "Skeleton", shape: "card" });
    return nodes;
  }

  const items = Array.isArray(data.catalogItems) ? data.catalogItems : [];
  if (items.length === 0) {
    nodes.push({
      type: "emptyState",
      icon: "filter_list",
      title: "Catálogo filtrable",
      titleEn: "Filterable catalog",
      text: "Toca «Explorar títulos» para consultar películas o series por plataforma y género.",
      textEn: "Tap «Browse titles» to query titles by platform and genre.",
    });
    nodes.push({ type: "Spacer", height: 16 });
    nodes.push({
      type: "ElevatedButton",
      icon: "search",
      labelText: "Explorar títulos",
      labelTextEn: "Browse titles",
      onPressed: { event: "loadCatalog" },
    });
    return nodes;
  }

  // Dividir en bloques de máximo 48 ítems para respetar el límite flat de Kino (60)
  // y permitir que «Cargar más» muestre todos los resultados acumulados.
  for (let start = 0; start < items.length; start += GRID_CHUNK_SIZE) {
    const chunk = items.slice(start, start + GRID_CHUNK_SIZE).map(toScreenCardItem);
    if (chunk.length === 0) continue;
    nodes.push({
      type: "titleGrid",
      key: `catalog_grid_${Math.floor(start / GRID_CHUNK_SIZE)}`,
      columns: isTv ? 5 : 3,
      items: chunk,
    });
    if (start + GRID_CHUNK_SIZE < items.length) {
      nodes.push({ type: "Spacer", height: 16 });
    }
  }

  if (data.catalogHasMore && items.length < CATALOG_MAX_ITEMS) {
    nodes.push({ type: "Spacer", height: 16 });
    nodes.push({
      type: "ElevatedButton",
      key: "catalog_load_more",
      labelText: `Cargar más (${items.length})`,
      labelTextEn: `Load more (${items.length})`,
      icon: "expand_more",
      onPressed: { event: "loadMoreCatalog" },
    });
  } else if (items.length > 0) {
    nodes.push({ type: "Spacer", height: 16 });
    nodes.push({
      type: "MaterialBanner",
      key: "catalog_end_banner",
      role: "info",
      text: "No hay más que mostrar.",
      textEn: "No more to show.",
    });
    nodes.push({ type: "Spacer", height: 16 });
    nodes.push({
      type: "ElevatedButton",
      key: "catalog_load_more_done",
      enabled: false,
      labelText: "No hay más que mostrar",
      labelTextEn: "No more to show",
      icon: "check",
      onPressed: { event: "loadMoreCatalog" },
    });
  }

  return nodes;
}

function buildCalendarBody({ data, loading, device }) {
  const isTv = device === "tv";
  const days = Array.isArray(data.calendarDays) ? data.calendarDays : [];
  const nodes = [];

  if (loading && days.length === 0) {
    nodes.push({ type: "Skeleton", shape: "line", lines: 5 });
    return nodes;
  }

  if (days.length === 0) {
    nodes.push({
      type: "emptyState",
      icon: "calendar",
      title: "Calendario de episodios",
      titleEn: "Episode Calendar",
      text: "Consulta los estrenos recientes y próximos de tus series favoritas.",
      textEn: "Check upcoming and recent episode air dates.",
    });
    nodes.push({ type: "Spacer", height: 16 });
    nodes.push({
      type: "ElevatedButton",
      icon: "refresh",
      labelText: "Cargar calendario",
      labelTextEn: "Load calendar",
      onPressed: { event: "loadCalendar" },
    });
    return nodes;
  }

  for (let i = 0; i < days.length; i++) {
    const day = days[i];
    const items = Array.isArray(day.items) ? day.items.slice(0, isTv ? 10 : 8).map(toScreenCardItem) : [];
    if (!items.length) continue;
    nodes.push({
      type: "titleRail",
      key: `cal_day_${i}`,
      title: day.date || "Próximamente",
      items,
    });
    if (i < days.length - 1) nodes.push({ type: "Spacer", height: 16 });
  }

  const canLoadMoreCalendar = data.calendarHasMore !== false && (Number(data.calendarWeek) || 0) < MAX_CALENDAR_WEEK;
  if (canLoadMoreCalendar) {
    nodes.push({ type: "Spacer", height: 16 });
    nodes.push({
      type: "ElevatedButton",
      key: "calendar_load_more",
      labelText: "Cargar más episodios",
      labelTextEn: "Load more episodes",
      icon: "expand_more",
      onPressed: { event: "loadMoreCalendar" },
    });
  } else {
    nodes.push({ type: "Spacer", height: 16 });
    nodes.push({
      type: "MaterialBanner",
      key: "calendar_end_banner",
      role: "info",
      text: "No hay más que mostrar.",
      textEn: "No more to show.",
    });
    nodes.push({ type: "Spacer", height: 16 });
    nodes.push({
      type: "ElevatedButton",
      key: "calendar_load_more_done",
      enabled: false,
      labelText: "No hay más que mostrar",
      labelTextEn: "No more to show",
      icon: "check",
      onPressed: { event: "loadMoreCalendar" },
    });
  }

  return nodes;
}

function buildSettingsBody({ data, installed }) {
  const hasCookie = Boolean(getStoredSessionCookie());
  const socialInstalled = installed?.[SOCIAL_REPO] === true;

  const nodes = [
    {
      type: "Card",
      variant: "outlined",
      padding: 16,
      canRequestFocus: true,
      children: [
        {
          type: "Text",
          text: "Estado de conexión BingeBang",
          textEn: "BingeBang connection status",
          style: "h4",
        },
        { type: "Spacer", height: 16 },
        {
          type: "Text",
          text: hasCookie
            ? "Sesión verificada guardada para reproducción directa."
            : "Modo directo activo. Si pide verificación al reproducir o aquí, completa el paso y toca «Listo» arriba para guardar cookies.",
          textEn: hasCookie
            ? "Verified session saved for direct playback."
            : "Direct mode active. If verification is requested, complete the check and tap Done at the top to save cookies.",
          style: "p",
          color: hasCookie ? "success" : "muted",
        },
      ],
    },
    { type: "Spacer", height: 16 },
  ];

  if (!socialInstalled) {
    nodes.push({
      type: "Card",
      variant: "filled",
      padding: 16,
      children: [
        {
          type: "Text",
          text: "Comparte lo que ves en Kino Social",
          textEn: "Share what you watch to Kino Social",
          style: "h5",
        },
        { type: "Spacer", height: 16 },
        {
          type: "ElevatedButton",
          labelText: "Instalar Kino Social",
          labelTextEn: "Install Kino Social",
          icon: "share",
          onPressed: { go: { installPlugin: { repo: SOCIAL_REPO } } },
        },
      ],
    });
    nodes.push({ type: "Spacer", height: 16 });
  }

  nodes.push({
    type: "settings",
    autoSave: true,
    onSaved: "settingsUpdated",
  });

  if (data.noticeText) {
    nodes.push({ type: "Spacer", height: 16 });
    nodes.push({
      type: "MaterialBanner",
      key: "settings_notice_banner",
      role: "info",
      text: data.noticeText,
    });
  }

  return nodes;
}

function buildGenreBottomSheet({ filterText, lang }) {
  const q = String(filterText || "").trim().toLowerCase();
  const filtered = GENRES.filter((g) => {
    if (!q) return true;
    return g.es.toLowerCase().includes(q) || g.en.toLowerCase().includes(q);
  });

  const items = [
    {
      type: "ListTile",
      title: "Todos los géneros",
      titleEn: "All genres",
      leading: { type: "Icon", name: "list" },
      onTap: {
        ui: [{ close: GENRE_SHEET_KEY }],
        event: "pickGenre",
        arg: "",
      },
    },
    ...filtered.slice(0, 30).map((g) => ({
      type: "ListTile",
      title: pickText(g.es, g.en, lang),
      leading: { type: "Icon", name: "movie" },
      onTap: {
        ui: [{ close: GENRE_SHEET_KEY }],
        event: "pickGenre",
        arg: String(g.id),
      },
    })),
  ];

  return {
    type: "BottomSheet",
    key: GENRE_SHEET_KEY,
    title: "Filtrar por género",
    titleEn: "Filter by genre",
    children: [
      {
        type: "TextField",
        key: "genre_filter_input",
        kind: "search",
        labelText: "Buscar género",
        labelTextEn: "Search genre",
        value: filterText || "",
        onChanged: { event: "filterGenres" },
      },
      { type: "Spacer", height: 16 },
      {
        type: "ListView",
        key: "genre_list_view",
        height: 320,
        items,
      },
    ],
  };
}

function buildDetailTree({ detail, routeArgs, device, lang, state }) {
  const isTv = device === "tv";
  const bodyChildren = [];

  if (!detail) {
    bodyChildren.push({
      type: "emptyState",
      icon: "info",
      title: routeArgs.q ? `Título: ${routeArgs.q}` : "Detalle de título",
      titleEn: routeArgs.q ? `Title: ${routeArgs.q}` : "Title detail",
      text: "Pulsa abajo para buscar o cargar los datos desde BingeBang.",
      textEn: "Tap below to load title information from BingeBang.",
    });
    bodyChildren.push({ type: "Spacer", height: 16 });
    bodyChildren.push({
      type: "ElevatedButton",
      icon: "search",
      labelText: "Buscar en Kino",
      labelTextEn: "Search in Kino",
      onPressed: {
        go: { search: { q: routeArgs.q || "" } },
      },
    });
  } else {
    const playArg = encodePlayArg(detail);
    const epTag =
      detail.calSeason && detail.calEpisode
        ? ` · T${detail.calSeason}·E${detail.calEpisode}`
        : "";

    bodyChildren.push({
      type: "heroCard",
      key: "detail_hero",
      title: detail.title,
      text: ([detail.year, detail.rating ? `★ ${detail.rating}` : ""].filter(Boolean).join(" · ") || "BingeBang") + epTag,
      ...(detail.backdrop || detail.poster ? { image: detail.backdrop || detail.poster } : {}),
      buttons: [
        {
          type: "ElevatedButton",
          labelText: detail.kind === "movie" ? "Reproducir" : "Ver episodios",
          labelTextEn: detail.kind === "movie" ? "Play now" : "Watch episodes",
          icon: "play",
          autofocus: isTv,
          onPressed: {
            event: "preparePlay",
            arg: playArg,
          },
        },
        {
          type: "TextButton",
          labelText: "Verificar video",
          labelTextEn: "Verify video",
          icon: "lock",
          onPressed: {
            event: "promptVerifyPlay",
            arg: playArg,
          },
        },
      ],
    });
    if (detail.overview) {
      bodyChildren.push({ type: "Spacer", height: 16 });
      bodyChildren.push({
        type: "Card",
        variant: "outlined",
        padding: 16,
        canRequestFocus: true,
        children: [
          {
            type: "Text",
            text: detail.overview,
            style: "p",
          },
        ],
      });
    }
  }

  return {
    type: "Scaffold",
    appBar: {
      type: "AppBar",
      title: detail?.title || PLUGIN_NAME,
      mergeWithKinoBar: true,
      dense: true,
      divider: false,
      leading: {
        type: "IconButton",
        icon: "arrow_back",
        labelText: "Volver",
        labelTextEn: "Back",
        onPressed: { go: { close: true } },
      },
      actions: [
        {
          type: "IconButton",
          icon: "share",
          labelText: "Compartir",
          labelTextEn: "Share",
          onPressed: {
            event: "openShare",
            arg: detail ? encodeRef([detail.title, detail.kind, detail.tmdbId || ""]) : "",
          },
        },
      ],
    },
    body: {
      type: "SingleChildScrollView",
      key: "scroll_detail",
      padding: 16,
      children: [
        ...bodyChildren,
        buildShareSheet({
          titleItem: state?.shareTarget || (detail ? { title: detail.title, kind: detail.kind, tmdbId: detail.tmdbId } : null),
          lang,
        }),
      ],
    },
  };
}

function buildMainTree({ data, loading, device, lang, installed }) {
  const nav = data.nav || "explore";
  let bodyChildren = [];
  if (nav === "catalog") bodyChildren = buildCatalogBody({ data, loading, device, lang });
  else if (nav === "calendar") bodyChildren = buildCalendarBody({ data, loading, device, lang });
  else if (nav === "settings") bodyChildren = buildSettingsBody({ data, installed, lang });
  else bodyChildren = buildExploreBody({ data, loading, device, lang });

  return {
    type: "Scaffold",
    appBar: {
      type: "AppBar",
      title: PLUGIN_NAME,
      mergeWithKinoBar: true,
      dense: true,
      divider: false,
      leading: {
        type: "IconButton",
        icon: "close",
        labelText: "Cerrar",
        labelTextEn: "Close",
        onPressed: { go: { close: true } },
      },
      actions: [
        {
          type: "IconButton",
          icon: "search",
          labelText: "Buscar",
          labelTextEn: "Search",
          onPressed: { go: { search: { q: "" } } },
        },
        {
          type: "IconButton",
          icon: "share",
          labelText: "Compartir",
          labelTextEn: "Share",
          onPressed: { event: "openShare" },
        },
      ],
    },
    bottomNavigationBar: {
      type: "NavigationBar",
      value: nav,
      onChanged: { event: "nav" },
      items: [
        { key: "explore", icon: "home", label: "Explorar", labelEn: "Explore" },
        { key: "catalog", icon: "filter_list", label: "Catálogo", labelEn: "Catalog" },
        { key: "calendar", icon: "calendar", label: "Calendario", labelEn: "Calendar" },
        { key: "settings", icon: "settings", label: "Ajustes", labelEn: "Settings" },
      ],
    },
    body: {
      type: "SingleChildScrollView",
      key: `scroll_${nav}`,
      padding: 16,
      children: [
        ...bodyChildren,
        buildGenreBottomSheet({ filterText: data.genreFilter || "", lang }),
        buildShareSheet({ titleItem: data.shareTarget || null, lang }),
      ],
    },
  };
}

export async function screen(ctx = {}) {
  await Promise.resolve();
  const routeName = ctx?.route?.name || "main";
  const routeArgs = normalizeRouteArgs(ctx?.route?.args);
  const lang = ctx?.lang || (typeof kino !== "undefined" ? kino.lang : "es-CO");
  const device = ctx?.device || "phone";
  const installed = ctx?.installed || {};
  const state = ctx?.state && typeof ctx.state === "object" ? ctx.state : {};

  if (routeName === "detail") {
    let detail = readDetailCache(state, routeArgs);
    if (!detail && (routeArgs.bbId || routeArgs.q)) {
      try {
        detail = await fetchDetailByArgs(routeArgs);
      } catch {
        detail = buildFallbackDetailFromArgs(routeArgs);
      }
      if (detail) writeDetailCache(detail);
    }
    return buildDetailTree({ detail, routeArgs, device, lang, state });
  }

  const nav = state.nav || routeArgs.tab || "explore";
  let homeBundle = readHomeCache(state);

  if (!state.loaded || !homeBundle) {
    if (!homeBundle) {
      try {
        homeBundle = await fetchExploreBundle();
        writeHomeCache(homeBundle);
      } catch {
        homeBundle = { trendingMovies: [], trendingTv: [], movies4k: [], movies4kRef: "list:movie_4k" };
      }
    }
  }

  const searchResults = readSearchCache(state);
  const catalogCache = readCatalogCache(state);
  const catalogItems = catalogCache?.items || [];
  const catalogPage = Number(state.catalogPage || catalogCache?.page) || 1;
  const catalogHasMore =
    typeof state.catalogHasMore === "boolean"
      ? state.catalogHasMore
      : typeof catalogCache?.hasMore === "boolean"
        ? catalogCache.hasMore
        : catalogItems.length > 0 && catalogItems.length < CATALOG_MAX_ITEMS;
  const calendarDays = readCalendarCache(state);
  const calendarMeta = readCalendarMeta(state);

  const renderData = {
    ...state,
    nav,
    catKind: state.catKind || catalogCache?.kind || "movie",
    catProvider: normalizeProvider(state.catProvider ?? catalogCache?.provider),
    catSort: state.catSort || catalogCache?.sort || "popularity.desc",
    catGenre: String(state.catGenre ?? catalogCache?.genre ?? ""),
    catalogPage,
    catalogHasMore,
    calendarWeek: calendarMeta.week,
    ...(calendarMeta.hasMore !== undefined ? { calendarHasMore: calendarMeta.hasMore } : {}),
    trendingMovies: homeBundle?.trendingMovies || [],
    trendingTv: homeBundle?.trendingTv || [],
    movies4k: homeBundle?.movies4k || [],
    movies4kRef: homeBundle?.movies4kRef || "list:movie_4k",
    searchResults,
    catalogItems,
    calendarDays,
  };

  return buildMainTree({
    data: renderData,
    loading: false,
    device,
    lang,
    installed,
  });
}

export async function screenEvent(event = {}) {
  await Promise.resolve();
  const evObj = event && typeof event.event === "object" && event.event !== null ? event.event : event;
  const name = evObj?.name || "";
  const arg = evObj?.arg ?? null;
  const value = evObj?.value;
  const lang = event?.lang || (typeof kino !== "undefined" ? kino.lang : "es-CO");
  const installed = event?.installed || {};
  const state = event?.state && typeof event.state === "object" ? { ...event.state } : {};
  const routeName = event?.route?.name || "main";
  const routeArgs = normalizeRouteArgs(event?.route?.args);

  if (name === "open") {
    if (routeName === "detail") {
      try {
        const detail = (await fetchDetailByArgs(routeArgs)) || buildFallbackDetailFromArgs(routeArgs);
        if (detail) writeDetailCache(detail);
        return { state: compactScreenState(state, { pendingPlay: null, loaded: true }) };
      } catch {
        const fallbackDetail = buildFallbackDetailFromArgs(routeArgs);
        if (fallbackDetail) writeDetailCache(fallbackDetail);
        return { state: compactScreenState(state, { pendingPlay: null, loaded: true }) };
      }
    }

    if (routeName === "main" && (routeArgs.bbId || routeArgs.q)) {
      let detail = null;
      try {
        detail = (await fetchDetailByArgs(routeArgs)) || buildFallbackDetailFromArgs(routeArgs);
      } catch {
        detail = buildFallbackDetailFromArgs(routeArgs);
      }
      if (detail) {
        writeDetailCache(detail);
        return {
          state: compactScreenState(state, { pendingPlay: null, loaded: true }),
          route: { push: "detail", args: routeArgs },
        };
      }
    }

    try {
      const bundle = await fetchExploreBundle();
      writeHomeCache(bundle);
      return {
        state: compactScreenState(state, {
          nav: routeArgs.tab || state.nav || "explore",
          loaded: true,
        }),
      };
    } catch {
      return {
        state: compactScreenState(state, {
          nav: routeArgs.tab || state.nav || "explore",
          loaded: true,
        }),
      };
    }
  }

  if (name === "preparePlay" || name === "promptVerifyPlay") {
    const info = await resolvePlayProbeInfo(typeof arg === "string" ? arg : "");
    if (!info) {
      return {
        toast: {
          text: pickText("No se pudo abrir la referencia de reproducción.", "Could not open playback reference.", lang),
          role: "warning",
        },
      };
    }

    if (name === "promptVerifyPlay") {
      if (!info.playUrl) {
        return {
          go: {
            [info.goKind]: {
              ref: info.ref,
              kind: info.kind,
              id: info.id,
              title: info.title,
            },
          },
        };
      }
      return {
        state: compactScreenState(state, { pendingPlay: info }),
        dialog: buildVerificationDialog(info, lang, false),
      };
    }

    if (!info.playUrl) {
      return {
        go: {
          [info.goKind]: {
            ref: info.ref,
            kind: info.kind,
            id: info.id,
            title: info.title,
          },
        },
      };
    }

    try {
      const playRes = await kino.fetch(info.playUrl, {
        cookies: false,
        headers: buildHeaders({
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          Referer: `${BASE_URL}/`,
        }),
        timeoutMs: 10000,
      });
      mergeSetCookiesFromResponse(playRes);
      const html = playRes.text();
      if (isPlayResponseBlocked(playRes, html)) {
        logInfo("prepare_play_blocked", { status: playRes.status, slug: info.slug });
        return {
          state: compactScreenState(state, { pendingPlay: info }),
          dialog: buildVerificationDialog(info, lang, false),
        };
      }
      await ensurePlayerEnv(info.playUrl);
    } catch {
      // Si falla la comprobación previa, ofrecemos verificar acceso en la página exacta del video
      return {
        state: compactScreenState(state, { pendingPlay: info }),
        dialog: buildVerificationDialog(info, lang, false),
      };
    }

    return {
      state: compactScreenState(state, { pendingPlay: null }),
      go: {
        [info.goKind]: {
          ref: info.ref,
          kind: info.kind,
          id: info.id,
          title: info.title,
        },
      },
    };
  }

  if (name === "verifyPendingPlay") {
    const pending = state.pendingPlay;
    if (!pending || !pending.playUrl) {
      return {
        toast: {
          text: pickText("No hay un video pendiente por verificar.", "No pending video to verify.", lang),
          role: "info",
        },
      };
    }

    let outcome;
    try {
      outcome = await openVisualVerificationWindow({
        url: pending.playUrl,
        title: pending.title,
      });
    } catch (err) {
      return {
        toast: {
          text:
            err?.userMessage ||
            pickText(
              "La ventana visual no está disponible. Pega tu cookie en Ajustes.",
              "Visual browser unavailable. Paste your cookie in Settings.",
              lang
            ),
          role: "warning",
        },
      };
    }

    if (!outcome.ok) {
      return {
        state: compactScreenState(state, { pendingPlay: null }),
        toast: {
          text: pickText("Verificación cancelada.", "Verification cancelled.", lang),
          role: "info",
        },
      };
    }

    const hasOutcomeTicket = Boolean(extractTicketFromHtml(outcome.html));
    const hasOutcomeMedia = Boolean(extractPlayableUrlFromText(outcome.html) || extractIframeUrlFromText(outcome.html));
    logInfo("verify_window_done", {
      saved: outcome.saved,
      hasClearance: outcome.hasClearance,
      pageStillBlocked: outcome.pageStillBlocked,
      hasOutcomeTicket,
      hasOutcomeMedia,
    });

    if (outcome.pageStillBlocked && !outcome.hasClearance) {
      return {
        state: compactScreenState(state, { pendingPlay: pending }),
        dialog: buildVerificationDialog(pending, lang, true),
      };
    }

    let stillBlocked = false;
    try {
      const recheck = await kino.fetch(pending.playUrl, {
        cookies: false,
        headers: buildHeaders({
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          Referer: `${BASE_URL}/`,
        }),
        timeoutMs: 10000,
      });
      mergeSetCookiesFromResponse(recheck);
      const recheckHtml = recheck.text();
      stillBlocked = isPlayResponseBlocked(recheck, recheckHtml);
      logInfo("verify_recheck", {
        status: recheck.status,
        stillBlocked,
        recheckHasTicket: Boolean(extractTicketFromHtml(recheckHtml)),
      });
      if (!stillBlocked) {
        await ensurePlayerEnv(pending.playUrl);
      } else if (!outcome.pageStillBlocked && (hasOutcomeTicket || hasOutcomeMedia)) {
        // La ventana visual ya capturó el HTML verificado con bb-ticket o embed y guardó las cookies
        stillBlocked = false;
      }
    } catch {
      stillBlocked = !outcome.hasClearance && !hasOutcomeTicket && !hasOutcomeMedia;
    }

    if (stillBlocked) {
      return {
        state: compactScreenState(state, { pendingPlay: pending }),
        dialog: buildVerificationDialog(pending, lang, true),
      };
    }

    return {
      state: compactScreenState(state, { pendingPlay: null }),
      go: {
        [pending.goKind || "title"]: {
          ref: pending.ref,
          kind: pending.kind,
          id: pending.id,
          title: pending.title,
        },
      },
      toast: {
        text: pickText(
          "Acceso verificado y cookies guardadas. Abriendo reproducción...",
          "Access verified and cookies saved. Opening playback...",
          lang
        ),
        role: "success",
      },
    };
  }

  if (name === "forcePendingPlay") {
    const pending = state.pendingPlay;
    if (!pending) return {};
    return {
      state: compactScreenState(state, { pendingPlay: null }),
      go: {
        [pending.goKind || "title"]: {
          ref: pending.ref,
          kind: pending.kind,
          id: pending.id,
          title: pending.title,
        },
      },
    };
  }

  if (name === "dismissPendingPlay") {
    return { state: compactScreenState(state, { pendingPlay: null }) };
  }

  if (name === "reload") {
    try {
      const bundle = await fetchExploreBundle();
      writeHomeCache(bundle);
      return {
        state: compactScreenState(state, { loaded: true }),
      };
    } catch {
      return {
        toast: {
          text: pickText(
            "No se pudo conectar con BingeBang. Inténtalo de nuevo.",
            "Could not reach BingeBang. Please try again.",
            lang
          ),
          role: "warning",
        },
      };
    }
  }

  if (name === "nav") {
    const dest = typeof value === "string" ? value : "explore";
    const patch = { nav: dest };

    if (dest === "catalog") {
      const cachedCatalog = readCatalogCache(state);
      const cachedItems = cachedCatalog?.items || [];
      const currentKind = state.catKind || "movie";
      const currentProvider = normalizeProvider(state.catProvider);
      const currentSort = state.catSort || "popularity.desc";
      const currentGenre = String(state.catGenre || "");
      const filterMatch =
        cachedCatalog &&
        cachedCatalog.kind === currentKind &&
        normalizeProvider(cachedCatalog.provider) === currentProvider &&
        cachedCatalog.sort === currentSort &&
        String(cachedCatalog.genre || "") === currentGenre;

      if (cachedItems.length === 0 || !filterMatch) {
        try {
          const res = await fetchCatalogResults({
            kind: currentKind,
            sort: currentSort,
            genre: currentGenre,
            provider: currentProvider,
            page: 1,
          });
          const hasMore = res.hasMore && res.items.length < CATALOG_MAX_ITEMS;
          const saved = writeCatalogCache({
            kind: currentKind,
            provider: currentProvider,
            sort: currentSort,
            genre: currentGenre,
            page: 1,
            hasMore,
            items: res.items,
          });
          patch.catalogPage = 1;
          patch.catalogHasMore = res.hasMore && saved.length < CATALOG_MAX_ITEMS;
        } catch {
          writeCatalogCache({
            kind: currentKind,
            provider: currentProvider,
            sort: currentSort,
            genre: currentGenre,
            page: 1,
            hasMore: false,
            items: [],
          });
          patch.catalogPage = 1;
          patch.catalogHasMore = false;
        }
      } else {
        patch.catalogPage = Number(cachedCatalog.page) || 1;
        patch.catalogHasMore =
          typeof cachedCatalog.hasMore === "boolean"
            ? cachedCatalog.hasMore && cachedItems.length < CATALOG_MAX_ITEMS
            : cachedItems.length < CATALOG_MAX_ITEMS;
      }
    }

    if (dest === "calendar") {
      const cachedCalendar = readCalendarCache(state);
      if (cachedCalendar.length === 0) {
        try {
          const cal = await fetchCalendarDays(0);
          writeCalendarCache(cal.days, { week: cal.week, hasMore: cal.hasMore });
          patch.calendarWeek = cal.week;
          patch.calendarHasMore = cal.hasMore;
        } catch {
          writeCalendarCache([], { week: 0, hasMore: false });
          patch.calendarWeek = 0;
          patch.calendarHasMore = false;
        }
      } else {
        const meta = readCalendarMeta(state);
        patch.calendarWeek = meta.week;
        if (meta.hasMore !== undefined) patch.calendarHasMore = meta.hasMore;
      }
    }

    return { state: compactScreenState(state, patch) };
  }

  if (name === "submitSearch") {
    const qText = String(
      (typeof value === "string" ? value : state.inputs?.explore_search_input) || ""
    ).trim();
    if (!qText) {
      storageRemove(STORAGE_SEARCH_CACHE_KEY);
      return { state: compactScreenState(state, { searchEmpty: false }) };
    }
    try {
      const res = await apiGetJson(`/api/search/multi?query=${encodeURIComponent(qText)}&page=1`, {
        isSearch: true,
        referer: `${BASE_URL}/`,
        timeoutMs: 10000,
      });
      const items = mapStateItems(res?.results, "movie", 15, { keepBackdrop: false });
      const saved = writeSearchCache(items);
      return {
        state: compactScreenState(state, {
          searchEmpty: saved.length === 0,
        }),
      };
    } catch {
      return {
        toast: {
          text: pickText("Error al buscar en BingeBang.", "Error searching BingeBang.", lang),
          role: "error",
        },
      };
    }
  }

  if (name === "clearSearch") {
    storageRemove(STORAGE_SEARCH_CACHE_KEY);
    return {
      ui: [{ clear: "explore_search_input" }],
      state: compactScreenState(state, { searchEmpty: false }),
    };
  }

  if (name === "catChange" || name === "loadCatalog" || name === "pickGenre") {
    const inputs = state.inputs || {};
    const catKind = inputs.cat_kind || state.catKind || "movie";
    const catProvider = normalizeProvider(inputs.cat_provider ?? state.catProvider);
    const catSort = inputs.cat_sort || state.catSort || "popularity.desc";
    const catGenre = name === "pickGenre" ? String(arg || "") : String(state.catGenre || "");

    try {
      const res = await fetchCatalogResults({
        kind: catKind,
        sort: catSort,
        genre: catGenre,
        provider: catProvider,
        page: 1,
      });
      const nextHasMore = res.hasMore && res.items.length < CATALOG_MAX_ITEMS;
      const saved = writeCatalogCache({
        kind: catKind,
        provider: catProvider,
        sort: catSort,
        genre: catGenre,
        page: 1,
        hasMore: nextHasMore,
        items: res.items,
      });
      return {
        state: compactScreenState(state, {
          nav: "catalog",
          catKind,
          catProvider,
          catSort,
          catGenre,
          ...(name === "pickGenre" ? { genreFilter: "" } : {}),
          catalogPage: 1,
          catalogHasMore: res.hasMore && saved.length < CATALOG_MAX_ITEMS,
        }),
      };
    } catch {
      return {
        state: compactScreenState(state, {
          nav: "catalog",
          catKind,
          catProvider,
          catSort,
          catGenre,
          ...(name === "pickGenre" ? { genreFilter: "" } : {}),
        }),
        toast: {
          text: pickText("No se pudo actualizar el catálogo.", "Could not refresh catalog.", lang),
          role: "warning",
        },
      };
    }
  }

  if (name === "loadMoreCatalog") {
    const catalogCache = readCatalogCache(state);
    const existing = catalogCache?.items || [];
    const effectiveHasMore =
      typeof state.catalogHasMore === "boolean" ? state.catalogHasMore : catalogCache?.hasMore;
    if (effectiveHasMore === false || existing.length >= CATALOG_MAX_ITEMS) {
      return {
        state: compactScreenState(state, { catalogHasMore: false }),
        toast: {
          text: pickText("No hay más que mostrar.", "No more to show.", lang),
          role: "info",
        },
      };
    }
    const catKind = state.catKind || catalogCache?.kind || "movie";
    const catProvider = normalizeProvider(state.catProvider ?? catalogCache?.provider);
    const catSort = state.catSort || catalogCache?.sort || "popularity.desc";
    const catGenre = String(state.catGenre ?? catalogCache?.genre ?? "");
    const nextPage = (Number(state.catalogPage || catalogCache?.page) || 1) + 1;
    try {
      const res = await fetchCatalogResults({
        kind: catKind,
        sort: catSort,
        genre: catGenre,
        provider: catProvider,
        page: nextPage,
      });
      const seenIds = new Set(existing.map((it) => it.id));
      const added = res.items.filter((it) => it && !seenIds.has(it.id));
      const catalogHasMore = added.length > 0 && res.hasMore && existing.length + added.length < CATALOG_MAX_ITEMS;
      const merged = writeCatalogCache({
        kind: catKind,
        provider: catProvider,
        sort: catSort,
        genre: catGenre,
        page: nextPage,
        hasMore: catalogHasMore,
        items: [...existing, ...added],
      });
      const finalHasMore = catalogHasMore && merged.length < CATALOG_MAX_ITEMS;
      return {
        state: compactScreenState(state, {
          catalogPage: nextPage,
          catalogHasMore: finalHasMore,
        }),
        ...(!finalHasMore
          ? {
              toast: {
                text: pickText("No hay más que mostrar.", "No more to show.", lang),
                role: "info",
              },
            }
          : {}),
      };
    } catch {
      return {
        toast: {
          text: pickText("No se pudieron cargar más títulos.", "Could not load more titles.", lang),
          role: "warning",
        },
      };
    }
  }

  if (name === "filterGenres") {
    return {
      state: compactScreenState(state, {
        genreFilter: typeof value === "string" ? value : "",
      }),
    };
  }

  if (name === "loadCalendar") {
    try {
      const cal = await fetchCalendarDays(0);
      writeCalendarCache(cal.days, { week: cal.week, hasMore: cal.hasMore });
      return {
        state: compactScreenState(state, {
          nav: "calendar",
          calendarWeek: cal.week,
          calendarHasMore: cal.hasMore,
        }),
      };
    } catch {
      return {
        toast: {
          text: pickText("No se pudo cargar el calendario.", "Could not load calendar.", lang),
          role: "warning",
        },
      };
    }
  }

  if (name === "loadMoreCalendar") {
    const existing = readCalendarCache(state);
    const meta = readCalendarMeta(state);
    const currentWeek = meta.week;
    const effectiveHasMore = meta.hasMore;
    if (effectiveHasMore === false || currentWeek >= MAX_CALENDAR_WEEK || existing.length >= MAX_CALENDAR_DAYS) {
      return {
        state: compactScreenState(state, { calendarHasMore: false }),
        toast: {
          text: pickText("No hay más que mostrar.", "No more to show.", lang),
          role: "info",
        },
      };
    }
    const nextWeek = currentWeek + 1;
    try {
      const cal = await fetchCalendarDays(nextWeek);
      const seenDates = new Set(existing.map((d) => String(d?.isoDate || d?.date || "").trim()).filter(Boolean));
      const addedDays = cal.days.filter((d) => {
        const key = String(d?.isoDate || d?.date || "").trim();
        if (key && seenDates.has(key)) return false;
        if (key) seenDates.add(key);
        return Array.isArray(d?.items) && d.items.length > 0;
      });
      const preliminaryHasMore =
        addedDays.length > 0 && cal.hasMore && cal.week < MAX_CALENDAR_WEEK && existing.length + addedDays.length < MAX_CALENDAR_DAYS;
      const merged = writeCalendarCache([...existing, ...addedDays], {
        week: cal.week,
        hasMore: preliminaryHasMore,
      });
      const calendarHasMore = preliminaryHasMore && merged.length < MAX_CALENDAR_DAYS;
      return {
        state: compactScreenState(state, {
          calendarWeek: cal.week,
          calendarHasMore,
        }),
        ...(!calendarHasMore
          ? {
              toast: {
                text: pickText("No hay más que mostrar.", "No more to show.", lang),
                role: "info",
              },
            }
          : {}),
      };
    } catch (err) {
      if (err?.code === "not_found") {
        return {
          state: compactScreenState(state, { calendarHasMore: false }),
          toast: {
            text: pickText("No hay más que mostrar.", "No more to show.", lang),
            role: "info",
          },
        };
      }
      return {
        state: compactScreenState(state, { calendarHasMore: false }),
        toast: {
          text: pickText(
            "No hay más que mostrar por el momento.",
            "No more to show right now.",
            lang
          ),
          role: "info",
        },
      };
    }
  }

  if (name === "settingsUpdated") {
    return {
      state: compactScreenState(state, {
        noticeText: pickText("Preferencias guardadas.", "Preferences saved.", lang),
      }),
    };
  }

  if (name === "openShare") {
    let shareTarget = null;
    if (typeof arg === "string" && arg.length > 0) {
      const segs = arg.split("|");
      if (segs[0]) {
        shareTarget = {
          title: segs[0],
          kind: segs[1] === "series" ? "series" : "movie",
          tmdbId: segs[2] ? Number(segs[2]) : undefined,
        };
      }
    }
    const defaultText = buildDefaultShareText(shareTarget, lang);
    return {
      state: compactScreenState(state, { shareTarget }),
      ui: [
        { set: { key: "share_text", value: defaultText } },
        { open: SHARE_SHEET_KEY },
      ],
    };
  }

  if (name === "sendShare") {
    return handleSendShare({
      state,
      value,
      titleItem: state.shareTarget || null,
      installed,
      lang,
    });
  }

  if (name === "back") {
    return { go: { close: true } };
  }

  return {};
}
