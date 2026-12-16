import test from "node:test";
import assert from "node:assert/strict";
import {
  BINGE_SERVERS,
  PLUGIN_CAPABILITIES,
  filterCapabilities,
  filterServers,
} from "./plugin-data";

test("filterServers returns all 13 servers by default and narrows by 4K/HD and query", () => {
  assert.equal(filterServers(BINGE_SERVERS, "all", "").length, 13);
  const only4k = filterServers(BINGE_SERVERS, "4K", "");
  assert.equal(only4k.length, 6);
  assert.ok(only4k.every((s) => s.quality === "4K"));

  const byName = filterServers(BINGE_SERVERS, "all", "yildun");
  assert.equal(byName.length, 1);
  assert.equal(byName[0].id, "87");

  const empty = filterServers(BINGE_SERVERS, "HD", "yildun");
  assert.equal(empty.length, 0);
});

test("filterCapabilities filters cleanly by apiLevel", () => {
  assert.equal(filterCapabilities(PLUGIN_CAPABILITIES, "all").length, 6);
  const screenOnly = filterCapabilities(PLUGIN_CAPABILITIES, "enhancements 14");
  assert.equal(screenOnly.length, 1);
  assert.equal(screenOnly[0].key, "screen-ui");
});
