import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { validate } from "../sdk/validate.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const fixtures = join(root, "test", "fixtures.json");

test("Kino accepts manifest, exports, and bilingual coverage without warnings", async () => {
  const r = await validate(root);
  assert.deepEqual(r.problems, []);
  assert.ok(
    r.notes.some((n) => n.includes("English texts: 24 of 24")),
    `Expected full 24/24 English coverage, got: ${r.notes.join("; ")}`
  );
});

test(
  "search answers offline from recorded Inception fixture without Kino drops",
  { skip: !existsSync(fixtures) && "record test/fixtures.json first" },
  async () => {
    const r = await validate(root, { run: "search", args: ["inception"], replay: fixtures });
    assert.deepEqual(r.problems, []);
    assert.deepEqual(r.drops, []);
    assert.ok(r.output.items.length > 0);
    assert.equal(r.output.items[0].title, "Inception");
  }
);
