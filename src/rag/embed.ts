import type { FeatureExtractionPipeline } from "@huggingface/transformers";

/**
 * Phase 3 — EMBEDDING
 *
 * Model: sentence-transformers/all-MiniLM-L6-v2 (ONNX build via Transformers.js).
 * We use mean pooling + L2 normalisation, giving 384-dimensional vectors that
 * are compatible with Chroma's cosine space.
 */
const MODEL = "Xenova/all-MiniLM-L6-v2";
let extractorPromise: Promise<FeatureExtractionPipeline | null> | null = null;

/**
 * Loaded lazily so environments without the native ONNX runtime (for example
 * some serverless platforms) can still serve answers via the keyword fallback.
 */
function getExtractor(): Promise<FeatureExtractionPipeline | null> {
  if (!extractorPromise) {
    extractorPromise = (async () => {
      try {
        const { pipeline } = await import("@huggingface/transformers");
        return await pipeline("feature-extraction", MODEL, { dtype: "q8" });
      } catch {
        return null;
      }
    })();
  }
  return extractorPromise;
}

export const EMBEDDING_MODEL = MODEL;
export const EMBEDDING_DIMENSION = 384;

export async function embedTexts(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  const extractor = await getExtractor();
  if (!extractor) {
    throw new Error("Embedding model is unavailable in this environment.");
  }
  const output = await extractor(texts, {
    pooling: "mean",
    normalize: true,
  });

  const value = output.tolist() as number[] | number[][];
  if (texts.length === 1 && typeof value[0] === "number") {
    return [value as number[]];
  }
  return value as number[][];
}

export async function embedQuery(text: string): Promise<number[]> {
  const [vector] = await embedTexts([text]);
  return vector;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const length = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (!normA || !normB) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}
