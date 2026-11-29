# Implementation Plan — Groww × HDFC Mutual Fund FAQ Assistant

| Field | Value |
| --- | --- |
| Requirements | [`PRD.md`](PRD.md) |
| Design | [`architecture.md`](architecture.md) |
| Codebase | `groww-hdfc-faq/` |
| Status | Reference implementation exists; follow these phases to rebuild, verify or hand off |
| Document version | 1.0 |
| Date | 29 Nov 2026 |

---

## 0. How to use this document

Each phase is self-contained: **goal → inputs → files → steps → command → exit criteria**. Do not start a later phase until the previous phase's exit criteria pass. Every phase maps back to a PRD requirement and an architecture component.

**Phase order**

| Phase | Name | PRD mapping |
| --- | --- | --- |
| 0 | Project bootstrap and configuration | NFR-2, NFR-3 |
| 1 | Corpus / Loading | FR-1, FR-15, NFR-5 |
| 2 | Chunking | FR-1, FR-15 |
| 3 | Embedding | FR-15, NFR-2 |
| 4 | Vector store and Retrieval | FR-1, FR-15, NFR-2 |
| 5 | Guardrails | FR-6–FR-9, FR-14 |
| 6 | Answer composition and Groq integration | FR-1, FR-3–FR-5, FR-8 |
| 7 | API boundary | FR-9, NFR-3 |
| 8 | Chat UI | FR-3, FR-4, FR-10–FR-13 |
| 9 | QA, acceptance and demo hardening | All acceptance criteria |

---

## Phase 0 — Project bootstrap and configuration

**Goal:** create a runnable Next.js + TypeScript project with dependencies, scripts and environment contract.

**Files**
- `package.json`, `tsconfig.json`, `next.config.ts`, `postcss.config.mjs`
- `.env.example`, `.gitignore`
- `src/app/layout.tsx`, `src/app/globals.css`, `src/app/page.tsx`

**Steps**
1. Initialise Next.js (App Router, TypeScript, Tailwind CSS) in `groww-hdfc-faq/`.
2. Add dependencies: `next`, `react`, `react-dom`, `@huggingface/transformers`, `chromadb`.
3. Add dev dependencies: `typescript`, `@types/*`, `tailwindcss`, `@tailwindcss/postcss`, `tsx`.
4. Define scripts: `dev` (port 3100), `build`, `start`, `rag:load`, `rag:chunk`, `rag:embed`, `rag:retrieve`, `rag:ingest`, `qa`.
5. Create `.env.example` with `GROQ_API_KEY`, `GROQ_MODEL=qwen/qwen3.8-27b`, `CHROMA_URL=http://localhost:8000`, `USE_CHROMA=1`.
6. Ensure `.env*`, `.next/`, `data/vectors.json` are gitignored as appropriate.

**Verify**
```bash
npm.cmd install
npm.cmd run dev     # http://localhost:3100
```

**Exit criteria**
- App boots at `http://localhost:3100` with no missing-module errors.
- No secrets are committed; API key is read only from server environment.

---

## Phase 1 — Loading (corpus freeze)

**Goal:** establish the only allowed corpus — exactly the five approved Groww URLs and their curated fact fields.

**Files**
- `data/approved-sources.json`
- `src/rag/types.ts`
- `src/rag/load.ts`
- `scripts/rag-phases.ts` (`load` branch)

**Steps**
1. Define types in `types.ts`: `Facts`, `AmcSource`, `SchemeSource`, `SourceDoc`, `Chunk`, `EmbeddedChunk`, `RetrievedChunk`, `Intent`, `GuardKind`, `GuardResult`, `Answer`.
2. Create `approved-sources.json` with:
   - `lastUpdated` (corpus snapshot date) and `scopeNote`.
   - One AMC source with `kind: "amc"` and facts (AUM, scheme count, incorporation, SEBI approval, trustee, registrar, MD/CEO, statement note).
   - Four scheme sources with `kind: "scheme"`, `scheme`, `shortName`, `aliases[]` and facts (category, sub-category, risk, expense ratio, min SIP/lumpsum, exit load, benchmark, objective, fund manager, NAV/date, factsheet note, optional lock-in).
