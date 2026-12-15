// Generates the compact static lighthouse search index from the published
// detail shards under lighthouse-frontend/public/data/lighthouses/details/.
// Run from the repo root with Node 24+ or Bun:
//
//   node scripts/generate_search_index.ts
//   bun run scripts/generate_search_index.ts
//
// scripts/export_static.ts also writes this file when exporting from the
// working database.

import { writeCountryCatalog } from "./write_country_catalog.ts";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  buildSearchIndex,
  SEARCH_INDEX_FILE,
  type LighthouseSearchSourceRecord,
} from "../lighthouse-frontend/src/utils/lighthouseSearch.ts";

const dataDirectory = join(process.cwd(), "lighthouse-frontend", "public", "data", "lighthouses");
const detailsDirectory = join(dataDirectory, "details");
const outputPath = join(dataDirectory, SEARCH_INDEX_FILE);

function loadRecordsFromShards(directory: string): LighthouseSearchSourceRecord[] {
  const shardFiles = readdirSync(directory)
    .filter((file) => file.endsWith(".json"))
    .sort();

  const records: LighthouseSearchSourceRecord[] = [];
  for (const file of shardFiles) {
    const raw = readFileSync(join(directory, file), "utf-8");
    const shard = JSON.parse(raw) as Record<string, Partial<LighthouseSearchSourceRecord>>;
    for (const entry of Object.values(shard)) {
      records.push({
        id: entry.id == null ? "" : String(entry.id),
        name: entry.name == null ? "" : String(entry.name),
        state: entry.state == null ? "" : String(entry.state),
        country: entry.country == null ? "" : String(entry.country),
        longitude: Number(entry.longitude),
        latitude: Number(entry.latitude),
      });
    }
  }
  return records;
}

const records = loadRecordsFromShards(detailsDirectory);
const searchIndex = buildSearchIndex(records);
const serialized = JSON.stringify(searchIndex);
writeFileSync(outputPath, serialized);
writeCountryCatalog(records);

console.log(
  `Generated ${SEARCH_INDEX_FILE}: ${searchIndex.items.length} lighthouses, ` +
  `${searchIndex.states.length} regions, ${searchIndex.countries.length} countries ` +
  `(${(Buffer.byteLength(serialized, "utf-8") / 1024).toFixed(1)} KB).`,
);
