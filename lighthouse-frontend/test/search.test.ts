import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  buildSearchIndex,
  findNearbyLighthouses,
  formatDistance,
  haversineDistanceKm,
  hydrateSearchIndex,
  normalizeSearchText,
  SEARCH_INDEX_VERSION,
  searchLighthouses,
  type LighthouseSearchIndex,
  type LighthouseSearchSourceRecord,
} from "../src/utils/lighthouseSearch.ts";
import {
  buildLighthouseSharePath,
  buildLighthouseShareUrl,
  DEFAULT_MAP_VIEW_STATE,
  getLighthouseIdFromSearch,
  MAP_VIEW_STORAGE_KEY,
  parseMapViewState,
  readPersistedMapViewState,
  writePersistedMapViewState,
  type StorageLike,
} from "../src/utils/mapPosition.ts";

const sampleRecords: LighthouseSearchSourceRecord[] = [
  {
    id: "us-portland-head",
    name: "Portland Head Light",
    state: "Maine",
    country: "United States",
    longitude: -70.20806,
    latitude: 43.62306,
  },
  {
    id: "us-split-rock",
    name: "Split Rock Lighthouse",
    state: "Minnesota",
    country: "United States",
    longitude: -91.36694,
    latitude: 47.20001,
  },
  {
    id: "es-guardia",
    name: "Isla de la Guardia",
    state: "Balearic Islands",
    country: "Spain",
    longitude: 3.00081,
    latitude: 39.31077,
  },
  {
    id: "se-oland",
    name: "Långe Jan (Öland)",
    state: "Kalmar",
    country: "Sweden",
    longitude: 16.39917,
    latitude: 56.19639,
  },
  {
    id: "dk-laeso",
    name: "Læsø Nordre Rønner",
    state: "North Jutland",
    country: "Denmark",
    longitude: 10.9225,
    latitude: 57.36028,
  },
  {
    id: "us-cape-elizabeth",
    name: "Cape Elizabeth Light",
    state: "Maine",
    country: "United States",
    longitude: -70.20056,
    latitude: 43.56556,
  },
];

