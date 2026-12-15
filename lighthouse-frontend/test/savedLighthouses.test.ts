import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import type { Lighthouse } from "../src/types.ts";
import {
  DETAIL_SHARD_COUNT,
  getDetailShardFile,
  type LighthouseDetailShard,
  type LighthouseIndex,
} from "../src/utils/lighthouseData.ts";
import {
  UNKNOWN_COUNTRY,
  computeCollectionStats,
  filterLighthouses,
  formatPercent,
  getAvailableCountries,
  getLighthouseMapHref,
  groupLighthousesByCountry,
  insertLighthouseAt,
  sortLighthouses,
} from "../src/components/features/lighthouses/collectionUtils.ts";
import {
  CATALOG_COUNTRY_COUNT,
  CATALOG_TOTAL_FALLBACK,
  COUNTRY_LIGHTHOUSE_COUNTS,
} from "../src/components/features/lighthouses/countryCatalog.ts";

const makeLighthouse = (overrides: Partial<Lighthouse> & { id: string; name: string }): Lighthouse => ({
  latitude: 0,
  longitude: 0,
  image: "",
  state: "",
  country: "",
  height: 0,
  year_built: 0,
  light_characteristics: "",
  description: "",
  source: "Test",
  image_author: "",
  image_license: "",
  image_url: "",
  ...overrides,
});

const sampleLighthouses: Lighthouse[] = [
  makeLighthouse({
    id: "lh-1",
    name: "Portland Head Light",
    state: "Maine",
    country: "United States",
    height: 24,
    year_built: 1791,
    light_characteristics: "Fl W 4s",
    description: "Historic headland beacon in Cape Elizabeth.",
  }),
  makeLighthouse({
    id: "lh-2",
    name: "Cape Hatteras Light",
    state: "North Carolina",
    country: "United States",
    height: 61,
    year_built: 1870,
    light_characteristics: "Fl W 7.5s",
  }),
  makeLighthouse({
    id: "lh-3",
    name: "Tower of Hercules",
    state: "Galicia",
    country: "Spain",
    height: 55,
    year_built: 110,
    light_characteristics: "Fl(4) W 20s",
  }),
  makeLighthouse({
    id: "lh-4",
    name: "Harbor Point Light",
    state: "",
    country: "",
    height: 0,
    year_built: 0,
  }),
];

