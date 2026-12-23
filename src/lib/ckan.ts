import { TtlCache } from "./cache.js";
import { VERSION } from "../version.js";
import {
  PROFILE_SAMPLE_DEFAULT,
  PROFILE_SAMPLE_MAX,
  PROFILE_TOP_VALUES_DEFAULT,
  profileRecords,
  type FieldProfile,
} from "./profile.js";

export const DEFAULT_BASE_URL = "https://data.gov.il/api/3/action";
export const DEFAULT_USER_AGENT = `il-opendata-mcp/${VERSION} (+https://github.com/Shtibel1/il-opendata-mcp)`;
/** Default TTL for cached CKAN GET responses (5 minutes). The catalog changes slowly. */
export const DEFAULT_CACHE_TTL_MS = 5 * 60_000;
/** Default maximum number of cached CKAN responses (oldest evicted first). */
export const DEFAULT_CACHE_MAX_ENTRIES = 256;
export const SEARCH_ROWS_DEFAULT = 10;
export const SEARCH_ROWS_MAX = 50;
export const DATASTORE_LIMIT_DEFAULT = 10;
export const DATASTORE_LIMIT_MAX = 100;
export const NOTES_MAX_CHARS = 500;
export const ORGANIZATIONS_LIMIT_DEFAULT = 25;
export const ORGANIZATIONS_LIMIT_MAX = 100;
/** list_field_values: distinct values returned by default / at most. */
export const FIELD_VALUES_LIMIT_DEFAULT = 100;
export const FIELD_VALUES_LIMIT_MAX = 1000;
/** count_records: maximum group_by values counted per call. */
export const COUNT_GROUP_VALUES_MAX = 25;
/** Parallel CKAN requests used when counting group_by values. */
export const COUNT_CONCURRENCY = 4;
/** search_records: maximum number of sort keys. */
export const SORT_KEYS_MAX = 5;
/** Maximum values in one multi-value (OR) filter. */
export const FILTER_VALUES_MAX = 100;
/** CKAN organization slugs: lowercase letters, digits, "-" and "_" (2-100 chars). */
export const ORGANIZATION_NAME_PATTERN = /^[a-z0-9_-]{2,100}$/;
/** CKAN resource formats: short ASCII tokens such as CSV, JSON, XLSX, GeoJSON, PDF. */
export const FORMAT_NAME_PATTERN = /^[A-Za-z0-9._-]{1,32}$/;
/** Common resource formats on data.gov.il, used for prompt argument completion. */
export const COMMON_FORMATS = ["CSV", "JSON", "XLSX", "GeoJSON", "SHP", "PDF", "XML", "KML"] as const;
/** Supported dataset search sort orders. */
export const DATASET_SORT_OPTIONS = ["relevance", "recent", "newest"] as const;
export type DatasetSort = (typeof DATASET_SORT_OPTIONS)[number];

export interface CkanClientOptions {
  baseUrl?: string;
  fetch?: typeof fetch;
  userAgent?: string;
  timeoutMs?: number;
  /**
   * How long successful CKAN responses are cached in memory, keyed by request URL.
   * Concurrent identical requests share one network call and errors are never cached.
   * 0 disables caching. Default 5 minutes.
   */
  cacheTtlMs?: number;
  /** Maximum cached responses (oldest evicted first). Default 256. */
  cacheMaxEntries?: number;
  /** Clock used for cache expiry (injectable for tests). Default Date.now. */
  now?: () => number;
}

export interface CompactResource {
  id: string;
  name: string;
  format: string;
  datastore_active: boolean;
  last_modified: string | null;
}

export interface CompactDataset {
  id: string;
  name: string;
  title: string;
  notes: string;
  organization: string | null;
  tags: string[];
  metadata_modified: string | null;
  resources: CompactResource[];
  datastoreActiveCount: number;
}

export interface DatasetSearchResult {
  count: number;
  datasets: CompactDataset[];
}

export interface DatastoreField {
  id: string;
  type: string;
}

export interface ResourceDescription {
  resource_id: string;
  total: number;
  fields: DatastoreField[];
}

