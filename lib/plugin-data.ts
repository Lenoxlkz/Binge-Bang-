export type ServerQualityFilter = "all" | "4K" | "HD";

export interface BingeServer {
  id: string;
  name: string;
  quality: "4K" | "HD";
  roleEs: string;
  roleEn: string;
  priority: number;
}

export interface PluginCapability {
  key: string;
  apiLevel: "apiVersion 9" | "enhancements 14" | "enhancements 20";
  titleEs: string;
  titleEn: string;
  summaryEs: string;
  summaryEn: string;
}

export interface CompatibilityTier {
  block: string;
  apiVersion: string;
  minKino: string;
  features: string;
  fallbackBehavior: string;
}

export interface VerifyCommand {
  id: string;
  label: string;
  command: string;
  purpose: string;
}

export const BINGE_SERVERS: BingeServer[] = [
  { id: "87", name: "Yildun", quality: "4K", roleEs: "Principal 4K en resolución automática", roleEn: "Primary 4K auto-selected node", priority: 1 },
  { id: "80", name: "Sirius", quality: "4K", roleEs: "Alta tasa de bits 4K / HDR", roleEn: "High-bitrate 4K / HDR mirror", priority: 2 },
  { id: "88", name: "Nashira", quality: "4K", roleEs: "Respaldo rápido 4K", roleEn: "Fast 4K mirror", priority: 3 },
  { id: "84", name: "Wezen", quality: "4K", roleEs: "Nodo secundario 4K", roleEn: "Secondary 4K mirror", priority: 4 },
  { id: "95", name: "Regulus", quality: "4K", roleEs: "Estrenos recientes 4K", roleEn: "Recent releases 4K", priority: 5 },
  { id: "94", name: "Tarazed", quality: "4K", roleEs: "Alternativa 4K", roleEn: "Alternative 4K node", priority: 6 },
  { id: "85", name: "Markab", quality: "HD", roleEs: "Reproducción estable 1080p", roleEn: "Stable 1080p streaming", priority: 7 },
  { id: "86", name: "Vega", quality: "HD", roleEs: "Nodo HD de baja latencia", roleEn: "Low-latency HD node", priority: 8 },
  { id: "81", name: "Aldebaran", quality: "HD", roleEs: "Respaldo BingeAPI HD", roleEn: "BingeAPI HD fallback", priority: 9 },
  { id: "93", name: "Mira", quality: "HD", roleEs: "Respaldo BingeAPI HD", roleEn: "BingeAPI HD fallback", priority: 10 },
  { id: "82", name: "Fomalhaut", quality: "HD", roleEs: "Respaldo BingeAPI HD", roleEn: "BingeAPI HD fallback", priority: 11 },
  { id: "91", name: "Ogma", quality: "HD", roleEs: "Respaldo BingeAPI HD", roleEn: "BingeAPI HD fallback", priority: 12 },
  { id: "92", name: "Botein", quality: "HD", roleEs: "Respaldo BingeAPI HD", roleEn: "BingeAPI HD fallback", priority: 13 },
];

export const PLUGIN_CAPABILITIES: PluginCapability[] = [
  {
    key: "home-catalog",
    apiLevel: "apiVersion 9",
    titleEs: "Inicio, Tendencias y Prioridad 4K",
    titleEn: "Home, Trending and 4K Priority",
    summaryEs: "Filas de películas y series en tendencia, populares y estrenos 4K configurables desde Ajustes.",
    summaryEn: "Trending, popular, and configurable 4K release rows directly on Kino Home.",
  },
  {
    key: "search-bbst",
    apiLevel: "apiVersion 9",
    titleEs: "Búsqueda multi-título con token X-BB-Search",
    titleEn: "Multi-title search with X-BB-Search token",
    summaryEs: "Renovación automática del token bb-st ante respuestas 403 y búsqueda acotada dentro de categorías.",
    summaryEn: "Automatic bb-st token refresh on 403 responses plus scoped search inside categories.",
  },
  {
    key: "episodes-subs",
    apiLevel: "apiVersion 9",
    titleEs: "Temporadas, episodios y subtítulos en español",
    titleEn: "Seasons, episodes and Spanish subtitles",
    summaryEs: "Carga completa de episodios con carátulas HD y pistas en español desde BingeBang y OpenSubtitles.",
    summaryEn: "Full episode loading with HD stills and Spanish subtitle tracks via BingeBang and OpenSubtitles.",
  },
  {
    key: "screen-ui",
    apiLevel: "enhancements 14",
    titleEs: "Pantalla unificada Móvil y Android TV",
    titleEn: "Unified Phone & Android TV Screen",
    summaryEs: "Barra compacta fusionada, 4 destinos (Explorar, Catálogo, Calendario, Ajustes), hoja buscable de géneros y foco TV.",
    summaryEn: "Compact merged AppBar, 4 destinations (Explore, Catalog, Calendar, Settings), searchable genre sheet, and TV focus.",
  },
  {
    key: "visual-browser",
    apiLevel: "enhancements 20",
    titleEs: "Verificación visual de acceso",
    titleEn: "Visual Browser Verification",
    summaryEs: "Abre bingebang.sx en ventana visual para completar Cloudflare Turnstile en redes con VPN sin ocultar captchas.",
    summaryEn: "Opens bingebang.sx visually to clear Cloudflare Turnstile on VPN networks without hidden CAPTCHA bypass.",
  },
  {
    key: "kino-social",
    apiLevel: "enhancements 20",
    titleEs: "Borrador en Kino Social",
    titleEn: "Kino Social Draft Sharing",
    summaryEs: "Prepara un borrador editable en el muro de Kino Social desde el detalle del título, respetando tu confirmación.",
    summaryEn: "Prepares an editable Kino Social wall draft from title details while always requiring your confirmation.",
  },
];

