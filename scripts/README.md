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
