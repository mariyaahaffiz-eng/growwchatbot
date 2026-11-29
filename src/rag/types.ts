export type Facts = Record<string, string>;

export type AmcSource = {
  id: string;
  title: string;
  url: string;
  kind: "amc";
  facts: Facts;
};

export type SchemeSource = {
  id: string;
  title: string;
  url: string;
  kind: "scheme";
  scheme: string;
  shortName: string;
  aliases: string[];
  facts: Facts;
};

export type SourceDoc = AmcSource | SchemeSource;

export type Chunk = {
  id: string;
  sourceId: string;
  sourceUrl: string;
  sourceTitle: string;
  scheme?: string;
  topic: string;
  text: string;
  keywords: string[];
};

export type EmbeddedChunk = Chunk & {
  embedding: number[];
};

export type RetrievedChunk = Chunk & {
  score: number;
  embedding?: number[];
};

export type Intent =
  | "expense"
  | "minSip"
  | "exitLoad"
  | "lockIn"
  | "risk"
  | "benchmark"
  | "objective"
  | "manager"
  | "category"
  | "nav"
  | "documents"
  | "amc"
  | "general";

export type GuardKind =
  | "ok"
  | "pii"
  | "advice"
  | "performance"
  | "statement"
  | "clarify";

export type GuardResult = {
  kind: GuardKind;
  intent?: Intent;
  sourceId?: string;
  sourceUrl?: string;
  message?: string;
};

export type Answer = {
  answer: string;
  sourceUrl: string;
  sourceTitle: string;
  lastUpdated: string;
  engine: "groq" | "extractive";
  guard: GuardKind;
};
