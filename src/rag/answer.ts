import { classifyQuestion } from "./guardrails";
import { LAST_UPDATED, getSourceById } from "./load";
import { retrieveChunks } from "./retrieve";
import type { Answer, Intent, SourceDoc } from "./types";

const FALLBACK_MESSAGE =
  "I can only answer factual questions from the five cited Groww pages. Please ask about one HDFC scheme’s expense ratio, exit load, minimum SIP, lock-in, risk, or benchmark.";

function stripLinks(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function sentenceCount(text: string): number {
  return text.split(/(?<=[.!?])\s+/).filter((part) => part.trim().length > 0).length;
}

/**
 * Groq may only rephrase the deterministic answer. Reject any completion that
 * drops a source number or introduces a new one, so no invented fact reaches
 * the user even if the model ignores the system prompt.
 */
function preservesSourceFacts(candidate: string, factual: string): boolean {
  const numbers = (text: string) =>
    (text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((token) =>
      token.replace(/,/g, ""),
    );
  const expected = numbers(factual);
  const actual = numbers(candidate);
  const sameNumbers =
    expected.length === actual.length &&
    expected.every((token) => actual.includes(token));

  const markers = ["Nil", "Very High"] as const;
  const lowerFactual = factual.toLowerCase();
  const lowerCandidate = candidate.toLowerCase();
  const sameMarkers = markers.every((marker) => {
    const token = marker.toLowerCase();
    return lowerFactual.includes(token) === lowerCandidate.includes(token);
  });

  return sameNumbers && sameMarkers;
}

function limitSentences(text: string): string {
  const clean = stripLinks(text);
  const parts = clean.split(/(?<=[.!?])\s+/).filter((part) => part.trim().length > 0);
  const trimmed = parts.slice(0, 3).join(" ").trim();
  return trimmed || FALLBACK_MESSAGE;
}

function amcAnswer(question: string, source: SourceDoc): string {
  const f = source.facts;
  const q = question.toLowerCase();
  const parts: string[] = [];

  if (/aum|assets\s+under\s+management/.test(q)) {
    parts.push(`Groww lists ${f.amcName}’s AUM as ${f.aum}.`);
  }
  if (/how\s+many|scheme\s+count|number\s+of\s+schemes/.test(q)) {
    parts.push(`The overview lists ${f.schemeCount} schemes.`);
  }
  if (/incorporat/.test(q)) parts.push(`The incorporation date is ${f.incorporationDate}.`);
  if (/age|how\s+old/.test(q)) parts.push(`The AMC age listed is ${f.amcAge}.`);
  if (/trustee/.test(q)) parts.push(`The trustee is ${f.trustee}.`);
  if (/registrar/.test(q)) parts.push(`The registrar is ${f.registrar}.`);
  if (/sebi/.test(q)) {
    parts.push(`SEBI approval was received on ${f.sebiApproval} under ${f.registrationNumber}.`);
  }
  if (/registration/.test(q)) {
    parts.push(`The registration number is ${f.registrationNumber}.`);
  }
  if (/ceo|\bmd\b|who\s+heads|munot/.test(q)) parts.push(`The MD and CEO is ${f.mdCeo}.`);
  if (/cover|which\s+schemes|supported/.test(q)) {
    parts.push("This demo covers four HDFC schemes: Large Cap, Flexi Cap, ELSS, and Mid Cap.");
  }

  if (parts.length === 0) {
    parts.push(`Groww lists ${f.amcName} with AUM ${f.aum} and ${f.schemeCount} schemes.`);
  }
  return parts.slice(0, 2).join(" ");
}

function schemeAnswer(intent: Intent, source: SourceDoc): string {
  if (source.kind !== "scheme") return amcAnswer("", source);
  const f = source.facts;
  const name = source.scheme;

  switch (intent) {
    case "expense":
      return `${name} has an expense ratio of ${f.expenseRatio}.`;
    case "minSip":
      return `The minimum SIP for ${name} is ${f.minSip}.`;
    case "exitLoad":
      return `The exit load for ${name} is ${f.exitLoad}.`;
    case "lockIn":
      return f.lockIn
        ? `The approved Groww page lists a ${f.lockIn} lock-in for ${name}.`
        : `The approved Groww page does not state a lock-in period for ${name}.`;
    case "risk":
      return `The cited Groww page lists ${f.risk} risk for ${name}.`;
    case "benchmark":
      return `The benchmark for ${name} is ${f.benchmark}.`;
    case "objective":
      return `The investment objective of ${name} is ${f.objective}.`;
    case "manager":
      return `The cited Groww page lists ${f.fundManager} as the current fund manager information for ${name}.`;
    case "category":
      return `${name} is listed under ${f.category}, ${f.subCategory}.`;
    case "nav":
      return `The cited Groww page shows NAV of ${f.nav} for ${name} as of ${f.navDate}.`;
    case "documents":
      return `The approved Groww page includes a Scheme Information Document reference for ${name}. I don’t compute or compare returns.`;
    default:
      return `The cited Groww page lists ${name} as ${f.category}, ${f.subCategory}, with ${f.risk} risk, an expense ratio of ${f.expenseRatio}, and a minimum SIP of ${f.minSip}.`;
  }
}

function composeFactual(question: string, intent: Intent, source: SourceDoc): string {
  return source.kind === "amc"
    ? amcAnswer(question, source)
    : schemeAnswer(intent, source);
}

const GROQ_SYSTEM = [
  "You are a facts-only mutual fund FAQ assistant for a demo.",
  "Use ONLY the approved context supplied by the retrieval stage.",
  "Answer in plain text, at most 2 sentences.",
  "Never give investment advice, buy/sell guidance, portfolio guidance, forecasts, comparisons, or return calculations.",
  "Do not include links, citations, headings, or the phrase Last updated.",
  "If the context lacks the fact, say the approved pages do not state it.",
].join(" ");

async function polishWithGroq(
  question: string,
  context: string,
  fallback: string,
): Promise<string | null> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return null;

  try {
    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: process.env.GROQ_MODEL ?? "qwen/qwen3.8-27b",
        temperature: 0,
        max_completion_tokens: 180,
        messages: [
          { role: "system", content: GROQ_SYSTEM },
          {
            role: "user",
            content: `Question: ${question}\n\nApproved context:\n${context}\n\nFactual answer to preserve: ${fallback}`,
          },
        ],
      }),
    });

    if (!response.ok) return null;
    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content;
    if (typeof content !== "string") return null;

    const cleaned = stripLinks(content);
    if (!cleaned || sentenceCount(cleaned) > 3) return null;
    if (!preservesSourceFacts(cleaned, fallback)) return null;
    if (/\b(should|recommend|advice|advise|buy|sell|portfolio|best|returns)\b/i.test(cleaned)) {
      return null;
    }
    return cleaned;
  } catch {
    return null;
  }
}

export async function answerQuestion(question: string): Promise<Answer> {
  const guard = classifyQuestion(question);
  const initialSource = getSourceById(guard.sourceId ?? "amc-hdfc");
  const base = {
    lastUpdated: LAST_UPDATED,
    guard: guard.kind,
    engine: "extractive" as const,
    sourceUrl: initialSource.url,
    sourceTitle: initialSource.title,
  };

  if (guard.kind !== "ok") {
    return {
      ...base,
      answer: limitSentences(guard.message ?? FALLBACK_MESSAGE),
    };
  }

  const chunks = await retrieveChunks(question, 4, guard.sourceId);
  const answerSource = chunks[0]
    ? getSourceById(chunks[0].sourceId)
    : initialSource;
  const deterministic = composeFactual(question, guard.intent ?? "general", answerSource);
  const context = chunks.map((chunk) => chunk.text).join("\n");

  const polished = await polishWithGroq(question, context, deterministic);

  return {
    ...base,
    answer: limitSentences(polished ?? deterministic),
    engine: polished ? "groq" : "extractive",
    sourceUrl: answerSource.url,
    sourceTitle: answerSource.title,
  };
}