describe("saved lighthouse helpers", () => {
  it("builds encoded /lighthouse?id= map links", () => {
    assert.equal(getLighthouseMapHref("abc-123"), "/lighthouse?id=abc-123");
    assert.equal(getLighthouseMapHref("a/b?c=1"), "/lighthouse?id=a%2Fb%3Fc%3D1");
  });

  it("filters by multi-word search query and country", () => {
    const byQuery = filterLighthouses(sampleLighthouses, { query: "maine headland" });
    assert.deepEqual(
      byQuery.map((item) => item.id),
      ["lh-1"],
    );

    const byLight = filterLighthouses(sampleLighthouses, { query: "20s" });
    assert.deepEqual(
      byLight.map((item) => item.id),
      ["lh-3"],
    );

    const byCountry = filterLighthouses(sampleLighthouses, { country: "United States" });
    assert.deepEqual(
      byCountry.map((item) => item.id),
      ["lh-1", "lh-2"],
    );

    const byUnknownCountry = filterLighthouses(sampleLighthouses, { country: UNKNOWN_COUNTRY });
    assert.deepEqual(
      byUnknownCountry.map((item) => item.id),
      ["lh-4"],
    );

    const combined = filterLighthouses(sampleLighthouses, {
      query: "hatteras",
      country: "United States",
    });
    assert.deepEqual(
      combined.map((item) => item.id),
      ["lh-2"],
    );
  });

  it("sorts lighthouses without mutating the input array", () => {
    const originalOrder = sampleLighthouses.map((item) => item.id);

    assert.deepEqual(
      sortLighthouses(sampleLighthouses, "name-asc").map((item) => item.id),
      ["lh-2", "lh-4", "lh-1", "lh-3"],
    );
    assert.deepEqual(
      sortLighthouses(sampleLighthouses, "name-desc").map((item) => item.id),
      ["lh-3", "lh-1", "lh-4", "lh-2"],
    );
    assert.deepEqual(
      sortLighthouses(sampleLighthouses, "country-asc").map((item) => item.id),
      ["lh-3", "lh-1", "lh-2", "lh-4"],
    );
    assert.deepEqual(
      sortLighthouses(sampleLighthouses, "height-desc").map((item) => item.id),
      ["lh-2", "lh-3", "lh-1", "lh-4"],
    );
    assert.deepEqual(
      sortLighthouses(sampleLighthouses, "oldest").map((item) => item.id),
      ["lh-3", "lh-1", "lh-2", "lh-4"],
    );

    assert.deepEqual(
      sampleLighthouses.map((item) => item.id),
      originalOrder,
    );
  });

  it("groups by country alphabetically with unknown countries last and attaches catalog totals", () => {
    const sorted = sortLighthouses(sampleLighthouses, "name-asc");
    const groups = groupLighthousesByCountry(sorted, {
      Spain: 400,
      "United States": 873,
    });

    assert.deepEqual(
      groups.map((group) => ({
        country: group.country,
        ids: group.lighthouses.map((item) => item.id),
        catalogTotal: group.catalogTotal,
      })),
      [
        { country: "Spain", ids: ["lh-3"], catalogTotal: 400 },
        { country: "United States", ids: ["lh-2", "lh-1"], catalogTotal: 873 },
        { country: UNKNOWN_COUNTRY, ids: ["lh-4"], catalogTotal: null },
      ],
    );

    assert.deepEqual(getAvailableCountries(sampleLighthouses), [
      { country: "Spain", count: 1 },
      { country: "United States", count: 2 },
      { country: UNKNOWN_COUNTRY, count: 1 },
    ]);
  });

  it("restores removed lighthouses at their original index without duplicating", () => {
    const remaining = sampleLighthouses.filter((item) => item.id !== "lh-2");
    const restored = insertLighthouseAt(remaining, sampleLighthouses[1], 1);
    assert.deepEqual(
      restored.map((item) => item.id),
      ["lh-1", "lh-2", "lh-3", "lh-4"],
    );

    // Restoring an already-present lighthouse deduplicates cleanly.
    const deduplicated = insertLighthouseAt(restored, sampleLighthouses[1], 0);
    assert.deepEqual(
      deduplicated.map((item) => item.id),
      ["lh-2", "lh-1", "lh-3", "lh-4"],
    );
  });

  it("computes personal stats, country progress, highlights, and milestones", () => {
    const smallCountry = makeLighthouse({
      id: "lh-aruba-1",
      name: "California Lighthouse",
      state: "Noord",
      country: "Aruba",
      height: 30,
      year_built: 1916,
    });
    const smallCountry2 = makeLighthouse({
      id: "lh-aruba-2",
      name: "Colorado Point Light",
      state: "San Nicolas",
      country: "Aruba",
      height: 10,
      year_built: 1881,
    });

    const stats = computeCollectionStats(
      [...sampleLighthouses, smallCountry, smallCountry2],
      {
        catalogTotal: 1000,
        countryTotals: {
          "United States": 873,
          Spain: 400,
          Aruba: 2,
        },
      },
    );

    assert.equal(stats.totalSaved, 6);
    assert.equal(stats.catalogTotal, 1000);
    assert.equal(formatPercent(stats.globalPercent), "0.6%");
    assert.equal(stats.countryCount, 3);
    assert.equal(stats.regionCount, 5);
    assert.equal(stats.completedCountriesCount, 1);
    assert.equal(stats.tallest?.id, "lh-2");
    assert.equal(stats.oldest?.id, "lh-3");

    const aruba = stats.countryProgress.find((item) => item.country === "Aruba");
    assert.deepEqual(aruba, {
      country: "Aruba",
      count: 2,
      catalogTotal: 2,
      percent: 100,
      isComplete: true,
    });

    const byId = new Map(stats.milestones.map((milestone) => [milestone.id, milestone]));
    assert.equal(byId.get("first-light")?.achieved, true);
    assert.equal(byId.get("harbor-watch")?.achieved, true);
    assert.equal(byId.get("coastal-keeper")?.achieved, false);
    assert.equal(byId.get("crossing-borders")?.achieved, true);
    assert.equal(byId.get("full-coastline")?.achieved, true);
    assert.equal(byId.get("century-beacon")?.achieved, true);
    assert.equal(byId.get("skyward-tower")?.achieved, true);
    assert.equal(stats.nextMilestone?.id, "coastal-keeper");
  });

  it("matches the shipped static index and detail shards in countryCatalog", () => {
    const read = (path: string) =>
      JSON.parse(readFileSync(`${import.meta.dirname}/../public/data/lighthouses/${path}`, "utf8"));
    const index: LighthouseIndex = read("index.json");
    assert.equal(CATALOG_TOTAL_FALLBACK, index.points.length);

    const actualCounts: Record<string, number> = {};
    for (let shard = 0; shard < DETAIL_SHARD_COUNT; shard += 1) {
      const records: LighthouseDetailShard = read(getDetailShardFile(shard));
      for (const lighthouse of Object.values(records)) {
        const country = lighthouse.country.trim();
        if (country) {
          actualCounts[country] = (actualCounts[country] ?? 0) + 1;
        }
      }
    }

    assert.equal(CATALOG_COUNTRY_COUNT, Object.keys(actualCounts).length);
    assert.deepEqual(COUNTRY_LIGHTHOUSE_COUNTS, actualCounts);
  });
});
