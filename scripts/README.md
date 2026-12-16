# Lighthouse data scripts

The lighthouse dataset the app serves lives in
`lighthouse-frontend/public/data/lighthouses/` and is committed. These scripts
change it by way of a scratch SQLite database.

Run everything from the repo root with [Bun](https://bun.sh):

```sh
bun install
bun run scripts/load_work_db.ts    # published files -> scripts/.work/lighthouses.db
bun run scripts/<script>.ts        # change the data
bun run scripts/export_static.ts   # working database -> published files
```

Both export and search index regeneration update the collection summary in
`lighthouse-frontend/src/components/features/lighthouses/countryCatalog.ts`.
Review and commit that file alongside the published data.

| Script | What it does |
| --- | --- |
| `load_work_db.ts` | Rebuilds the working database from the published files |
| `export_static.ts` | Writes the working database back out as the published files (`index.json`, `search.json`, and `details/`) |
| `generate_search_index.ts` | Rebuilds `public/data/lighthouses/search.json` directly from the published `details/` shards (runs with Node 24+ or Bun) |
| `populate_data.ts` | Imports lighthouses from the OpenStreetMap extract in `global_lighthouses.json` |
| `enrich_wikidata.ts` | Fills in height, year built and descriptions from Wikidata |
| `find_photos.ts` | Searches Wikimedia Commons for a photo of each lighthouse that has none, accepting only photos taken within 300 m whose title says they show a lighthouse. Run with `--apply` afterwards to write the results, then `repair_images.ts` |
| `source_images.ts` | Older, looser photo search: takes the nearest file within 1 km without checking what it shows. Prefer `find_photos.ts` |
| `repair_images.ts` | Fixes photo references, removes images that are not of the lighthouse, and fills in each photo's author, licence and source page |
| `deduplicate.ts`, `check_duplicates.ts`, `audit_proximity.ts` | Find and merge duplicate entries |
| `prune_unnamed.ts` | Removes unnamed, insignificant entries |
| `fill_locations.ts` | Sets each lighthouse's country and region from its coordinates, offline, using Natural Earth boundaries |
| `db_audit.ts` | Prints coverage statistics |

The working database is a scratch copy: it is ignored by git and safe to delete.

## Catalogue sources

[December 2026 additions](sources/catalogue-2026-12.jsonl) records the 371
lighthouses updated in this pass. Each line gives the existing record ID,
source URL, and fields supplied by that source. A record can have multiple
sources. The file is an audit trail and is separate from the public export.

- OpenStreetMap links identify objects in the 2026-03-30 extract in
  `global_lighthouses.json` (© OpenStreetMap contributors, ODbL). This pass
  uses explicit building and landmark heights in metres. Existing heights
  can include focal elevations from the original import.
- Wikidata links point to the revisions used for labels and light
  characteristics (P1030). Matches used the OSM Wikidata tag, lighthouse
  classification and coordinates within 120 m. Some names use local labels
  or include the locality to distinguish generic names.
- For Russ Rowlett's *The Lighthouse Directory*, the optional `admiralty`
  field identifies the entry matched to the OSM light reference. Other
  entries can be found by station name and location. Construction dates
  refer to the matched tower. For example, Cayo Arenas is the 22 m tower
  from 1959, which became inactive when its replacement opened in 2012.
- Photo records include the Wikimedia Commons file page, author and licence.
  The nine files were linked without editing. Counts of existing image URLs
  exclude placeholders and do not establish availability or licensing.

[December 2026 photo enrichment](sources/images-2026-12-enrichment.jsonl) records
309 additional Wikimedia Commons photos (including 8 replacing non-Wikimedia links)
matched via Commons category traversal, wider geosearch (up to 2.5 km with name/category
confirmation), Wikidata/multilingual Wikipedia (`P18`, `P373`, Commons `P180`, and
curated lighthouse lists), and full-text Commons `File:` search. Every added file
carries a verified free/open licence, full author/licence/source attribution, and
passed deduplication, coordinate/direction/sub-light checks, and manual spot-checking.

[December 2026 visually verified enrichment](sources/images-2026-12-visual.jsonl)
records 106 additional Wikimedia Commons photos (102 visually verified from 3,399
contact-sheet thumbnails of geotagged nearby photos and search hits, plus 4 verified
Wikidata country+name `P18` matches), bringing renderable coverage past 50%
(4,957 / 9,837) with zero CSP changes.

The pass left uncertain offshore jurisdictions blank. Light patterns are
catalogue information and should not be used for navigation.
