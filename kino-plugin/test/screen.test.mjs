import { test } from "node:test";
import assert from "node:assert/strict";
import { checkScreenAnswer, checkScreenTree, fakeScreenContext, WIDGETS } from "../sdk/screen.mjs";
import { screen, screenEvent } from "../src/screen.js";
import { action } from "../src/settings.js";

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

function createSampleState() {
  return {
    loaded: true,
    nav: "explore",
    trendingMovies: [
      {
        id: "m-12",
        ref: "m|12|inception-2010-uyknsn|27205|Inception|2010",
        title: "Inception",
        kind: "movie",
        year: 2010,
        poster: "https://image.tmdb.org/t/p/w500/ljsZTbVsrQSqZgWeep2B1QiDKuh.jpg",
        backdrop: "https://image.tmdb.org/t/p/w1280/8ZTVqvKDQ8emSGUEMjsS4yHAwrp.jpg",
        rating: 8.4,
      },
    ],
    trendingTv: [],
    movies4k: [],
  };
}

test("screen builds valid trees across phone, TV, EN, and detail without dropped nodes", async () => {
  const storageMap = new Map();
  const mockKino = {
    lang: "es-CO",
    config: { get: () => "" },
    storage: {
      get: (k) => storageMap.get(k),
      set: (k, v) => storageMap.set(k, v),
      delete: (k) => storageMap.delete(k),
    },
    error: (code, msg) => Object.assign(new Error(msg), { code }),
    fetch: async () => ({ ok: false, status: 500, headers: {}, text: () => "" }),
  };

  await withMockKino(mockKino, async () => {
    for (const [device, lang, nav] of [
      ["phone", "es", "explore"],
      ["tv", "es", "explore"],
      ["phone", "en", "catalog"],
      ["tv", "es", "settings"],
    ]) {
      const ctx = {
        ...fakeScreenContext({ device, lang }),
        state: { ...createSampleState(), nav },
      };
      const rawTree = await screen(ctx);
      const checked = checkScreenTree(rawTree, lang, WIDGETS, { apiVersion: 20 });
      assert.ok(checked.tree !== null, `Tree should be valid for ${device}/${lang}/${nav}`);
      const realDrops = checked.dropped.filter((d) => !d.includes("AppBar.mergeWithKinoBar"));
      assert.deepEqual(realDrops, [], `Unexpected drops for ${device}/${lang}/${nav}: ${realDrops.join("; ")}`);
    }

    // Detail route check
    const detailCtx = {
      ...fakeScreenContext({ device: "tv", lang: "es" }),
      route: { name: "detail", args: { bbId: "12", kind: "movie" } },
      state: { loaded: true, detail: createSampleState().trendingMovies[0] },
    };
    const detailTree = await screen(detailCtx);
    const checkedDetail = checkScreenTree(detailTree, "es", WIDGETS, { apiVersion: 20 });
    assert.ok(checkedDetail.tree !== null);
    const realDrops = checkedDetail.dropped.filter((d) => !d.includes("AppBar.mergeWithKinoBar"));
    assert.deepEqual(realDrops, []);
  });
});

test("screenEvent handles filterGenres, openShare, and back cleanly", async () => {
  await withMockKino({ lang: "es-CO", storage: { get: () => null, set: () => {}, delete: () => {} } }, async () => {
    const filterAns = await screenEvent({
      name: "filterGenres",
      value: "ciencia",
      state: createSampleState(),
      lang: "es-CO",
    });
    assert.equal(filterAns.state.genreFilter, "ciencia");

    const shareAns = await screenEvent({
      name: "openShare",
      arg: "Inception|movie|27205",
      state: createSampleState(),
      lang: "es-CO",
    });
    const checkedShare = checkScreenAnswer(shareAns, "es", { trigger: "tap", apiVersion: 20 });
    assert.deepEqual(checkedShare.dropped, []);
    assert.equal(checkedShare.answer.ui[1].open, "share_sheet");

    const backAns = await screenEvent({ name: "back", state: createSampleState(), lang: "es-CO" });
    assert.deepEqual(backAns.go, { close: true });
  });
});

