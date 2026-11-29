import { NextResponse } from "next/server";
import { answerQuestion } from "@/src/rag/answer";
import { hasPii } from "@/src/rag/guardrails";
import { LAST_UPDATED, getSourceById } from "@/src/rag/load";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_QUESTION_LENGTH = 300;

export async function POST(request: Request) {
  let body: { question?: unknown };
  try {
    body = (await request.json()) as { question?: unknown };
  } catch {
    return NextResponse.json({ error: "Send a valid JSON body." }, { status: 400 });
  }

  const question = typeof body.question === "string" ? body.question.trim() : "";
  if (!question) {
    return NextResponse.json({ error: "Ask a factual question." }, { status: 400 });
  }
  if (question.length > MAX_QUESTION_LENGTH) {
    return NextResponse.json(
      { error: "Please keep the question under 300 characters." },
      { status: 400 },
    );
  }

  // PII is never logged, echoed, or forwarded to Groq.
  if (hasPii(question)) {
    return NextResponse.json(await answerQuestion(question));
  }

  try {
    return NextResponse.json(await answerQuestion(question));
  } catch {
    const source = getSourceById("amc-hdfc");
    return NextResponse.json({
      answer:
        "The answer could not be prepared from the approved pages. Please try a shorter factual question.",
      sourceUrl: source.url,
      sourceTitle: source.title,
      lastUpdated: LAST_UPDATED,
      engine: "extractive",
      guard: "clarify",
    });
  }
}