describe("lighthouse search index and text matching", () => {
  it("builds a deterministic compact index and hydrates it back cleanly", () => {
    const index = buildSearchIndex([
      ...sampleRecords,
      // Invalid entries should be skipped.
      { id: "", name: "Blank ID", state: "", country: "", longitude: 0, latitude: 0 },
      { id: "bad-lat", name: "Out of bounds", state: "", country: "", longitude: 0, latitude: 95 },
      { id: "bad-lon", name: "Out of bounds", state: "", country: "", longitude: 200, latitude: 0 },
    ]);

    assert.equal(index.version, SEARCH_INDEX_VERSION);
    assert.equal(index.items.length, sampleRecords.length);
    assert.deepEqual(
      index.items.map((item) => item[0]),
      [...sampleRecords.map((r) => r.id)].sort(),
    );
    assert.deepEqual(index.countries, ["Denmark", "Spain", "Sweden", "United States"]);

    const hydrated = hydrateSearchIndex(index);
    assert.equal(hydrated.records.length, sampleRecords.length);
    const portland = hydrated.records.find((r) => r.id === "us-portland-head");
    assert.ok(portland);
    assert.equal(portland.location, "Maine, United States");
    assert.equal(portland.longitude, -70.20806);
    assert.equal(portland.latitude, 43.62306);
  });

  it("normalizes diacritics and Scandinavian letters consistently", () => {
    assert.equal(normalizeSearchText("Långe Jan (Öland)"), "lange jan oland");
    assert.equal(normalizeSearchText("Læsø Nordre Rønner"), "laeso nordre ronner");
    assert.equal(normalizeSearchText("  Cape-Hatteras, NC! "), "cape hatteras nc");
  });

  it("matches by name, region, country, and multi-token cross-field queries", () => {
    const { records } = hydrateSearchIndex(buildSearchIndex(sampleRecords));

    const byName = searchLighthouses(records, "portland");
    assert.equal(byName.totalMatches, 1);
    assert.equal(byName.results[0]?.record.id, "us-portland-head");

    const byRegion = searchLighthouses(records, "maine");
    assert.equal(byRegion.totalMatches, 2);
    assert.deepEqual(
      byRegion.results.map((r) => r.record.id),
      ["us-cape-elizabeth", "us-portland-head"],
    );

    const byCountry = searchLighthouses(records, "spain");
    assert.equal(byCountry.totalMatches, 1);
    assert.equal(byCountry.results[0]?.record.id, "es-guardia");

    const crossField = searchLighthouses(records, "portland maine");
    assert.equal(crossField.totalMatches, 1);
    assert.equal(crossField.results[0]?.record.id, "us-portland-head");

    const folded = searchLighthouses(records, "oland sweden");
    assert.equal(folded.totalMatches, 1);
    assert.equal(folded.results[0]?.record.id, "se-oland");

    const foldedNordic = searchLighthouses(records, "laeso");
    assert.equal(foldedNordic.totalMatches, 1);
    assert.equal(foldedNordic.results[0]?.record.id, "dk-laeso");
  });

  it("ranks exact and prefix name matches ahead of substring matches", () => {
    const { records } = hydrateSearchIndex(
      buildSearchIndex([
        { id: "sub", name: "Old Cape Light", state: "Maine", country: "United States", longitude: -70, latitude: 43 },
        { id: "exact", name: "Cape", state: "Maine", country: "United States", longitude: -70, latitude: 43 },
        { id: "prefix", name: "Cape Cod Light", state: "Massachusetts", country: "United States", longitude: -70, latitude: 42 },
      ]),
    );

    const { results } = searchLighthouses(records, "cape");
    assert.deepEqual(
      results.map((r) => r.record.id),
      ["exact", "prefix", "sub"],
    );
  });

  it("supports country and allowedIds filtering with limit and totalMatches", () => {
    const { records } = hydrateSearchIndex(buildSearchIndex(sampleRecords));

    const usOnly = searchLighthouses(records, "", { country: "United States", limit: 2 });
    assert.equal(usOnly.totalMatches, 3);
    assert.equal(usOnly.results.length, 2);

    const savedOnly = searchLighthouses(records, "", {
      allowedIds: new Set(["es-guardia", "us-portland-head"]),
    });
    assert.equal(savedOnly.totalMatches, 2);
    assert.deepEqual(
      savedOnly.results.map((r) => r.record.id),
      ["es-guardia", "us-portland-head"],
    );
  });
});

describe("nearby geolocation ranking", () => {
  it("computes haversine distances accurately and sorts nearest first", () => {
    const { records } = hydrateSearchIndex(buildSearchIndex(sampleRecords));
    // Point near Portland, Maine
    const origin = { latitude: 43.6591, longitude: -70.2568 };

    const { results, totalMatches } = findNearbyLighthouses(records, origin, { limit: 3 });
    assert.equal(totalMatches, sampleRecords.length);
    assert.equal(results.length, 3);
    assert.equal(results[0]?.record.id, "us-portland-head");
    assert.equal(results[1]?.record.id, "us-cape-elizabeth");
    assert.equal(results[2]?.record.id, "us-split-rock");
    assert.ok((results[0]?.distanceKm ?? 0) > 4 && (results[0]?.distanceKm ?? 0) < 7);

    // Zero distance to self
    assert.equal(haversineDistanceKm(origin, origin), 0);
  });

  it("formats short and long distances clearly", () => {
    assert.equal(formatDistance(0.42), "420 m");
    assert.equal(formatDistance(3.46), "3.5 km");
    assert.equal(formatDistance(142.4), "142 km");
    assert.equal(formatDistance(-1), "");
  });
});

