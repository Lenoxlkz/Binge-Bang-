import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildItemId,
  decodeRef,
  detectTurnstileGate,
  encodeRef,
  extractIframeUrlFromText,
  extractPlayableUrlFromText,
  extractSearchTokenFromHtml,
  extractTicketFromHtml,
  isPlayResponseBlocked,
  mapCalendarEpisodeToItem,
  mapToKinoItem,
  sanitizeSlug,
} from "../src/mappers.js";
import { resolve } from "../src/catalog.js";

test("mappers parse slugs, refs, genres, and items accurately", () => {
  assert.equal(sanitizeSlug("/movie/play/inception-2010-uyknsn"), "inception-2010-uyknsn");
  assert.equal(sanitizeSlug("/tv/play/ncis-pmrinu/1/1?ref=home"), "ncis-pmrinu");
  assert.equal(buildItemId("movie", 12), "m-12");
  assert.equal(buildItemId("tv", 34), "s-34");

  const ref = encodeRef(["m", "12", "inception-2010-uyknsn", "27205", "Inception", "2010"]);
  const decoded = decodeRef(ref);
  assert.equal(decoded.kind, "movie");
  assert.equal(decoded.bbId, "12");
  assert.equal(decoded.slug, "inception-2010-uyknsn");
  assert.equal(decoded.tmdbId, 27205);

  const mapped = mapToKinoItem({
    id: 12,
    title: "Inception",
    release_date: "2010-07-16",
    poster_path: "/ljsZTbVsrQSqZgWeep2B1QiDKuh.jpg",
    backdrop_path: "/8ZTVqvKDQ8emSGUEMjsS4yHAwrp.jpg",
    genre_ids: [28, 878],
    vote_average: 8.36,
    play_url: "/movie/play/inception-2010-uyknsn",
  });
  assert.equal(mapped.id, "m-12");
  assert.equal(mapped.kind, "movie");
  assert.equal(mapped.year, 2010);
  assert.equal(mapped.rating, 8.4);
  assert.deepEqual(mapped.genres, ["accion", "ciencia-ficcion"]);

  assert.equal(mapToKinoItem({ id: 99, name: "Someone", media_type: "person" }), null);

  const cal1 = mapCalendarEpisodeToItem({
    episode_id: 26860231,
    show_id: 28537,
    show_name: "Coven Academy",
    show_backdrop: "/mGFtH5pUXDd4hSXUfl8HnHlRWJV.jpg",
    show_url: "/tv/watch/coven-academy-xolvbb",
    still_path: "https://static.tvmaze.com/uploads/images/original_untouched/643/1609855.jpg",
    season: 1,
    episode: 19,
  });
  assert.equal(cal1.id, "s-28537");
  assert.equal(cal1.poster, "https://image.tmdb.org/t/p/w500/mGFtH5pUXDd4hSXUfl8HnHlRWJV.jpg");
  assert.equal(cal1.backdrop, "https://image.tmdb.org/t/p/w1280/mGFtH5pUXDd4hSXUfl8HnHlRWJV.jpg");
  assert.deepEqual(cal1.badges, ["T1·E19"]);
  assert.equal(decodeRef(cal1.ref).slug, "coven-academy-xolvbb");

  assert.equal(isPlayResponseBlocked({ status: 403, headers: {} }, "<html>Just a moment</html>"), true);
});

test("HTML/stream extractors handle Turnstile, tickets, bb-st, m3u8, and embeds", () => {
  assert.equal(detectTurnstileGate("<html><title>Quick check before you watch</title></html>"), true);
  assert.equal(detectTurnstileGate("https://challenges.cloudflare.com/turnstile/v0/api.js"), true);
  assert.equal(detectTurnstileGate("<html><body>Normal player</body></html>"), false);

  assert.equal(
    extractSearchTokenFromHtml('<meta name="bb-st" content="abc123tok">'),
    "abc123tok"
  );
  assert.equal(
    extractTicketFromHtml('<meta name="bb-ticket" content="tkt_98765432109876543210">'),
    "tkt_98765432109876543210"
  );
  assert.equal(
    extractPlayableUrlFromText('{"url":"https://cdn.example.net/master.m3u8?token=xyz"}'),
    "https://cdn.example.net/master.m3u8?token=xyz"
  );
  assert.equal(
    extractIframeUrlFromText('<iframe src="https://bingeapi.st/embed/movie/27205"></iframe>'),
    "https://bingeapi.st/embed/movie/27205"
  );
});

function withMockKino(mockKino, fn) {
  const prev = globalThis.kino;
  globalThis.kino = mockKino;
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      if (prev === undefined) delete globalThis.kino;
      else globalThis.kino = prev;
    });
}

test("resolve rejects Turnstile gate cleanly without calling kino.browser.capture", async () => {
  let browserCalled = false;
  const storageMap = new Map();
  const mockKino = {
    lang: "es-CO",
    config: { get: () => "" },
    storage: {
      get: (k) => storageMap.get(k),
      set: (k, v) => storageMap.set(k, v),
      delete: (k) => storageMap.delete(k),
    },
    error: (code, msg, extra) => Object.assign(new Error(msg), { code, ...extra }),
    browser: {
      capture: async () => {
        browserCalled = true;
        return { url: "https://never.invalid/video.m3u8" };
      },
    },
    fetch: async () => ({
      ok: true,
      status: 200,
      headers: {},
      text: () => '<html><body>Quick check before you watch<script src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script></body></html>',
    }),
  };

  await withMockKino(mockKino, async () => {
    await assert.rejects(
      () => resolve("m|12|inception-2010-uyknsn|27205|Inception|2010"),
      (err) => err.code === "auth_required" && err.message === "turnstile_gate" && err.userMessage.length > 0
    );
    assert.equal(browserCalled, false);
  });
});