test("settings actions verifyAccess and clearSession manage visualBrowser without doneWhen and store multi-cookies + UA", async () => {
  const storageMap = new Map();
  let openedOpts = null;
  const mockKino = {
    lang: "es-CO",
    storage: {
      get: (k) => storageMap.get(k),
      set: (k, v) => storageMap.set(k, v),
      delete: (k) => storageMap.delete(k),
    },
    error: (code, msg, extra) => Object.assign(new Error(msg), { code, ...extra }),
    visualBrowser: {
      available: true,
      open: async (opts) => {
        openedOpts = opts;
        return {
          status: "done",
          userAgent: "Mozilla/5.0 Chrome/140.0.0.0",
          cookies: { cf_clearance: "cf_tok_123", bb_session: "verified_cookie_abc" },
        };
      },
    },
  };

  await withMockKino(mockKino, async () => {
    const res = await action("verifyAccess");
    assert.equal(openedOpts.url, "https://bingebang.sx/explore");
    assert.equal(openedOpts.doneWhen, undefined);
    assert.equal(openedOpts.userAgent, "browser");
    assert.equal(openedOpts.collect.storeAs, undefined);
    assert.equal(res.refresh, true);
    const values = Array.from(storageMap.values()).map(String);
    assert.ok(values.some((v) => v.includes("cf_clearance=cf_tok_123") && v.includes("bb_session=verified_cookie_abc")));
    assert.ok(values.some((v) => v.includes("Chrome/140.0.0.0")));

    const clr = await action("clearSession");
    assert.deepEqual(clr.clearSettings, ["bbSession"]);
    assert.equal(storageMap.size, 0);
  });
});

test("loadMoreCatalog appends and renders more than 18 items without drops", async () => {
  const storageMap = new Map();
  const mkPage = (offset) =>
    Array.from({ length: 24 }, (_, idx) => ({
      id: offset + idx + 1,
      title: `Movie ${offset + idx + 1}`,
      poster_path: `/poster_${offset + idx + 1}.jpg`,
      release_date: "2026-01-01",
      play_url: `/movie/play/movie-${offset + idx + 1}`,
    }));

  const mockKino = {
    lang: "es-CO",
    config: { get: () => "" },
    storage: {
      get: (k) => storageMap.get(k),
      set: (k, v) => storageMap.set(k, v),
      delete: (k) => storageMap.delete(k),
    },
    error: (code, msg) => Object.assign(new Error(msg), { code }),
    fetch: async (url) => ({
      ok: true,
      status: 200,
      headers: {},
      text: () => "",
      json: () => ({
        page: url.includes("page=2") ? 2 : 1,
        total_pages: 5,
        results: url.includes("page=2") ? mkPage(100) : mkPage(0),
      }),
    }),
  };

  await withMockKino(mockKino, async () => {
    const first = await screenEvent({
      name: "loadCatalog",
      state: { ...createSampleState(), nav: "catalog" },
      lang: "es-CO",
    });
    assert.equal(first.state.catalogItems.length, 24);

    const more = await screenEvent({
      name: "loadMoreCatalog",
      state: first.state,
      lang: "es-CO",
    });
    assert.equal(more.state.catalogItems.length, 48);

    const rawTree = await screen({
      ...fakeScreenContext({ device: "phone", lang: "es" }),
      state: more.state,
    });
    const checked = checkScreenTree(rawTree, "es", WIDGETS, { apiVersion: 20 });
    assert.ok(checked.tree !== null);
    const realDrops = checked.dropped.filter((d) => !d.includes("AppBar.mergeWithKinoBar"));
    assert.deepEqual(realDrops, []);
    const grid = rawTree.body.children.find((n) => n.type === "titleGrid");
    assert.equal(grid.items.length, 48);
  });
});