describe("map position persistence and shareable links", () => {
  const createMemoryStorage = (): StorageLike => {
    const store = new Map<string, string>();
    return {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => {
        store.set(key, value);
      },
      removeItem: (key) => {
        store.delete(key);
      },
    };
  };

  it("persists and restores valid map view state and ignores corrupt data", () => {
    const storage = createMemoryStorage();
    assert.deepEqual(readPersistedMapViewState(storage), DEFAULT_MAP_VIEW_STATE);

    const saved = writePersistedMapViewState(
      { latitude: 43.62306123, longitude: -70.20806456, zoom: 11.456 },
      storage,
    );
    assert.equal(saved, true);
    assert.deepEqual(readPersistedMapViewState(storage), {
      latitude: 43.62306,
      longitude: -70.20806,
      zoom: 11.46,
    });

    storage.setItem(MAP_VIEW_STORAGE_KEY, "{not valid json");
    assert.deepEqual(readPersistedMapViewState(storage), DEFAULT_MAP_VIEW_STATE);

    assert.equal(
      writePersistedMapViewState({ latitude: 120, longitude: 0, zoom: 5 }, storage),
      false,
    );
    assert.equal(parseMapViewState(JSON.stringify({ latitude: 10, longitude: 20, zoom: 99 })), null);
  });

  it("handles throwing storage gracefully", () => {
    const failingStorage: StorageLike = {
      getItem: () => {
        throw new Error("Quota exceeded");
      },
      setItem: () => {
        throw new Error("Quota exceeded");
      },
    };
    assert.deepEqual(readPersistedMapViewState(failingStorage), DEFAULT_MAP_VIEW_STATE);
    assert.equal(writePersistedMapViewState(DEFAULT_MAP_VIEW_STATE, failingStorage), false);
  });

  it("parses and builds shareable /lighthouse?id= links", () => {
    assert.equal(getLighthouseIdFromSearch("?id=734131916"), "734131916");
    assert.equal(getLighthouseIdFromSearch("?foo=1&id=%20abc-123%20"), "abc-123");
    assert.equal(getLighthouseIdFromSearch("?id="), null);
    assert.equal(getLighthouseIdFromSearch(""), null);

    assert.equal(buildLighthouseSharePath("734131916"), "/lighthouse?id=734131916");
    assert.equal(
      buildLighthouseShareUrl("abc/123", "https://faros.example/"),
      "https://faros.example/lighthouse?id=abc%2F123",
    );
  });
});

describe("generated static search.json consistency", () => {
  it("matches public/data/lighthouses/index.json without missing IDs or invalid indices", () => {
    const testDir = dirname(fileURLToPath(import.meta.url));
    const dataDir = join(testDir, "..", "public", "data", "lighthouses");
    const indexJson = JSON.parse(
      readFileSync(join(dataDir, "index.json"), "utf-8"),
    ) as { points: Array<[string, number, number]> };
    const searchJson = JSON.parse(
      readFileSync(join(dataDir, "search.json"), "utf-8"),
    ) as LighthouseSearchIndex;

    assert.equal(searchJson.version, SEARCH_INDEX_VERSION);
    assert.equal(searchJson.items.length, indexJson.points.length);

    const indexIds = new Set(indexJson.points.map(([id]) => id));
    for (const [id, name, stateIdx, countryIdx, lon, lat] of searchJson.items) {
      assert.ok(indexIds.has(id), `Unexpected ID in search.json: ${id}`);
      assert.ok(name.length > 0, `Empty name for ID ${id}`);
      assert.ok(stateIdx >= -1 && stateIdx < searchJson.states.length);
      assert.ok(countryIdx >= -1 && countryIdx < searchJson.countries.length);
      assert.ok(Math.abs(lat) <= 90 && Math.abs(lon) <= 180);
    }

    const hydrated = hydrateSearchIndex(searchJson);
    const spain = searchLighthouses(hydrated.records, "Spain", { limit: 10 });
    assert.ok(spain.totalMatches > 0);
  });
});