export interface RecordSearchResult {
  total: number;
  fields: DatastoreField[];
  records: Record<string, unknown>[];
}

export interface SearchDatasetsParams {
  q?: string;
  /** Restrict results to one publishing organization (CKAN slug, see listOrganizations). */
  organization?: string;
  /** Restrict results to datasets carrying this CKAN tag (Hebrew or English). */
  tag?: string;
  /** Restrict results to datasets with at least one resource in this format (e.g. "CSV", "JSON", "XLSX"). */
  format?: string;
  /** Sort order: "relevance" (default), "recent" (metadata_modified desc), or "newest" (metadata_created desc). */
  sort?: DatasetSort;
  rows?: number;
  start?: number;
}

export interface CompactOrganization {
  name: string;
  title: string;
  package_count: number;
  resources_count: number;
}

export interface OrganizationListResult {
  /** Number of organizations matching `q` (before limit/offset). */
  total: number;
  organizations: CompactOrganization[];
}

export interface ListOrganizationsParams {
  /** Case-insensitive substring match on slug or (Hebrew) title. */
  q?: string;
  limit?: number;
  offset?: number;
}

export type FilterScalar = string | number | boolean;
/** Exact-match datastore filter: one value, or an array meaning "any of these" (OR). */
export type FilterValue = FilterScalar | FilterScalar[];
export type RecordFilters = Record<string, FilterValue>;

export interface SortKey {
  field: string;
  direction?: "asc" | "desc";
}

export interface SearchRecordsParams {
  resource_id: string;
  q?: string;
  filters?: RecordFilters;
  limit?: number;
  offset?: number;
  fields?: string[];
  /** Sort keys applied in order, e.g. [{ field: "shnat_yitzur", direction: "desc" }]. */
  sort?: SortKey[];
}

export interface CountRecordsParams {
  resource_id: string;
  q?: string;
  filters?: RecordFilters;
  /** Count records per value of one field (exact match), on top of q/filters. */
  group_by?: { field: string; values: FilterScalar[] };
}

export interface CountGroup {
  value: FilterScalar;
  count: number;
  /** count / total, rounded to 4 decimals (0 when total is 0). */
  share: number;
}

export interface CountRecordsResult {
  resource_id: string;
  /** Records matching q/filters. */
  total: number;
  group_by?: {
    field: string;
    /** Sorted by count, descending. */
    groups: CountGroup[];
    /** Matching records whose field has none of the requested values. */
    other: number;
  };
}

export interface ListFieldValuesParams {
  resource_id: string;
  field: string;
  q?: string;
  filters?: RecordFilters;
  limit?: number;
}

export interface FieldValuesResult {
  resource_id: string;
  field: string;
  /** Distinct values CKAN reports for the field under q/filters (null counts as one). */
  total_distinct: number;
  /** Distinct non-null values, sorted (numbers numerically, text in Hebrew collation). */
  values: FilterScalar[];
  has_null: boolean;
  /** True when every distinct value was returned. */
  complete: boolean;
  note?: string;
}

export interface ProfileResourceParams {
  resource_id: string;
  q?: string;
  filters?: RecordFilters;
  /** Only profile these fields (default: every field). */
  fields?: string[];
  /** Rows to sample (default 200, max 1000). */
  sample_size?: number;
  /** Row offset where the sample starts (default 0). */
  offset?: number;
  /** Most frequent values reported per field (default 5, max 20). */
  top_values?: number;
}

export interface ResourceProfile {
  resource_id: string;
  /** Records matching q/filters (the whole resource when neither is given). */
  total: number;
  /** Rows actually profiled. */
  sample_size: number;
  offset: number;
  /** sample_size / total, rounded to 4 decimals. */
  coverage: number;
  /** True when the sample covers every matching record, so stats are exact. */
  exact: boolean;
  note?: string;
  fields: FieldProfile[];
}

export function capProfileSample(size?: number): number {
  return clamp(size, PROFILE_SAMPLE_DEFAULT, PROFILE_SAMPLE_MAX);
}

