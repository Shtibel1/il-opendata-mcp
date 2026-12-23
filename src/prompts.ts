import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { completable } from "@modelcontextprotocol/sdk/server/completable.js";
import { z } from "zod";
import { FEATURED_DATASETS } from "./lib/catalog.js";
import { COMMON_FORMATS, DATASET_SORT_OPTIONS } from "./lib/ckan.js";

const FEATURED_NAMES = FEATURED_DATASETS.map((dataset) => dataset.name);

function completeFromList<T extends string>(values: readonly T[], input: string): T[] {
  const needle = input.trim().toLowerCase();
  return values.filter((value) => value.toLowerCase().startsWith(needle));
}

function userMessage(text: string) {
  return {
    messages: [
      {
        role: "user" as const,
        content: {
          type: "text" as const,
          text,
        },
      },
    ],
  };
}

/**
 * Register MCP prompts for common data.gov.il investigation workflows.
 * Note: keep zod .describe() inside completable(...) so MCP argument completion is preserved.
 */
export function registerPrompts(server: McpServer): void {
  server.registerPrompt(
    "explore_dataset",
    {
      title: "Explore a data.gov.il dataset",
      description:
        "Inspect a dataset's metadata and resources, profile its primary datastore, and summarize what it contains and any data-quality traps.",
      argsSchema: {
        dataset: completable(
          z.string().min(1).describe("CKAN dataset name or UUID, e.g. 'gsa' or 'private-and-commercial-vehicles'"),
          (value) => completeFromList(FEATURED_NAMES, value),
        ),
        question: z
          .string()
          .optional()
          .describe("Optional specific question to answer once the dataset is understood"),
      },
    },
    ({ dataset, question }) => {
      const lines = [
        `Explore the data.gov.il dataset "${dataset}" using the il-opendata-mcp tools:`,
        "1. Call get_dataset to inspect its title, publisher, last update and resources, noting which resources have datastore_active: true.",
        "2. For the main datastore-backed resource, call describe_resource to get exact field names and total row count, then call profile_resource (sample_size: 200) to see inferred field types, missing rates, ranges and top values.",
        "3. Summarize what the dataset covers, its freshness, key fields, and any traps flagged by profile_resource (such as numbers or dates stored as text).",
      ];
      if (question?.trim()) {
        lines.push(`4. Answer this specific question using count_records or search_records with exact field names: ${question.trim()}`);
      }
      return userMessage(lines.join("\n"));
    },
  );

  server.registerPrompt(
    "find_datasets",
    {
      title: "Find Israeli government datasets",
      description:
        "Discover data.gov.il datasets on a topic, optionally narrowed by ministry/authority, resource format and recency, highlighting queryable datastores.",
      argsSchema: {
        topic: z.string().min(1).describe("Topic or keywords in Hebrew or English, e.g. 'תחבורה ציבורית' or 'fuel prices'"),
        organization: z
          .string()
          .optional()
          .describe("Optional ministry/authority name or slug (e.g. 'משרד התחבורה' or 'ministry_of_transport')"),
        format: completable(
          z.string().optional().describe("Optional resource format filter, e.g. 'CSV', 'JSON', 'XLSX', 'GeoJSON'"),
          (value) => completeFromList(COMMON_FORMATS, value ?? ""),
        ),
        sort: completable(
          z.enum(DATASET_SORT_OPTIONS).optional().describe("Sort order: relevance, recent, or newest"),
          (value) => completeFromList(DATASET_SORT_OPTIONS, value ?? ""),
        ),
      },
    },
    ({ topic, organization, format, sort }) => {
      const filters: string[] = [];
      if (organization?.trim()) filters.push(`organization="${organization.trim()}"`);
      if (format?.trim()) filters.push(`format="${format.trim()}"`);
      if (sort) filters.push(`sort="${sort}"`);
      const filterLine = filters.length > 0 ? ` Filters: ${filters.join(", ")}.` : "";
      return userMessage(
        [
          `Find Israeli government datasets on data.gov.il about "${topic}".${filterLine}`,
          organization?.trim()
            ? "1. If the organization is not already a CKAN slug, call list_organizations first to resolve the exact slug."
            : "1. Call search_datasets with the topic (try Hebrew keywords if an English query returns few matches).",
          "2. Present the most relevant datasets in a compact table: package name, title, publisher, last modified date, formats, and datastoreActiveCount.",
          "3. Call out the best candidate(s) with datastore_active: true so we can query them directly with describe_resource / profile_resource.",
        ].join("\n"),
      );
    },
  );

  server.registerPrompt(
    "compare_by_field",
    {
      title: "Compare exact record counts by field",
      description:
        "Break down a data.gov.il datastore resource by one categorical field using list_field_values and count_records (group_by) for exact totals and shares.",
      argsSchema: {
        dataset: completable(
          z.string().min(1).describe("CKAN dataset name or UUID, e.g. 'private-and-commercial-vehicles' or 'gsa'"),
          (value) => completeFromList(FEATURED_NAMES, value),
        ),
        field: z.string().min(1).describe("Field or concept to break down by (e.g. 'tozeret_nm', city, status)"),
        filter_hint: z
          .string()
          .optional()
          .describe("Optional filter context, e.g. 'shnat_yitzur = 2026' or 'active companies only'"),
      },
    },
    ({ dataset, field, filter_hint }) => {
      const lines = [
        `Produce an exact breakdown of dataset "${dataset}" by "${field}" using il-opendata-mcp:`,
        "1. Call get_dataset to locate the datastore-backed resource, then describe_resource to confirm the exact field names.",
        "2. Call list_field_values on the target field (or profile_resource if the resource is huge and list_field_values returns complete: false) to identify the top candidate values.",
        "3. Call count_records with group_by (up to 25 values) so counts and shares are exact rather than sampled.",
        "4. Present a ranked table with exact count, share of total, and the 'other' remainder.",
      ];
      if (filter_hint?.trim()) {
        lines.splice(2, 0, `Apply this filter context across list_field_values and count_records: ${filter_hint.trim()}`);
      }
      return userMessage(lines.join("\n"));
    },
  );

  server.registerPrompt(
    "audit_resource_quality",
    {
      title: "Audit a datastore resource's data quality",
      description:
        "Run describe_resource and profile_resource to audit missing rates, type mismatches, identifier columns, outliers and filtering pitfalls.",
      argsSchema: {
        resource_id: z.string().min(1).describe("CKAN datastore resource UUID (from get_dataset)"),
        sample_size: z
          .string()
          .optional()
          .describe("Optional sample size up to 1000 (default 500)"),
      },
    },
    ({ resource_id, sample_size }) => {
      const parsed = sample_size ? Number.parseInt(sample_size, 10) : 500;
      const size = Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 1000) : 500;
      return userMessage(
        [
          `Audit the data quality of data.gov.il resource "${resource_id}":`,
          `1. Call describe_resource and profile_resource (sample_size: ${size}).`,
          "2. Report total row count, sample coverage (exact vs partial), and any fields with high missing_rate.",
          "3. Highlight schema traps flagged by profile_resource: numbers or dates stored as text, mixed-type columns, outliers (like 'N/A'), and unique identifier columns.",
          "4. Give concrete querying recommendations (exact filter string formats, safe sort columns, and whether count_records is needed for exact totals).",
        ].join("\n"),
      );
    },
  );
}
