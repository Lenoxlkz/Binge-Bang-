import {
  BASE_URL,
  GENRES,
  PLUGIN_NAME,
  PROVIDERS,
  SOCIAL_REPO,
  SORTS,
  pickText,
} from "./constants.js";
import { apiGetJson, getStoredSessionCookie } from "./client.js";
import { decodeRef, encodeRef, mapToKinoItem, tmdbImageUrl } from "./mappers.js";
import {
  SHARE_SHEET_KEY,
  buildDefaultShareText,
  buildShareSheet,
  handleSendShare,
} from "./share.js";

const GENRE_SHEET_KEY = "genre_sheet";
const SCREEN_CACHE_KEY = "bb_screen_home_cache_v1";

function trimItemForState(item) {
  if (!item || typeof item !== "object") return null;
  const out = {
    id: item.id,
    ref: item.ref,
    title: item.title,
    kind: item.kind,
  };
  if (item.year) out.year = item.year;
  if (item.poster) out.poster = item.poster;
  if (item.backdrop) out.backdrop = item.backdrop;
  if (item.rating) out.rating = item.rating;
  if (item.ids) out.ids = item.ids;
  if (Array.isArray(item.genres) && item.genres.length) out.genres = item.genres.slice(0, 3);
  if (Array.isArray(item.badges) && item.badges.length) out.badges = item.badges.slice(0, 2);
  return out;
}

function mapStateItems(rawList, fallbackKind, limit = 16) {
  const arr = Array.isArray(rawList) ? rawList : [];
  const out = [];
  const seen = new Set();
  for (const r of arr) {
    const item = mapToKinoItem(r, fallbackKind);
    if (item && !seen.has(item.id)) {
      seen.add(item.id);
      out.push(trimItemForState(item));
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
  if (typeof args.q === "string") out.q = args.q.slice(0, 120);
  if (typeof args.tab === "string" && ["explore", "catalog", "calendar", "settings"].includes(args.tab)) {
    out.tab = args.tab;
  }
  return out;
}

async function fetchExploreBundle() {
  const [movRes, tvRes, f4kRes] = await Promise.allSettled([
    apiGetJson("/api/list/trending_movie_week?page=1", { referer: `${BASE_URL}/`, timeoutMs: 8000 }),
    apiGetJson("/api/list/trending_tv_week?page=1", { referer: `${BASE_URL}/`, timeoutMs: 8000 }),
    apiGetJson("/api/list/movie_4k?page=1", { referer: `${BASE_URL}/`, timeoutMs: 8000 }),
  ]);

  return {
    trendingMovies: movRes.status === "fulfilled" ? mapStateItems(movRes.value?.results, "movie", 14) : [],
    trendingTv: tvRes.status === "fulfilled" ? mapStateItems(tvRes.value?.results, "series", 14) : [],
    movies4k: f4kRes.status === "fulfilled" ? mapStateItems(f4kRes.value?.results, "movie", 12) : [],
  };
}

async function fetchCatalogResults({ kind, sort, genre, provider, page = 1 }) {
  const k = kind === "series" || kind === "tv" ? "tv" : "movie";
  const cleanProvider = provider && provider !== "all" ? provider : "";
  const qs = [
    `page=${Math.max(1, Number(page) || 1)}`,
    `sort=${encodeURIComponent(sort || "popularity.desc")}`,
    genre ? `genre=${encodeURIComponent(genre)}` : "",
    cleanProvider ? `provider=${encodeURIComponent(cleanProvider)}` : "",
  ]
    .filter(Boolean)
    .join("&");

  const data = await apiGetJson(`/api/discover/${k}?${qs}`, {
    referer: `${BASE_URL}/explore`,
    timeoutMs: 10000,
  });
  return {
    items: mapStateItems(data?.results, k, 18),
    hasMore: Number(data?.total_pages || 1) > Number(page || 1),
  };
}

async function fetchCalendarDays() {
  const data = await apiGetJson("/api/tv/calendar?tz=America/Bogota", {
    referer: `${BASE_URL}/`,
    timeoutMs: 9000,
  });
  const days = Array.isArray(data?.days) ? data.days : [];
  return days.slice(0, 7).map((d) => ({
    date: String(d?.date || ""),
    items: (Array.isArray(d?.episodes) ? d.episodes : []).slice(0, 10).map((ep) => {
      const show = ep?.show || ep;
      const item = mapToKinoItem(
        {
          ...show,
          id: show?.id || ep?.tv_id || ep?.show_id,
          name: show?.name || show?.title || ep?.show_name,
          poster_path: show?.poster_path || ep?.poster_path,
          media_type: "tv",
          play_url: show?.play_url || ep?.play_url,
        },
        "series"
      );
      if (!item) return null;
      const tag =
        ep?.season_number && ep?.episode_number
          ? `T${ep.season_number}·E${ep.episode_number}`
          : "";
      if (tag) item.badges = [tag];
      return trimItemForState(item);
    }).filter(Boolean),
  })).filter((d) => d.items.length > 0);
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
  return {
    ...trimItemForState(mapped),
    overview: String(raw?.overview || "").slice(0, 600),
    tmdbId: mapped.ids?.tmdb,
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
          go: {
            title: {
              ref: hero.ref,
              kind: hero.kind,
              id: hero.id,
              title: hero.title,
            },
          },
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
      items: data.searchResults.slice(0, 15),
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
      title: "Estrenos en 4K",
      titleEn: "4K Releases",
      ref: "list:movie_4k",
      items: m4k.slice(0, 12),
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
      items: movies.slice(0, 12),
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
      items: tv.slice(0, 12),
    });
  }

  return nodes;
}

