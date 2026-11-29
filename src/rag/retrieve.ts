import { chunkSources } from "./chunk";
import { cosineSimilarity, embedQuery, embedTexts } from "./embed";
import { loadApprovedSources } from "./load";
import {
  queryChroma,
  readLocalVectors,
  upsertChroma,
  writeLocalVectors,
} from "./vectorstore";
import type { EmbeddedChunk, RetrievedChunk } from "./types";

let vectorBuildPromise: Promise<EmbeddedChunk[]> | null = null;

/**
 * Phase 4 — RETRIEVAL
 *
 * ChromaDB is the primary vector store. A local cosine scan over the same
 * MiniLM vectors is used only when Chroma is not running, so the demo still
 * works out of the box.
 */
export async function buildVectors(): Promise<EmbeddedChunk[]> {
  const chunks = chunkSources(loadApprovedSources());
  const embeddings = await embedTexts(chunks.map((chunk) => chunk.text));
  const vectors = chunks.map((chunk, index) => ({
    ...chunk,
    embedding: embeddings[index],
  }));

  await writeLocalVectors(vectors);
  await upsertChroma(vectors);
  return vectors;
}

function ensureVectors(): Promise<EmbeddedChunk[]> {
  if (!vectorBuildPromise) {
    vectorBuildPromise = readLocalVectors().then((stored) =>
      stored.length > 0 ? stored : buildVectors(),
    );
  }
  return vectorBuildPromise;
}

const STOP_WORDS = new Set([
  "about", "does", "tell", "what", "whats", "please", "give", "show",
  "hdfc", "fund", "funds", "scheme", "schemes", "mutual", "the", "for",
  "with", "from", "this", "that", "have", "has", "and", "are", "was",
]);

function lexicalBoost(chunk: RetrievedChunk, question: string): number {
  const tokens = (question.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter(
    (token) => token.length > 2 && !STOP_WORDS.has(token),
  );
  if (tokens.length === 0) return 0;
  const haystack = `${chunk.text} ${chunk.keywords.join(" ")}`.toLowerCase();
  const hits = tokens.filter((token) => haystack.includes(token)).length;
  return hits / tokens.length;
}

function blended(chunks: RetrievedChunk[], question: string): RetrievedChunk[] {
  return chunks
    .map((chunk) => ({
      ...chunk,
      score: chunk.score * 0.8 + lexicalBoost(chunk, question) * 0.2,
    }))
    .sort((a, b) => b.score - a.score);
}

export async function retrieveChunks(
  question: string,
  topK = 4,
  sourceId?: string,
): Promise<RetrievedChunk[]> {
  const fetchSize = Math.max(topK * 4, 12);
  let candidates: RetrievedChunk[];

  try {
    const queryVector = await embedQuery(question);
    const chromaResults = await queryChroma(queryVector, fetchSize);

    if (chromaResults && chromaResults.length > 0) {
      candidates = chromaResults;
    } else {
      const vectors = await ensureVectors();
      candidates = vectors.map((vector) => ({
        ...vector,
        score: cosineSimilarity(queryVector, vector.embedding),
      }));
    }
  } catch {
    // Safety fallback: if the ONNX model cannot load in this environment,
    // keyword scoring still keeps the answer grounded in the same five pages.
    candidates = chunkSources(loadApprovedSources()).map((chunk) => ({
      ...chunk,
      score: 0,
    }));
  }

  const filtered = sourceId
    ? candidates.filter((chunk) => chunk.sourceId === sourceId)
    : candidates;

  return blended(filtered, question).slice(0, topK);
}