export const COMPATIBILITY_TIERS: CompatibilityTier[] = [
  {
    block: "Base del manifiesto",
    apiVersion: "9",
    minKino: "Kino 0.9.55+",
    features: "home, search, browse, episodes, resolve, download, scopedSearch, textos ES/EN",
    fallbackBehavior: "Versión mínima requerida para instalar el plugin.",
  },
  {
    block: "Pantalla interactiva",
    apiVersion: "enhancements.14",
    minKino: "Kino 0.9.74+",
    features: "screen(), screenEvent(), NavigationBar de 4 pestañas, filtros de catálogo y vista detail",
    fallbackBehavior: "Versiones anteriores ignoran este bloque y usan el catálogo clásico.",
  },
  {
    block: "Navegador visual y Social",
    apiVersion: "enhancements.20",
    minKino: "Kino 0.9.81+ (Social 0.9.84+)",
    features: "kino.visualBrowser.open (verifyAccess), consumes.social (wall.share) y openFrom.routes",
    fallbackBehavior: "Mantiene disponible la cookie manual bb_session en Ajustes.",
  },
];

export const VERIFY_COMMANDS: VerifyCommand[] = [
  {
    id: "build-check",
    label: "Empaquetar y verificar plugin.js",
    command: "npm --prefix kino-plugin run build && npm --prefix kino-plugin run check:built",
    purpose: "Compila src/ en plugin.js con esbuild y confirma determinismo exacto.",
  },
  {
    id: "validate",
    label: "Validar contrato oficial de Kino",
    command: "node kino-plugin/sdk/validate.mjs kino-plugin",
    purpose: "Verifica manifiesto, cobertura bilingüe 24/24, permisos y reglas QuickJS.",
  },
  {
    id: "tests",
    label: "Ejecutar suite de pruebas offline",
    command: "npm --prefix kino-plugin test",
    purpose: "Corre los 12 tests unitarios y la reproducción de fixtures sin depender de red.",
  },
  {
    id: "screen-tv",
    label: "Inspeccionar pantalla en modo TV",
    command: "node kino-plugin/sdk/run.mjs --device tv kino-plugin screen",
    purpose: "Valida el árbol de interfaz y los nodos con foco de control remoto para Android TV.",
  },
];

export const PREVIEW_SAMPLE_TITLES = {
  explore: [
    { id: "m-12", titleEs: "El Origen (Inception)", titleEn: "Inception", year: "2010", rating: "8.4", badge: "4K · Yildun", genreEs: "Ciencia ficción" },
    { id: "m-157336", titleEs: "Interestelar", titleEn: "Interstellar", year: "2014", rating: "8.4", badge: "4K · Sirius", genreEs: "Aventura" },
    { id: "s-1396", titleEs: "Breaking Bad", titleEn: "Breaking Bad", year: "2008", rating: "8.9", badge: "HD · T1-T5", genreEs: "Drama" },
    { id: "m-693134", titleEs: "Dune: Parte Dos", titleEn: "Dune: Part Two", year: "2024", rating: "8.2", badge: "4K · Nashira", genreEs: "Acción" },
  ],
  calendar: [
    { dayEs: "Hoy · America/Bogota", show: "Severance", episode: "T2 · E08", time: "21:00", platform: "Apple TV+" },
    { dayEs: "Mañana · America/Bogota", show: "The Last of Us", episode: "T2 · E04", time: "20:00", platform: "Max / HBO" },
    { dayEs: "Jueves · America/Bogota", show: "Solo Leveling", episode: "T2 · E11", time: "11:30", platform: "Crunchyroll" },
  ],
};

export function filterServers(
  servers: BingeServer[],
  quality: ServerQualityFilter,
  query: string
): BingeServer[] {
  const cleanQuery = query.trim().toLowerCase();
  return servers.filter((srv) => {
    const matchesQuality = quality === "all" || srv.quality === quality;
    const matchesQuery =
      !cleanQuery ||
      srv.name.toLowerCase().includes(cleanQuery) ||
      srv.id.includes(cleanQuery) ||
      srv.roleEs.toLowerCase().includes(cleanQuery);
    return matchesQuality && matchesQuery;
  });
}

export function filterCapabilities(
  capabilities: PluginCapability[],
  levelFilter: string
): PluginCapability[] {
  if (!levelFilter || levelFilter === "all") return capabilities;
  return capabilities.filter((cap) => cap.apiLevel === levelFilter);
}