function buildCatalogBody({ data, loading, device, lang }) {
  const isTv = device === "tv";
  const kind = data.catKind || "movie";
  const provider = data.catProvider || "all";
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
      text: "Toca «Aplicar filtros» para consultar títulos por plataforma y género.",
      textEn: "Tap «Apply filters» to query titles by platform and genre.",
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

  nodes.push({
    type: "titleGrid",
    key: "catalog_grid",
    columns: isTv ? 5 : 3,
    items: items.slice(0, 18),
  });

  if (data.catalogHasMore) {
    nodes.push({ type: "Spacer", height: 16 });
    nodes.push({
      type: "TextButton",
      labelText: "Cargar más",
      labelTextEn: "Load more",
      icon: "expand_more",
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
    nodes.push({
      type: "titleRail",
      key: `cal_day_${i}`,
      title: day.date || "Próximamente",
      items: day.items.slice(0, isTv ? 10 : 8),
    });
    if (i < days.length - 1) nodes.push({ type: "Spacer", height: 16 });
  }

  return nodes;
}

function buildSettingsBody({ data, installed, lang }) {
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
            : "Modo directo activo. Si usas VPN y el servidor pide verificación, abre la ventana visual abajo.",
          textEn: hasCookie
            ? "Verified session saved for direct playback."
            : "Direct mode active. If a VPN triggers verification, use the visual window below.",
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
    ...filtered.slice(0, 22).map((g) => ({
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
    bodyChildren.push({
      type: "heroCard",
      key: "detail_hero",
      title: detail.title,
      text: [detail.year, detail.rating ? `★ ${detail.rating}` : ""].filter(Boolean).join(" · ") || "BingeBang",
      ...(detail.backdrop || detail.poster ? { image: detail.backdrop || detail.poster } : {}),
      buttons: [
        {
          type: "ElevatedButton",
          labelText: "Abrir título",
          labelTextEn: "Open title",
          icon: "play",
          autofocus: isTv,
          onPressed: {
            go: {
              title: {
                ref: detail.ref,
                kind: detail.kind,
                id: detail.id,
                title: detail.title,
              },
            },
          },
        },
        {
          type: "TextButton",
          labelText: "Compartir",
          labelTextEn: "Share",
          icon: "share",
          onPressed: {
            event: "openShare",
            arg: encodeRef([detail.title, detail.kind, detail.tmdbId || ""]),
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
    let detail = state.detail || null;
    if (!detail && (routeArgs.bbId || routeArgs.q)) {
      try {
        detail = await fetchDetailByArgs(routeArgs);
      } catch {
        detail = null;
      }
    }
    return buildDetailTree({ detail, routeArgs, device, lang, state });
  }

  let nextState = { ...state };
  if (!nextState.nav && routeArgs.tab) nextState.nav = routeArgs.tab;

  if (!nextState.loaded) {
    let cached = null;
    try {
      cached = kino.storage.get(SCREEN_CACHE_KEY);
    } catch {
      cached = null;
    }
    if (cached && typeof cached === "object") {
      nextState = { ...cached, ...nextState, loaded: true };
    } else {
      try {
        const bundle = await fetchExploreBundle();
        nextState = { ...nextState, ...bundle, loaded: true };
        try {
          kino.storage.set(SCREEN_CACHE_KEY, bundle, { ttlMs: 5 * 60 * 1000 });
        } catch {
          // cache optional
        }
      } catch {
        // Muestra estado vacío o recargable sin fallar la pantalla
      }
    }
  }

  return buildMainTree({
    data: nextState,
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
  const device = event?.device || "phone";
  const installed = event?.installed || {};
  const state = event?.state && typeof event.state === "object" ? { ...event.state } : {};
  const routeName = event?.route?.name || "main";
  const routeArgs = normalizeRouteArgs(event?.route?.args);

  if (name === "open") {
    if (routeName === "detail") {
      try {
        const detail = await fetchDetailByArgs(routeArgs);
        return { state: { ...state, detail, loaded: true } };
      } catch {
        return { state: { ...state, loaded: true } };
      }
    }

    try {
      const bundle = await fetchExploreBundle();
      try {
        kino.storage.set(SCREEN_CACHE_KEY, bundle, { ttlMs: 5 * 60 * 1000 });
      } catch {
        // ignore
      }
      return {
        state: {
          ...state,
          nav: routeArgs.tab || state.nav || "explore",
          ...bundle,
          loaded: true,
        },
      };
    } catch {
      return {
        state: {
          ...state,
          nav: routeArgs.tab || state.nav || "explore",
          loaded: true,
        },
      };
    }
  }

  if (name === "reload") {
    try {
      const bundle = await fetchExploreBundle();
      return {
        state: { ...state, ...bundle, loaded: true },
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
    const next = { ...state, nav: dest };

    if (dest === "catalog" && (!Array.isArray(next.catalogItems) || next.catalogItems.length === 0)) {
      try {
        const res = await fetchCatalogResults({
          kind: next.catKind || "movie",
          sort: next.catSort || "popularity.desc",
          genre: next.catGenre || "",
          provider: next.catProvider || "",
          page: 1,
        });
        next.catalogItems = res.items;
        next.catalogPage = 1;
        next.catalogHasMore = res.hasMore;
      } catch {
        next.catalogItems = [];
      }
    }

    if (dest === "calendar" && (!Array.isArray(next.calendarDays) || next.calendarDays.length === 0)) {
      try {
        next.calendarDays = await fetchCalendarDays();
      } catch {
        next.calendarDays = [];
      }
    }

    return { state: next };
  }

  if (name === "submitSearch") {
    const qText = String(
      (typeof value === "string" ? value : state.inputs?.explore_search_input) || ""
    ).trim();
    if (!qText) {
      return { state: { ...state, searchResults: [], searchEmpty: false } };
    }
    try {
      const res = await apiGetJson(`/api/search/multi?query=${encodeURIComponent(qText)}&page=1`, {
        isSearch: true,
        referer: `${BASE_URL}/`,
        timeoutMs: 10000,
      });
      const items = mapStateItems(res?.results, "movie", 15);
      return {
        state: {
          ...state,
          searchResults: items,
          searchEmpty: items.length === 0,
        },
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
    return {
      ui: [{ clear: "explore_search_input" }],
      state: { ...state, searchResults: [], searchEmpty: false },
    };
  }

  if (name === "catChange" || name === "loadCatalog" || name === "pickGenre") {
    const inputs = state.inputs || {};
    const catKind = inputs.cat_kind || state.catKind || "movie";
    const catProvider = inputs.cat_provider ?? state.catProvider ?? "";
    const catSort = inputs.cat_sort || state.catSort || "popularity.desc";
    const catGenre = name === "pickGenre" ? String(arg || "") : (state.catGenre || "");

    try {
      const res = await fetchCatalogResults({
        kind: catKind,
        sort: catSort,
        genre: catGenre,
        provider: catProvider,
        page: 1,
      });
      return {
        state: {
          ...state,
          nav: "catalog",
          catKind,
          catProvider,
          catSort,
          catGenre,
          catalogItems: res.items,
          catalogPage: 1,
          catalogHasMore: res.hasMore,
        },
      };
    } catch {
      return {
        state: {
          ...state,
          nav: "catalog",
          catKind,
          catProvider,
          catSort,
          catGenre,
        },
        toast: {
          text: pickText("No se pudo actualizar el catálogo.", "Could not refresh catalog.", lang),
          role: "warning",
        },
      };
    }
  }

  if (name === "loadMoreCatalog") {
    const nextPage = (Number(state.catalogPage) || 1) + 1;
    try {
      const res = await fetchCatalogResults({
        kind: state.catKind || "movie",
        sort: state.catSort || "popularity.desc",
        genre: state.catGenre || "",
        provider: state.catProvider || "",
        page: nextPage,
      });
      const existing = Array.isArray(state.catalogItems) ? state.catalogItems : [];
      const merged = [...existing, ...res.items].slice(0, 36);
      return {
        state: {
          ...state,
          catalogItems: merged,
          catalogPage: nextPage,
          catalogHasMore: res.hasMore && merged.length < 36,
        },
      };
    } catch {
      return {};
    }
  }

  if (name === "filterGenres") {
    return {
      state: {
        ...state,
        genreFilter: typeof value === "string" ? value : "",
      },
    };
  }

  if (name === "loadCalendar") {
    try {
      const days = await fetchCalendarDays();
      return { state: { ...state, nav: "calendar", calendarDays: days } };
    } catch {
      return {
        toast: {
          text: pickText("No se pudo cargar el calendario.", "Could not load calendar.", lang),
          role: "warning",
        },
      };
    }
  }

  if (name === "settingsUpdated") {
    return {
      state: {
        ...state,
        noticeText: pickText("Preferencias guardadas.", "Preferences saved.", lang),
      },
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
      state: { ...state, shareTarget },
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
