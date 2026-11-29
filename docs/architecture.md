# Architecture Document — Groww × HDFC Mutual Fund FAQ Assistant

| Field | Value |
| --- | --- |
| Related requirements | [`PRD.md`](PRD.md) |
| Implementation | `groww-hdfc-faq/` (Next.js + TypeScript) |
| Architecture style | Retrieval-Augmented Generation (RAG) with a closed, curated corpus |
| Document version | 1.0 |
| Date | 29 Nov 2026 |

---

## 1. Architectural summary

The system is a single-process demo web application that answers factual mutual fund questions from a **closed set of five approved Groww pages**. There is no live crawling at query time and no general web search. Every answer is assembled from retrieved, source-tagged chunks; a safety layer runs before retrieval and again before any model call; every response carries exactly one source link and a corpus timestamp.

Design principles derived from the PRD:

- **Closed corpus** — only the five approved URLs may be loaded or cited.
- **Explicit RAG stages** — Loading, Chunking, Embedding and Retrieval are separate modules and separately runnable scripts.
- **Facts-first generation** — a deterministic, extractive answer is always composed first; the LLM may only rephrase it.
- **Defence in depth** — PII and advice checks run in the browser, at the API boundary and again inside the answer layer.
- **Zero-setup demo** — local vector and extractive fallbacks keep the prototype usable without ChromaDB or a Groq key.

---

## 2. System context

```mermaid
flowchart LR
    U[Retail user / support agent] --> UI[Chat UI<br/>ChatShell.tsx]
    UI -->|POST /api/chat| API[Next.js API route<br/>nodejs runtime]
    API --> A[Answer composer<br/>guardrails + retrieval + generation]
    A -->|optional rephrase| G[Groq API<br/>qwen/qwen3.8-27b]
    A --> R[Retrieval stage]
    R --> VS[(Vector store<br/>ChromaDB / local vectors.json)]
    VS --> C[(Approved corpus<br/>data/approved-sources.json)]
    C --> L[Loading stage]
    L --> CH[Chunking stage]
    CH --> E[Embedding stage<br/>all-MiniLM-L6-v2]
    E --> VS
    A --> OUT[Answer + 1 citation + lastUpdated]
    OUT --> UI
```

**External systems:** Groww public pages (source material, curated offline) and the Groq API (optional answer polishing). No other external data source is permitted.

---

## 3. Technology stack

| Layer | Technology | Reason |
| --- | --- | --- |
| UI | Next.js App Router, React 19, Tailwind CSS 4 | Fast demo UI, single full-stack project |
| API | Next.js Route Handler (`POST /api/chat`), Node.js runtime | Server-side secret handling and validation boundary |
| Corpus | Curated JSON snapshot (`data/approved-sources.json`) | Guarantees no unapproved page can enter the index |
| Embedding | `@huggingface/transformers`, `Xenova/all-MiniLM-L6-v2`, 384-dim, mean pooling, L2 normalised | Matches the PRD-specified model; runs locally in Node |
| Vector DB | ChromaDB collection `groww_hdfc_faq`, cosine space | PRD-specified vector store |
| Local fallback | `data/vectors.json` with cosine scan | Demo works with no Chroma server |
| Generation | Groq `qwen/qwen3.8-27b` (env-configurable) | PRD-specified model; optional |
| Verification | `tsx` CLI scripts | Each RAG phase is independently demonstrable |

---

## 4. Component structure

```text
groww-hdfc-faq/
├── data/
│   ├── approved-sources.json     # closed corpus: 5 URLs + curated fact fields + lastUpdated
│   └── vectors.json              # generated local fallback index
├── scripts/
│   ├── rag-phases.ts             # CLI: load | chunk | embed | retrieve | ingest
│   └── qa.ts                     # acceptance checks
└── src/
    ├── app/
    │   ├── page.tsx / layout.tsx / globals.css
    │   ├── api/chat/route.ts     # validation, PII boundary, error envelope
    │   └── ...
    ├── components/
    │   └── ChatShell.tsx         # chat UI: examples, answer cards, disclaimer, RAG rail
    └── rag/
        ├── types.ts              # data contracts for every stage
        ├── load.ts               # PHASE 1 — LOADING
        ├── chunk.ts              # PHASE 2 — CHUNKING
        ├── embed.ts              # PHASE 3 — EMBEDDING
        ├── retrieve.ts           # PHASE 4 — RETRIEVAL
        ├── vectorstore.ts        # ChromaDB adapter + local index
        ├── guardrails.ts         # PII / advice / performance / statement / scope checks
        └── answer.ts             # deterministic answer + optional Groq polish
```

