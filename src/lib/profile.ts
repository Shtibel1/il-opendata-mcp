import type { DatastoreField } from "./ckan.js";

/** profile_resource: rows sampled by default / at most. */
export const PROFILE_SAMPLE_DEFAULT = 200;
export const PROFILE_SAMPLE_MAX = 1000;
/** profile_resource: most frequent values reported per field by default / at most. */
export const PROFILE_TOP_VALUES_DEFAULT = 5;
export const PROFILE_TOP_VALUES_MAX = 20;
/** Values longer than this are shortened in top_values/examples to keep the response small. */
export const PROFILE_VALUE_MAX_CHARS = 80;

/** What the sampled values actually look like, independent of the declared CKAN type. */
export type InferredKind = "integer" | "decimal" | "date" | "datetime" | "boolean" | "text" | "mixed" | "empty";

export interface ValueCount {
  value: string | number | boolean;
  count: number;
}

export interface FieldProfile {
  id: string;
  /** Declared datastore type (text, numeric, int, timestamp, ...). */
  type: string;
  inferred: InferredKind;
  /** Sampled rows where the field is null or missing. */
  null_count: number;
  /** Sampled rows where the field is an empty / whitespace-only string. */
  empty_count: number;
  /** (null_count + empty_count) / sample_size, rounded to 4 decimals. */
  missing_rate: number;
  /** Distinct non-missing values in the sample. */
  distinct: number;
  /** Every non-missing sampled value is different (looks like an identifier). */
  unique: boolean;
  /** Smallest / largest value for numeric and date-like fields. */
  min?: number | string;
  max?: number | string;
  /** Mean for numeric fields, rounded to 4 decimals. */
  mean?: number;
  /** Shortest / longest text value (characters) for text fields. */
  min_length?: number;
  max_length?: number;
  /** Most frequent values with their counts (omitted for unique fields). */
  top_values: ValueCount[];
  /** A few distinct example values. */
  examples: Array<string | number | boolean>;
  /** Practical warning, e.g. numbers stored as text sort lexically. */
  note?: string;
}

const INTEGER_TEXT = /^[-+]?\d+$/;
const DECIMAL_TEXT = /^[-+]?(\d+\.\d*|\.\d+|\d+)([eE][-+]?\d+)?$/;
const DATE_TEXT = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME_TEXT = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;
const NUMERIC_TYPES = new Set(["numeric", "int", "int4", "int8", "integer", "bigint", "float", "float8", "double precision"]);

type ValueKind = Exclude<InferredKind, "mixed" | "empty">;

function kindOf(value: unknown): ValueKind {
  if (typeof value === "boolean") return "boolean";
  if (typeof value === "number") return Number.isInteger(value) ? "integer" : "decimal";
  if (typeof value !== "string") return "text";
  const text = value.trim();
  // Leading zeros (phone numbers, zip codes, codes like "007") are identifiers, not numbers.
  if (INTEGER_TEXT.test(text)) return /^[-+]?0\d/.test(text) ? "text" : "integer";
  if (DECIMAL_TEXT.test(text)) return "decimal";
  if (DATE_TEXT.test(text)) return "date";
  if (DATETIME_TEXT.test(text)) return "datetime";
  return "text";
}

/** Share of values that must agree before a field is reported as one kind despite outliers. */
const DOMINANT_KIND_SHARE = 0.9;

type KindFamily = "number" | "date" | "boolean" | "text";

function familyOf(kind: ValueKind): KindFamily {
  if (kind === "integer" || kind === "decimal") return "number";
  if (kind === "date" || kind === "datetime") return "date";
  return kind;
}

/**
 * Combine per-value kinds into one field kind. Returns the kind plus how many
 * values do not fit it (outliers such as "N/A" in a numeric column).
 */
function combineKinds(kinds: Map<ValueKind, number>): { kind: InferredKind; outliers: number } {
  const present = [...kinds.values()].reduce((sum, n) => sum + n, 0);
  if (present === 0) return { kind: "empty", outliers: 0 };
  const families = new Map<KindFamily, number>();
  for (const [kind, n] of kinds) families.set(familyOf(kind), (families.get(familyOf(kind)) ?? 0) + n);
  const [family, n] = [...families.entries()].sort((a, b) => b[1] - a[1])[0] as [KindFamily, number];
  const resolve = (fam: KindFamily): InferredKind => {
    if (fam === "number") return kinds.has("decimal") ? "decimal" : "integer";
    if (fam === "date") return kinds.has("datetime") ? "datetime" : "date";
    return fam;
  };
  // Digit-only values inside a text column are just codes, so only non-text kinds report outliers.
  if (n / present >= DOMINANT_KIND_SHARE) return { kind: resolve(family), outliers: family === "text" ? 0 : present - n };
  // Codes mixing letters and digits (model codes, zip codes with leading zeros) are text.
  if (families.has("text")) return { kind: "text", outliers: 0 };
  return { kind: "mixed", outliers: 0 };
}

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function shorten<T extends string | number | boolean>(value: T): T | string {
  if (typeof value !== "string" || value.length <= PROFILE_VALUE_MAX_CHARS) return value;
  return `${value.slice(0, PROFILE_VALUE_MAX_CHARS)}…`;
}