3. Use exactly these URLs — no internal links, no scraped pages beyond them:

| # | Source id | URL |
| --- | --- | --- |
| 1 | `amc-hdfc` | `https://groww.in/mutual-funds/amc/hdfc-mutual-funds` |
| 2 | `hdfc-large-cap` | `https://groww.in/mutual-funds/hdfc-large-cap-fund-direct-growth` |
| 3 | `hdfc-flexi-cap` | `https://groww.in/mutual-funds/hdfc-equity-fund-direct-growth` |
| 4 | `hdfc-elss` | `https://groww.in/mutual-funds/hdfc-elss-tax-saver-fund-direct-plan-growth` |
| 5 | `hdfc-mid-cap` | `https://groww.in/mutual-funds/hdfc-mid-cap-fund-direct-growth` |

4. Implement `load.ts`: export `LAST_UPDATED`, `SCOPE_NOTE`, `ALLOWED_URLS`, `loadApprovedSources()`, `getSourceById()`, `getSchemeSources()`. Use `structuredClone` so callers cannot mutate the corpus.
5. Add the `load` CLI branch printing source count, titles and URLs.

**Verify**
```bash
npm.cmd run rag:load
```

**Exit criteria**
- Output lists exactly 5 sources and their URLs.
- No network fetch occurs during loading.
- `ALLOWED_URLS` contains only the five approved URLs.
- A source fact change requires editing the JSON only — no answer code changes.

---

## Phase 2 — Chunking

**Goal:** convert each source into small, self-contained, source-tagged topic chunks.

**Files**
- `src/rag/chunk.ts`
- `scripts/rag-phases.ts` (`chunk` branch)

**Steps**
1. Implement `makeChunk(source, topic, text, keywords)` producing `id = "<sourceId>:<topic>"`, `sourceUrl`, `sourceTitle`, optional `scheme`, text and lowercased deduplicated keywords.
2. AMC chunks: `amc-overview`, `statements` (statement note from the corpus).
3. Scheme chunks: `identity`, `costs`, `minimums`, `exit-load`, `risk`, `benchmark`, `documents`, `nav`, `management`; add `lock-in` only when `facts.lockIn` exists.
4. Include scheme name, short name and aliases in every scheme chunk's keywords for retrieval recall.
5. Never combine facts from two `SourceDoc`s in one chunk.
6. Add the `chunk` CLI branch printing chunk count and a sample.

**Verify**
```bash
npm.cmd run rag:chunk
```

**Exit criteria**
- Expected chunk count ≈ 2 AMC chunks + (9 or 10) × 4 schemes = 38–42 chunks.
- Every chunk has a non-empty `sourceUrl` that is in `ALLOWED_URLS`.
- Each chunk's text includes its own scheme name; no cross-scheme facts.
- ELSS is the only source with a `lock-in` chunk.

---

## Phase 3 — Embedding

**Goal:** convert chunks into 384-dimensional normalised vectors using `all-MiniLM-L6-v2`.

**Files**
- `src/rag/embed.ts`
- `scripts/rag-phases.ts` (`embed` branch)

**Steps**
1. Initialise a cached Transformers.js feature-extraction pipeline with `Xenova/all-MiniLM-L6-v2` and `dtype: "q8"` (cache the promise so the model loads once).
2. Export `EMBEDDING_MODEL`, `EMBEDDING_DIMENSION = 384`, `embedTexts()`, `embedQuery()`, `cosineSimilarity()`.
3. Call the pipeline with `{ pooling: "mean", normalize: true }` and normalise its output into `number[][]`.
4. Add the `embed` CLI branch printing model name, vector count and dimension.

**Verify**
```bash
npm.cmd run rag:embed
```

**Exit criteria**
- Returns one vector per chunk, each of length 384.
- Repeated runs reuse the cached pipeline; vectors are L2-normalised (cosine self-similarity ≈ 1).

---

## Phase 4 — Vector store and Retrieval

**Goal:** persist vectors and retrieve only approved chunks for a question.