### Component responsibilities

| Component | Responsibility | PRD mapping |
| --- | --- | --- |
| `ChatShell.tsx` | Welcome line, three example questions, answer cards with one citation, `Last updated from sources:`, disclaimer, bottom input, left RAG rail | FR-3, FR-4, FR-10–FR-13 |
| `api/chat/route.ts` | JSON validation, 300-character limit, PII short-circuit, server-side error envelope | FR-9 |
| `guardrails.ts` | Scheme resolution, intent detection, PII/advice/performance/statement/clarify classification and source selection | FR-6–FR-9, FR-14 |
| `answer.ts` | Deterministic factual composition, grounding validation of LLM output, sentence cap, citation/timestamp assembly | FR-1, FR-3–FR-5, FR-8 |
| `load.ts`, `chunk.ts`, `embed.ts`, `retrieve.ts`, `vectorstore.ts` | The four explicit RAG phases plus storage | FR-1, FR-13, FR-15, NFR-5 |

---

## 5. Offline ingestion pipeline (build-time)

```mermaid
flowchart TD
    A[approved-sources.json<br/>5 approved URLs + facts + lastUpdated] --> B[PHASE 1: LOADING<br/>loadApprovedSources]
    B --> C[PHASE 2: CHUNKING<br/>field-aware topic chunks]
    C --> D[PHASE 3: EMBEDDING<br/>MiniLM-L6-v2, 384-d vectors]
    D --> E1[(data/vectors.json<br/>local fallback)]
    D --> E2[(ChromaDB<br/>groww_hdfc_faq, cosine)]
```

1. **Loading** reads the curated JSON, validates its shape via TypeScript types, and exposes `LAST_UPDATED`, `SCOPE_NOTE`, `ALLOWED_URLS` and `SourceDoc[]`. No HTTP fetch occurs.
2. **Chunking** emits self-contained topic chunks. AMC pages produce `amc-overview` and `statements`; each scheme page produces `identity`, `costs`, `minimums`, `exit-load`, `risk`, `benchmark`, `documents`, `nav`, `management`, plus `lock-in` where present. Chunk IDs are `<sourceId>:<topic>` and each chunk retains `sourceUrl`, `sourceTitle`, `scheme` and keyword aliases — facts from two pages are never mixed.
3. **Embedding** uses `Xenova/all-MiniLM-L6-v2` (q8 ONNX build) with mean pooling and normalisation, producing 384-dimensional vectors compatible with Chroma cosine space.
4. **Storage** writes vectors both to `data/vectors.json` and (when reachable) to the ChromaDB collection with metadata `{sourceId, sourceUrl, sourceTitle, scheme, topic, keywords}`.

Command: `npm run rag:ingest`; individual phases: `rag:load`, `rag:chunk`, `rag:embed`, `rag:retrieve`.

---

## 6. Online query flow (request-time)

```mermaid
sequenceDiagram
    participant U as User
    participant UI as ChatShell
    participant API as /api/chat
    participant G as Guardrails
    participant R as Retrieval
    participant V as Chroma / local index
    participant A as Answer composer
    participant L as Groq (optional)

    U->>UI: question
    UI->>UI: local PII regex check
    UI->>API: POST { question }
    API->>API: validate JSON, non-empty, <= 300 chars
    API->>G: classifyQuestion (server PII check)
    alt blocked (PII / advice / performance / statement / ambiguous)
        G-->>A: guard result + fixed message + source
    else factual
        G-->>R: intent + single sourceId
        R->>V: embed query, cosine query, topK = 4
        V-->>R: source-tagged chunks
        R-->>A: ranked chunks
        A->>A: compose deterministic answer from source facts
        opt GROQ_API_KEY present
            A->>L: rephrase only, approved context + factual answer
            L-->>A: candidate
            A->>A: reject if facts/numbers change, >3 sentences, or advice words appear
        end
    end
    A-->>API: Answer { answer, sourceUrl, sourceTitle, lastUpdated, engine, guard }
    API-->>UI: JSON
    UI-->>U: answer card with one source link + timestamp + disclaimer
```

---

## 7. RAG stage details

### 7.1 Loading

- Single source of truth: `data/approved-sources.json`.
- `SourceDoc` is a discriminated union: `AmcSource` (`kind: "amc"`) or `SchemeSource` (`kind: "scheme"`, with `scheme`, `shortName`, `aliases`).
- Updating source facts requires editing the snapshot and re-running ingest (PRD NFR-5); answers are never hand-edited.

