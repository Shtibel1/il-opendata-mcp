import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../src/server.js";
import { DEFAULT_USER_AGENT } from "../src/lib/ckan.js";

const GSA_RESOURCE = "2d5abbad-4809-4900-b74f-b2f8b40bcfb8";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const samplePackage = {
  id: "pkg-uuid",
  name: "gsa",
  title: "רשימת חברות ממשלתיות ודירקטורים מכהנים",
  notes: "Government companies and sitting directors.",
  organization: { name: "mof", title: "משרד האוצר" },
  tags: [{ name: "gov-cos", display_name: "חברות ממשלתיות" }],
  resources: [
    {
      id: GSA_RESOURCE,
      name: "רשימת החברות הממשלתיות",
      format: "CSV",
      datastore_active: true,
      last_modified: "2026-11-08T05:00:09.772667",
    },
  ],
};

async function connect(fetchImpl?: typeof fetch) {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await createServer(fetchImpl ? { fetch: fetchImpl } : {}).connect(serverTransport);
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(clientTransport);
  return client;
}

describe("MCP server", () => {
  it("lists all tools", async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "count_records",
      "describe_resource",
      "get_dataset",
      "list_featured_datasets",
      "list_field_values",
      "list_organizations",
      "profile_resource",
      "search_datasets",
      "search_records",
    ]);
  });

  it("searches datasets through a mocked package_search", async () => {
    const fetchImpl: typeof fetch = async (input) => {
      const url = new URL(String(input));
      expect(url.pathname.endsWith("/package_search")).toBe(true);
      expect(url.searchParams.get("q")).toBe("חברות ממשלתיות");
      expect(url.searchParams.get("rows")).toBe("10");
      return jsonResponse({ success: true, result: { count: 1, results: [samplePackage] } });
    };
    const client = await connect(fetchImpl);
    const res = await client.callTool({
      name: "search_datasets",
      arguments: { q: "חברות ממשלתיות" },
    });
    expect(res.isError).toBeFalsy();
    expect(res.structuredContent).toMatchObject({
      count: 1,
      datasets: [{ name: "gsa", datastoreActiveCount: 1, organization: "משרד האוצר" }],
    });
    const text = (res.content as Array<{ type: string; text: string }>)[0].text;
    expect(text).toContain("gsa");
  });

  it("gets a dataset through a mocked package_show", async () => {
    const fetchImpl: typeof fetch = async (input) => {
      const url = new URL(String(input));
      expect(url.pathname.endsWith("/package_show")).toBe(true);
      expect(url.searchParams.get("id")).toBe("gsa");
      return jsonResponse({ success: true, result: samplePackage });
    };
    const client = await connect(fetchImpl);
    const res = await client.callTool({ name: "get_dataset", arguments: { id: "gsa" } });
    expect(res.structuredContent).toMatchObject({
      name: "gsa",
      resources: [{ id: GSA_RESOURCE, datastore_active: true, format: "CSV" }],
    });
  });

  it("describes a datastore resource", async () => {
    const fetchImpl: typeof fetch = async (input) => {
      const url = new URL(String(input));
      expect(url.searchParams.get("resource_id")).toBe(GSA_RESOURCE);
      expect(url.searchParams.get("limit")).toBe("0");
      return jsonResponse({
        success: true,
        result: {
          total: 84,
          fields: [
            { id: "COMPANY_NAME", type: "text" },
            { id: "STATUS", type: "text" },
          ],
          records: [],
        },
      });
    };
    const client = await connect(fetchImpl);
    const res = await client.callTool({
      name: "describe_resource",
      arguments: { resource_id: GSA_RESOURCE },
    });
    expect(res.structuredContent).toMatchObject({
      resource_id: GSA_RESOURCE,
      total: 84,
      fields: [
        { id: "COMPANY_NAME", type: "text" },
        { id: "STATUS", type: "text" },
      ],
    });
  });

  it("searches datastore records", async () => {
    const fetchImpl: typeof fetch = async (input) => {
      const url = new URL(String(input));
      expect(url.searchParams.get("q")).toBe("חשמל");
      expect(url.searchParams.get("limit")).toBe("5");
      expect(url.searchParams.get("filters")).toBe(JSON.stringify({ STATUS: "פעיל" }));
      return jsonResponse({
        success: true,
        result: {
          total: 1,
          fields: [{ id: "COMPANY_NAME", type: "text" }],
          records: [{ COMPANY_NAME: "חברת החשמל" }],
        },
      });
    };
    const client = await connect(fetchImpl);
    const res = await client.callTool({
      name: "search_records",
      arguments: {
        resource_id: GSA_RESOURCE,
        q: "חשמל",
        filters: { STATUS: "פעיל" },
        limit: 5,
      },
    });
    expect(res.structuredContent).toMatchObject({
      total: 1,
      records: [{ COMPANY_NAME: "חברת החשמל" }],
    });
  });

  it("counts records by group through the count_records tool", async () => {
    const fetchImpl: typeof fetch = async (input) => {
      const url = new URL(String(input));
      expect(url.searchParams.get("limit")).toBe("0");
      const filters = JSON.parse(url.searchParams.get("filters") ?? "{}") as Record<string, string>;
      const total = filters.ROLE === "דירקטור" ? 300 : filters.ROLE === 'מנכ"ל' ? 43 : 407;
      return jsonResponse({ success: true, result: { total, fields: [], records: [] } });
    };
    const client = await connect(fetchImpl);
    const res = await client.callTool({
      name: "count_records",
      arguments: { resource_id: GSA_RESOURCE, group_by: { field: "ROLE", values: ['מנכ"ל', "דירקטור"] } },
    });
    expect(res.isError).toBeFalsy();
    expect(res.structuredContent).toMatchObject({
      total: 407,
      group_by: { field: "ROLE", groups: [{ value: "דירקטור", count: 300 }, { value: 'מנכ"ל', count: 43 }], other: 64 },
    });
  });

  it("lists distinct values and passes sort through search_records", async () => {
    const fetchImpl: typeof fetch = async (input) => {
      const url = new URL(String(input));
      if (url.searchParams.get("distinct") === "true") {
        return jsonResponse({ success: true, result: { total: 2, fields: [], records: [{ ROLE: "יו\"ר" }, { ROLE: "דירקטור" }] } });
      }
      expect(url.searchParams.get("sort")).toBe('"LAST_NAME" desc');
      return jsonResponse({ success: true, result: { total: 1, fields: [], records: [{ LAST_NAME: "תירוש" }] } });
    };
    const client = await connect(fetchImpl);
    const values = await client.callTool({ name: "list_field_values", arguments: { resource_id: GSA_RESOURCE, field: "ROLE" } });
    expect(values.structuredContent).toMatchObject({ values: ["דירקטור", 'יו"ר'], complete: true });
    const records = await client.callTool({
      name: "search_records",
      arguments: { resource_id: GSA_RESOURCE, sort: [{ field: "LAST_NAME", direction: "desc" }] },
    });
    expect(records.structuredContent).toMatchObject({ records: [{ LAST_NAME: "תירוש" }] });
  });

  it("profiles a resource through the profile_resource tool", async () => {
    const fetchImpl: typeof fetch = async (input) => {
      const url = new URL(String(input));
      expect(url.searchParams.get("limit")).toBe("3");
      expect(url.searchParams.get("sort")).toBe('"_id" asc');
      return jsonResponse({
        success: true,
        result: {
          total: 407,
          fields: [
            { id: "_id", type: "int" },
            { id: "ROLE", type: "text" },
            { id: "APPOINTMENT_DATE", type: "text" },
          ],
          records: [
            { _id: 1, ROLE: "דירקטור", APPOINTMENT_DATE: "2024-01-01" },
            { _id: 2, ROLE: "דירקטור", APPOINTMENT_DATE: "2025-06-30" },
            { _id: 3, ROLE: 'יו"ר', APPOINTMENT_DATE: null },
          ],
        },
      });
    };
    const client = await connect(fetchImpl);
    const res = await client.callTool({ name: "profile_resource", arguments: { resource_id: GSA_RESOURCE, sample_size: 3 } });
    expect(res.isError).toBeFalsy();
    expect(res.structuredContent).toMatchObject({
      total: 407,
      sample_size: 3,
      exact: false,
      fields: [
        { id: "ROLE", inferred: "text", distinct: 2, top_values: [{ value: "דירקטור", count: 2 }, { value: 'יו"ר', count: 1 }] },
        { id: "APPOINTMENT_DATE", inferred: "date", min: "2024-01-01", max: "2025-06-30", null_count: 1 },
      ],
    });
  });

  it("rejects an out-of-range profile_resource top_values without calling CKAN", async () => {
    const fetchImpl: typeof fetch = async () => {
      throw new Error("network should not be used");
    };
    const client = await connect(fetchImpl);
    const res = await client.callTool({ name: "profile_resource", arguments: { resource_id: GSA_RESOURCE, top_values: 99 } });
    expect(res.isError).toBe(true);
  });

  it("returns isError for invalid sort or filters instead of calling CKAN", async () => {
    const fetchImpl: typeof fetch = async () => {
      throw new Error("network should not be used");
    };
    const client = await connect(fetchImpl);
    const res = await client.callTool({
      name: "search_records",
      arguments: { resource_id: GSA_RESOURCE, sort: [{ field: 'x"; drop' }] },
    });
    expect(res.isError).toBe(true);
    expect((res.content as Array<{ text: string }>)[0].text).toMatch(/Invalid sort field/);
  });

  it("returns isError when CKAN fails instead of crashing the session", async () => {
    const fetchImpl: typeof fetch = async () =>
      jsonResponse({
        success: false,
        error: { message: "Not found" },
      });
    const client = await connect(fetchImpl);
    const res = await client.callTool({ name: "get_dataset", arguments: { id: "does-not-exist" } });
    expect(res.isError).toBe(true);
    const text = (res.content as Array<{ type: string; text: string }>)[0].text;
    expect(text).toContain("Not found");
  });

  it("lists featured datasets without touching the network", async () => {
    let fetches = 0;
    const fetchImpl: typeof fetch = async () => {
      fetches += 1;
      throw new Error("network should not be used");
    };
    const client = await connect(fetchImpl);
    const all = await client.callTool({ name: "list_featured_datasets", arguments: {} });
    expect(all.isError).toBeFalsy();
    expect(fetches).toBe(0);
    const payload = all.structuredContent as { datasets: Array<{ name: string }>; note: string };
    expect(payload.note.toLowerCase()).toContain("curated");
    expect(payload.datasets.some((entry) => entry.name === "ica_companies")).toBe(true);
    expect(payload.datasets.filter((entry) => entry.name === "gsa")).toHaveLength(1);

    const vehicles = await client.callTool({
      name: "list_featured_datasets",
      arguments: { category: "vehicles" },
    });
    expect((vehicles.structuredContent as { datasets: Array<{ name: string }> }).datasets.map((entry) => entry.name)).toEqual(
      ["private-and-commercial-vehicles", "shinui_mivne"],
    );
    expect(fetches).toBe(0);
  });

  it("sends the documented User-Agent from tool calls", async () => {
    let agent: string | null = null;
    const fetchImpl: typeof fetch = async (_input, init) => {
      agent = new Headers(init?.headers).get("User-Agent");
      return jsonResponse({ success: true, result: { count: 0, results: [] } });
    };
    const client = await connect(fetchImpl);
    await client.callTool({ name: "search_datasets", arguments: { q: "test" } });
    expect(agent).toBe(DEFAULT_USER_AGENT);
  });

  it("lists organizations through a mocked organization_list", async () => {
    const fetchImpl: typeof fetch = async (input) => {
      const url = new URL(String(input));
      expect(url.pathname.endsWith("/organization_list")).toBe(true);
      return jsonResponse({
        success: true,
        result: [{ name: "ministry_of_transport", title: "משרד התחבורה והבטיחות בדרכים", __extras: { package_count: 57 } }],
      });
    };
    const client = await connect(fetchImpl);
    const result = await client.callTool({ name: "list_organizations", arguments: { q: "תחבורה" } });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      total: 1,
      organizations: [{ name: "ministry_of_transport", package_count: 57 }],
    });
  });

  it("returns a tool error for an invalid organization slug", async () => {
    const client = await connect(async () => {
      throw new Error("should not hit the network");
    });
    const result = await client.callTool({ name: "search_datasets", arguments: { organization: "mof OR x" } });
    expect(result.isError).toBe(true);
  });

  it("lists static resources and the dataset template", async () => {
    const client = await connect();
    const { resources } = await client.listResources();
    const uris = resources.map((resource) => resource.uri);
    expect(uris).toContain("opendata://featured");
    expect(uris).toContain("opendata://organizations");
    // The template advertises the curated datasets as concrete resources.
    expect(uris).toContain("opendata://dataset/gsa");
    const { resourceTemplates } = await client.listResourceTemplates();
    expect(resourceTemplates.map((template) => template.uriTemplate)).toEqual(["opendata://dataset/{name}"]);
  });

  it("reads the featured-datasets resource without any network call", async () => {
    const client = await connect((async () => {
      throw new Error("network must not be used");
    }) as typeof fetch);
    const { contents } = await client.readResource({ uri: "opendata://featured" });
    expect(contents[0]?.mimeType).toBe("application/json");
    const body = JSON.parse(String(contents[0]?.text)) as { categories: string[]; datasets: Array<{ name: string }> };
    expect(body.categories).not.toContain("all");
    expect(body.datasets.map((dataset) => dataset.name)).toContain("ica_companies");
  });

  it("reads the organizations resource sorted by dataset count", async () => {
    const fetchImpl: typeof fetch = async (input) => {
      const url = new URL(String(input));
      expect(url.pathname.endsWith("/organization_list")).toBe(true);
      expect(url.searchParams.get("all_fields")).toBe("true");
      return jsonResponse({
        success: true,
        result: [
          { name: "mof", title: "משרד האוצר", package_count: 5 },
          { name: "ministry_of_transport", title: "משרד התחבורה", package_count: 40 },
        ],
      });
    };
    const client = await connect(fetchImpl);
    const { contents } = await client.readResource({ uri: "opendata://organizations" });
    const body = JSON.parse(String(contents[0]?.text)) as { total: number; organizations: Array<{ name: string }> };
    expect(body.total).toBe(2);
    expect(body.organizations.map((org) => org.name)).toEqual(["ministry_of_transport", "mof"]);
  });

  it("reads one dataset through the opendata://dataset/{name} template", async () => {
    const fetchImpl: typeof fetch = async (input) => {
      const url = new URL(String(input));
      expect(url.pathname.endsWith("/package_show")).toBe(true);
      expect(url.searchParams.get("id")).toBe("gsa");
      return jsonResponse({ success: true, result: samplePackage });
    };
    const client = await connect(fetchImpl);
    const { contents } = await client.readResource({ uri: "opendata://dataset/gsa" });
    expect(contents[0]?.uri).toBe("opendata://dataset/gsa");
    const body = JSON.parse(String(contents[0]?.text)) as { name: string; datastoreActiveCount: number };
    expect(body).toMatchObject({ name: "gsa", datastoreActiveCount: 1 });
  });

  it("rejects invalid dataset names in the resource template before calling CKAN", async () => {
    let called = false;
    const client = await connect((async () => {
      called = true;
      return jsonResponse({ success: true, result: samplePackage });
    }) as typeof fetch);
    await expect(client.readResource({ uri: "opendata://dataset/GSA%20OR%20x" })).rejects.toThrow(/Invalid dataset name/);
    expect(called).toBe(false);
  });

  it("completes dataset names for the resource template", async () => {
    const client = await connect();
    const { completion } = await client.complete({
      ref: { type: "ref/resource", uri: "opendata://dataset/{name}" },
      argument: { name: "name", value: "ica" },
    });
    expect(completion.values).toEqual(["ica_companies", "ica_partnerships", "ica-changes"]);
  });
});
