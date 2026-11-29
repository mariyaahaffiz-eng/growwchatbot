import { loadApprovedSources } from "./load";
import type { Chunk, SourceDoc } from "./types";

/**
 * Phase 2 — CHUNKING
 *
 * Strategy: field-aware semantic chunks. Each approved page is split into
 * small, self-contained topic chunks (costs, minimums, exit load, lock-in,
 * risk, benchmark, documents). A chunk never mixes facts from two pages and
 * carries source URL + topic metadata so retrieval can cite exactly one page.
 */
function makeChunk(
  source: SourceDoc,
  topic: string,
  text: string,
  keywords: string[],
): Chunk {
  return {
    id: `${source.id}:${topic}`,
    sourceId: source.id,
    sourceUrl: source.url,
    sourceTitle: source.title,
    scheme: source.kind === "scheme" ? source.scheme : undefined,
    topic,
    text,
    keywords: [...new Set(keywords.map((word) => word.toLowerCase()))],
  };
}

function chunkAmc(source: SourceDoc): Chunk[] {
  const f = source.facts;
  return [
    makeChunk(
      source,
      "amc-overview",
      `${f.amcName} is the AMC in scope. Groww lists AUM of ${f.aum}, ${f.schemeCount} schemes, AMC age of ${f.amcAge}, incorporation on ${f.incorporationDate}, SEBI approval on ${f.sebiApproval} under ${f.registrationNumber}, trustee ${f.trustee}, registrar ${f.registrar}, and MD/CEO ${f.mdCeo}.`,
      [
        "amc", "aum", "schemes", "incorporation", "sebi", "trustee",
        "registrar", "ceo", "md", "hdfc mutual fund", "fund house",
      ],
    ),
    makeChunk(
      source,
      "statements",
      f.statementNote ?? "No statement-download steps are stated on the approved pages.",
      ["statement", "capital gains", "capital-gains", "download", "documents", "tax statement"],
    ),
  ];
}

function chunkScheme(source: Extract<SourceDoc, { kind: "scheme" }>): Chunk[] {
  const f = source.facts;
  const scheme = source.scheme;
  const aliases = [scheme, source.shortName, ...source.aliases];
  const chunks: Chunk[] = [
    makeChunk(
      source,
      "identity",
      `${scheme} is listed under ${f.category}, ${f.subCategory}. The scheme objective is ${f.objective}.`,
      ["category", "type", "objective", "sub category", "what it invests in", ...aliases],
    ),
    makeChunk(
      source,
      "costs",
      `The expense ratio of ${scheme} is ${f.expenseRatio}.`,
      ["expense ratio", "expense", "fee", "fees", "ter", "cost", ...aliases],
    ),
    makeChunk(
      source,
      "minimums",
      `The minimum SIP for ${scheme} is ${f.minSip}. The minimum first and second lumpsum investment is ${f.minLumpsum}.`,
      ["minimum sip", "min sip", "sip", "minimum investment", "lumpsum", ...aliases],
    ),
    makeChunk(
      source,
      "exit-load",
      `The exit load for ${scheme} is ${f.exitLoad}.`,
      ["exit load", "redemption", "premature exit", "exit fee", ...aliases],
    ),
    makeChunk(
      source,
      "risk",
      `Groww lists ${scheme} as ${f.risk} risk.`,
      ["risk", "riskometer", "risk level", ...aliases],
    ),
    makeChunk(
      source,
      "benchmark",
      `The benchmark for ${scheme} is ${f.benchmark}.`,
      ["benchmark", "index", "tracks", ...aliases],
    ),
    makeChunk(
      source,
      "documents",
      `${f.factsheetNote} This assistant does not compute or compare returns.`,
      ["factsheet", "sid", "scheme information document", "documents", ...aliases],
    ),
    makeChunk(
      source,
      "nav",
      `The Groww page shows NAV of ${f.nav} for ${scheme} as of ${f.navDate}.`,
      ["nav", "net asset value", "latest nav", ...aliases],
    ),
    makeChunk(
      source,
      "management",
      `The current fund manager information on the cited Groww page for ${scheme} is ${f.fundManager}.`,
      ["fund manager", "manager", "who manages", ...aliases],
    ),
  ];

  if (f.lockIn) {
    chunks.push(
      makeChunk(
        source,
        "lock-in",
        `The approved Groww page lists a ${f.lockIn} lock-in for ${scheme}.`,
        ["lock in", "lock-in", "locking period", "elss", "tax saver", ...aliases],
      ),
    );
  }

  return chunks;
}

export function chunkSources(sources = loadApprovedSources()): Chunk[] {
  return sources.flatMap((source) =>
    source.kind === "amc" ? chunkAmc(source) : chunkScheme(source),
  );
}
