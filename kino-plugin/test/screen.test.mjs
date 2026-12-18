import { test } from "node:test";
import assert from "node:assert/strict";
import { checkScreenAnswer, checkScreenTree, fakeScreenContext, WIDGETS } from "../sdk/screen.mjs";
import { screen, screenEvent } from "../src/screen.js";
import { action, validateSettings } from "../src/settings.js";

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
    storage: createRealStorage(storageMap),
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
  await withMockKino({ lang: "es-CO", storage: createRealStorage() }, async () => {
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

test("settings actions verifyAccess and clearSession use native WebView UA, prune stale Chrome UA, and validateSettings follows contract", async () => {
  const storageMap = new Map();
  storageMap.set("bb_session_ua_v1", "Mozilla/5.0 Chrome/140.0.0.0");
  let openedOpts = null;
  const mockKino = {
    lang: "es-CO",
    storage: createRealStorage(storageMap),
    error: (code, msg, extra) => Object.assign(new Error(msg), { code, ...extra }),
    visualBrowser: {
      available: true,
      open: async (opts) => {
        openedOpts = opts;
        return {
          status: "done",
          cookies: { cf_clearance: "cf_tok_123", bb_session: "verified_cookie_abc" },
        };
      },
    },
  };

  await withMockKino(mockKino, async () => {
    assert.equal(await validateSettings({ bbSession: "cf_clearance=ok" }), null);
    const tooLong = await validateSettings({ bbSession: "x".repeat(501) });
    assert.equal(typeof tooLong?.bbSession, "string");

    const res = await action("verifyAccess");
    assert.equal(openedOpts.url, "https://bingebang.sx/explore");
    assert.equal(openedOpts.doneWhen, undefined);
    assert.equal(openedOpts.userAgent, undefined);
    assert.equal(openedOpts.collect.storeAs, undefined);
    assert.equal(res.refresh, true);
    assert.ok(res.message.includes("Guardar"));
    const values = Array.from(storageMap.values()).map(String);
    assert.ok(values.some((v) => v.includes("cf_clearance=cf_tok_123") && v.includes("bb_session=verified_cookie_abc")));
    assert.equal(storageMap.get("bb_session_ua_v1"), undefined);

    const clr = await action("clearSession");
    assert.deepEqual(clr.clearSettings, ["bbSession"]);
    assert.equal(storageMap.size, 0);
  });
});

test("loadMoreCatalog loads up to 96 items in storage while keeping screen state under 4KB and nav responsive", async () => {
  const storageMap = new Map();
  const mkPage = (offset) =>
    Array.from({ length: 24 }, (_, idx) => ({
      id: offset + idx + 1,
      title: `Movie ${offset + idx + 1}`,
      poster_path: `/poster_${offset + idx + 1}.jpg`,
      backdrop_path: `/bg_${offset + idx + 1}.jpg`,
      release_date: "2026-01-01",
      play_url: `/movie/play/movie-${offset + idx + 1}`,
    }));

  const mockKino = {
    lang: "es-CO",
    config: { get: () => "" },
    storage: createRealStorage(storageMap),
    error: (code, msg) => Object.assign(new Error(msg), { code }),
    fetch: async (url) => {
      if (url.includes("/api/tv/calendar")) {
        return {
          ok: true,
          status: 200,
          headers: {},
          text: () => "",
          json: () => ({
            ok: true,
            week: 0,
            has_more: false,
            days: [
              {
                date: "2026-12-16",
                label: "Today",
                episodes: [
                  {
                    episode_id: 1,
                    show_id: 901,
                    show_name: "Series X",
                    show_backdrop: "/x.jpg",
                    show_url: "/tv/watch/series-x",
                    season: 1,
                    episode: 2,
                  },
                ],
              },
            ],
          }),
        };
      }
      const m = /page=(\d+)/.exec(url);
      const pageNum = m ? Number(m[1]) : 1;
      return {
        ok: true,
        status: 200,
        headers: {},
        text: () => "",
        json: () => ({
          page: pageNum,
          total_pages: 5,
          results: mkPage((pageNum - 1) * 100),
        }),
      };
    },
  };

  await withMockKino(mockKino, async () => {
    let cur = { nav: "explore" };
    cur = (await screenEvent({ name: "open", state: cur, lang: "es-CO" })).state;
    cur = (await screenEvent({ name: "loadCatalog", state: cur, lang: "es-CO" })).state;
    for (let p = 2; p <= 4; p++) {
      cur = (await screenEvent({ name: "loadMoreCatalog", state: cur, lang: "es-CO" })).state;
    }

    const stateBytes = Buffer.byteLength(JSON.stringify(cur), "utf8");
    assert.ok(stateBytes < 4096, `Expected compact state < 4KB, got ${stateBytes}`);
    assert.equal(cur.catalogItems, undefined);

    const rawTree = await screen({
      ...fakeScreenContext({ device: "phone", lang: "es" }),
      state: cur,
    });
    const checked = checkScreenTree(rawTree, "es", WIDGETS, { apiVersion: 20 });
    assert.ok(checked.tree !== null);
    const realDrops = checked.dropped.filter((d) => !d.includes("AppBar.mergeWithKinoBar"));
    assert.deepEqual(realDrops, []);
    const grids = rawTree.body.children.filter((n) => n.type === "titleGrid");
    const totalRendered = grids.reduce((acc, g) => acc + g.items.length, 0);
    assert.equal(totalRendered, 96);

    // Switching to calendar & back to catalog works without freeze or data loss
    const toCal = await screenEvent({ name: "nav", value: "calendar", state: cur, lang: "es-CO" });
    assert.equal(toCal.state.nav, "calendar");
    assert.ok(Buffer.byteLength(JSON.stringify(toCal.state), "utf8") < 4096);
    const backCat = await screenEvent({ name: "nav", value: "catalog", state: toCal.state, lang: "es-CO" });
    assert.equal(backCat.state.nav, "catalog");
    const catTreeAgain = await screen({ ...fakeScreenContext({ device: "phone", lang: "es" }), state: backCat.state });
    const totalAfterSwitch = catTreeAgain.body.children
      .filter((n) => n.type === "titleGrid")
      .reduce((acc, g) => acc + g.items.length, 0);
    assert.equal(totalAfterSwitch, 96);
  });
});

test("preparePlay launches playback directly without verification dialog, while Explore banner and Detail route cleanly to Settings", async () => {
  const storageMap = new Map();
  const mockKino = {
    lang: "es-CO",
    config: { get: () => "" },
    storage: createRealStorage(storageMap),
    error: (code, msg, extra) => Object.assign(new Error(msg), { code, ...extra }),
  };

  await withMockKino(mockKino, async () => {
    const heroPlayArg = "movie|12|inception-2010-uyknsn|1|1|27205|Inception|m-12|m|12|inception-2010-uyknsn|27205|Inception|2010";
    const prep = await screenEvent({
      name: "preparePlay",
      arg: heroPlayArg,
      state: createSampleState(),
      lang: "es-CO",
    });
    assert.equal(prep.dialog, undefined);
    assert.ok(prep.go?.play);
    assert.equal(prep.go.play.id, "m-12");
    const checkedPlay = checkScreenAnswer(prep, "es", { trigger: "tap", apiVersion: 20 });
    assert.deepEqual(checkedPlay.dropped, []);

    const exploreTree = await screen({
      ...fakeScreenContext({ device: "phone", lang: "es" }),
      state: createSampleState(),
    });
    const banner = exploreTree.body.children.find((n) => n.key === "explore_verify_banner");
    assert.ok(banner);
    assert.equal(banner.role, "warning");
    assert.equal(banner.action.label, "Ir a Ajustes");
    assert.equal(banner.action.onTap.event, "openSettingsTab");

    const toSettings = await screenEvent({
      name: "openSettingsTab",
      state: createSampleState(),
      lang: "es-CO",
    });
    assert.equal(toSettings.state.nav, "settings");
    assert.equal(toSettings.route, undefined);

    const fromDetail = await screenEvent({
      name: "openSettingsTab",
      route: { name: "detail", args: { bbId: "12", kind: "movie" } },
      state: { loaded: true, detail: createSampleState().trendingMovies[0] },
      lang: "es-CO",
    });
    assert.deepEqual(fromDetail.route, { pop: true });
    assert.equal(fromDetail.state.nav, "settings");
    const checkedDetailAns = checkScreenAnswer(fromDetail, "es", { trigger: "tap", apiVersion: 20 });
    assert.deepEqual(checkedDetailAns.dropped, []);
  });
});

test("calendar nav maps episode images cleanly without drops", async () => {
  const storageMap = new Map();
  const mockKino = {
    lang: "es-CO",
    config: { get: () => "" },
    storage: createRealStorage(storageMap),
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
    const rawTree = await screen({
      ...fakeScreenContext({ device: "phone", lang: "es" }),
      state: calAns.state,
    });
    const calRail = rawTree.body.children.find((n) => n.key === "cal_day_0");
    assert.equal(calRail.items[0].poster, "https://image.tmdb.org/t/p/w500/mGFtH5pUXDd4hSXUfl8HnHlRWJV.jpg");
    const checked = checkScreenTree(rawTree, "es", WIDGETS, { apiVersion: 20 });
    const realDrops = checked.dropped.filter((d) => !d.includes("AppBar.mergeWithKinoBar"));
    assert.deepEqual(realDrops, []);
  });
});

test("calendar stops on has_more:false, keeps state under 4KB, allows tab switch, and blocks reckless extra requests", async () => {
  const storageMap = new Map();
  let fetchCount = 0;
  const mockKino = {
    lang: "es-CO",
    config: { get: () => "" },
    storage: createRealStorage(storageMap),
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
    assert.equal(w1.state.calendarDays, undefined);
    assert.ok(Buffer.byteLength(JSON.stringify(w1.state), "utf8") < 4096);
    assert.equal(w1.state.calendarHasMore, false);
    assert.equal(w1.toast.text, "No hay más que mostrar.");

    const fetchesBeforeRecklessTap = fetchCount;
    const recklessTap = await screenEvent({ name: "loadMoreCalendar", state: w1.state, lang: "es-CO" });
    assert.equal(fetchCount, fetchesBeforeRecklessTap);
    assert.equal(recklessTap.toast.text, "No hay más que mostrar.");

    // Switching tabs to explore and back keeps calendar responsive
    const toExplore = await screenEvent({ name: "nav", value: "explore", state: w1.state, lang: "es-CO" });
    assert.equal(toExplore.state.nav, "explore");
    const backCal = await screenEvent({ name: "nav", value: "calendar", state: toExplore.state, lang: "es-CO" });
    assert.equal(backCal.state.nav, "calendar");

    const tree = await screen({ ...fakeScreenContext({ device: "phone", lang: "es" }), state: backCal.state });
    const checked = checkScreenTree(tree, "es", WIDGETS, { apiVersion: 20 });
    const realDrops = checked.dropped.filter((d) => !d.includes("AppBar.mergeWithKinoBar"));
    assert.deepEqual(realDrops, []);
    const rails = tree.body.children.filter((n) => n.type === "titleRail");
    assert.equal(rails.length, 2);
    const banner = tree.body.children.find((n) => n.key === "calendar_end_banner");
    const doneBtn = tree.body.children.find((n) => n.key === "calendar_load_more_done");
    assert.equal(banner.text, "No hay más que mostrar.");
    assert.equal(doneBtn.enabled, false);
    assert.equal(doneBtn.labelText, "No hay más que mostrar");
  });
});

