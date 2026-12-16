import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { getLighthouseImageCandidates } from "../src/utils/images.ts";
import { isChunkLoadError, tryRecoverStaleChunk } from "../src/utils/chunkRecovery.ts";
import { markerCategory } from "../src/utils/map.ts";
import { DETAIL_SHARD_COUNT, getDetailShard, getDetailShardFile, type LighthouseDetailShard, type LighthouseIndex } from "../src/utils/lighthouseData.ts";

it("prefers thumb.wikimedia.org and Special:FilePath fallbacks for upload.wikimedia.org photos", () => {
  const original = "https://upload.wikimedia.org/wikipedia/commons/f/f6/Na_Guardis.jpg";
  assert.deepEqual(getLighthouseImageCandidates(original), [
    "https://thumb.wikimedia.org/wikipedia/commons/thumb/f/f6/Na_Guardis.jpg/500px-Na_Guardis.jpg",
    "https://commons.wikimedia.org/wiki/Special:FilePath/Na_Guardis.jpg?width=500",
    original,
  ]);

  const storedThumb =
    "https://upload.wikimedia.org/wikipedia/commons/thumb/0/01/August25ThreeSistersofNauset2.jpg/960px-August25ThreeSistersofNauset2.jpg";
  assert.deepEqual(getLighthouseImageCandidates(storedThumb), [
    "https://thumb.wikimedia.org/wikipedia/commons/thumb/0/01/August25ThreeSistersofNauset2.jpg/500px-August25ThreeSistersofNauset2.jpg",
    "https://commons.wikimedia.org/wiki/Special:FilePath/August25ThreeSistersofNauset2.jpg?width=500",
    storedThumb,
  ]);

  const filePath = "https://commons.wikimedia.org/wiki/Special:FilePath/Akaroa%20lighthouse.jpg?width=800";
  assert.deepEqual(getLighthouseImageCandidates(filePath), [
    "https://commons.wikimedia.org/wiki/Special:FilePath/Akaroa%20lighthouse.jpg?width=500",
    filePath,
  ]);

  assert.deepEqual(
    getLighthouseImageCandidates("https://via.placeholder.com/800x600?text=No+Photo"),
    [],
  );
});

it("detects stale dynamic import errors and reloads at most once per cooldown window", () => {
  assert.equal(
    isChunkLoadError(new TypeError("Failed to fetch dynamically imported module: https://faros.faluciano.workers.dev/assets/UserMap-abc.js")),
    true,
  );
  assert.equal(isChunkLoadError(new TypeError("Importing a module script failed.")), true);
  assert.equal(isChunkLoadError(new Error("error loading dynamically imported module")), true);
  assert.equal(isChunkLoadError(new Error("Network error")), false);

  const backing = new Map<string, string>();
  const storage = {
    getItem: (key: string) => backing.get(key) ?? null,
    setItem: (key: string, value: string) => { backing.set(key, value); },
  };
  let reloads = 0;
  const reload = () => { reloads += 1; };
  assert.equal(tryRecoverStaleChunk(storage, reload, 1_000), true);
  assert.equal(reloads, 1);
  // Second failure within cooldown does not trigger an infinite reload loop.
  assert.equal(tryRecoverStaleChunk(storage, reload, 5_000), false);
  assert.equal(reloads, 1);
  // After cooldown expires, recovery is allowed again.
  assert.equal(tryRecoverStaleChunk(storage, reload, 20_000), true);
  assert.equal(reloads, 2);
});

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