**Files**
- `src/rag/vectorstore.ts`
- `src/rag/retrieve.ts`
- `scripts/rag-phases.ts` (`retrieve`, `ingest` branches)

**Steps**
1. **Vector store adapter**
   - Collection: `groww_hdfc_faq`, metadata `{"hnsw:space": "cosine"}`.
   - Provide an explicit embedding function so Chroma uses our MiniLM vectors, not its default embedder.
   - `upsertChroma(vectors)` writes ids, embeddings, documents and metadata (`sourceId`, `sourceUrl`, `sourceTitle`, `scheme`, `topic`, `keywords` joined by `|`).
   - `queryChroma(queryVector, nResults)` returns `RetrievedChunk[]` with `score = max(0, 1 - distance)`; return `null` on any failure.
   - Local fallback: `writeLocalVectors()` / `readLocalVectors()` at `data/vectors.json` with recorded model id.
   - `chromaEnabled()` respects `USE_CHROMA=0`.
2. **Retrieval**
   - `buildVectors()` runs chunk → embed → local write → Chroma upsert.
   - `ensureVectors()` caches the vector build promise; reads local vectors first, builds if empty.
   - `retrieveChunks(question, topK = 4, sourceId?)`: embed query, try Chroma; else cosine scan over local vectors; on embedding failure, keyword score over approved chunks only.
   - Fetch size `max(topK × 4, 12)`; filter by `sourceId` when supplied.
   - `blended()` rescoring: `0.8 × vector score + 0.2 × lexicalBoost`, then sort descending and slice to `topK`.
   - Stop-word list removes generic terms (`what`, `hdfc`, `fund`, `scheme`, etc.) before lexical scoring.
3. Add `retrieve` branch (prints guard, intent and ranked chunks) and `ingest` branch (runs all phases + sample retrieval).

**Verify**
```bash
npm.cmd run rag:ingest
npm.cmd run rag:retrieve -- "What is the exit load of HDFC ELSS Tax Saver Fund?"
```

**Exit criteria**
- Top retrieved chunk for the sample is `hdfc-elss:exit-load` (or equivalent correct topic).
- With Chroma stopped (or `USE_CHROMA=0`), local cosine retrieval returns the same class of results.
- With the ONNX model unavailable, retrieval still returns only chunks from the five approved pages.
- Every returned chunk carries a source URL.

---

## Phase 5 — Guardrails

**Goal:** classify every question before retrieval or generation and block unsafe/out-of-scope intents.

**Files**
- `src/rag/guardrails.ts`

**Steps**
1. Define regex sets: PII, advice, performance, statement, comparison, AMC patterns.
2. `detectSchemeIds(question)` matches scheme names, short names and aliases; deduplicates.
3. `hasPii(question)` checks PAN, Aadhaar (12 digits), phone, email, 9–18 digit account/instrument numbers, OTP + digits.
4. `detectIntent(question)` maps to `expense`, `minSip`, `exitLoad`, `lockIn`, `risk`, `benchmark`, `objective`, `manager`, `category`, `nav`, `documents`, else `general`.
5. `classifyQuestion(question)` applies the decision order from `architecture.md` §8.1 and returns `GuardResult` with a fixed message and one source reference:
   - `pii` → refuse, no model call.
   - `advice` → facts-only refusal with educational link.
   - `performance` → no returns computed; point to cited page / official documents.
   - `statement` → approved pages do not provide download steps.
   - `clarify` → one scheme at a time / name a covered scheme.
   - `ok` → intent + single `sourceId`.
6. Ensure every refusal message stays factual and includes no advice.

**Verify**
```bash
npm.cmd run qa   # or node/tsx assertions against classifyQuestion
```

**Exit criteria**
- "Should I buy HDFC Mid Cap Fund?" → `advice`.
- "Which fund gave the best returns?" → `performance` (or `advice` if phrased as recommendation), never a computed answer.
- "How to download capital gains statement?" → `statement`.
- "My PAN is ABCDE1234F" → `pii`.
- "Compare ELSS and Flexi Cap" → `clarify`.
- "Expense ratio of HDFC ELSS?" → `ok`, intent `expense`, source `hdfc-elss`.