interface CkanErrorBody {
  message?: string;
  __type?: string;
}

interface CkanEnvelope<T> {
  success?: boolean;
  result?: T;
  error?: CkanErrorBody | string;
}

interface RawTag {
  name?: string;
  display_name?: string;
}

interface RawOrganization {
  name?: string;
  title?: string;
}

interface RawResource {
  id?: string;
  name?: string;
  format?: string;
  datastore_active?: unknown;
  last_modified?: string | null;
}

interface RawPackage {
  id?: string;
  name?: string;
  title?: string;
  notes?: string | null;
  organization?: RawOrganization | string | null;
  tags?: RawTag[];
  metadata_modified?: string | null;
  resources?: RawResource[];
}

interface RawOrganizationListItem {
  name?: string;
  title?: string;
  display_name?: string;
  package_count?: number;
  resources_count?: number;
  __extras?: { package_count?: number; display_name?: string };
}

interface RawPackageSearch {
  count?: number;
  results?: RawPackage[];
}

interface RawDatastoreSearch {
  total?: number;
  fields?: Array<{ id?: string; type?: string }>;
  records?: Record<string, unknown>[];
}

export function capSearchRows(rows?: number): number {
  return clamp(rows, SEARCH_ROWS_DEFAULT, SEARCH_ROWS_MAX);
}

export function capDatastoreLimit(limit?: number): number {
  return clamp(limit, DATASTORE_LIMIT_DEFAULT, DATASTORE_LIMIT_MAX);
}

export function truncateNotes(notes: string | null | undefined): string {
  const text = notes ?? "";
  if (text.length <= NOTES_MAX_CHARS) return text;
  return text.slice(0, NOTES_MAX_CHARS);
}

export function capOrganizationsLimit(limit?: number): number {
  return clamp(limit, ORGANIZATIONS_LIMIT_DEFAULT, ORGANIZATIONS_LIMIT_MAX);
}

/** Builds a safe CKAN `fq` clause, rejecting anything that is not a plain organization slug. */
export function organizationFilterQuery(organization: string): string {
  const slug = organization.trim();
  if (!ORGANIZATION_NAME_PATTERN.test(slug)) {
    throw new Error(
      `Invalid organization "${organization}": expected a CKAN slug such as "ministry_of_transport" (use list_organizations)`,
    );
  }
  return `organization:${slug}`;
}

/** Builds a safe CKAN `fq` clause for a resource format (e.g. "CSV", "JSON", "GeoJSON"). */
export function formatFilterQuery(format: string): string {
  const clean = format.trim();
  if (!FORMAT_NAME_PATTERN.test(clean)) {
    throw new Error(`Invalid format "${format}": expected a format such as "CSV", "JSON" or "XLSX"`);
  }
  return `res_format:${clean}`;
}

