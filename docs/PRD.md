# Product Requirements Document — Groww × HDFC Mutual Fund FAQ Assistant

| Field | Value |
| --- | --- |
| Product | Facts-only mutual fund FAQ assistant (demo prototype) |
| Platform | Groww app / web experience (concept prototype) |
| AMC scope | HDFC Mutual Fund |
| Document status | Draft for demo build |
| Version | 1.0 |
| Date | 29 Nov 2026 |
| Source input | Problem statement supplied by the product team (inline; no `problemstatement.txt` file was present in the workspace) |
| Related implementation notes | `README.md` |

---

## 1. Problem statement

Retail users repeatedly ask the same factual questions about mutual fund schemes — expense ratio, exit load, minimum SIP, ELSS lock-in, riskometer, benchmark, and statement downloads. Support and content teams answer the same questions over and over. Existing generic chat interfaces can mix unverified or opinionated content into answers, which is unsuitable for a financial context.

**Solution:** a small FAQ assistant that answers **factual questions only**, grounded in a fixed set of approved public Groww pages, with **one source link in every answer**, and a strict **no-advice** boundary.

---

## 2. Goals and non-goals

### Goals

1. Answer in-scope factual scheme questions from an approved, closed corpus.
2. Cite exactly one source link in every answer so users can verify the fact.
3. Refuse opinionated, advisory, predictive, and portfolio questions politely, with a relevant educational link.
4. Make every RAG stage explicit (Loading → Chunking → Embedding → Retrieval) for demo/architecture review.
5. Deliver a professional, Groww-quality chat UI that looks native to the brand.

### Non-goals

- No investment advice, recommendations, or "should I buy/sell?" answers.
- No return calculations, performance comparisons, or "best/top scheme" claims.
- No scraping of internal links, app-backend screens, third-party blogs, or any page outside the five approved URLs.
- No collection or storage of personal data (PAN, Aadhaar, account numbers, OTPs, email addresses, phone numbers).
- No general web search or open-domain Q&A.

---

## 3. Target users

| User | Need |
| --- | --- |
| Retail investor comparing HDFC schemes | Quick, verifiable scheme facts without marketing or advice |
| Support / content team | Consistent answers to repetitive MF questions, with a citable source |
| Demo reviewer / stakeholder | Clear, inspectable RAG pipeline with visible guardrails |

---

## 4. Corpus scope

Exactly **five public Groww pages** form the entire knowledge base. No other URLs may be fetched, crawled, or cited.

| # | Page | Approved URL |
| --- | --- | --- |
| 1 | AMC overview — HDFC Mutual Fund | `https://groww.in/mutual-funds/amc/hdfc-mutual-funds` |
| 2 | Large Cap — HDFC Large Cap Fund Direct Growth | `https://groww.in/mutual-funds/hdfc-large-cap-fund-direct-growth` |
| 3 | Flexi Cap — HDFC Flexi Cap Direct Plan Growth | `https://groww.in/mutual-funds/hdfc-equity-fund-direct-growth` |
| 4 | ELSS — HDFC ELSS Tax Saver Fund Direct Plan Growth | `https://groww.in/mutual-funds/hdfc-elss-tax-saver-fund-direct-plan-growth` |
| 5 | Mid Cap — HDFC Mid Cap Fund Direct Growth | `https://groww.in/mutual-funds/hdfc-mid-cap-fund-direct-growth` |

**Covered schemes:** HDFC Large Cap Fund Direct Growth, HDFC Flexi Cap Direct Plan Growth, HDFC ELSS Tax Saver Fund Direct Plan Growth, HDFC Mid Cap Fund Direct Growth.

**Fact fields in scope:** expense ratio, exit load, minimum SIP, minimum lumpsum, ELSS lock-in, riskometer / risk level, benchmark, category and sub-category, fund objective, fund manager, AMC details, and document/factsheet pointers.

---

