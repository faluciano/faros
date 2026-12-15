import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { markerCategory } from "../src/utils/map.ts";
import { DETAIL_SHARD_COUNT, getDetailShard, getDetailShardFile, type LighthouseDetailShard, type LighthouseIndex } from "../src/utils/lighthouseData.ts";

it("assigns one filter per personal marker, with visited taking priority", () => {
  assert.equal(markerCategory(false, false), "unvisited");
  assert.equal(markerCategory(false, true), "wishlist");
  assert.equal(markerCategory(true, false), "visited");
  assert.equal(markerCategory(true, true), "visited");
});

it("matches every map point to exactly one correctly placed detail record", () => {
  const read = (path: string) => JSON.parse(readFileSync(import.meta.dirname + "/../public/data/lighthouses/" + path, "utf8"));
  const { points }: LighthouseIndex = read("index.json");
  const remaining = new Map(points.map(([id, lon, lat]) => [id, [lon, lat]]));
  assert.ok(points.length > 0);
  assert.equal(remaining.size, points.length);
  for (let i = 0; i < DETAIL_SHARD_COUNT; i++) {
    const records: LighthouseDetailShard = read(getDetailShardFile(i));
    for (const [id, light] of Object.entries(records)) {
      assert.equal(getDetailShard(id), i, id);
      assert.equal(light.id, id);
      assert.ok(light.name.trim(), id);
      assert.ok(Math.abs(light.longitude) <= 180 && Math.abs(light.latitude) <= 90, id);
      assert.deepEqual(remaining.get(id), [light.longitude, light.latitude], id);
      remaining.delete(id);
    }
  }
  assert.equal(remaining.size, 0);
});
