import { GENRES, TMDB_IMG_BASE } from "./constants.js";

const GENRE_BY_ID = new Map(GENRES.map((g) => [g.id, g]));

export function sanitizeSlug(pathOrSlug) {
  const raw = String(pathOrSlug || "").trim();
  if (!raw) return "";
  const cleaned = raw.split("?")[0].replace(/^\/+/, "");
  const parts = cleaned.split("/").filter(Boolean);
  if (parts.length >= 3 && (parts[0] === "movie" || parts[0] === "tv")) {
    return parts[2];
  }
  return parts[parts.length - 1] || cleaned;
}

export function buildItemId(kind, bbId) {
  const prefix = kind === "series" || kind === "tv" ? "s" : "m";
  const safe = String(bbId || "").replace(/[^A-Za-z0-9._~-]/g, "");
  return `${prefix}-${safe || "0"}`.slice(0, 128);
}

export function buildEpisodeId(tvId, season, episode) {
  const safeTv = String(tvId || "").replace(/[^A-Za-z0-9._~-]/g, "");
  return `e-${safeTv}-${Number(season) || 1}-${Number(episode) || 1}`.slice(0, 128);
}

export function encodeRef(parts) {
  return parts.map((p) => String(p == null ? "" : p).replace(/\|/g, "")).join("|");
}

export function decodeRef(ref) {
  const raw = String(ref || "").trim();
  if (!raw) return null;
  const segs = raw.split("|");
  const kind = segs[0];
  if (kind === "m") {
    return {
      kind: "movie",
      bbId: segs[1] || "",
      slug: segs[2] || "",
      tmdbId: segs[3] ? Number(segs[3]) : undefined,
      title: segs[4] || "",
      year: segs[5] ? Number(segs[5]) : undefined,
    };
  }
  if (kind === "s") {
    return {
      kind: "series",
      bbId: segs[1] || "",
      slug: segs[2] || "",
      tmdbId: segs[3] ? Number(segs[3]) : undefined,
      title: segs[4] || "",
      year: segs[5] ? Number(segs[5]) : undefined,
    };
  }
  if (kind === "e") {
    return {
      kind: "episode",
      bbId: segs[1] || "",
      slug: segs[2] || "",
      season: Number(segs[3]) || 1,
      episode: Number(segs[4]) || 1,
      tmdbId: segs[5] ? Number(segs[5]) : undefined,
      title: segs[6] || "",
    };
  }
  if (kind === "srv") {
    return {
      kind: "server",
      mediaKind: segs[1] || "movie",
      slug: segs[2] || "",
      season: Number(segs[3]) || 1,
      episode: Number(segs[4]) || 1,
      src: segs[5] || "",
      f: segs[6] || "",
      fn: segs[7] || "",
      label: segs[8] || "Servidor",
    };
  }
  if (kind === "bingeapi") {
    return {
      kind: "bingeapi",
      mediaKind: segs[1] || "movie",
      tmdbId: segs[2] || "",
      season: Number(segs[3]) || 1,
      episode: Number(segs[4]) || 1,
      serverId: segs[5] || "",
    };
  }
  if (/^\d+$/.test(raw)) {
    return { kind: "movie", bbId: raw, slug: "" };
  }
  return null;
}