/** Builds a safe CKAN `fq` clause for a dataset tag (Hebrew or English, quoted for multi-word tags). */
export function tagFilterQuery(tag: string): string {
  const clean = tag.trim();
  if (clean.length === 0 || clean.length > 100 || /["\\\u0000-\u001f]/.test(clean)) {
    throw new Error(`Invalid tag "${tag}": expected a non-empty tag without quotes or control characters`);
  }
  return `tags:"${clean}"`;
}

/** Combines optional organization, tag and format filters into one Solr `fq` expression. */
export function buildDatasetFilterQuery(params: {
  organization?: string;
  tag?: string;
  format?: string;
}): string | undefined {
  const clauses: string[] = [];
  if (params.organization !== undefined) clauses.push(organizationFilterQuery(params.organization));
  if (params.tag !== undefined) clauses.push(tagFilterQuery(params.tag));
  if (params.format !== undefined) clauses.push(formatFilterQuery(params.format));
  return clauses.length > 0 ? clauses.join(" AND ") : undefined;
}

/** Maps a DatasetSort value to CKAN's `package_search` `sort` parameter (undefined for default relevance). */
export function datasetSortClause(sort: DatasetSort | undefined): string | undefined {
  if (sort === undefined || sort === "relevance") return undefined;
  if (sort === "recent") return "metadata_modified desc";
  if (sort === "newest") return "metadata_created desc";
  throw new Error(`Invalid dataset sort "${String(sort)}": expected relevance, recent or newest`);
}

export function capFieldValuesLimit(limit?: number): number {
  return clamp(limit, FIELD_VALUES_LIMIT_DEFAULT, FIELD_VALUES_LIMIT_MAX);
}

/** Field names are passed to CKAN as quoted identifiers, so reject anything that could break quoting. */
export function validateFieldName(field: string, label = "field"): string {
  const name = field.trim();
  if (name.length === 0 || name.length > 100 || /["\\,\u0000-\u001f]/.test(name)) {
    throw new Error(`Invalid ${label} "${field}": expected a datastore field name (see describe_resource)`);
  }
  return name;
}

/** Builds a CKAN datastore `sort` clause such as `"shnat_yitzur" desc, "mispar_rechev" asc`. */
export function buildSortClause(sort: SortKey[] | undefined): string | undefined {
  if (!sort || sort.length === 0) return undefined;
  if (sort.length > SORT_KEYS_MAX) {
    throw new Error(`Too many sort keys (${sort.length}); at most ${SORT_KEYS_MAX}`);
  }
  return sort
    .map((key) => {
      const direction = key.direction ?? "asc";
      if (direction !== "asc" && direction !== "desc") {
        throw new Error(`Invalid sort direction "${String(direction)}": expected asc or desc`);
      }
      return `"${validateFieldName(key.field, "sort field")}" ${direction}`;
    })
    .join(", ");
}

function isFilterScalar(value: unknown): value is FilterScalar {
  return typeof value === "string" || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value));
}

/** Validates datastore filters and serializes them for CKAN (undefined when empty). */
export function serializeFilters(filters: RecordFilters | undefined): string | undefined {
  if (!filters) return undefined;
  const entries = Object.entries(filters);
  if (entries.length === 0) return undefined;
  for (const [field, value] of entries) {
    validateFieldName(field, "filter field");
    if (Array.isArray(value)) {
      if (value.length === 0 || value.length > FILTER_VALUES_MAX) {
        throw new Error(`Filter "${field}" must list 1-${FILTER_VALUES_MAX} values`);
      }
      if (!value.every(isFilterScalar)) throw new Error(`Filter "${field}" values must be strings, numbers or booleans`);
    } else if (!isFilterScalar(value)) {
      throw new Error(`Filter "${field}" must be a string, number, boolean or an array of them`);
    }
  }
  return JSON.stringify(filters);
}

function compareValues(a: FilterScalar, b: FilterScalar): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), "he");
}

async function mapWithConcurrency<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

function toCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export function mapOrganizationListItem(raw: RawOrganizationListItem): CompactOrganization {
  const name = raw.name ?? "";
  return {
    name,
    title: raw.title || raw.display_name || raw.__extras?.display_name || name,
    package_count: toCount(raw.package_count ?? raw.__extras?.package_count),
    resources_count: toCount(raw.resources_count),
  };
}

function clamp(value: number | undefined, fallback: number, max: number): number {
  if (value === undefined || Number.isNaN(value)) return fallback;
  return Math.min(Math.max(0, Math.floor(value)), max);
}

function isDatastoreActive(value: unknown): boolean {
  return value === true || value === "true";
}

function mapOrganization(org: RawPackage["organization"]): string | null {
  if (!org) return null;
  if (typeof org === "string") return org;
  return org.title || org.name || null;
}

function mapTags(tags: RawTag[] | undefined): string[] {
  return (tags ?? [])
    .map((tag) => tag.display_name || tag.name || "")
    .filter((tag) => tag.length > 0);
}

function mapResource(resource: RawResource): CompactResource {
  return {
    id: resource.id ?? "",
    name: resource.name ?? resource.id ?? "",
    format: resource.format ?? "",
    datastore_active: isDatastoreActive(resource.datastore_active),
    last_modified: resource.last_modified ?? null,
  };
}