### 7.2 Chunking

- Strategy: **field-aware semantic chunking** rather than fixed token windows, because the facts are short, discrete and queryable by intent.
- Each chunk is one topic from one page; this makes exact one-page citation possible.

### 7.3 Embedding

- Model: `sentence-transformers/all-MiniLM-L6-v2` (Transformers.js id `Xenova/all-MiniLM-L6-v2`).
- Output: normalised 384-dim vectors; query and document vectors use the same pipeline.

### 7.4 Retrieval

- Primary: ChromaDB `queryEmbeddings`, cosine space, returns distance converted to similarity (`max(0, 1 - distance)`).
- Fetch size: `max(topK × 4, 12)` candidates; results filtered to the single source ID resolved by guardrails; final `topK = 4`.
- Hybrid ranking: final score = `0.8 × vector similarity + 0.2 × lexical overlap` between query tokens and chunk text/keywords (stop words removed). This keeps short scheme aliases from being lost to pure semantic similarity.
- Fallbacks: if Chroma is unavailable, cosine scan over `data/vectors.json`; if the ONNX model cannot load, keyword scoring over the same approved chunks. Both fallbacks preserve source tagging, so no unapproved content can be selected.

---

## 8. Guardrails and answer composition

### 8.1 Guardrail decision order (`classifyQuestion`)

| Order | Check | Result |
| --- | --- | --- |
| 1 | PII patterns (PAN, Aadhaar, phone, email, long account numbers, OTP) | `pii` refusal, no model call |
| 2 | Advice patterns (should/recommend/portfolio/buy-sell/predict/best) | `advice` refusal + educational link |
| 3 | Performance patterns (returns, CAGR, performance, factsheet, best/top) | `performance` refusal; point to cited page / official documents |
| 4 | Statement patterns (capital gains, download, tax statement) | `statement` response: approved pages do not provide steps |
| 5 | More than one scheme detected | `clarify`: one scheme at a time |
| 6 | No scheme detected | AMC questions → `ok`/`amc`; otherwise `clarify` |
| 7 | Single scheme detected | `ok` + detected intent (expense, minSip, exitLoad, lockIn, risk, benchmark, objective, manager, category, nav, documents) |

### 8.2 Answer assembly

- A **deterministic extractive answer** is composed from the winning source's curated facts (for example, `expense ratio → f.expenseRatio`). This guarantees a factual answer even with no LLM.
- The LLM is called only when `GROQ_API_KEY` exists, with `temperature = 0` and a system prompt that forbids advice, links, comparisons and return calculations, and caps output at two sentences.
- Post-generation validation rejects a completion if it drops or adds source numbers, changes key markers (`Nil`, `Very High`), exceeds three sentences, strips links improperly, or contains advice vocabulary. On rejection the deterministic answer is used.
- Final `Answer` always carries `sourceUrl`, `sourceTitle`, `lastUpdated`, `engine` (`groq` | `extractive`) and `guard`, and the text is capped at three sentences.

---

## 9. Data contracts

```ts
type SourceDoc = AmcSource | SchemeSource;   // id, title, url, kind, facts (+ scheme fields)

type Chunk = {
  id: string;            // "<sourceId>:<topic>"
  sourceId: string;
  sourceUrl: string;     // required for exactly-one-citation answers
  sourceTitle: string;
  scheme?: string;
  topic: string;
  text: string;
  keywords: string[];
};

type EmbeddedChunk = Chunk & { embedding: number[] };
type RetrievedChunk = Chunk & { score: number; embedding?: number[] };

type Answer = {
  answer: string;        // <= 3 sentences
  sourceUrl: string;     // exactly one citation
  sourceTitle: string;
  lastUpdated: string;   // from corpus metadata
  engine: "groq" | "extractive";
  guard: GuardKind;      // ok | pii | advice | performance | statement | clarify
};
```

`Answer` is the single API response envelope; the UI renders it without additional source lookups.

---

## 10. Configuration and storage

| Setting | Default | Purpose |
| --- | --- | --- |
| `GROQ_API_KEY` | unset | Enables LLM polishing; unset → extractive engine |
| `GROQ_MODEL` | `qwen/qwen3.8-27b` | Generation model |
| `CHROMA_URL` | `http://localhost:8000` | ChromaDB endpoint |
| `USE_CHROMA` | enabled unless `0` | Force the local vector path when set to `0` |
| `data/vectors.json` | generated | Local vector fallback, model id recorded as `Xenova/all-MiniLM-L6-v2` |
| Dev port | `3100` | `npm run dev` |