test("Settings verification guide card, verified Explore banner role, and Detail shortcut render cleanly in ES/EN and TV without dropped nodes", async () => {
  const storageMap = new Map();
  storageMap.set("bb_session_cookie_v1", "cf_clearance=cf_saved_1");
  const mockKino = {
    lang: "en-US",
    config: { get: () => "" },
    storage: createRealStorage(storageMap),
    error: (code, msg, extra) => Object.assign(new Error(msg), { code, ...extra }),
  };

  await withMockKino(mockKino, async () => {
    const enExplore = await screen({
      ...fakeScreenContext({ device: "phone", lang: "en" }),
      state: { ...createSampleState(), nav: "explore" },
    });
    const banner = enExplore.body.children.find((n) => n.key === "explore_verify_banner");
    assert.equal(banner.role, "info");
    assert.equal(banner.action.labelEn, "Go to Settings");
    const checkedEnExplore = checkScreenTree(enExplore, "en", WIDGETS, { apiVersion: 20 });
    assert.deepEqual(checkedEnExplore.dropped.filter((d) => !d.includes("AppBar.mergeWithKinoBar")), []);

    const tvSettings = await screen({
      ...fakeScreenContext({ device: "tv", lang: "en" }),
      state: { ...createSampleState(), nav: "settings" },
    });
    const settingsJson = JSON.stringify(tvSettings);
    assert.ok(settingsJson.includes("Quick verification guide"));
    assert.ok(settingsJson.includes("Save"));
    const checkedTvSettings = checkScreenTree(tvSettings, "en", WIDGETS, { apiVersion: 20 });
    assert.deepEqual(checkedTvSettings.dropped.filter((d) => !d.includes("AppBar.mergeWithKinoBar")), []);

    const detailTree = await screen({
      ...fakeScreenContext({ device: "phone", lang: "es" }),
      route: { name: "detail", args: { bbId: "12", kind: "movie" } },
      state: { loaded: true, detail: createSampleState().trendingMovies[0] },
    });
    const detailJson = JSON.stringify(detailTree);
    assert.ok(detailJson.includes("openSettingsTab"));
    assert.ok(!detailJson.includes("promptVerifyPlay"));
  });
});

