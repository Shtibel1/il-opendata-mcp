# Changelog

## 0.8.0 — 2026-12-23

- `search_datasets` gains `tag` (Hebrew or English, quoted for multi-word tags), `format` (`res_format:<FORMAT>`, e.g. `CSV`, `JSON`, `XLSX`, `GeoJSON`), and `sort` (`relevance`, `recent` via `metadata_modified desc`, `newest` via `metadata_created desc`). Filters combine safely with `organization` in one Solr `fq` clause, and `CompactDataset` now includes `metadata_modified`.
- MCP prompts with argument completion (`src/prompts.ts`): `explore_dataset`, `find_datasets`, `compare_by_field`, and `audit_resource_quality`. Featured dataset names, common resource formats, and sort options autocomplete through `completion/complete`.
- Exported `COMMON_FORMATS`, `DATASET_SORT_OPTIONS`, `formatFilterQuery`, `tagFilterQuery`, `buildDatasetFilterQuery`, and `datasetSortClause` for library use.
- Resolved 3 transitive dependency advisories in `package-lock.json` (`npm audit` clean).

## 0.7.0 — 2026-12-14

- `profile_resource` tool (and `CkanClient.profileResource`): profiles every field (or a `fields` subset) of a datastore resource from one `datastore_search` sample in `_id` order (`sample_size` default 200, max 1000, optional `q`, `filters` and `offset`). Each field reports the declared `type` and the `inferred` kind, null/empty counts and `missing_rate`, `distinct`, `unique` (identifier-like), `min`/`max`/`mean`, text lengths, `top_values` (default 5, max 20) and `examples`.
- Warnings for common data.gov.il traps: numbers or ISO dates stored as `text`, outliers such as `"N/A"` in otherwise numeric or date columns, and fields of unrelated shapes. Digit-only codes inside text columns and leading-zero codes (zip, phone) stay `text`.
- The result carries `total`, `coverage` and `exact`, with a note when the stats come from a partial sample. Long values are shortened to 80 characters.
- The pure profiler is exported as `profileRecords` for library use.

## 0.6.0 — 2026-11-27

- `count_records` tool: exact record count for `q`/`filters` without downloading rows (`datastore_search` with `limit=0`), with an optional `group_by` breakdown (up to 25 values of one field, 4 requests in parallel) returning each count, its share of the total and the remainder.
- `list_field_values` tool: sorted distinct values of one field (`distinct=true`), optionally under `q`/`filters`, with `total_distinct`, `has_null` and a `complete` flag. data.gov.il applies the row limit before DISTINCT on large resources, so partial lists are flagged instead of passed off as complete.
- `search_records` gains `sort` (up to 5 keys, quoted identifiers) and multi-value filters: `{ "tozeret_nm": ["טויוטה יפן", "מאזדה יפן"] }` matches any of them. Filters also accept numbers and booleans.
- Field names in `sort`, `filters`, `group_by` and `list_field_values` are validated before CKAN is called.
- data.gov.il answers invalid datastore queries with an HTML 404; the error now says so and points at `describe_resource` and the field names.

## 0.5.0 — 2026-11-18

- In-memory TTL cache for CKAN GET responses (default 5 minutes, `--cache-ttl` / `IL_OPENDATA_CACHE_TTL`, `0` disables). Concurrent identical requests share one call, errors are never cached, max 256 entries.
- The stateless HTTP mode shares one cached `CkanClient` across all requests; `createServer()` accepts an existing `CkanClient`.
- MCP resources: `opendata://featured`, `opendata://organizations` and the `opendata://dataset/{name}` template (featured datasets listed, name completion, validated names).
- `GET /healthz` and the User-Agent now report the version from a single `src/version.ts`.

## 0.4.0 — 2026-11-13

- `list_organizations` tool and an `organization` filter for `search_datasets`.

## 0.3.0 — 2026-11-10

- Docker image, `ALLOWED_ORIGINS` env and Render one-click deploy.

## 0.2.0 — 2026-11-09

- Stateless Streamable HTTP transport (`--http`) with health check and origin guard.

## 0.1.0 — 2026-11-08

- Initial release: `search_datasets`, `get_dataset`, `describe_resource`, `search_records`, `list_featured_datasets`.
