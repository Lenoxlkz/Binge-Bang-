export const PLUGIN_NAME = "BingeBang";
export const SOCIAL_REPO = "kinotvapp/kino-social";

export const BASE_URL = "https://bingebang.sx";
export const BINGEAPI_BASE = "https://bingeapi.st";
export const OPENSUBTITLES_BASE = "https://rest.opensubtitles.org";
export const TMDB_IMG_BASE = "https://image.tmdb.org/t/p";

export const DEFAULT_UA =
  "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

export const STORAGE_SEARCH_TOKEN_KEY = "bb_search_token_v1";
export const STORAGE_SESSION_COOKIE_KEY = "bb_session_cookie_v1";
export const STORAGE_SESSION_UA_KEY = "bb_session_ua_v1";
export const STORAGE_VERIFIED_PAGE_KEY = "bb_verified_play_page_v1";
export const STORAGE_PLAY_TICKET_KEY = "bb_play_ticket_v1";
export const STORAGE_HOME_CACHE_KEY = "bb_screen_home_cache_v3";
export const STORAGE_CATALOG_CACHE_KEY = "bb_screen_catalog_v2";
export const STORAGE_CALENDAR_CACHE_KEY = "bb_screen_calendar_v2";
export const STORAGE_SEARCH_CACHE_KEY = "bb_screen_search_v2";
export const STORAGE_DETAIL_CACHE_KEY = "bb_screen_detail_v2";
export const VISUAL_COOKIE_NAMES = [
  "cf_clearance",
  "__cf_bm",
  "_cfuvid",
  "cf_chl_rc_i",
  "cf_chl_rc_ni",
  "cf_chl_rc_m",
  "bb_session",
  "bb_gate",
  "bb_player",
  "bb_token",
  "bb_csrf",
  "bb_tz",
  "session",
  "connect.sid",
];

export const GENRES = [
  { id: 28, es: "Acción", en: "Action", kino: "accion" },
  { id: 12, es: "Aventura", en: "Adventure", kino: "accion" },
  { id: 16, es: "Animación", en: "Animation", kino: "animacion" },
  { id: 35, es: "Comedia", en: "Comedy", kino: "comedia" },
  { id: 80, es: "Crimen", en: "Crime", kino: "crimen" },
  { id: 99, es: "Documental", en: "Documentary", kino: "documentales" },
  { id: 18, es: "Drama", en: "Drama", kino: "drama" },
  { id: 10751, es: "Familiar", en: "Family", kino: "infantil" },
  { id: 14, es: "Fantasía", en: "Fantasy", kino: "fantasia" },
  { id: 36, es: "Historia", en: "History", kino: "drama" },
  { id: 27, es: "Terror", en: "Horror", kino: "terror" },
  { id: 10402, es: "Música", en: "Music", kino: "musica" },
  { id: 9648, es: "Misterio", en: "Mystery", kino: "suspenso" },
  { id: 10749, es: "Romance", en: "Romance", kino: "romance" },
  { id: 878, es: "Ciencia ficción", en: "Sci-Fi", kino: "ciencia-ficcion" },
  { id: 10770, es: "Película de TV", en: "TV Movie", kino: "peliculas" },
  { id: 53, es: "Suspenso", en: "Thriller", kino: "suspenso" },
  { id: 10752, es: "Guerra", en: "War", kino: "accion" },
  { id: 37, es: "Western", en: "Western", kino: "clasicos" },
  { id: 10759, es: "Acción y Aventura", en: "Action & Adventure", kino: "accion" },
  { id: 10765, es: "Ciencia ficción y Fantasía", en: "Sci-Fi & Fantasy", kino: "ciencia-ficcion" },
];

export const PROVIDERS = [
  { slug: "", labelEs: "Todas las plataformas", labelEn: "All platforms" },
  { slug: "netflix", labelEs: "Netflix", labelEn: "Netflix" },
  { slug: "prime-video", labelEs: "Prime Video", labelEn: "Prime Video" },
  { slug: "disney-plus", labelEs: "Disney+", labelEn: "Disney+" },
  { slug: "hbo-max", labelEs: "Max / HBO", labelEn: "HBO Max" },
  { slug: "apple-tv-plus", labelEs: "Apple TV+", labelEn: "Apple TV+" },
  { slug: "paramount-plus", labelEs: "Paramount+", labelEn: "Paramount+" },
  { slug: "hulu", labelEs: "Hulu", labelEn: "Hulu" },
  { slug: "peacock", labelEs: "Peacock", labelEn: "Peacock" },
  { slug: "crunchyroll", labelEs: "Crunchyroll", labelEn: "Crunchyroll" },
  { slug: "mgm-plus", labelEs: "MGM+", labelEn: "MGM+" },
];

export const SORTS = [
  { value: "popularity.desc", labelEs: "Más populares", labelEn: "Most popular" },
  { value: "vote_average.desc", labelEs: "Mejor valoradas", labelEn: "Top rated" },
  { value: "date.desc", labelEs: "Más recientes", labelEn: "Newest first" },
  { value: "date_found", labelEs: "Recién agregadas", labelEn: "Recently added" },
  { value: "date.asc", labelEs: "Más antiguas", labelEn: "Oldest first" },
];

export const BINGEAPI_SERVERS = [
  { id: "87", name: "Yildun", quality: "4K" },
  { id: "80", name: "Sirius", quality: "4K" },
  { id: "88", name: "Nashira", quality: "4K" },
  { id: "84", name: "Wezen", quality: "4K" },
  { id: "95", name: "Regulus", quality: "4K" },
  { id: "94", name: "Tarazed", quality: "4K" },
  { id: "85", name: "Markab", quality: "HD" },
  { id: "86", name: "Vega", quality: "HD" },
  { id: "81", name: "Aldebaran", quality: "HD" },
  { id: "93", name: "Mira", quality: "HD" },
  { id: "82", name: "Fomalhaut", quality: "HD" },
  { id: "91", name: "Ogma", quality: "HD" },
  { id: "92", name: "Botein", quality: "HD" },
];

export function isEnglish(lang) {
  const value = String(lang || (typeof kino !== "undefined" && kino.lang) || "es-CO");
  return value.toLowerCase().startsWith("en");
}

export function pickText(es, en, lang) {
  return isEnglish(lang) ? en || es : es || en;
}