test("pickGenre sends genres= (plural), omits provider=all, updates chip label, and clears genreFilter", async () => {
  const storageMap = new Map();
  const seenUrls = [];
  const mockKino = {
    lang: "es-CO",
    config: { get: () => "" },
    storage: createRealStorage(storageMap),
    error: (code, msg) => Object.assign(new Error(msg), { code }),
    fetch: async (url) => {
      seenUrls.push(url);
      return {
        ok: true,
        status: 200,
        headers: {},
        text: () => "",
        json: () => ({
          page: 1,
          total_pages: 4,
          results: [
            {
              id: 77,
              title: "Action Hit",
              poster_path: "/hit.jpg",
              release_date: "2025-05-01",
              play_url: "/movie/play/action-hit",
            },
          ],
        }),
      };
    },
  };

  await withMockKino(mockKino, async () => {
    const ans = await screenEvent({
      name: "pickGenre",
      arg: "28",
      state: {
        ...createSampleState(),
        nav: "catalog",
        catKind: "movie",
        catProvider: "all",
        genreFilter: "acc",
      },
      lang: "es-CO",
    });
    assert.ok(seenUrls[0].includes("/api/discover/movie?"));
    assert.ok(seenUrls[0].includes("genres=28"));
    assert.ok(!seenUrls[0].includes("genre="));
    assert.ok(!seenUrls[0].includes("provider=all"));
    assert.equal(ans.state.catGenre, "28");
    assert.equal(ans.state.catProvider, "");
    assert.equal(ans.state.genreFilter, "");
    assert.equal(ans.state.catalogHasMore, true);

    const tree = await screen({ ...fakeScreenContext({ device: "phone", lang: "es" }), state: ans.state });
    const treeJson = JSON.stringify(tree);
    assert.ok(treeJson.includes("Género: Acción"));
    assert.ok(treeJson.includes("Action Hit"));
  });
});

