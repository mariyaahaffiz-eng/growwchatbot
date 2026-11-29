# Groww HDFC Mutual Fund FAQ

A small, facts-only FAQ assistant for the Groww app. It answers questions about **HDFC Mutual Fund** and four covered schemes using **only five approved public Groww pages**.

- HDFC Large Cap Fund Direct Growth
- HDFC Flexi Cap Direct Plan Growth
- HDFC ELSS Tax Saver Fund Direct Plan Growth
- HDFC Mid Cap Fund Direct Growth

## Quick start

```bash
cd groww-hdfc-faq
npm.cmd install
npm.cmd run rag:ingest     # loads → chunks → embeds → upserts → sample retrieval
npm.cmd run dev            # http://localhost:3100
```

On Windows PowerShell, use `npm.cmd` if `npm` is blocked by execution policy.

### Groq key (optional but supported)

The requested Groq model is wired as `qwen/qwen3.8-27b`. Create `.env.local`:

```env
GROQ_API_KEY=your_key_from_https://console.groq.com/keys
GROQ_MODEL=qwen/qwen3.8-27b
```

If no key is set, the assistant uses a deterministic extractive answer from the retrieved, cited facts, so the demo still works.

### ChromaDB (optional but supported)

The app defaults to ChromaDB at `http://localhost:8000`. Start a Chroma server, then run the ingest script. If Chroma is unavailable, the app automatically uses the local cosine index in `data/vectors.json`.

```env
CHROMA_URL=http://localhost:8000
USE_CHROMA=1   # set to 0 to force the local fallback
```

## RAG architecture

The pipeline is deliberately split into four named phases:

1. **Loading** — `src/rag/load.ts` loads a curated snapshot of exactly the five approved URLs in `data/approved-sources.json`. No internal links, app back-end screens, third-party blogs, or other pages are fetched.
2. **Chunking** — `src/rag/chunk.ts` splits each page into field-aware topic chunks (costs, minimums, exit load, lock-in, risk, benchmark, documents, etc.). Each chunk keeps its source URL and never mixes facts from two pages.
3. **Embedding** — `src/rag/embed.ts` uses `sentence-transformers/all-MiniLM-L6-v2` via Transformers.js (`Xenova/all-MiniLM-L6-v2`, mean pooling, normalized 384-dim vectors).
4. **Retrieval** — `src/rag/retrieve.ts` queries ChromaDB by cosine distance, with a local MiniLM cosine scan as a zero-setup fallback. If the ONNX model cannot load offline, a keyword fallback still selects only chunks from the same approved pages. Guardrails and citations are applied in `src/rag/guardrails.ts` and `src/rag/answer.ts`.

Run each phase independently:

```bash
npm.cmd run rag:load
npm.cmd run rag:chunk
npm.cmd run rag:embed
npm.cmd run rag:retrieve -- "What is the exit load of HDFC ELSS Tax Saver Fund?"
npm.cmd run rag:ingest
npm.cmd run qa
```

## Guardrails

- Only the five approved Groww pages are eligible sources.
- One citation link per answer, pointing to the exact source page.
- Answers are capped at three sentences and include `Last updated from sources:`.
- Personal data (PAN, Aadhaar, account numbers, OTPs, email, phone) is blocked in the browser and again on the server before any Groq call.
- Buy/sell/portfolio/advice and prediction questions get a polite facts-only refusal with a relevant educational Groww link.
- Return calculations, performance comparisons, “best/top” claims, and factsheet requests are not computed; the assistant points to the cited Groww page / official documents instead.
- Capital-gains statement download steps are not stated on the approved pages, so the assistant says so instead of inventing steps.
- No performance figures from the source tables are used in generated answers.

## UI

- Welcome line: “Ask a scheme fact. Get one cited answer.”
- Three clickable examples.
- Chat answers above, question input fixed at the bottom.
- Every answer card shows one Groww source link, `Last updated from sources`, and the snippet **Facts-only. No investment advice.**
- Left rail explicitly lists Loading, Chunking, Embedding, and Retrieval.

## Files

- `data/approved-sources.json` — the only corpus; five approved URLs and curated facts.
- `src/rag/*` — the four RAG phases, vector store adapter, guardrails, and answer composer.
- `src/app/api/chat/route.ts` — validation + PII-safe API boundary.
- `src/components/ChatShell.tsx` — professional Groww-inspired chat UI.
- `scripts/rag-phases.ts` — CLI to demonstrate each phase separately.