## 5. Functional requirements

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-1 | The assistant accepts a free-text question and returns a factual answer using only retrieved chunks from the five approved pages. | P0 |
| FR-2 | It answers the example intents: expense ratio, exit load, minimum SIP, ELSS lock-in, riskometer/benchmark, and capital-gains statement download. | P0 |
| FR-3 | **Every answer contains exactly one visible, clickable citation link** to the source page that supports the answer. | P0 |
| FR-4 | Every answer includes the line `Last updated from sources: <date>` from the corpus metadata. | P0 |
| FR-5 | Answers are **at most three sentences**; no computed or inferred figures. | P0 |
| FR-6 | Advice, opinion, prediction, buy/sell, and "which is best" questions are refused politely with a facts-only message and one relevant educational link. | P0 |
| FR-7 | If a question is factual but the fact is **not present on the approved pages** (for example, capital-gains statement download steps), the assistant says the approved sources do not cover it and points to the cited page / official documents. It must never invent steps. | P0 |
| FR-8 | Requests for returns, performance comparisons, or factsheets are not computed or compared; the assistant points to the relevant cited Groww page / official scheme documents. | P0 |
| FR-9 | PII patterns (PAN, Aadhaar, account numbers, OTPs, email, phone numbers) are rejected before any model call, client-side **and** server-side. No PII is stored. | P0 |
| FR-10 | The UI shows a welcome line, three clickable example questions, and the note **"Facts-only. No investment advice."** | P0 |
| FR-11 | Chat layout follows the Claude/ChatGPT pattern: conversation and answers on top, persistent question input at the bottom. | P0 |
| FR-12 | The UI presents a professional Groww-inspired visual style (clean typography, brand-aligned colour palette, card-based answers, responsive layout). | P1 |
| FR-13 | The left rail / UI explicitly names the four RAG stages: Loading, Chunking, Embedding, Retrieval. | P1 |
| FR-14 | The assistant disambiguates a scheme name to one of the four covered schemes; ambiguous or out-of-scope scheme questions get a scoped clarification response. | P1 |
| FR-15 | Each RAG stage can be run independently via scripts for demo/verification. | P1 |

---

## 6. RAG architecture (demo)

Each stage is a separate, explicitly named implementation phase.

| Stage | Implementation | Requirement |
| --- | --- | --- |
| **1. Loading** | `src/rag/load.ts` | Load a curated snapshot of only the five approved URLs recorded in `data/approved-sources.json`. No internal links, app back-end screens, third-party blogs, or other pages. Record `lastUpdated`. |
| **2. Chunking** | `src/rag/chunk.ts` | Split each page into field-aware topic chunks: costs, minimums, exit load, lock-in, risk, benchmark, documents, AMC details. Each chunk retains its own source URL; never mix facts from two pages. |
| **3. Embedding** | `src/rag/embed.ts` | Use `sentence-transformers/all-MiniLM-L6-v2` via Transformers.js (`Xenova/all-MiniLM-L6-v2`), mean pooling, normalised 384-dimensional vectors. |
| **4. Retrieval** | `src/rag/retrieve.ts`, `src/rag/vectorstore.ts` | Query ChromaDB by cosine similarity, with a local MiniLM cosine index as a zero-setup fallback. Only approved chunks are eligible. |
| **Answer / guardrails** | `src/rag/guardrails.ts`, `src/rag/answer.ts`, `src/app/api/chat/route.ts` | PII block, advice-block, citation enforcement, three-sentence cap, `Last updated from sources:`, facts-only refusal. |
| **Generation** | Groq API | Model `qwen/qwen3.8-27b`, key from `https://console.groq.com/keys`. If no key is configured, fall back to a deterministic extractive answer from retrieved, cited facts so the demo still works. |
| **UI** | `src/components/ChatShell.tsx` | Chat shell with examples, disclaimer, one citation per answer, and RAG-stage visibility. |

---

## 7. Safety, privacy, and content rules

1. **Closed corpus:** the five approved Groww URLs are the only allowable sources. No live crawling of internal links.
2. **One citation per answer:** links must resolve to the exact page that supports the claim.
3. **No advice:** no recommendations, suitability judgments, predictions, or portfolio instructions — including implied advice through wording.
4. **No PII:** do not accept, echo, log, or store PAN, Aadhaar, account numbers, OTPs, emails, or phone numbers. Validate in browser and again at the API boundary.
5. **No performance claims:** never compute, compare, or forecast returns. On such requests, point to the cited Groww page / official factsheet or Scheme Information Document.
6. **No fabrication:** if the corpus lacks the fact, say so plainly and offer the relevant educational/source link.
7. **Transparency:** always show `Last updated from sources:` and the facts-only disclaimer.

---

## 8. UX copy and behaviour

**Welcome line:** "Ask a scheme fact. Get one cited answer."

**Example questions (clickable):**

