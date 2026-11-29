"use client";

import { useEffect, useRef, useState } from "react";
import { LAST_UPDATED } from "@/src/rag/load";
import type { Answer } from "@/src/rag/types";

const AMC_URL = "https://groww.in/mutual-funds/amc/hdfc-mutual-funds";

const EXAMPLES = [
  "What is the expense ratio of HDFC ELSS Tax Saver Fund?",
  "What is the ELSS lock-in period?",
  "What is the minimum SIP for HDFC Large Cap Fund?",
];

const RAG_STAGES = [
  { label: "Loading", detail: "Five approved Groww pages" },
  { label: "Chunking", detail: "Field-aware topic chunks" },
  { label: "Embedding", detail: "all-MiniLM-L6-v2" },
  { label: "Retrieval", detail: "ChromaDB cosine search" },
];

type Message = {
  id: string;
  role: "user" | "assistant";
  text?: string;
  pending?: boolean;
  payload?: Answer;
};

const LOCAL_PII_PATTERNS = [
  /\b[A-Z]{5}[0-9]{4}[A-Z]\b/i,
  /\b\d{12}\b/,
  /\b(?:\+?91[\s-]?)?[6-9]\d{9}\b/,
  /[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/,
  /\b\d{9,18}\b/,
  /\b(?:otp|one.?time password)\b\s*\d{4,8}\b/i,
];

function looksLikePii(text: string) {
  return LOCAL_PII_PATTERNS.some((pattern) => pattern.test(text));
}

function localAnswer(
  text: string,
  guard: Answer["guard"] = "clarify",
): Answer {
  return {
    answer: text,
    sourceUrl: AMC_URL,
    sourceTitle: "HDFC Mutual Fund — AMC overview",
    lastUpdated: LAST_UPDATED,
    engine: "extractive",
    guard,
  };
}

function SparkIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="none">
      <path
        d="M12 3.2c.7 3.9 2.4 5.6 6.3 6.3-3.9.7-5.6 2.4-6.3 6.3-.7-3.9-2.4-5.6-6.3-6.3 3.9-.7 5.6-2.4 6.3-6.3Z"
        fill="currentColor"
      />
      <path d="M18.6 15.2c.3 1.7 1 2.4 2.7 2.7-1.7.3-2.4 1-2.7 2.7-.3-1.7-1-2.4-2.7-2.7 1.7-.3 2.4-1 2.7-2.7Z" fill="currentColor" opacity=".65" />
    </svg>
  );
}

function ArrowIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

function ExternalIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 5h5v5M19 5l-8 8" />
      <path d="M18 13v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
    </svg>
  );
}