test("catalog cache-hit across nav and screen reopen preserves catalogHasMore=true and keeps Cargar más enabled", async () => {
  const storageMap = new Map();
  const mkTwelve = (offset) =>
    Array.from({ length: 12 }, (_, idx) => ({
      id: offset + idx + 1,
      title: `Catalog Film ${offset + idx + 1}`,
      poster_path: `/cf_${offset + idx + 1}.jpg`,
      release_date: "2026-02-01",
      play_url: `/movie/play/cf-${offset + idx + 1}`,
    }));

  const mockKino = {
    lang: "es-CO",
    config: { get: () => "" },
    storage: createRealStorage(storageMap),
    error: (code, msg) => Object.assign(new Error(msg), { code }),
    fetch: async (url) => {
      if (url.includes("/api/tv/calendar")) {
        return {
          ok: true,
          status: 200,
          headers: {},
          text: () => "",
          json: () => ({ ok: true, week: 0, has_more: false, days: [] }),
        };
      }
      const m = /page=(\d+)/.exec(url);
      const pageNum = m ? Number(m[1]) : 1;
      return {
        ok: true,
        status: 200,
        headers: {},
        text: () => "",
        json: () => ({
          page: pageNum,
          total_pages: 5,
          results: mkTwelve((pageNum - 1) * 50),
        }),
      };
    },
  };

  await withMockKino(mockKino, async () => {
    const loaded = await screenEvent({
      name: "loadCatalog",
      state: { ...createSampleState(), nav: "catalog" },
      lang: "es-CO",
    });
    assert.equal(loaded.state.catalogHasMore, true);

    const toCal = await screenEvent({ name: "nav", value: "calendar", state: loaded.state, lang: "es-CO" });
    const backCat = await screenEvent({
      name: "nav",
      value: "catalog",
      state: { ...toCal.state, catalogHasMore: false },
      lang: "es-CO",
    });
    assert.equal(backCat.state.catalogHasMore, true);

    // Even a fresh screen() call with empty cached state restores hasMore from storage
    const reopenedTree = await screen({
      ...fakeScreenContext({ device: "phone", lang: "es" }),
      state: { nav: "catalog", catKind: "movie", catSort: "popularity.desc", catGenre: "", catProvider: "" },
    });
    const loadMoreBtn = reopenedTree.body.children.find((n) => n.key === "catalog_load_more");
    assert.ok(loadMoreBtn, "catalog_load_more should be rendered");
    assert.notEqual(loadMoreBtn.enabled, false);
    const doneBtn = reopenedTree.body.children.find((n) => n.key === "catalog_load_more_done");
    assert.equal(doneBtn, undefined);
  });
});


