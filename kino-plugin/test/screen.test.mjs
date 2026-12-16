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

test("settings actions verifyAccess and clearSession manage visualBrowser and storage", async () => {
  const storageMap = new Map();
  let openedUrl = "";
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
        openedUrl = opts.url;
        return { status: "done", cookies: { bb_session: "verified_cookie_abc" } };
      },
    },
  };

  await withMockKino(mockKino, async () => {
    const res = await action("verifyAccess");
    assert.equal(openedUrl, "https://bingebang.sx/explore");
    assert.equal(res.refresh, true);
    assert.ok(Array.from(storageMap.values()).some((v) => String(v).includes("verified_cookie_abc")));

    const clr = await action("clearSession");
    assert.deepEqual(clr.clearSettings, ["bbSession"]);
    assert.equal(storageMap.size, 0);
  });
});