function AnswerCard({ payload }: { payload: Answer }) {
  const label = payload.sourceTitle.replace(" — AMC overview", "");

  return (
    <div className="rise-in rounded-2xl border border-line bg-surface p-4 shadow-[0_12px_32px_-24px_rgba(16,36,58,0.45)] sm:p-5">
      <div className="mb-3 flex items-center gap-2">
        <span className="grid h-7 w-7 place-items-center rounded-lg bg-brand-soft text-brand-dark">
          <SparkIcon className="h-4 w-4" />
        </span>
        <span className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">
          Facts desk
        </span>
        <span className="ml-auto rounded-full bg-mint-soft px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-mint">
          No advice
        </span>
      </div>

      <p className="text-[15px] leading-7 text-ink">{payload.answer}</p>

      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-3">
        <a
          href={payload.sourceUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 rounded-full bg-surface-soft px-3 py-1.5 text-xs font-semibold text-brand-dark transition-colors hover:bg-brand-soft"
        >
          Source: Groww · {label}
          <ExternalIcon />
        </a>
        <span className="text-[11px] text-muted">
          Last updated from sources: {payload.lastUpdated}
        </span>
      </div>
    </div>
  );
}

export default function ChatShell() {
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);

  async function ask(raw: string) {
    const trimmed = raw.trim();
    if (!trimmed || busy) return;
    setQuestion("");

    if (looksLikePii(trimmed)) {
      // Never echo or retain the submitted private details in chat state.
      setMessages((current) => [
        ...current,
        { id: `u-${Date.now()}`, role: "user", text: "Private details were not sent." },
        {
          id: `a-${Date.now()}-pii`,
          role: "assistant",
          payload: localAnswer(
            "I can’t accept personal, ID, account, OTP, email, or phone details. Ask a general, facts-only question about an HDFC Mutual Fund scheme.",
            "pii",
          ),
        },
      ]);
      return;
    }

    const pendingId = `a-${Date.now()}`;
    setMessages((current) => [
      ...current,
      { id: `u-${Date.now()}`, role: "user", text: trimmed },
      { id: pendingId, role: "assistant", pending: true },
    ]);
    setBusy(true);

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: trimmed }),
      });
      const data = (await response.json()) as Answer & { error?: string };

      const payload =
        response.ok && data.answer
          ? data
          : localAnswer(
              "The answer could not be prepared from the approved pages. Please try a shorter factual question.",
            );

      setMessages((current) =>
        current.map((message) =>
          message.id === pendingId
            ? { ...message, pending: false, payload }
            : message,
        ),
      );
    } catch {
      setMessages((current) =>
        current.map((message) =>
          message.id === pendingId
            ? {
                ...message,
                pending: false,
                payload: localAnswer(
                  "The answer could not be prepared from the approved pages. Please try again.",
                ),
              }
            : message,
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex h-dvh overflow-hidden bg-canvas text-ink">
      <aside className="hidden w-[292px] shrink-0 flex-col border-r border-line bg-surface px-6 py-7 lg:flex">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-brand text-white">
            <SparkIcon className="h-6 w-6" />
          </span>
          <div>
            <p className="text-sm font-bold tracking-tight">Groww</p>
            <p className="text-[11px] font-medium text-muted">Facts Desk · Demo</p>
          </div>
        </div>

        <div className="mt-9 rounded-2xl border border-line bg-canvas p-4">
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-brand-dark">
            Corpus scope
          </p>
          <p className="mt-2 text-sm font-semibold">HDFC Mutual Fund</p>
          <p className="mt-1 text-xs leading-5 text-muted">
            Large Cap · Flexi Cap · ELSS · Mid Cap
          </p>
          <p className="mt-3 border-t border-line pt-3 text-[11px] leading-5 text-muted">
            Five approved Groww pages only. No internal pages, blogs, or app back-end screens.
          </p>
        </div>

        <div className="mt-8">
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted">
            RAG pipeline
          </p>
          <ol className="mt-3 space-y-1">
            {RAG_STAGES.map((stage, index) => (
              <li
                key={stage.label}
                className="flex items-start gap-3 rounded-xl px-3 py-2.5 hover:bg-surface-soft"
              >
                <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand-soft text-[11px] font-bold text-brand-dark">
                  {index + 1}
                </span>
                <span>
                  <span className="block text-sm font-semibold">{stage.label}</span>
                  <span className="block text-[11px] text-muted">{stage.detail}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>

        <div className="mt-auto rounded-2xl bg-mint-soft p-4">
          <p className="text-xs font-bold text-mint">Facts-only. No investment advice.</p>
          <p className="mt-1.5 text-[11px] leading-5 text-ink/70">
            This demo reports published scheme facts with one Groww citation. It never recommends, compares returns, or handles personal data.
          </p>
        </div>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center justify-between border-b border-line bg-surface/90 px-4 backdrop-blur sm:px-8">
          <div className="flex items-center gap-3">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand text-white lg:hidden">
              <SparkIcon className="h-5 w-5" />
            </span>
            <div>
              <h1 className="text-sm font-bold sm:text-base">HDFC Mutual Fund FAQ</h1>
              <p className="hidden text-[11px] text-muted sm:block">
                One cited answer from approved Groww pages
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden rounded-full border border-line bg-canvas px-3 py-1.5 text-[11px] font-semibold text-muted sm:inline-flex">
              5 approved pages
            </span>
            <span className="rounded-full bg-brand-soft px-3 py-1.5 text-[11px] font-semibold text-brand-dark">
              qwen3.8-27b
            </span>
          </div>
        </header>

        <section className="chat-scroll flex-1 overflow-y-auto px-4 py-8 sm:px-8">
          <div className="mx-auto w-full max-w-3xl space-y-6">
            <div className="rise-in overflow-hidden rounded-3xl border border-line bg-surface shadow-[0_24px_60px_-40px_rgba(16,36,58,0.6)]">
              <div className="border-b border-line bg-gradient-to-br from-brand-soft via-surface to-mint-soft px-6 py-7 sm:px-8">
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-brand-dark">
                  Welcome · Groww facts desk
                </p>
                <h2 className="mt-3 text-2xl font-bold tracking-tight sm:text-3xl">
                  Ask a scheme fact. Get one cited answer.
                </h2>
                <p className="mt-2 max-w-xl text-sm leading-6 text-muted">
                  Expense ratio, exit load, minimum SIP, ELSS lock-in, riskometer, benchmark, and more — grounded only in the five Groww pages for HDFC Mutual Fund.
                </p>
                <p className="mt-4 inline-flex items-center gap-2 rounded-full bg-surface px-3 py-1.5 text-xs font-semibold text-mint shadow-sm">
                  <span className="h-2 w-2 rounded-full bg-mint" />
                  Facts-only. No investment advice.
                </p>
              </div>

              <div className="px-6 py-5 sm:px-8">
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted">
                  Try an example
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {EXAMPLES.map((example) => (
                    <button
                      key={example}
                      type="button"
                      onClick={() => void ask(example)}
                      disabled={busy}
                      className="group inline-flex items-center gap-2 rounded-full border border-line bg-canvas px-3.5 py-2 text-left text-xs font-medium text-ink transition-colors hover:border-brand hover:bg-brand-soft disabled:opacity-50 sm:text-sm"
                    >
                      {example}
                      <ArrowIcon className="h-3.5 w-3.5 text-brand-dark transition-transform group-hover:translate-x-0.5" />
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {messages.map((message) =>
              message.role === "user" ? (
                <div key={message.id} className="rise-in flex justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-br-md bg-brand px-4 py-3 text-sm leading-6 text-white shadow-sm sm:max-w-[75%]">
                    {message.text}
                  </div>
                </div>
              ) : (
                <div key={message.id} className="flex justify-start">
                  {message.pending ? (
                    <div className="rounded-2xl border border-line bg-surface px-5 py-4 shadow-sm">
                      <p className="text-xs font-medium text-muted">
                        Retrieving cited facts
                        <span className="dot">.</span>
                        <span className="dot" style={{ animationDelay: "150ms" }}>.</span>
                        <span className="dot" style={{ animationDelay: "300ms" }}>.</span>
                      </p>
                    </div>
                  ) : message.payload ? (
                    <div className="w-full max-w-[92%] sm:max-w-[85%]">
                      <AnswerCard payload={message.payload} />
                    </div>
                  ) : null}
                </div>
              ),
            )}
            <div ref={endRef} />
          </div>
        </section>

        <footer className="shrink-0 border-t border-line bg-surface px-4 py-4 sm:px-8">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void ask(question);
            }}
            className="mx-auto w-full max-w-3xl"
          >
            <div className="flex items-end gap-2 rounded-2xl border border-line bg-canvas p-2 focus-within:border-brand focus-within:ring-4 focus-within:ring-brand-soft">
              <input
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                maxLength={300}
                aria-label="Ask a factual question about HDFC Mutual Fund schemes"
                placeholder="Ask about expense ratio, exit load, minimum SIP, lock-in, risk, or benchmark…"
                className="min-w-0 flex-1 bg-transparent px-3 py-2.5 text-sm text-ink outline-none placeholder:text-muted/80"
              />
              <button
                type="submit"
                disabled={busy || !question.trim()}
                className="inline-flex h-10 w-11 shrink-0 items-center justify-center rounded-xl bg-brand text-white transition-colors hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-40"
                aria-label="Send question"
              >
                <ArrowIcon className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-1">
              <p className="text-[11px] text-muted">
                Facts-only. No investment advice. No personal or account details.
              </p>
              <p className="text-[11px] text-muted">
                Sources: Groww · HDFC Mutual Fund · {LAST_UPDATED}
              </p>
            </div>
          </form>
        </footer>
      </main>
    </div>
  );
}