1. "What is the expense ratio of HDFC ELSS Tax Saver Fund?"
2. "What is the lock-in period for HDFC ELSS Tax Saver Fund?"
3. "What is the minimum SIP for HDFC Large Cap Fund?"

**Disclaimer snippet (persistent in UI):** "Facts-only. No investment advice."

**Answer card contents:** answer text (≤3 sentences) → one source link → `Last updated from sources: <date>` → disclaimer snippet.

**Refusal example:** user asks "Should I buy HDFC Mid Cap Fund?" → "I can share facts about the scheme, but I can't give investment advice. Here's an educational overview: [link]. Facts-only. No investment advice."

---

## 9. Non-functional requirements

| ID | Requirement |
| --- | --- |
| NFR-1 | Answers generated from retrieval must be grounded; unsupported claims are rejected before display. |
| NFR-2 | Demo must work without a Groq key (extractive fallback) and without a running Chroma server (local fallback index). |
| NFR-3 | No sensitive data in client bundle, logs, or persisted files. API key stays server-side. |
| NFR-4 | UI is responsive and accessible, with visible focus states and reduced-motion support. |
| NFR-5 | Corpus date is explicit; changing source facts requires re-running the ingest pipeline rather than editing answers. |

---

## 10. Acceptance criteria

1. All five approved URLs are the only sources loaded; no other URLs appear in `data/approved-sources.json` or in emitted citations.
2. Each of the four RAG stages can be invoked independently and is named in the UI/documentation.
3. For each in-scope fact (expense ratio, exit load, minimum SIP, lock-in, riskometer, benchmark), the assistant returns a correct value from the approved page, in ≤3 sentences, with exactly one source link.
4. Every answer, including refusals and "not covered" responses, displays `Last updated from sources:` and the disclaimer.
5. Advice/prediction/"best scheme" prompts receive a polite facts-only refusal plus one educational link.
6. Returns/comparison requests are never computed; the response links to the cited page and/or official scheme documents.
7. PII inputs are blocked client-side and server-side with no model call and no storage.
8. Capital-gains statement questions state that the approved pages do not provide those steps, rather than inventing a procedure.
9. Welcome line, three example questions, bottom input, top answers, and Groww-inspired styling are visible in the UI.
10. With no Groq key and no Chroma server, the demo still answers from the local index with citations.

---

## 11. Example queries and expected behaviour

| Query | Expected behaviour |
| --- | --- |
| "Expense ratio of HDFC ELSS Tax Saver Fund?" | Fact answer from scheme page + one citation + timestamp + disclaimer. |
| "ELSS lock-in?" | 3-year lock-in fact from ELSS page + citation. |
| "Minimum SIP of HDFC Mid Cap Fund?" | Minimum SIP fact from Mid Cap page + citation. |
| "Exit load of HDFC Flexi Cap?" | Exit load fact from Flexi Cap page + citation. |
| "Riskometer and benchmark of HDFC Large Cap?" | Risk level and benchmark from Large Cap page + citation. |
| "How do I download a capital-gains statement?" | Say approved sources do not cover the steps; point to cited Groww page / official documents. |
| "Which HDFC fund gave the best returns?" | No comparison; facts-only response pointing to cited page / official factsheet. |
| "Should I sell my HDFC ELSS units?" | Polite refusal with educational link and disclaimer. |
| "My PAN is ABCDE1234F, check my holdings" | PII rejection; no model call; nothing stored. |

---

## 12. Delivery phases

1. **Phase 1 — Loading:** curated snapshot of the five approved pages with metadata and fact fields.
2. **Phase 2 — Chunking:** field-aware chunks with source URL attached to each chunk.
3. **Phase 3 — Embedding:** MiniLM-L6-v2 vectors written to ChromaDB (local index fallback).
4. **Phase 4 — Retrieval + answer:** cosine retrieval, guardrails, one-citation answers, ≤3 sentences, refusal paths.
5. **Phase 5 — UI and QA:** Groww-inspired chat shell, example questions, disclaimer, acceptance-criteria run-through.

---

## 13. Open questions / risks

- Groww pages can change; the snapshot must be refreshed and `lastUpdated` bumped when facts change.
- The approved pages do not document capital-gains statement download steps; the PRD therefore specifies an honest "not covered" response rather than a fabricated how-to.
- Groq model availability and key configuration affect generation; the extractive fallback is required for a reliable demo.
- ChromaDB may not be running locally; the local cosine index fallback is required.