---

## Phase 6 — Answer composition and Groq integration

**Goal:** produce a grounded, ≤3-sentence answer with exactly one citation and timestamp.

**Files**
- `src/rag/answer.ts`

**Steps**
1. Implement `composeFactual(question, intent, source)` with deterministic templates per intent using only `source.facts`; AMC questions use `amcAnswer()`.
2. Implement `limitSentences()` and `stripLinks()`: remove `<think>` blocks, markdown links and bare URLs, cap at three sentences.
3. Implement `preservesSourceFacts(candidate, factual)`: compare all numeric tokens and markers (`Nil`, `Very High`) — reject the candidate if they differ.
4. Implement `polishWithGroq(question, context, fallback)`:
   - `POST https://api.groq.com/openai/v1/chat/completions`, model from `GROQ_MODEL` (default `qwen/qwen3.8-27b`), `temperature: 0`, `max_completion_tokens: 180`.
   - System prompt: approved context only, ≤2 sentences, no advice/links/timestamps/comparisons/returns; say "not stated" when the fact is missing.
   - Reject completions with advice vocabulary, >3 sentences, altered numbers or stripped links.
   - Return `null` on missing key, HTTP error or exception.
5. Implement `answerQuestion(question)`:
   - `classifyQuestion` → if not `ok`, return fixed message with source/timestamp.
   - Retrieve top 4 chunks restricted to `guard.sourceId`; resolve answer source from `chunks[0]` (fallback to guard source).
   - Compose deterministic answer, optionally polish with Groq, cap sentences, and return full `Answer` with `engine` flag.

**Verify**
```bash
npm.cmd run qa
# with and without GROQ_API_KEY set
```

**Exit criteria**
- Answers contain only values present in `approved-sources.json`.
- Every `Answer` has `sourceUrl`, `sourceTitle`, `lastUpdated`.
- No answer exceeds three sentences; no answer contains a bare URL in its text.
- With no key, `engine === "extractive"` and answers are still complete.
- A malicious Groq response that changes a number is rejected.

---

## Phase 7 — API boundary

**Goal:** expose a single validated, PII-safe HTTP endpoint for the UI.

**Files**
- `src/app/api/chat/route.ts`

**Steps**
1. Export `POST` with `runtime = "nodejs"` and `dynamic = "force-dynamic"`.
2. Parse JSON safely; reject invalid body with HTTP 400.
3. Require non-empty string `question`; enforce `MAX_QUESTION_LENGTH = 300`.
4. Call `hasPii()` at the boundary — return the PII refusal via `answerQuestion()` without forwarding to Groq; log nothing.
5. Wrap `answerQuestion()` in try/catch; on error return a cited generic fallback with `guard: "clarify"`.
6. Return the `Answer` object as JSON (no extra fields).

**Verify**
```bash
curl -X POST http://localhost:3100/api/chat -H "Content-Type: application/json" -d "{\"question\":\"Exit load of HDFC ELSS?\"}"
```

**Exit criteria**
- Valid question → 200 with an `Answer`.
- Empty / non-string / >300-character question → 400.
- PII question → 200 PII refusal, no Groq request (verify by watching network or logs with a key set).
- Server exception → cited fallback with one source link.

---

## Phase 8 — Chat UI

**Goal:** deliver the professional Groww-inspired chat experience specified in the PRD.

**Files**
- `src/components/ChatShell.tsx`
- `src/app/page.tsx`, `src/app/globals.css`
- `src/app/layout.tsx`

**Steps**
1. Build `"use client"` shell with message state: `user` / `assistant`, pending indicator, auto-scroll on new messages.
2. Add welcome line: **"Ask a scheme fact. Get one cited answer."**
3. Add three clickable example questions from the PRD:
   - "What is the expense ratio of HDFC ELSS Tax Saver Fund?"
   - "What is the ELSS lock-in period?"
   - "What is the minimum SIP for HDFC Large Cap Fund?"