function toScalar(value: unknown): string | number | boolean {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  return JSON.stringify(value);
}

/**
 * Profile sampled datastore rows field by field: inferred kind, missing rate,
 * distinct count, min/max/mean, text lengths, top values and examples.
 * Pure function: no network, safe to unit-test with fixtures.
 */
export function profileRecords(
  fields: DatastoreField[],
  records: Record<string, unknown>[],
  topValues = PROFILE_TOP_VALUES_DEFAULT,
): FieldProfile[] {
  const top = Math.min(Math.max(0, Math.floor(topValues)), PROFILE_TOP_VALUES_MAX);
  const sampleSize = records.length;
  return fields.map((field) => {
    let nullCount = 0;
    let emptyCount = 0;
    const kinds = new Map<ValueKind, number>();
    const counts = new Map<string, ValueCount>();
    const numbers: number[] = [];
    const dates: string[] = [];
    let minLength = Number.POSITIVE_INFINITY;
    let maxLength = 0;

    for (const record of records) {
      const raw = record[field.id];
      if (raw === null || raw === undefined) {
        nullCount++;
        continue;
      }
      if (typeof raw === "string" && raw.trim().length === 0) {
        emptyCount++;
        continue;
      }
      const value = toScalar(raw);
      const kind = kindOf(value);
      kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
      if (kind === "integer" || kind === "decimal") numbers.push(Number(value));
      else if (kind === "date" || kind === "datetime") dates.push(String(value).trim());
      if (typeof value === "string") {
        minLength = Math.min(minLength, value.length);
        maxLength = Math.max(maxLength, value.length);
      }
      const key = `${typeof value}:${String(value)}`;
      const entry = counts.get(key);
      if (entry) entry.count++;
      else counts.set(key, { value, count: 1 });
    }

    const present = sampleSize - nullCount - emptyCount;
    const { kind: inferred, outliers } = combineKinds(kinds);
    const distinct = counts.size;
    const unique = present > 1 && distinct === present;
    const ranked = [...counts.values()].sort(
      (a, b) => b.count - a.count || String(a.value).localeCompare(String(b.value), "he"),
    );
    const profile: FieldProfile = {
      id: field.id,
      type: field.type,
      inferred,
      null_count: nullCount,
      empty_count: emptyCount,
      missing_rate: sampleSize > 0 ? round4((nullCount + emptyCount) / sampleSize) : 0,
      distinct,
      unique,
      top_values: unique ? [] : ranked.slice(0, top).map((entry) => ({ value: shorten(entry.value), count: entry.count })),
      examples: ranked.slice(0, 3).map((entry) => shorten(entry.value)),
    };

    if ((inferred === "integer" || inferred === "decimal") && numbers.length > 0) {
      let min = numbers[0] as number;
      let max = min;
      let sum = 0;
      for (const n of numbers) {
        if (n < min) min = n;
        if (n > max) max = n;
        sum += n;
      }
      profile.min = min;
      profile.max = max;
      profile.mean = round4(sum / numbers.length);
    } else if ((inferred === "date" || inferred === "datetime") && dates.length > 0) {
      // ISO dates sort correctly as strings.
      dates.sort();
      profile.min = dates[0];
      profile.max = dates[dates.length - 1];
    }
    if (inferred === "text" || inferred === "mixed") {
      if (maxLength > 0) {
        profile.min_length = minLength;
        profile.max_length = maxLength;
      }
    }

    const declaredNumeric = NUMERIC_TYPES.has(field.type.toLowerCase());
    if (outliers > 0) {
      profile.note = `${outliers} of ${present} sampled values are not ${inferred} (e.g. "N/A" markers): check examples before filtering or sorting.`;
    } else if (!declaredNumeric && (inferred === "integer" || inferred === "decimal")) {
      profile.note = "Numbers stored as text: sort is lexical (\"10\" < \"9\") and filters must match the exact text.";
    } else if (field.type.toLowerCase() === "text" && (inferred === "date" || inferred === "datetime")) {
      profile.note = "Dates stored as text (ISO, so lexical sort is chronological); filters must match the exact text.";
    } else if (inferred === "mixed") {
      profile.note = "Values of different shapes in one field: check examples before filtering.";
    }
    return profile;
  });
}
