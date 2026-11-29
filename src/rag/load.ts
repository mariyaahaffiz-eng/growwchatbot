import approved from "@/data/approved-sources.json";
import type { SourceDoc } from "./types";

/**
 * Phase 1 — LOADING
 *
 * The corpus is a curated snapshot of exactly the five approved Groww URLs.
 * No internal links, app back-end screens, or third-party pages are loaded.
 */
export const LAST_UPDATED = approved.lastUpdated;
export const SCOPE_NOTE = approved.scopeNote;
export const ALLOWED_URLS: string[] = approved.sources.map((source) => source.url);

export function loadApprovedSources(): SourceDoc[] {
  // The JSON is validated by this curated corpus file; the double cast avoids
  // TypeScript widening optional fields from the union of page shapes.
  return structuredClone(approved.sources) as unknown as SourceDoc[];
}

export function getSourceById(id: string): SourceDoc {
  const source = loadApprovedSources().find((item) => item.id === id);
  if (!source) throw new Error(`Unknown source id: ${id}`);
  return source;
}

export function getSchemeSources(): Extract<SourceDoc, { kind: "scheme" }>[] {
  return loadApprovedSources().filter(
    (source): source is Extract<SourceDoc, { kind: "scheme" }> =>
      source.kind === "scheme",
  );
}
