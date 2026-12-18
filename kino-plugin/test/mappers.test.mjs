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
  extractTicketFromCapturedRequests,
  extractTicketFromHeaders,
  extractTicketFromHtml,
  isPlayResponseBlocked,
  mapCalendarEpisodeToItem,
  mapToKinoItem,
  sanitizeSlug,
} from "../src/mappers.js";
import { browse, resolve } from "../src/catalog.js";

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

function createRealStorage(map = new Map()) {
  return {
    get: (k) => map.get(k),
    set: (k, v) => map.set(k, String(v)),
    remove: (k) => map.delete(k),
  };
}

test("resolve rejects Turnstile gate cleanly without calling kino.browser.capture", async () => {
  let browserCalled = false;
  const mockKino = {
    lang: "es-CO",
    config: { get: () => "" },
    storage: createRealStorage(),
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

test("resolve calls bare /api/player/sources first, handles workers.dev .txt HLS manifests, lazy copies, and backup", async () => {
  const storageMap = new Map();
  let sourcesBareCalled = false;
  const mockKino = {
    lang: "es-CO",
    config: {
      get: (k) => (k === "includeSubtitles" ? true : k === "preferredServer" ? "auto" : ""),
    },
    storage: createRealStorage(storageMap),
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
      if (url === "https://bingebang.sx/api/player/sources") {
        sourcesBareCalled = true;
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
          text: () => '{"url":"https://abc.uda7w02y.workers.dev/tok123.txt?r=abc"}',
        };
      }
      if (url.includes("workers.dev/tok123.txt")) {
        return {
          ok: true,
          status: 200,
          headers: {},
          text: () => "#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-STREAM-INF:BANDWIDTH=1200000\nseg.m3u8",
        };
      }
      return { ok: false, status: 404, headers: {}, text: () => "" };
    },
  };

  await withMockKino(mockKino, async () => {
    const out = await resolve("m|12|inception-2010-uyknsn|27205|Inception|2010");
    assert.equal(sourcesBareCalled, true);
    assert.equal(out.url, "https://abc.uda7w02y.workers.dev/tok123.txt?r=abc");
    assert.equal(out.mime, "application/x-mpegURL");
    assert.equal(out.label, "Yildun 4K");
    assert.ok(out.alternatives.some((a) => a.label === "Sirius 4K" && a.ref.startsWith("srv|")));
    assert.ok(out.alternatives.some((a) => a.label.includes("BingeAPI") && a.ref.startsWith("bingeapi|")));
  });
});

test("resolve uses cookies:false, preserves Sec-CH-UA, captures iframe from player/resolve, never calls capture on bingebang.sx playUrl, and honors JSON verified HTML fallback", async () => {
  const storageMap = new Map();
  storageMap.set("bb_session_cookie_v1", "cf_clearance=cf_ok_1; bb_session=bb_ok_1");
  storageMap.set(
    "bb_session_ua_v1",
    "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36"
  );
  storageMap.set(
    "bb_verified_play_page_v1",
    JSON.stringify({
      url: "https://bingebang.sx/movie/play/inception-2010-uyknsn",
      html: '<meta name="bb-ticket" content="tkt_verified_html_1234567890">',
    })
  );

  const seenFetchOpts = [];
  let capturedIframeUrl = "";
  const mockKino = {
    lang: "es-CO",
    config: { get: (k) => (k === "includeSubtitles" ? false : "") },
    storage: createRealStorage(storageMap),
    error: (code, msg, extra) => Object.assign(new Error(msg), { code, ...extra }),
    browser: {
      captureAll: true,
      capture: async (url, opts) => {
        assert.equal(typeof url, "string");
        assert.equal(opts.url, undefined);
        assert.ok(!url.includes("bingebang.sx/movie/play/"));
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
      if (url === "https://stream.embedcdn.net/hls/master.m3u8") {
        return {
          ok: true,
          status: 200,
          headers: { "content-type": "application/vnd.apple.mpegurl" },
          text: () => "#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-STREAM-INF:BANDWIDTH=1200000\nchunk.m3u8",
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
      if (entry.url.includes("bingebang.sx")) {
        assert.ok(entry.opts.headers["Sec-CH-UA"].includes('v="140"'));
      }
    }
  });
});

test("resolve avoids hanging capture on bingebang.sx playUrl when no ticket is present on clean 200 page, yet still queries /api/player/sources", async () => {
  const capturedUrls = [];
  let sourcesCalled = false;
  const mockKino = {
    lang: "es-CO",
    config: { get: () => "" },
    storage: createRealStorage(),
    error: (code, msg, extra) => Object.assign(new Error(msg), { code, ...extra }),
    browser: {
      capture: async (url) => {
        capturedUrls.push(url);
        return null;
      },
    },
    fetch: async (url) => {
      if (url.includes("/movie/play/")) {
        return { ok: true, status: 200, headers: {}, text: () => "<html><body>No ticket here</body></html>" };
      }
      if (url.includes("/api/player/sources")) {
        sourcesCalled = true;
        return { ok: true, status: 200, headers: {}, text: () => "[]", json: () => ({ sources: [] }) };
      }
      return { ok: true, status: 200, headers: {}, text: () => '{"ok":true}' };
    },
  };

  await withMockKino(mockKino, async () => {
    await assert.rejects(
      () => resolve("m|12|inception-2010-uyknsn||Inception|2010"),
      (err) => err.code === "unavailable"
    );
    assert.equal(sourcesCalled, true);
    assert.deepEqual(capturedUrls, []);
  });
});

test("resolve succeeds on ticketless 200 play page when /api/player/sources returns valid sources", async () => {
  const mockKino = {
    lang: "es-CO",
    config: { get: () => "" },
    storage: createRealStorage(),
    error: (code, msg, extra) => Object.assign(new Error(msg), { code, ...extra }),
    fetch: async (url) => {
      if (url.includes("/movie/play/")) {
        return { ok: true, status: 200, headers: {}, text: () => "<html><body>Player without inline meta ticket</body></html>" };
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
          json: () => ({ sources: [{ label: "Sirius 4K", src: "src_ticketless" }] }),
        };
      }
      if (url.includes("/api/player/resolve")) {
        return {
          ok: true,
          status: 200,
          headers: {},
          text: () => '{"url":"https://cdn.example.net/hls/ok_master.m3u8"}',
        };
      }
      if (url === "https://cdn.example.net/hls/ok_master.m3u8") {
        return {
          ok: true,
          status: 200,
          headers: {},
          text: () => "#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-STREAM-INF:BANDWIDTH=900000\nchunk.m3u8",
        };
      }
      return { ok: false, status: 404, headers: {}, text: () => "" };
    },
  };

  await withMockKino(mockKino, async () => {
    const out = await resolve("m|12|inception-2010-uyknsn||Inception|2010");
    assert.equal(out.url, "https://cdn.example.net/hls/ok_master.m3u8");
    assert.equal(out.mime, "application/x-mpegURL");
    assert.equal(out.label, "Sirius 4K");
  });
});

test("resolve skips .ts segments, HTML decoy manifests, and non-M3U8 .txt captures in favor of real #EXTM3U, or fails cleanly", async () => {
  const mkMock = (realValid) => ({
    lang: "es-CO",
    config: { get: (k) => (k === "preferredServer" ? "bingeapi" : "") },
    storage: createRealStorage(),
    error: (code, msg, extra) => Object.assign(new Error(msg), { code, ...extra }),
    browser: {
      captureAll: true,
      capture: async () => ({
        media: [
          { url: "https://cdn.bad.net/hls/seg001.ts" },
          { url: "https://bad.workers.dev/fake_master.txt" },
          { url: "https://cdn.bad.net/hls/broken.m3u8" },
        ],
        requests: [
          { url: "https://cdn.good.net/stream/master.m3u8", headers: { Referer: "https://bingeapi.st/" } },
        ],
      }),
    },
    fetch: async (url) => {
      if (url === "https://bad.workers.dev/fake_master.txt") {
        return { ok: true, status: 200, headers: {}, text: () => "<html><body>Blocked decoy</body></html>" };
      }
      if (url === "https://cdn.bad.net/hls/broken.m3u8") {
        return { ok: true, status: 200, headers: { "content-type": "text/html" }, text: () => "<!doctype html><html>404</html>" };
      }
      if (url === "https://cdn.good.net/stream/master.m3u8") {
        if (realValid) {
          return {
            ok: true,
            status: 200,
            headers: {},
            text: () => "#EXTM3U\n#EXT-X-TARGETDURATION:6\nseg0.ts",
          };
        }
        return {
          ok: true,
          status: 200,
          headers: { "content-type": "text/html" },
          text: () => "<html><body>Not a manifest</body></html>",
        };
      }
      return { ok: false, status: 404, headers: {}, text: () => "" };
    },
  });

  await withMockKino(mkMock(true), async () => {
    const out = await resolve("bingeapi|movie|27205|Inception");
    assert.equal(out.url, "https://cdn.good.net/stream/master.m3u8");
    assert.equal(out.mime, "application/x-mpegURL");
  });

  await withMockKino(mkMock(false), async () => {
    await assert.rejects(
      () => resolve("bingeapi|movie|27205|Inception"),
      (err) => err.code === "unavailable"
    );
  });
});

test("browse discover sends genres= (plural), maps movie->tv genre IDs, omits all provider, and keeps pagination open", async () => {
  const seenUrls = [];
  const mockKino = {
    lang: "es-CO",
    config: { get: () => "" },
    storage: createRealStorage(),
    error: (code, msg) => Object.assign(new Error(msg), { code }),
    fetch: async (url) => {
      seenUrls.push(url);
      return {
        ok: true,
        status: 200,
        headers: {},
        text: () => "",
        json: () => ({
          results: Array.from({ length: 12 }, (_, i) => ({
            id: i + 1,
            title: `Item ${i + 1}`,
            poster_path: `/p${i + 1}.jpg`,
            release_date: "2026-01-01",
            play_url: `/movie/play/item-${i + 1}`,
          })),
        }),
      };
    },
  };

  await withMockKino(mockKino, async () => {
    const mRes = await browse("discover:movie:popularity.desc:28:all", "1");
    assert.ok(seenUrls[0].includes("/api/discover/movie?"));
    assert.ok(seenUrls[0].includes("genres=28"));
    assert.ok(!seenUrls[0].includes("genre="));
    assert.ok(!seenUrls[0].includes("provider="));
    assert.equal(mRes.next, "2");

    const tvRes = await browse("discover:tv:popularity.desc:28:8", "1");
    assert.ok(seenUrls[1].includes("/api/discover/tv?"));
    assert.ok(seenUrls[1].includes("genres=10759"));
    assert.ok(seenUrls[1].includes("provider=8"));
    assert.equal(tvRes.next, "2");
  });
});

test("extractTicketFromHtml ignores data-download-config tickets while extracting real player tickets and captured request headers", () => {
  const htmlWithDownloadCfg = `
    <script type="application/json" data-download-config>{"url":"/api/download/links","ticket":"dl_only_ticket_123456789012345"}</script>
    <div>No bb-ticket here</div>
  `;
  assert.equal(extractTicketFromHtml(htmlWithDownloadCfg), "");

  const htmlWithBoth = `${htmlWithDownloadCfg}<meta name="bb-ticket" content="real_player_ticket_9876543210">`;
  assert.equal(extractTicketFromHtml(htmlWithBoth), "real_player_ticket_9876543210");

  assert.equal(
    extractTicketFromHeaders({ "X-BB-Ticket": "hdr_ticket_abcdef1234567890" }),
    "hdr_ticket_abcdef1234567890"
  );
  assert.equal(
    extractTicketFromCapturedRequests([
      { url: "https://other.invalid/track", headers: { "x-bb-ticket": "wrong_ticket_123456789012345" } },
      { url: "https://bingebang.sx/api/player/sources", headers: { "x-bb-ticket": "player_req_ticket_1234567890" } },
    ]),
    "player_req_ticket_1234567890"
  );
});

test("resolve recovers when 200 play page hides dynamic x-bb-ticket and /api/player/sources returns 403, skips malformed .txt, and plays Sirius .m3u8", async () => {
  const storageMap = new Map();
  storageMap.set("bb_session_cookie_v1", "cf_clearance=cf_init_1");
  let captureOptsSeen = null;
  let sawXmlHttpHeader = false;

  const mockKino = {
    lang: "es-CO",
    config: { get: (k) => (k === "includeSubtitles" ? false : k === "preferredServer" ? "auto" : "") },
    storage: createRealStorage(storageMap),
    error: (code, msg, extra) => Object.assign(new Error(msg), { code, ...extra }),
    browser: {
      captureAll: true,
      capture: async (url, opts) => {
        captureOptsSeen = { url, opts };
        assert.equal(url, "https://bingebang.sx/movie/play/inception-2010-uyknsn");
        assert.ok(!opts.match.includes("workers\\.dev"));
        assert.ok(opts.alsoMatch.some((p) => p.includes("workers\\.dev")));
        assert.equal(opts.returnCookiesOnTimeout, true);
        return {
          timedOut: false,
          finalUrl: url,
          userAgent: "Mozilla/5.0 (Linux; Android 14) Chrome/141.0.0.0 Mobile Safari/537.36",
          cookies: { cf_clearance: "cf_refreshed_2", bb_session: "bb_sess_2" },
          media: [{ url: "https://bad.uda7w02y.workers.dev/enc.txt" }],
          requests: [
            {
              url: "https://bingebang.sx/api/player/sources",
              method: "GET",
              headers: { "x-bb-player": "1", "x-bb-ticket": "dyn_ticket_live_12345678901234" },
            },
          ],
          subtitles: [],
        };
      },
    },
    fetch: async (url, opts = {}) => {
      if (url.includes("/api/player/") && opts.headers?.["X-Requested-With"] === "XMLHttpRequest") {
        sawXmlHttpHeader = true;
      }
      if (url.includes("/movie/play/")) {
        return { ok: true, status: 200, headers: {}, text: () => "<html><title>Inception</title><body><div id='player'></div></body></html>" };
      }
      if (url.includes("/api/player/env")) {
        return { ok: true, status: 200, headers: {}, text: () => '{"ok":true}' };
      }
      if (url.includes("/api/player/sources")) {
        const hdrTicket = opts.headers?.["X-BB-Ticket"];
        if (hdrTicket !== "dyn_ticket_live_12345678901234") {
          return { ok: false, status: 403, headers: {}, text: () => '{"ok":false}', json: () => ({ ok: false }) };
        }
        return {
          ok: true,
          status: 200,
          headers: {},
          text: () => "{}",
          json: () => ({
            sources: [
              { label: "Yildun 4K", src: "src_yildun" },
              { label: "Sirius 4K", src: "src_sirius" },
              { label: "Nashira 4K", src: "src_nashira" },
            ],
          }),
        };
      }
      if (url.includes("/api/player/resolve")) {
        if (url.includes("src_yildun")) {
          return { ok: true, status: 200, headers: {}, text: () => '{"url":"https://bad.uda7w02y.workers.dev/enc.txt"}' };
        }
        return { ok: true, status: 200, headers: {}, text: () => '{"url":"https://difox453rub.com/stream2/index.m3u8"}' };
      }
      if (url === "https://bad.uda7w02y.workers.dev/enc.txt") {
        return { ok: true, status: 200, headers: { "content-type": "text/plain" }, text: () => "~'8 YKә_r\u0001encrypted" };
      }
      if (url === "https://difox453rub.com/stream2/index.m3u8") {
        return { ok: true, status: 200, headers: { "content-type": "application/vnd.apple.mpegurl" }, text: () => "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2000000\n1080/index.m3u8" };
      }
      return { ok: false, status: 404, headers: {}, text: () => "" };
    },
  };

  await withMockKino(mockKino, async () => {
    const out = await resolve("m|12|inception-2010-uyknsn|27205|Inception|2010");
    assert.ok(captureOptsSeen !== null);
    assert.equal(sawXmlHttpHeader, false);
    assert.equal(out.url, "https://difox453rub.com/stream2/index.m3u8");
    assert.equal(out.label, "Sirius 4K");
    assert.ok(storageMap.get("bb_session_cookie_v1").includes("cf_clearance=cf_refreshed_2"));
    assert.ok(storageMap.get("bb_play_ticket_v1").includes("dyn_ticket_live_12345678901234"));
    assert.ok(out.alternatives.some((a) => a.label === "Nashira 4K" && a.ref.startsWith("srv|")));
  });
});

test("extractors prioritize .m3u8 over workers.dev .txt decoys and decode contextual/atob tickets", () => {
  const mixedPayload = JSON.stringify({
    sources: [
      { url: "https://abc.uda7w02y.workers.dev/encrypted_chunk.txt?r=1" },
      { url: "https://cdn.example.net/hls/real_master.m3u8?token=ok" },
    ],
  });
  assert.equal(extractPlayableUrlFromText(mixedPayload), "https://cdn.example.net/hls/real_master.m3u8?token=ok");

  const b64Ticket = Buffer.from("tkt_decoded_from_atob_1234567890_abcdefghijklmnopqrstuvwxyz").toString("base64");
  const atobHtml = `<script>fetch("/api/player/sources",{headers:{"X-BB-Ticket":atob("${b64Ticket}")}})</script>`;
  assert.equal(extractTicketFromHtml(atobHtml), "tkt_decoded_from_atob_1234567890_abcdefghijklmnopqrstuvwxyz");

  const ctxHtml = `<script>var s="ok";req.setRequestHeader("X-BB-Ticket","ctx_ticket_val_0123456789_abcdefghijklmnopqrstuvwxyz_0123456789");</script>`;
  assert.equal(extractTicketFromHtml(ctxHtml), "ctx_ticket_val_0123456789_abcdefghijklmnopqrstuvwxyz_0123456789");
});

test("resolve retries play capture without mismatched Chrome auth headers when Pass 1 returns 0 media/requests, and bingeapi omits bingebang UA", async () => {
  const storageMap = new Map();
  storageMap.set("bb_session_cookie_v1", "cf_clearance=chrome_cf_1");
  storageMap.set(
    "bb_session_ua_v1",
    "Mozilla/5.0 (Linux; Android 14) Chrome/141.0.0.0 Mobile Safari/537.36"
  );
  const captureCalls = [];

  const mockKino = {
    lang: "es-CO",
    config: { get: (k) => (k === "includeSubtitles" ? false : "") },
    storage: createRealStorage(storageMap),
    error: (code, msg, extra) => Object.assign(new Error(msg), { code, ...extra }),
    browser: {
      captureAll: true,
      capture: async (url, opts) => {
        captureCalls.push({ url, opts });
        if (captureCalls.length === 1) {
          assert.ok(opts.headers.Cookie.includes("cf_clearance=chrome_cf_1"));
          assert.ok(opts.alsoMatch.includes("/api/player/env"));
          assert.ok(opts.alsoMatch.includes("cdn-cgi"));
          return { timedOut: true, finalUrl: url, media: [], requests: [], cookies: {} };
        }
        assert.equal(opts.headers.Cookie, undefined);
        assert.equal(opts.headers["User-Agent"], undefined);
        return {
          timedOut: false,
          finalUrl: url,
          userAgent: "Mozilla/5.0 (Linux; Android 14; wv) Chrome/141.0.0.0 Mobile Safari/537.36",
          cookies: { cf_clearance: "wv_cf_2", bb_session: "bb_2" },
          media: [],
          requests: [
            {
              url: "https://bingebang.sx/api/player/sources",
              method: "GET",
              headers: { "x-bb-ticket": "pass2_ticket_live_12345678901234" },
            },
          ],
          subtitles: [],
        };
      },
    },
    fetch: async (url, opts = {}) => {
      if (url.includes("/movie/play/")) {
        return { ok: true, status: 200, headers: {}, text: () => "<html><title>Test</title></html>" };
      }
      if (url.includes("/api/player/env")) {
        return { ok: true, status: 200, headers: {}, text: () => '{"ok":true}' };
      }
      if (url.includes("/api/player/sources")) {
        if (opts.headers?.["X-BB-Ticket"] !== "pass2_ticket_live_12345678901234") {
          return { ok: false, status: 403, headers: {}, text: () => "{}" };
        }
        return {
          ok: true,
          status: 200,
          headers: {},
          text: () => "{}",
          json: () => ({ sources: [{ label: "Sirius 4K", src: "src_s" }] }),
        };
      }
      if (url.includes("/api/player/resolve")) {
        return { ok: true, status: 200, headers: {}, text: () => '{"url":"https://cdn.example.net/ok/index.m3u8"}' };
      }
      if (url === "https://cdn.example.net/ok/index.m3u8") {
        return { ok: true, status: 200, headers: {}, text: () => "#EXTM3U\n#EXT-X-VERSION:3\n1080.m3u8" };
      }
      return { ok: false, status: 404, headers: {}, text: () => "" };
    },
  };

  await withMockKino(mockKino, async () => {
    const out = await resolve("m|12|inception-2010-uyknsn|27205|Inception|2010");
    assert.equal(captureCalls.length, 2);
    assert.equal(out.url, "https://cdn.example.net/ok/index.m3u8");
    assert.equal(out.label, "Sirius 4K");
  });

  // Also verify bingeapi sends https://bingebang.sx/ Referer without bingebang Chrome User-Agent override
  let bapiHeaders = null;
  const mockBapi = {
    lang: "es-CO",
    config: { get: (k) => (k === "preferredServer" ? "bingeapi" : "") },
    storage: createRealStorage(storageMap),
    error: (code, msg, extra) => Object.assign(new Error(msg), { code, ...extra }),
    browser: {
      captureAll: true,
      capture: async (_url, opts) => {
        bapiHeaders = opts.headers;
        return {
          media: [{ url: "https://cdn.example.net/bapi/master.m3u8" }],
          subtitles: [],
          userAgent: "Mozilla/5.0 (Linux; Android 14; wv) Chrome/141.0.0.0 Mobile Safari/537.36",
        };
      },
    },
    fetch: async (url) => {
      if (url === "https://cdn.example.net/bapi/master.m3u8") {
        return { ok: true, status: 200, headers: {}, text: () => "#EXTM3U\n#EXT-X-TARGETDURATION:6\nseg0.ts" };
      }
      return { ok: false, status: 404, headers: {}, text: () => "" };
    },
  };

  await withMockKino(mockBapi, async () => {
    const out = await resolve("bingeapi|movie|1003596|Avengers: Doomsday");
    assert.equal(bapiHeaders.Referer, "https://bingebang.sx/");
    assert.equal(bapiHeaders["User-Agent"], undefined);
    assert.equal(out.url, "https://cdn.example.net/bapi/master.m3u8");
  });
});

test("resolve starts cleanly in native WebView mode, retries Pass 2 on cdn-cgi challenge noise, and recovers 403 play page when cookie exists", async () => {
  const storageMap = new Map();
  storageMap.set("bb_session_cookie_v1", "cf_clearance=wv_cf_saved; bb_session=bb_saved");
  const captureCalls = [];

  const mockKino = {
    lang: "es-CO",
    config: { get: (k) => (k === "includeSubtitles" ? false : "") },
    storage: createRealStorage(storageMap),
    error: (code, msg, extra) => Object.assign(new Error(msg), { code, ...extra }),
    browser: {
      captureAll: true,
      capture: async (url, opts) => {
        captureCalls.push({ url, opts });
        assert.equal(opts.headers.Cookie, undefined);
        assert.equal(opts.headers["User-Agent"], undefined);
        if (captureCalls.length === 1) {
          assert.equal(opts.waitForCookie, undefined);
          return {
            timedOut: true,
            finalUrl: url,
            media: [],
            requests: [
              { url: "https://bingebang.sx/cdn-cgi/challenge-platform/h/g/orchestrate/chl_page" },
              { url: "https://challenges.cloudflare.com/turnstile/v0/api.js" },
            ],
            cookies: {},
          };
        }
        assert.equal(opts.waitForCookie, "cf_clearance");
        return {
          timedOut: false,
          finalUrl: url,
          userAgent: "Mozilla/5.0 (Linux; Android 14; wv) Chrome/141.0.0.0 Mobile Safari/537.36",
          cookies: { cf_clearance: "wv_cf_fresh", bb_session: "bb_fresh" },
          media: [],
          requests: [
            {
              url: "https://bingebang.sx/api/player/sources",
              method: "GET",
              headers: { "x-bb-ticket": "wv_ticket_live_123456789012345" },
            },
          ],
          subtitles: [],
        };
      },
    },
    fetch: async (url, opts = {}) => {
      if (url.includes("/movie/play/")) {
        return { ok: false, status: 403, headers: {}, text: () => "<html>Just a moment...</html>" };
      }
      if (url.includes("/api/player/env")) {
        return { ok: true, status: 200, headers: {}, text: () => '{"ok":true}' };
      }
      if (url.includes("/api/player/sources")) {
        if (opts.headers?.["X-BB-Ticket"] !== "wv_ticket_live_123456789012345") {
          return { ok: false, status: 403, headers: {}, text: () => "{}" };
        }
        return {
          ok: true,
          status: 200,
          headers: {},
          text: () => "{}",
          json: () => ({ sources: [{ label: "Yildun 4K", src: "src_wv" }] }),
        };
      }
      if (url.includes("/api/player/resolve")) {
        return { ok: true, status: 200, headers: {}, text: () => '{"url":"https://cdn.example.net/wv/master.m3u8"}' };
      }
      if (url === "https://cdn.example.net/wv/master.m3u8") {
        return { ok: true, status: 200, headers: {}, text: () => "#EXTM3U\n#EXT-X-VERSION:3\n1080.m3u8" };
      }
      return { ok: false, status: 404, headers: {}, text: () => "" };
    },
  };

  await withMockKino(mockKino, async () => {
    const out = await resolve("m|12|inception-2010-uyknsn||Inception|2010");
    assert.equal(captureCalls.length, 2);
    assert.equal(out.url, "https://cdn.example.net/wv/master.m3u8");
    assert.ok(storageMap.get("bb_session_ua_v1").includes("; wv)"));
  });

  // If both passes fail with Cloudflare challenge and no stream/backup, surface auth_required pointing to Settings
  const blockedKino = {
    lang: "es-CO",
    config: { get: () => "" },
    storage: createRealStorage(new Map([["bb_session_cookie_v1", "cf_clearance=expired"]])),
    error: (code, msg, extra) => Object.assign(new Error(msg), { code, ...extra }),
    browser: {
      captureAll: true,
      capture: async (url) => ({
        timedOut: true,
        finalUrl: url,
        media: [],
        requests: [{ url: "https://bingebang.sx/cdn-cgi/challenge-platform/h/g/orchestrate/chl_page" }],
        cookies: {},
      }),
    },
    fetch: async (url) => {
      if (url.includes("/api/player/sources")) {
        return { ok: false, status: 403, headers: {}, text: () => "{}" };
      }
      return { ok: true, status: 200, headers: {}, text: () => "<html>No ticket</html>" };
    },
  };

  await withMockKino(blockedKino, async () => {
    await assert.rejects(
      () => resolve("m|12|inception-2010-uyknsn||Inception|2010"),
      (err) => err.code === "auth_required" && err.userMessage.includes("Ajustes")
    );
  });
});