test("preparePlay prompts exact video URL verification, saves cookies + UA, and proceeds to playback", async () => {
  const storageMap = new Map();
  let seenVbUrl = "";
  let passedCf = false;
  let lastFetchUa = "";
  let lastFetchCookie = "";

  const mockKino = {
    lang: "es-CO",
    config: { get: () => "" },
    storage: {
      get: (k) => storageMap.get(k),
      set: (k, v) => storageMap.set(k, v),
      delete: (k) => storageMap.delete(k),
    },
    error: (code, msg, extra) => Object.assign(new Error(msg), { code, ...extra }),
    visualBrowser: {
      available: true,
      open: async (opts) => {
        seenVbUrl = opts.url;
        passedCf = true;
        return {
          status: "done",
          userAgent: "Mozilla/5.0 Chrome/140.0.0.0",
          cookies: { cf_clearance: "cf_pass_xyz", bb_session: "bb_ok_999" },
        };
      },
    },
    fetch: async (url, init = {}) => {
      lastFetchUa = init.headers?.["User-Agent"] || "";
      lastFetchCookie = init.headers?.Cookie || "";
      if (url.includes("/api/player/env")) {
        return { ok: true, status: 200, headers: {}, text: () => '{"ok":true}', json: () => ({ ok: true }) };
      }
      if (!passedCf) {
        return { ok: false, status: 403, headers: {}, text: () => "<html>Just a moment...</html>" };
      }
      return {
        ok: true,
        status: 200,
        headers: {},
        text: () => '<meta name="bb-ticket" content="tkt_abcdefghijklmnopqrstuvwxyz">',
      };
    },
  };

  await withMockKino(mockKino, async () => {
    const heroPlayArg = "movie|12|inception-2010-uyknsn|1|1|27205|Inception|m-12|m|12|inception-2010-uyknsn|27205|Inception|2010";
    const prep = await screenEvent({
      name: "preparePlay",
      arg: heroPlayArg,
      state: createSampleState(),
      lang: "es-CO",
    });
    assert.ok(prep.dialog);
    assert.equal(prep.state.pendingPlay.playUrl, "https://bingebang.sx/movie/play/inception-2010-uyknsn");
    const checkedPrompt = checkScreenAnswer(prep, "es", { trigger: "tap", apiVersion: 20 });
    assert.deepEqual(checkedPrompt.dropped, []);

    const verifyAns = await screenEvent({
      name: "verifyPendingPlay",
      state: prep.state,
      lang: "es-CO",
    });
    assert.equal(seenVbUrl, "https://bingebang.sx/movie/play/inception-2010-uyknsn");
    assert.ok(lastFetchUa.includes("Chrome/140.0.0.0"));
    assert.ok(lastFetchCookie.includes("cf_clearance=cf_pass_xyz"));
    assert.ok(verifyAns.go?.play);
    assert.equal(verifyAns.go.play.id, "m-12");
  });
});

test("calendar nav maps episode images cleanly without drops", async () => {
  const storageMap = new Map();
  const mockKino = {
    lang: "es-CO",
    config: { get: () => "" },
    storage: {
      get: (k) => storageMap.get(k),
      set: (k, v) => storageMap.set(k, v),
      delete: (k) => storageMap.delete(k),
    },
    error: (code, msg) => Object.assign(new Error(msg), { code }),
    fetch: async () => ({
      ok: true,
      status: 200,
      headers: {},
      text: () => "",
      json: () => ({
        ok: true,
        week: 0,
        has_more: true,
        days: [
          {
            date: "2026-12-17",
            label: "Tomorrow",
            episodes: [
              {
                episode_id: 26860231,
                show_id: 28537,
                show_name: "Coven Academy",
                show_backdrop: "/mGFtH5pUXDd4hSXUfl8HnHlRWJV.jpg",
                show_url: "/tv/watch/coven-academy-xolvbb",
                still_path: "https://static.tvmaze.com/uploads/images/original_untouched/643/1609855.jpg",
                season: 1,
                episode: 19,
              },
            ],
          },
        ],
      }),
    }),
  };

  await withMockKino(mockKino, async () => {
    const calAns = await screenEvent({
      name: "nav",
      value: "calendar",
      state: createSampleState(),
      lang: "es-CO",
    });
    assert.equal(calAns.state.calendarDays[0].items[0].poster, "https://image.tmdb.org/t/p/w500/mGFtH5pUXDd4hSXUfl8HnHlRWJV.jpg");
    const rawTree = await screen({
      ...fakeScreenContext({ device: "phone", lang: "es" }),
      state: calAns.state,
    });
    const checked = checkScreenTree(rawTree, "es", WIDGETS, { apiVersion: 20 });
    const realDrops = checked.dropped.filter((d) => !d.includes("AppBar.mergeWithKinoBar"));
    assert.deepEqual(realDrops, []);
  });
});

