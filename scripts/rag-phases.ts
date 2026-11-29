import { chunkSources } from "../src/rag/chunk";
import { EMBEDDING_DIMENSION, EMBEDDING_MODEL, embedTexts } from "../src/rag/embed";
import { classifyQuestion } from "../src/rag/guardrails";
import { loadApprovedSources, SCOPE_NOTE } from "../src/rag/load";
import { retrieveChunks } from "../src/rag/retrieve";
import { upsertChroma, writeLocalVectors } from "../src/rag/vectorstore";

const [, , phase = "ingest", ...rest] = process.argv;
const question = rest.join(" ") || "What is the expense ratio of HDFC Large Cap Fund?";

function heading(label: string) {
  console.log(`\n=== ${label} ===`);
}

async function main() {
  if (phase === "load") {
    heading("1. LOADING");
    const sources = loadApprovedSources();
    console.log(`Loaded ${sources.length} approved sources.`);
    for (const source of sources) console.log(`- ${source.title}: ${source.url}`);
    console.log(SCOPE_NOTE);
    return;
  }

  if (phase === "chunk") {
    heading("2. CHUNKING");
    const chunks = chunkSources(loadApprovedSources());
    console.log(`Created ${chunks.length} field-aware chunks.`);
    for (const chunk of chunks.slice(0, 12)) {
      console.log(`- ${chunk.id} [${chunk.topic}] ${chunk.text}`);
    }
    return;
  }

  if (phase === "embed") {
    heading("3. EMBEDDING");
    const chunks = chunkSources(loadApprovedSources());
    console.log(`Embedding ${chunks.length} chunks with ${EMBEDDING_MODEL}...`);
    const vectors = await embedTexts(chunks.map((chunk) => chunk.text));
    console.log(
      `Created ${vectors.length} vectors of dimension ${vectors[0]?.length ?? EMBEDDING_DIMENSION}.`,
    );
    return;
  }

  if (phase === "retrieve") {
    heading("4. RETRIEVAL");
    const guard = classifyQuestion(question);
    console.log(`Question: ${question}`);
    console.log(`Guard: ${guard.kind}, intent: ${guard.intent ?? "none"}`);
    const chunks = await retrieveChunks(question, 4, guard.sourceId);
    for (const chunk of chunks) {
      console.log(`- ${chunk.score.toFixed(4)} ${chunk.id}: ${chunk.text}`);
    }
    return;
  }

  if (phase === "ingest") {
    heading("1. LOADING");
    const sources = loadApprovedSources();
    console.log(`Loaded ${sources.length} approved sources.`);

    heading("2. CHUNKING");
    const chunks = chunkSources(sources);
    console.log(`Created ${chunks.length} field-aware chunks.`);

    heading("3. EMBEDDING");
    console.log(`Embedding with ${EMBEDDING_MODEL}...`);
    const embeddings = await embedTexts(chunks.map((chunk) => chunk.text));
    const vectors = chunks.map((chunk, index) => ({
      ...chunk,
      embedding: embeddings[index],
    }));
    console.log(
      `Created ${vectors.length} vectors of dimension ${vectors[0]?.embedding.length ?? EMBEDDING_DIMENSION}.`,
    );

    heading("CHROMA UPSERT");
    await writeLocalVectors(vectors);
    const stored = await upsertChroma(vectors);
    console.log(stored
      ? `Upserted into ChromaDB at ${process.env.CHROMA_URL ?? "http://localhost:8000"}.`
      : "ChromaDB was unavailable; local vectors.json fallback written instead.");

    heading("4. RETRIEVAL SAMPLE");
    const sample = await retrieveChunks(question, 3);
    for (const chunk of sample) {
      console.log(`- ${chunk.score.toFixed(4)} ${chunk.id}: ${chunk.text}`);
    }
    return;
  }

  console.error(`Unknown phase: ${phase}`);
  console.error("Use: load | chunk | embed | retrieve | ingest");
  process.exitCode = 1;
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