test("resolve extracts primary stream, lazy copies, BingeAPI backup, and Spanish subtitles", async () => {
  const storageMap = new Map();
  const mockKino = {
    lang: "es-CO",
    config: {
      get: (k) => (k === "includeSubtitles" ? true : k === "preferredServer" ? "auto" : ""),
    },
    storage: {
      get: (k) => storageMap.get(k),
      set: (k, v) => storageMap.set(k, v),
      delete: (k) => storageMap.delete(k),
    },
    error: (code, msg, extra) => Object.assign(new Error(msg), { code, ...extra }),
    fetch: async (url) => {
      if (url.includes("/movie/play/")) {
        return {
          ok: true,
          status: 200,
          headers: {},
          text: () => '<meta name="bb-ticket" content="tkt_abcdefghijklmnopqrstuvwxyz">',
        };
      }
      if (url.includes("/api/player/env")) {
        return {
          ok: true,
          status: 200,
          headers: { "set-cookie": "bb_session=sess123; Path=/" },
          text: () => '{"ok":true}',
          json: () => ({ ok: true }),
        };
      }
      if (url.includes("/api/player/sources")) {
        return {
          ok: true,
          status: 200,
          headers: {},
          text: () => "[]",
          json: () => ({
            sources: [
              { label: "Yildun 4K", src: "src_1" },
              { label: "Sirius 4K", src: "src_2" },
            ],
          }),
        };
      }
      if (url.includes("/api/player/resolve")) {
        return {
          ok: true,
          status: 200,
          headers: {},
          text: () => '{"url":"https://cdn.bingebang.sx/hls/inception.m3u8"}',
        };
      }
      return { ok: false, status: 404, headers: {}, text: () => "" };
    },
  };

  await withMockKino(mockKino, async () => {
    const out = await resolve("m|12|inception-2010-uyknsn|27205|Inception|2010");
    assert.equal(out.url, "https://cdn.bingebang.sx/hls/inception.m3u8");
    assert.equal(out.mime, "application/x-mpegURL");
    assert.equal(out.label, "Yildun 4K");
    assert.ok(out.alternatives.some((a) => a.label === "Sirius 4K" && a.ref.startsWith("srv|")));
    assert.ok(out.alternatives.some((a) => a.label.includes("BingeAPI") && a.ref.startsWith("bingeapi|")));
  });
});

test("resolve uses cookies:false, preserves Sec-CH-UA, captures iframe from player/resolve, and honors verified HTML fallback", async () => {
  const storageMap = new Map();
  storageMap.set("bb_session_cookie_v1", "cf_clearance=cf_ok_1; bb_session=bb_ok_1");
  storageMap.set(
    "bb_session_ua_v1",
    "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36"
  );
  storageMap.set("bb_verified_play_page_v1", {
    url: "https://bingebang.sx/movie/play/inception-2010-uyknsn",
    html: '<meta name="bb-ticket" content="tkt_verified_html_1234567890">',
  });

  const seenFetchOpts = [];
  let capturedIframeUrl = "";
  const mockKino = {
    lang: "es-CO",
    config: { get: (k) => (k === "includeSubtitles" ? false : "") },
    storage: {
      get: (k) => storageMap.get(k),
      set: (k, v) => storageMap.set(k, v),
      delete: (k) => storageMap.delete(k),
    },
    error: (code, msg, extra) => Object.assign(new Error(msg), { code, ...extra }),
    browser: {
      captureAll: true,
      capture: async (url, opts) => {
        assert.equal(typeof url, "string");
        assert.equal(opts.url, undefined);
        capturedIframeUrl = url;
        return {
          media: [{ url: "https://stream.embedcdn.net/hls/master.m3u8", headers: { Referer: url } }],
          subtitles: [],
          finalUrl: url,
        };
      },
    },
    fetch: async (url, opts = {}) => {
      seenFetchOpts.push({ url, opts });
      if (url.includes("/movie/play/")) {
        return { ok: false, status: 403, headers: {}, text: () => "<html>Just a moment...</html>" };
      }
      if (url.includes("/api/player/env")) {
        return { ok: true, status: 200, headers: {}, text: () => '{"ok":true}' };
      }
      if (url.includes("/api/player/sources")) {
        return {
          ok: true,
          status: 200,
          headers: {},
          text: () => "{}",
          json: () => ({ sources: [{ label: "Yildun Embed", src: "emb_1" }] }),
        };
      }
      if (url.includes("/api/player/resolve")) {
        return {
          ok: true,
          status: 200,
          headers: {},
          text: () => '{"iframe":"https://embed.cdn-example.com/e/xyz"}',
        };
      }
      return { ok: false, status: 404, headers: {}, text: () => "" };
    },
  };

  await withMockKino(mockKino, async () => {
    const out = await resolve("m|12|inception-2010-uyknsn|27205|Inception|2010");
    assert.equal(out.url, "https://stream.embedcdn.net/hls/master.m3u8");
    assert.equal(capturedIframeUrl, "https://embed.cdn-example.com/e/xyz");
    assert.ok(seenFetchOpts.length >= 3);
    for (const entry of seenFetchOpts) {
      assert.equal(entry.opts.cookies, false);
      assert.ok(entry.opts.headers["Sec-CH-UA"].includes('v="140"'));
    }
  });
});