test("calendar stops on has_more:false, disables button with No hay más que mostrar, and blocks reckless extra requests", async () => {
  const storageMap = new Map();
  let fetchCount = 0;
  const mockKino = {
    lang: "es-CO",
    config: { get: () => "" },
    storage: {
      get: (k) => storageMap.get(k),
      set: (k, v) => storageMap.set(k, v),
      delete: (k) => storageMap.delete(k),
    },
    error: (code, msg) => Object.assign(new Error(msg), { code }),
    fetch: async (url) => {
      fetchCount++;
      const week = url.includes("week=1") ? 1 : 0;
      return {
        ok: true,
        status: 200,
        headers: {},
        text: () => "",
        json: () => ({
          ok: true,
          week,
          has_more: week === 0,
          days: [
            {
              date: week === 0 ? "2026-12-16" : "2026-12-09",
              label: "Wednesday",
              sub: week === 0 ? "December 16" : "December 9",
              episodes: [
                {
                  episode_id: week === 0 ? 101 : 102,
                  show_id: week === 0 ? 501 : 502,
                  show_name: week === 0 ? "Show A" : "Show B",
                  show_backdrop: "/backdrop.jpg",
                  show_url: "/tv/watch/show-a",
                  season: 1,
                  episode: 1,
                },
              ],
            },
          ],
        }),
      };
    },
  };

  await withMockKino(mockKino, async () => {
    const w0 = await screenEvent({ name: "nav", value: "calendar", state: createSampleState(), lang: "es-CO" });
    assert.equal(w0.state.calendarHasMore, true);

    const w1 = await screenEvent({ name: "loadMoreCalendar", state: w0.state, lang: "es-CO" });
    assert.equal(w1.state.calendarDays.length, 2);
    assert.equal(w1.state.calendarHasMore, false);
    assert.equal(w1.toast.text, "No hay más que mostrar.");

    const fetchesBeforeRecklessTap = fetchCount;
    const recklessTap = await screenEvent({ name: "loadMoreCalendar", state: w1.state, lang: "es-CO" });
    assert.equal(fetchCount, fetchesBeforeRecklessTap);
    assert.equal(recklessTap.toast.text, "No hay más que mostrar.");

    const tree = await screen({ ...fakeScreenContext({ device: "phone", lang: "es" }), state: w1.state });
    const checked = checkScreenTree(tree, "es", WIDGETS, { apiVersion: 20 });
    const realDrops = checked.dropped.filter((d) => !d.includes("AppBar.mergeWithKinoBar"));
    assert.deepEqual(realDrops, []);
    const banner = tree.body.children.find((n) => n.key === "calendar_end_banner");
    const doneBtn = tree.body.children.find((n) => n.key === "calendar_load_more_done");
    assert.equal(banner.text, "No hay más que mostrar.");
    assert.equal(doneBtn.enabled, false);
    assert.equal(doneBtn.labelText, "No hay más que mostrar");
  });
});

test("verifyPendingPlay rejects early Done tap when visualBrowser HTML is still blocked by Cloudflare", async () => {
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
    visualBrowser: {
      available: true,
      open: async () => ({
        status: "done",
        userAgent: "Mozilla/5.0 Chrome/140.0.0.0",
        cookies: {},
        html: "<html><title>Just a moment...</title></html>",
      }),
    },
  };

  await withMockKino(mockKino, async () => {
    const ans = await screenEvent({
      name: "verifyPendingPlay",
      state: {
        ...createSampleState(),
        pendingPlay: {
          ref: "m|12|inception-2010-uyknsn|27205|Inception|2010",
          id: "m-12",
          kind: "movie",
          title: "Inception",
          playUrl: "https://bingebang.sx/movie/play/inception-2010-uyknsn",
          goKind: "play",
        },
      },
      lang: "es-CO",
    });
    assert.ok(ans.dialog);
    assert.equal(ans.go, undefined);
  });
});