Secrets stay server-side; the browser only calls the same-origin `/api/chat` route.

---

## 11. Failure modes and fallbacks

| Failure | Behaviour |
| --- | --- |
| ChromaDB not running | `queryChroma` returns `null`; retrieval scans `data/vectors.json` |
| Local vectors missing | `buildVectors()` regenerates from Loading → Chunking → Embedding |
| ONNX model cannot load | Keyword-only scoring over approved chunks; no new sources introduced |
| No Groq key / Groq error / unsafe completion | Deterministic extractive answer used; `engine: "extractive"` |
| PII in question | Blocked in UI and again in route/guardrails; no model call, nothing stored |
| Advice / returns / factsheet question | Fixed facts-only refusal with one educational/source link |
| Statement download question | Explicit "not covered by approved pages" answer |
| Unexpected server error | Generic cited fallback response with `guard: "clarify"` |

---

## 12. Security and privacy design

1. **Validation boundary:** JSON shape, non-empty text and 300-character cap at the API.
2. **PII:** regex patterns in `ChatShell.tsx` (client) and `guardrails.ts` + `route.ts` (server); PII is never echoed, logged or forwarded to Groq.
3. **Prompt-injection resistance:** the LLM may only rephrase a pre-composed factual answer; it never selects sources or sees user-provided links.
4. **Grounding check:** numeric tokens and markers in the LLM output must match the deterministic answer.
5. **Source allowlist:** `ALLOWED_URLS` derives from the curated corpus; retrieval can only return chunks carrying one of those URLs.

---

## 13. Verification and traceability

| PRD requirement | Architectural mechanism | Verification |
| --- | --- | --- |
| FR-1, FR-2 | Closed corpus + retrieval + deterministic composition | `npm run qa`, `rag:retrieve` |
| FR-3, FR-4 | `Answer.sourceUrl`, `Answer.lastUpdated` rendered in every answer card | UI inspection / QA |
| FR-5 | `limitSentences()` cap + Groq candidate validation | QA |
| FR-6–FR-8 | `guardrails.ts` decision order + performance/statement paths | QA |
| FR-9 | Client patterns + route check + `hasPii` before model call | QA |
| FR-10–FR-13 | `ChatShell.tsx` and `RAG_STAGES` rail | UI inspection |
| FR-14 | `detectSchemeIds()` and clarify branch | QA |
| FR-15 | `scripts/rag-phases.ts` with named phases | CLI runs |
| NFR-1 | Numeric/marker preservation on LLM output | Code review / QA |
| NFR-2 | Local index + extractive fallbacks | Run with env vars unset |
| NFR-3 | Server-only key, no persistence of questions | Code review |
| NFR-5 | Corpus snapshot with `lastUpdated` | `rag:ingest` after edits |

---

## 14. Key design decisions

- **Curated JSON instead of a live scraper** — guarantees compliance with "only these five pages" and makes source drift explicit.
- **Field-aware chunks instead of token windows** — query intents map cleanly to single facts, allowing one-page citations.
- **Deterministic answer first, LLM second** — prevents hallucinated numbers and keeps the demo functional without an API key.
- **Hybrid 0.8/0.2 scoring** — short fund aliases and terms like "ELSS lock-in" retrieve reliably even when semantic similarity alone is weak.
- **Two vector paths** — ChromaDB satisfies the specified stack; the local index keeps the demo zero-setup.

---

## 15. Alignment notes / follow-ups

- PRD examples ("What is the expense ratio of HDFC ELSS Tax Saver Fund?", "What is the ELSS lock-in period?", "Minimum SIP of HDFC Large Cap Fund?") differ from the three currently hard-coded UI examples in `ChatShell.tsx`. Align the UI copy to the PRD if strict parity is required.
- `LAST_UPDATED` is hard-coded in `ChatShell.tsx` for pre-hydration rendering; the API response uses the corpus value. Consider deriving it from a shared module to avoid drift.
- ChromaDB collection contents must be re-upserted whenever the curated snapshot changes; there is no automatic corpus-change detection in this demo.
- The five approved Groww pages do not document capital-gains statement download steps, so the architecture deliberately returns a "not covered" response rather than inventing a procedure.
- This is a demo architecture: no authentication, rate limiting, conversation persistence or multi-user tenancy is included.