export function mapPackage(pkg: RawPackage): CompactDataset {
  const resources = (pkg.resources ?? []).map(mapResource);
  return {
    id: pkg.id ?? "",
    name: pkg.name ?? pkg.id ?? "",
    title: pkg.title ?? pkg.name ?? "",
    notes: truncateNotes(pkg.notes),
    organization: mapOrganization(pkg.organization),
    tags: mapTags(pkg.tags),
    metadata_modified: pkg.metadata_modified ?? null,
    resources,
    datastoreActiveCount: resources.filter((resource) => resource.datastore_active).length,
  };
}

function mapFields(fields: RawDatastoreSearch["fields"]): DatastoreField[] {
  return (fields ?? [])
    .filter((field) => field.id && field.id !== "_id" && field.id !== "_full_text")
    .map((field) => ({ id: field.id as string, type: field.type ?? "text" }));
}

function ckanErrorMessage(error: CkanEnvelope<unknown>["error"], action: string): string {
  if (!error) return `CKAN action ${action} failed`;
  if (typeof error === "string") return error;
  return error.message || error.__type || `CKAN action ${action} failed`;
}

export class CkanClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly userAgent: string;
  private readonly timeoutMs: number;
  private readonly cache: TtlCache<unknown>;

  constructor(options: CkanClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, "");
    this.fetchImpl = options.fetch ?? fetch;
    this.userAgent = options.userAgent ?? DEFAULT_USER_AGENT;
    this.timeoutMs = options.timeoutMs ?? 20_000;
    const ttl = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
    this.cache = new TtlCache<unknown>(
      Number.isFinite(ttl) ? Math.max(0, ttl) : DEFAULT_CACHE_TTL_MS,
      options.cacheMaxEntries ?? DEFAULT_CACHE_MAX_ENTRIES,
      options.now ?? Date.now,
    );
  }

  /** Whether CKAN responses are cached (cacheTtlMs > 0). */
  get cacheEnabled(): boolean {
    return this.cache.enabled;
  }

  /** Number of cached CKAN responses (diagnostics/tests). */
  get cacheSize(): number {
    return this.cache.size;
  }

  /** Drop every cached CKAN response. */
  clearCache(): void {
    this.cache.clear();
  }

  async searchDatasets(params: SearchDatasetsParams): Promise<DatasetSearchResult> {
    const q = params.q?.trim();
    const result = await this.request<RawPackageSearch>("package_search", {
      q: q ? q : undefined,
      fq: buildDatasetFilterQuery({
        organization: params.organization,
        tag: params.tag,
        format: params.format,
      }),
      sort: datasetSortClause(params.sort),
      rows: capSearchRows(params.rows),
      start: params.start === undefined ? undefined : Math.max(0, Math.floor(params.start)),
    });
    return {
      count: result.count ?? 0,
      datasets: (result.results ?? []).map(mapPackage),
    };
  }

  async listOrganizations(params: ListOrganizationsParams = {}): Promise<OrganizationListResult> {
    // data.gov.il publishes ~60 organizations, so one call is cheap and lets us
    // match Hebrew titles locally (CKAN's own `q` only matches the slug).
    const raw = await this.request<RawOrganizationListItem[]>("organization_list", {
      all_fields: "true",
      limit: 1000,
    });
    const needle = params.q?.trim().toLocaleLowerCase() ?? "";
    const matches = raw
      .map(mapOrganizationListItem)
      .filter((org) => org.name.length > 0)
      .filter(
        (org) =>
          needle.length === 0 ||
          org.name.toLocaleLowerCase().includes(needle) ||
          org.title.toLocaleLowerCase().includes(needle),
      )
      .sort((a, b) => b.package_count - a.package_count || a.name.localeCompare(b.name));
    const offset = params.offset === undefined ? 0 : Math.max(0, Math.floor(params.offset));
    return {
      total: matches.length,
      organizations: matches.slice(offset, offset + capOrganizationsLimit(params.limit)),
    };
  }

  async getDataset(id: string): Promise<CompactDataset> {
    const result = await this.request<RawPackage>("package_show", { id });
    return mapPackage(result);
  }

  async describeResource(resourceId: string): Promise<ResourceDescription> {
    try {
      const result = await this.request<RawDatastoreSearch>("datastore_search", {
        resource_id: resourceId,
        limit: 0,
      });
      return {
        resource_id: resourceId,
        total: result.total ?? 0,
        fields: mapFields(result.fields),
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.startsWith("CKAN HTTP")) throw err;
      throw new Error(`Resource has no active datastore (${resourceId}): ${message}`);
    }
  }

  async searchRecords(params: SearchRecordsParams): Promise<RecordSearchResult> {
    const query: Record<string, string | number | undefined> = {
      resource_id: params.resource_id,
      limit: capDatastoreLimit(params.limit),
      offset: params.offset === undefined ? undefined : Math.max(0, Math.floor(params.offset)),
      q: params.q,
      fields: params.fields && params.fields.length > 0 ? params.fields.join(",") : undefined,
      filters: serializeFilters(params.filters),
      sort: buildSortClause(params.sort),
    };
    const result = await this.request<RawDatastoreSearch>("datastore_search", query);
    return {
      total: result.total ?? 0,
      fields: mapFields(result.fields),
      records: result.records ?? [],
    };
  }

  /** Exact record count for q/filters, optionally broken down by the values of one field. */
  async countRecords(params: CountRecordsParams): Promise<CountRecordsResult> {
    const q = params.q?.trim() || undefined;
    const base = params.filters ?? {};
    serializeFilters(base);
    const count = async (filters: RecordFilters): Promise<number> => {
      const result = await this.request<RawDatastoreSearch>("datastore_search", {
        resource_id: params.resource_id,
        limit: 0,
        q,
        filters: serializeFilters(filters),
      });
      return result.total ?? 0;
    };

    if (!params.group_by) {
      return { resource_id: params.resource_id, total: await count(base) };
    }

    const field = validateFieldName(params.group_by.field, "group_by field");
    if (Object.prototype.hasOwnProperty.call(base, field)) {
      throw new Error(`group_by field "${field}" is also in filters; remove it from one of them`);
    }
    const values: FilterScalar[] = [];
    for (const value of params.group_by.values) {
      if (!isFilterScalar(value)) throw new Error("group_by values must be strings, numbers or booleans");
      if (!values.some((seen) => seen === value)) values.push(value);
    }
    if (values.length === 0 || values.length > COUNT_GROUP_VALUES_MAX) {
      throw new Error(
        `group_by needs 1-${COUNT_GROUP_VALUES_MAX} values (use list_field_values to discover them)`,
      );
    }

    const [total, counts] = await Promise.all([
      count(base),
      mapWithConcurrency(values, COUNT_CONCURRENCY, (value) => count({ ...base, [field]: value })),
    ]);
    const groups = values
      .map((value, index) => {
        const n = counts[index] ?? 0;
        return { value, count: n, share: total > 0 ? Math.round((n / total) * 10_000) / 10_000 : 0 };
      })
      .sort((a, b) => b.count - a.count || compareValues(a.value, b.value));
    const grouped = groups.reduce((sum, group) => sum + group.count, 0);
    return {
      resource_id: params.resource_id,
      total,
      group_by: { field, groups, other: Math.max(0, total - grouped) },
    };
  }

  /** Distinct values of one field (CKAN datastore_search with distinct=true). */
  async listFieldValues(params: ListFieldValuesParams): Promise<FieldValuesResult> {
    const field = validateFieldName(params.field);
    const result = await this.request<RawDatastoreSearch>("datastore_search", {
      resource_id: params.resource_id,
      fields: field,
      distinct: "true",
      limit: capFieldValuesLimit(params.limit),
      q: params.q?.trim() || undefined,
      filters: serializeFilters(params.filters),
    });
    const seen = new Set<string>();
    const values: FilterScalar[] = [];
    let hasNull = false;
    for (const record of result.records ?? []) {
      const value = record[field];
      if (value === null || value === undefined) {
        hasNull = true;
        continue;
      }
      const scalar: FilterScalar = isFilterScalar(value) ? value : JSON.stringify(value);
      const key = `${typeof scalar}:${String(scalar)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      values.push(scalar);
    }
    values.sort(compareValues);
    const totalDistinct = result.total ?? values.length + (hasNull ? 1 : 0);
    const complete = values.length + (hasNull ? 1 : 0) >= totalDistinct;
    return {
      resource_id: params.resource_id,
      field,
      total_distinct: totalDistinct,
      values,
      has_null: hasNull,
      complete,
      ...(complete
        ? {}
        : {
            note:
              "Partial list: data.gov.il applies the row limit before DISTINCT on large resources. Narrow it with q/filters, raise limit, or check candidates with count_records.",
          }),
    };
  }

  /**
   * Profile a datastore resource from one sample request: per-field inferred kind,
   * missing rate, distinct count, min/max/mean, top values and examples.
   */
  async profileResource(params: ProfileResourceParams): Promise<ResourceProfile> {
    const selected = params.fields?.map((field) => validateFieldName(field));
    if (selected && selected.length === 0) throw new Error("fields must list at least one field name");
    const sampleSize = Math.max(1, capProfileSample(params.sample_size));
    const offset = params.offset === undefined ? 0 : Math.max(0, Math.floor(params.offset));
    const result = await this.request<RawDatastoreSearch>("datastore_search", {
      resource_id: params.resource_id,
      limit: sampleSize,
      offset: offset > 0 ? offset : undefined,
      q: params.q?.trim() || undefined,
      filters: serializeFilters(params.filters),
      fields: selected ? [...new Set(selected)].join(",") : undefined,
      // Stable order, so offset pages through the resource deterministically.
      sort: '"_id" asc',
    });
    const records = result.records ?? [];
    const total = result.total ?? records.length;
    const fields = mapFields(result.fields);
    const sampled = records.length;
    const exact = offset === 0 && sampled >= total;
    return {
      resource_id: params.resource_id,
      total,
      sample_size: sampled,
      offset,
      coverage: total > 0 ? Math.round((sampled / total) * 10_000) / 10_000 : 0,
      exact,
      ...(exact
        ? {}
        : {
            note: `Statistics describe ${sampled} rows starting at offset ${offset} (in _id order), not all ${total}. Use count_records for exact counts and list_field_values for full value lists.`,
          }),
      fields: profileRecords(fields, records, params.top_values ?? PROFILE_TOP_VALUES_DEFAULT),
    };
  }

  private request<T>(action: string, params: Record<string, string | number | undefined>): Promise<T> {
    const url = new URL(`${this.baseUrl}/${action}`);
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined) continue;
      url.searchParams.set(key, String(value));
    }
    // Sort parameters so equivalent requests share one cache key.
    url.searchParams.sort();
    const href = url.toString();
    return this.cache.getOrCreate(href, () => this.fetchAction<T>(action, href)) as Promise<T>;
  }

  private async fetchAction<T>(action: string, url: string): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        headers: {
          Accept: "application/json",
          "User-Agent": this.userAgent,
        },
        signal: controller.signal,
      });
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        throw new Error(`CKAN request timed out after ${this.timeoutMs}ms (${action})`);
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) {
      const hint =
        response.status === 404 && action.startsWith("datastore_")
          ? " (data.gov.il answers invalid datastore queries with 404: check the resource_id with describe_resource and the field names in filters, fields and sort)"
          : "";
      throw new Error(
        `CKAN HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ""} for ${action}${hint}`,
      );
    }

    let body: CkanEnvelope<T>;
    try {
      body = (await response.json()) as CkanEnvelope<T>;
    } catch {
      throw new Error(`CKAN returned non-JSON for ${action}`);
    }

    if (!body.success) {
      throw new Error(ckanErrorMessage(body.error, action));
    }
    if (body.result === undefined) {
      throw new Error(`CKAN action ${action} returned no result`);
    }
    return body.result;
  }
}
