import { describe, expect, it } from "vitest";
import { CkanClient, capProfileSample } from "../src/lib/ckan.js";
import {
  PROFILE_SAMPLE_MAX,
  PROFILE_TOP_VALUES_MAX,
  PROFILE_VALUE_MAX_CHARS,
  profileRecords,
} from "../src/lib/profile.js";

const VEHICLES = "053cea08-09bc-40ec-8f7a-156f0677aff3";

// Shaped like data.gov.il's vehicle registry (datastore_search, records_format=objects).
const FIELDS = [
  { id: "_id", type: "int" },
  { id: "mispar_rechev", type: "numeric" },
  { id: "tozeret_nm", type: "text" },
  { id: "shnat_yitzur", type: "numeric" },
  { id: "mivchan_acharon_dt", type: "text" },
  { id: "kod_ishuv", type: "text" },
  { id: "ramat_eivzur_betihuty", type: "numeric" },
  { id: "mikud", type: "text" },
];
const RECORDS = [
  { _id: 1, mispar_rechev: 9182352, tozeret_nm: "אאודי גרמניה", shnat_yitzur: 2014, mivchan_acharon_dt: "2026-03-10", kod_ishuv: "70", ramat_eivzur_betihuty: null, mikud: "0381234" },
  { _id: 2, mispar_rechev: 5476138, tozeret_nm: "טויוטה יפן", shnat_yitzur: 2016, mivchan_acharon_dt: "2025-12-27", kod_ishuv: "5000", ramat_eivzur_betihuty: null, mikud: "" },
  { _id: 3, mispar_rechev: 13460502, tozeret_nm: "טויוטה יפן", shnat_yitzur: 2020, mivchan_acharon_dt: "2025-12-29", kod_ishuv: "9", ramat_eivzur_betihuty: 2, mikud: " " },
  { _id: 4, mispar_rechev: 1234567, tozeret_nm: "קיה סלובקיה", shnat_yitzur: 2020, mivchan_acharon_dt: null, kod_ishuv: "70", ramat_eivzur_betihuty: 4, mikud: "3812345" },
];