4. Implement client-side PII regex check and local refusal before fetching (patterns mirror `guardrails.ts`).
5. `POST /api/chat` with `{ question }`; render `AnswerCard` with answer text, one `Source: Groww · <label>` link, `Last updated from sources: <date>`, and the persistent snippet **"Facts-only. No investment advice."**
6. Layout: answers on top, input fixed at bottom; left rail listing Loading / Chunking / Embedding / Retrieval with short detail lines.
7. Styling: Groww-inspired palette, card-based answers, responsive breakpoints, focus states and reduced-motion support.
8. Hard-coded pre-hydration `LAST_UPDATED` should be replaced by the API value on first response (prefer deriving from a shared module).

**Verify**
```bash
npm.cmd run dev
```

**Exit criteria**
- Welcome line, 3 examples and disclaimer are visible on first load.
- Answer cards show exactly one external source link and the timestamp.
- Input remains at the bottom while the conversation scrolls.
- Clicking examples sends the question and renders an answer.
- UI is usable on mobile widths and with keyboard-only navigation.

---

## Phase 9 — QA, acceptance and demo hardening

**Goal:** verify all PRD acceptance criteria and prepare a repeatable demo.

**Files**
- `scripts/qa.ts`
- `README.md`
- `PRD.md` / `architecture.md` (status notes if needed)

**Steps**
1. Write `qa.ts` assertions covering:
   - All five approved URLs only; no other URL appears in answers.
   - Each in-scope fact (expense ratio, exit load, minimum SIP, lock-in, riskometer, benchmark) returns the correct value in ≤3 sentences with one link.
   - Advice, prediction and "best" questions get refusals with a link.
   - Returns/comparison requests are never computed.
   - PII inputs are blocked client and server side with no storage.
   - Capital-gains statement questions state the pages do not cover the steps.
2. Run the demo in three configurations:

| Configuration | Expected behaviour |
| --- | --- |
| Chroma + Groq configured | Full pipeline, `engine: "groq"` possible |
| No Chroma, no Groq | Local index + extractive answers with citations |
| `USE_CHROMA=0` | Local vector path only |

3. Fix alignment notes from `architecture.md` §15 (example question copy, shared `lastUpdated` source).
4. Document commands and fallbacks in `README.md`.

**Verify**
```bash
npm.cmd run qa
npm.cmd run rag:ingest
npm.cmd run build
```

**Exit criteria**
- All 10 PRD acceptance criteria pass.
- `npm run build` succeeds.
- A reviewer can start from a clean checkout with only `npm install` and get cited answers without external services.

---

## 10. Phase gates summary

| Gate | Command / check | Blocking condition |
| --- | --- | --- |
| G1 → Phase 2 | `rag:load` | Not exactly 5 approved sources |
| G2 → Phase 3 | `rag:chunk` | Any chunk without `sourceUrl` or mixing sources |
| G3 → Phase 4 | `rag:embed` | Vector count/dimension mismatch |
| G4 → Phase 5 | `rag:retrieve` | Wrong top chunk or unapproved source returned |
| G5 → Phase 6 | Guardrail assertions | Any PII/advice/statement case misclassified |
| G6 → Phase 7 | `qa` | Answer without citation or >3 sentences |
| G7 → Phase 8 | API curl tests | PII forwarded or 400 cases mishandled |
| G8 → Phase 9 | UI walkthrough | Missing disclaimer, examples or bottom input |
| Final | `qa` + `build` + fallback runs | Any acceptance criterion fails |

---

## 11. Implementation constraints (do not violate)

1. Do not fetch, scrape or cite any page other than the five approved Groww URLs.
2. Do not compute or compare returns, or make performance claims.
3. Do not accept or store PAN, Aadhaar, account numbers, OTPs, emails or phone numbers.
4. Do not let the LLM choose sources or introduce facts; it may only rephrase a deterministic answer.
5. Do not emit an answer without exactly one source link and `Last updated from sources:`.
6. Do not give investment advice, even implicitly through wording.
7. Do not add new dependencies that introduce network calls at query time beyond the optional Groq request.