export function tmdbImageUrl(path, size = "w500") {
  if (!path || typeof path !== "string") return undefined;
  if (path.startsWith("https://")) return path;
  if (path.startsWith("http://")) return path.replace(/^http:\/\//i, "https://");
  const norm = path.startsWith("/") ? path : `/${path}`;
  return `${TMDB_IMG_BASE}/${size}${norm}`;
}

export function mapGenreIds(rawIds, rawGenres) {
  const out = [];
  const seen = new Set();
  if (Array.isArray(rawIds)) {
    for (const id of rawIds) {
      const g = GENRE_BY_ID.get(Number(id));
      if (g && !seen.has(g.kino)) {
        seen.add(g.kino);
        out.push(g.kino);
      }
    }
  }
  if (Array.isArray(rawGenres)) {
    for (const item of rawGenres) {
      const g = GENRE_BY_ID.get(Number(item && item.id));
      if (g && !seen.has(g.kino)) {
        seen.add(g.kino);
        out.push(g.kino);
      }
    }
  }
  return out;
}

export function mapToKinoItem(raw, fallbackKind) {
  if (!raw || typeof raw !== "object") return null;
  const mediaType = raw.media_type || raw._type || fallbackKind || (raw.name && !raw.title ? "tv" : "movie");
  if (mediaType === "person") return null;
  const isSeries = mediaType === "tv" || mediaType === "series";
  const kind = isSeries ? "series" : "movie";
  const bbId = raw.id != null ? String(raw.id) : "";
  if (!bbId) return null;

  const title = String(raw.title || raw.name || raw.original_title || raw.original_name || "").trim();
  if (!title) return null;

  const slug = sanitizeSlug(raw.play_url || raw.url || "");
  const yearNum = Number(raw.year || String(raw.release_date || raw.first_air_date || "").slice(0, 4));
  const year = Number.isFinite(yearNum) && yearNum > 1900 ? yearNum : undefined;
  const poster = tmdbImageUrl(raw.poster_path, "w500");
  const backdrop = tmdbImageUrl(raw.backdrop_path || raw.backdrop_titled_path, "w1280");
  const genres = mapGenreIds(raw.genre_ids, raw.genres);
  const tmdbId = raw.tmdb_id && Number.isFinite(Number(raw.tmdb_id)) ? Number(raw.tmdb_id) : undefined;
  const rating = typeof raw.vote_average === "number" && raw.vote_average > 0
    ? Math.round(raw.vote_average * 10) / 10
    : undefined;

  const ref = encodeRef([
    isSeries ? "s" : "m",
    bbId,
    slug,
    tmdbId || "",
    title.slice(0, 60),
    year || "",
  ]).slice(0, 480);

  const item = {
    id: buildItemId(kind, bbId),
    ref,
    title,
    kind,
  };
  const orig = String(raw.original_title || raw.original_name || "").trim();
  if (orig && orig !== title) item.originalTitle = orig;
  if (year) item.year = year;
  if (poster) item.poster = poster;
  if (backdrop) item.backdrop = backdrop;
  if (raw.overview) item.overview = String(raw.overview).slice(0, 1000);
  if (genres.length) item.genres = genres.slice(0, 6);
  if (rating) item.rating = rating;
  if (tmdbId) item.ids = { tmdb: tmdbId };
  return item;
}

export function mapCalendarEpisodeToItem(ep, dayDate = "") {
  if (!ep || typeof ep !== "object") return null;
  const show = ep?.show && typeof ep.show === "object" ? ep.show : {};
  const seasonNum = Number(ep?.season_number ?? ep?.season ?? show?.season) || 0;
  const episodeNum = Number(ep?.episode_number ?? ep?.episode ?? show?.episode) || 0;
  const rawPoster =
    show?.poster_path ||
    ep?.poster_path ||
    show?.show_poster ||
    ep?.show_poster ||
    ep?.show_backdrop ||
    show?.backdrop_path ||
    ep?.still_path ||
    show?.still_path ||
    "";
  const rawBackdrop =
    show?.backdrop_path ||
    ep?.show_backdrop ||
    ep?.backdrop_path ||
    ep?.still_path ||
    show?.still_path ||
    rawPoster;

  const item = mapToKinoItem(
    {
      ...show,
      id: show?.id || ep?.tv_id || ep?.show_id || ep?.id,
      name: show?.name || show?.title || ep?.show_name || ep?.name,
      poster_path: rawPoster || undefined,
      backdrop_path: rawBackdrop || undefined,
      media_type: "tv",
      play_url: show?.play_url || ep?.play_url || show?.show_url || ep?.show_url,
      overview: show?.overview || ep?.overview,
      first_air_date: show?.first_air_date || ep?.air_date,
    },
    "series"
  );
  if (!item) return null;

  if (seasonNum > 0 && episodeNum > 0) {
    item.badges = [`T${seasonNum}·E${episodeNum}`];
    item.calSeason = seasonNum;
    item.calEpisode = episodeNum;
  } else if (dayDate) {
    item.badges = [String(dayDate)];
  }
  return item;
}

export function detectTurnstileGate(html, status = 200, headers = {}) {
  const cfMitigated = String(headers?.["cf-mitigated"] || headers?.["Cf-Mitigated"] || "").toLowerCase();
  if (cfMitigated === "challenge") return true;
  if (status === 403 || status === 503) {
    if (!html || typeof html !== "string") return true;
    const low = html.toLowerCase();
    if (
      low.includes("cloudflare") ||
      low.includes("cf-chl") ||
      low.includes("cf_chl") ||
      low.includes("turnstile") ||
      low.includes("just a moment") ||
      low.includes("attention required") ||
      low.includes("quick check") ||
      low.includes("enable javascript") ||
      low.includes("access denied")
    ) {
      return true;
    }
    return true;
  }
  if (!html || typeof html !== "string") return false;
  return (
    html.includes("challenges.cloudflare.com/turnstile") ||
    html.includes("Quick check before you watch") ||
    html.includes("/api/player/gate") ||
    html.includes("cdn-cgi/challenge-platform") ||
    html.includes("Just a moment...") ||
    html.includes("cf_chl_opt") ||
    html.includes("cf-turnstile") ||
    html.includes("Checking if the site connection is secure")
  );
}

export function isPlayResponseBlocked(res, html) {
  if (!res) return false;
  return detectTurnstileGate(html, res.status, res.headers);
}

export function extractTicketFromHtml(html) {
  if (!html || typeof html !== "string") return "";
  const specificPatterns = [
    /<meta\b(?=[^>]*\bname=["'](?:x-)?bb-ticket["'])(?=[^>]*\bcontent=["']([^"']{8,1024})["'])[^>]*>/i,
    /<meta[^>]+name=["']bb-ticket["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']bb-ticket["']/i,
    /["'](?:x-bb-ticket|bb-ticket|bbTicket|playerTicket)["']\s*:\s*["']([A-Za-z0-9._~+/=-]{16,1024})["']/i,
    /\b(?:bbTicket|playerTicket)\s*[:=]\s*["']([A-Za-z0-9._~+/=-]{16,1024})["']/i,
    /data-bb-ticket=["']([A-Za-z0-9._~+/=-]{16,1024})["']/i,
  ];
  for (const re of specificPatterns) {
    const m = re.exec(html);
    if (m && m[1]) return m[1];
  }
  const withoutDownloadCfg = html.replace(/<script\b[^>]*data-download-config[^>]*>[\s\S]*?<\/script>/gi, "");
  const genericPatterns = [
    /["']ticket["']\s*:\s*["']([A-Za-z0-9._~+/=-]{16,1024})["']/i,
    /\bticket\s*[:=]\s*["']([A-Za-z0-9._~+/=-]{16,1024})["']/i,
    /data-ticket=["']([A-Za-z0-9._~+/=-]{16,1024})["']/i,
  ];
  for (const re of genericPatterns) {
    const m = re.exec(withoutDownloadCfg);
    if (m && m[1]) return m[1];
  }
  return "";
}

export function extractTicketFromHeaders(headers) {
  if (!headers || typeof headers !== "object") return "";
  for (const [k, v] of Object.entries(headers)) {
    if (String(k || "").trim().toLowerCase() === "x-bb-ticket" && typeof v === "string") {
      const val = v.trim();
      if (val.length >= 16 && val.length <= 1024) return val;
    }
  }
  return "";
}

export function extractTicketFromCapturedRequests(requests) {
  if (!Array.isArray(requests)) return "";
  for (const req of requests) {
    if (!req || typeof req.url !== "string" || !req.url.includes("/api/player/")) continue;
    const t = extractTicketFromHeaders(req.headers);
    if (t) return t;
  }
  for (const req of requests) {
    if (!req) continue;
    const t = extractTicketFromHeaders(req.headers);
    if (t) return t;
  }
  return "";
}

export function extractSearchTokenFromHtml(html) {
  if (!html || typeof html !== "string") return "";
  const m1 = /<meta[^>]+name=["']bb-st["'][^>]+content=["']([^"']+)["']/i.exec(html);
  if (m1 && m1[1]) return m1[1];
  const m2 = /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']bb-st["']/i.exec(html);
  return m2 && m2[1] ? m2[1] : "";
}

function isDirectMediaUrl(url) {
  if (typeof url !== "string" || !url.startsWith("https://")) return false;
  if (/\.html?(?:\?|$)/i.test(url)) return false;
  return (
    /\.(?:m3u8|mpd|mp4)(?:\?|$)/i.test(url) ||
    /\/hls\//i.test(url) ||
    /\/stream(?:\?|\/|$)/i.test(url) ||
    /master\.txt(?:\?|$)/i.test(url) ||
    /workers\.dev\/[^\s"'`<>\\]+\.txt(?:\?|$)/i.test(url)
  );
}

export function extractPlayableUrlFromText(text) {
  if (!text || typeof text !== "string") return "";
  const trimmed = text.trim();
  if (trimmed.startsWith("https://") && !trimmed.includes("\n") && isDirectMediaUrl(trimmed.split(/\s+/)[0])) {
    return trimmed.split(/\s+/)[0];
  }
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const data = JSON.parse(trimmed);
      const candidates = [
        data?.stream,
        data?.hls,
        data?.playlist,
        data?.file,
        data?.url,
        data?.src,
        data?.source?.url,
        data?.data?.url,
        data?.data?.stream,
        Array.isArray(data?.sources) ? data.sources[0]?.url || data.sources[0]?.file : null,
      ];
      for (const c of candidates) {
        if (typeof c === "string" && isDirectMediaUrl(c)) return c;
      }
    } catch {
      // fall through to regex scan
    }
  }
  const m =
    /https:\/\/[^\s"'`<>\\]+(?:\.(?:m3u8|mpd|mp4)|master\.txt|workers\.dev\/[^\s"'`<>\\]+\.txt)(?:\?[^\s"'`<>\\]*)?/i.exec(
      text
    );
  return m && !/\.html?(?:\?|$)/i.test(m[0]) ? m[0] : "";
}

export function extractIframeUrlFromText(text) {
  if (!text || typeof text !== "string") return "";
  const trimmed = text.trim();
  if (trimmed.startsWith("https://") && !trimmed.includes("\n") && !isDirectMediaUrl(trimmed.split(/\s+/)[0])) {
    return trimmed.split(/\s+/)[0];
  }
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const data = JSON.parse(trimmed);
      const candidates = [
        data?.embed,
        data?.iframe,
        data?.player,
        data?.url,
        data?.redirect,
        data?.link,
        data?.data?.embed,
        data?.data?.iframe,
        data?.data?.url,
      ];
      for (const c of candidates) {
        if (typeof c === "string" && c.startsWith("https://") && !isDirectMediaUrl(c)) {
          return c;
        }
      }
    } catch {
      // plain html/text
    }
  }
  const m = /<iframe[^>]+src=["'](https:\/\/[^"']+)["']/i.exec(text);
  return m ? m[1] : "";
}