function datastoreResponse(records: Record<string, unknown>[], total: number, fields = FIELDS): Response {
  return new Response(JSON.stringify({ success: true, result: { total, fields, records } }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

describe("profileRecords", () => {
  const profiles = profileRecords(FIELDS.slice(1), RECORDS);
  const byId = Object.fromEntries(profiles.map((profile) => [profile.id, profile]));

  it("profiles numeric fields with min, max, mean and top values", () => {
    const year = byId.shnat_yitzur!;
    expect(year).toMatchObject({ type: "numeric", inferred: "integer", min: 2014, max: 2020, mean: 2017.5, distinct: 3, unique: false });
    expect(year.top_values[0]).toEqual({ value: 2020, count: 2 });
    expect(year.note).toBeUndefined();
  });

  it("flags identifier-like fields as unique and omits their top values", () => {
    const plate = byId.mispar_rechev!;
    expect(plate.unique).toBe(true);
    expect(plate.distinct).toBe(4);
    expect(plate.top_values).toEqual([]);
    expect(plate.examples).toHaveLength(3);
  });

  it("ranks text values by frequency with Hebrew tie-breaks and reports lengths", () => {
    const maker = byId.tozeret_nm!;
    expect(maker.inferred).toBe("text");
    expect(maker.top_values).toEqual([
      { value: "טויוטה יפן", count: 2 },
      { value: "אאודי גרמניה", count: 1 },
      { value: "קיה סלובקיה", count: 1 },
    ]);
    expect(maker.min_length).toBe("טויוטה יפן".length);
    expect(maker.max_length).toBe("אאודי גרמניה".length);
  });

  it("detects ISO dates stored as text and counts nulls", () => {
    const test = byId.mivchan_acharon_dt!;
    expect(test).toMatchObject({ inferred: "date", min: "2025-12-27", max: "2026-03-10", null_count: 1, missing_rate: 0.25 });
    expect(test.note).toMatch(/Dates stored as text/);
  });

  it("warns when numbers are stored as text", () => {
    const city = byId.kod_ishuv!;
    expect(city).toMatchObject({ type: "text", inferred: "integer", min: 9, max: 5000 });
    expect(city.note).toMatch(/lexical/);
  });

  it("treats leading-zero codes as text and blank strings as empty", () => {
    const zip = byId.mikud!;
    expect(zip.inferred).toBe("text");
    expect(zip.empty_count).toBe(2);
    expect(zip.missing_rate).toBe(0.5);
    expect(zip.note).toBeUndefined();
  });

  it("keeps the dominant kind and flags outliers such as N/A markers", () => {
    const records = [...Array.from({ length: 19 }, (_, i) => ({ v: String(i + 1) })), { v: "N/A" }];
    const [v] = profileRecords([{ id: "v", type: "text" }], records);
    expect(v).toMatchObject({ inferred: "integer", min: 1, max: 19 });
    expect(v!.note).toMatch(/1 of 20 sampled values are not integer/);
  });

  it("reports text for alphanumeric codes and mixed for unrelated shapes", () => {
    const [codes] = profileRecords([{ id: "c", type: "text" }], [{ c: "BK12Z" }, { c: "277" }, { c: "8V1A6G" }]);
    expect(codes!.inferred).toBe("text");
    const [mixed] = profileRecords([{ id: "m", type: "text" }], [{ m: "2026-01-01" }, { m: 5 }]);
    expect(mixed!.inferred).toBe("mixed");
    expect(mixed!.note).toMatch(/different shapes/);
  });

  it("reports mostly-null numeric fields", () => {
    expect(byId.ramat_eivzur_betihuty).toMatchObject({ null_count: 2, missing_rate: 0.5, inferred: "integer", min: 2, max: 4 });
  });

  it("handles empty samples, all-null fields, booleans, decimals and long values", () => {
    expect(profileRecords([{ id: "x", type: "text" }], [])[0]).toMatchObject({ inferred: "empty", missing_rate: 0, distinct: 0, unique: false });
    const [flag, price, desc] = profileRecords(
      [
        { id: "flag", type: "bool" },
        { id: "price", type: "text" },
        { id: "desc", type: "text" },
      ],
      [
        { flag: true, price: "7.42", desc: "א".repeat(200) },
        { flag: false, price: "7", desc: "א".repeat(200) },
        { flag: true, price: "1e3", desc: null },
      ],
    );
    expect(flag).toMatchObject({ inferred: "boolean", distinct: 2 });
    expect(flag!.top_values[0]).toEqual({ value: true, count: 2 });
    expect(price).toMatchObject({ inferred: "decimal", min: 7, max: 1000 });
    expect(String(desc!.top_values[0]!.value)).toHaveLength(PROFILE_VALUE_MAX_CHARS + 1);
    expect(desc!.top_values[0]!.count).toBe(2);
  });

  it("caps top_values", () => {
    const records = Array.from({ length: 60 }, (_, i) => ({ v: `v${i % 30}` }));
    expect(profileRecords([{ id: "v", type: "text" }], records, 999)[0]!.top_values).toHaveLength(PROFILE_TOP_VALUES_MAX);
    expect(profileRecords([{ id: "v", type: "text" }], records, 0)[0]!.top_values).toEqual([]);
  });
});

describe("CkanClient.profileResource", () => {
  it("defaults to a 200-row sample and caps at 1000", () => {
    expect(capProfileSample()).toBe(200);
    expect(capProfileSample(50)).toBe(50);
    expect(capProfileSample(5000)).toBe(PROFILE_SAMPLE_MAX);
  });

  it("samples in _id order with q, filters and fields, and marks partial samples", async () => {
    const urls: URL[] = [];
    const client = new CkanClient({
      cacheTtlMs: 0,
      fetch: async (input) => {
        urls.push(new URL(String(input)));
        return datastoreResponse(RECORDS, 304_049);
      },
    });
    const profile = await client.profileResource({
      resource_id: VEHICLES,
      q: " טויוטה ",
      filters: { shnat_yitzur: 2020 },
      fields: ["tozeret_nm", "shnat_yitzur", "tozeret_nm"],
      sample_size: 4,
      offset: 10,
      top_values: 2,
    });
    expect(urls).toHaveLength(1);
    const params = urls[0]!.searchParams;
    expect(urls[0]!.pathname.endsWith("/datastore_search")).toBe(true);
    expect(params.get("limit")).toBe("4");
    expect(params.get("offset")).toBe("10");
    expect(params.get("q")).toBe("טויוטה");
    expect(params.get("filters")).toBe('{"shnat_yitzur":2020}');
    expect(params.get("fields")).toBe("tozeret_nm,shnat_yitzur");
    expect(params.get("sort")).toBe('"_id" asc');
    expect(profile).toMatchObject({ resource_id: VEHICLES, total: 304_049, sample_size: 4, offset: 10, coverage: 0, exact: false });
    expect(profile.note).toMatch(/not all 304049/);
    // _id is dropped like in describe_resource.
    expect(profile.fields.map((field) => field.id)).not.toContain("_id");
    expect(profile.fields.find((field) => field.id === "tozeret_nm")!.top_values).toHaveLength(2);
  });

  it("is exact when the sample covers every record", async () => {
    const client = new CkanClient({ cacheTtlMs: 0, fetch: async () => datastoreResponse(RECORDS, 4) });
    const profile = await client.profileResource({ resource_id: VEHICLES });
    expect(profile).toMatchObject({ total: 4, sample_size: 4, coverage: 1, exact: true });
    expect(profile.note).toBeUndefined();
  });

  it("validates field names and filters before calling CKAN", async () => {
    let calls = 0;
    const client = new CkanClient({
      fetch: async () => {
        calls++;
        return datastoreResponse([], 0);
      },
    });
    await expect(client.profileResource({ resource_id: VEHICLES, fields: ['a"b'] })).rejects.toThrow(/Invalid field/);
    await expect(client.profileResource({ resource_id: VEHICLES, fields: [] })).rejects.toThrow(/at least one/);
    await expect(client.profileResource({ resource_id: VEHICLES, filters: { x: [] } })).rejects.toThrow(/1-100 values/);
    expect(calls).toBe(0);
  });
});
