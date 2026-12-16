import { test } from "node:test";
import assert from "node:assert/strict";
import { SOCIAL_REPO } from "../src/constants.js";
import { buildDefaultShareText, buildShareSheet, handleSendShare } from "../src/share.js";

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

test("share UI sheet builds prefilled editable form and switch when title exists", () => {
  const txt = buildDefaultShareText({ title: "Inception" }, "es-CO");
  assert.ok(txt.includes("Inception"));
  const sheet = buildShareSheet({
    titleItem: { title: "Inception", kind: "movie", tmdbId: 27205 },
    lang: "es-CO",
  });
  assert.equal(sheet.type, "BottomSheet");
  const form = sheet.children[0];
  assert.equal(form.type, "Form");
  assert.equal(form.children.some((n) => n.type === "Switch" && n.key === "share_attach_title"), true);
});

test("handleSendShare covers draft success, missing provider install flow, and older Kino fallback", async () => {
  // 1. Old Kino without kino.plugins
  await withMockKino({ lang: "es-CO" }, async () => {
    const r = await handleSendShare({ state: {}, value: {}, titleItem: null, installed: {}, lang: "es-CO" });
    assert.equal(r.toast.role, "warning");
  });

  // 2. Successful draft call
  let sentPayload = null;
  await withMockKino(
    {
      lang: "es-CO",
      plugins: {
        call: async (alias, fn, payload) => {
          assert.equal(alias, "social");
          assert.equal(fn, "share");
          sentPayload = payload;
          return { status: "draft", draftId: "d1", pending: 1 };
        },
      },
    },
    async () => {
      const r = await handleSendShare({
        state: { inputs: { share_text: "Gran película", share_attach_title: true } },
        value: {},
        titleItem: { title: "Inception", kind: "movie", tmdbId: 27205 },
        installed: { [SOCIAL_REPO]: true },
        lang: "es-CO",
      });
      assert.equal(r.toast.role, "success");
      assert.equal(sentPayload.text, "Gran película");
      assert.deepEqual(sentPayload.title, { kind: "movie", tmdb: 27205 });
    }
  );

  // 3. provider_missing when Kino Social is NOT installed -> installPlugin
  await withMockKino(
    {
      lang: "es-CO",
      plugins: {
        call: async () => {
          throw Object.assign(new Error("missing"), { code: "provider_missing" });
        },
      },
    },
    async () => {
      const r = await handleSendShare({
        state: {},
        value: {},
        titleItem: null,
        installed: { [SOCIAL_REPO]: false },
        lang: "es-CO",
      });
      assert.deepEqual(r.go, { installPlugin: { repo: SOCIAL_REPO } });
    }
  );

  // 4. provider_missing when Kino Social IS installed -> warning toast
  await withMockKino(
    {
      lang: "es-CO",
      plugins: {
        call: async () => {
          throw Object.assign(new Error("disabled"), { code: "provider_missing" });
        },
      },
    },
    async () => {
      const r = await handleSendShare({
        state: {},
        value: {},
        titleItem: null,
        installed: { [SOCIAL_REPO]: true },
        lang: "es-CO",
      });
      assert.equal(r.toast.role, "warning");
    }
  );

  // 5. not_declared -> ask to update Kino Social
  await withMockKino(
    {
      lang: "en",
      plugins: {
        call: async () => {
          throw Object.assign(new Error("not declared"), { code: "not_declared" });
        },
      },
    },
    async () => {
      const r = await handleSendShare({
        state: {},
        value: {},
        titleItem: null,
        installed: { [SOCIAL_REPO]: true },
        lang: "en",
      });
      assert.equal(r.toast.role, "warning");
      assert.ok(r.toast.text.includes("0.9.7"));
    }
  );
});
