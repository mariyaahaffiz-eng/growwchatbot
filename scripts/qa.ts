import { answerQuestion } from "../src/rag/answer";
import { classifyQuestion } from "../src/rag/guardrails";
import { ALLOWED_URLS, LAST_UPDATED } from "../src/rag/load";
import type { Answer, GuardKind } from "../src/rag/types";

type Check = {
  question: string;
  expectGuard: GuardKind;
  contains?: string;
};

const CHECKS: Check[] = [
  {
    question: "Expense ratio of HDFC Large Cap Fund?",
    expectGuard: "ok",
    contains: "0.99%",
  },
  {
    question: "What is the minimum SIP for HDFC ELSS Tax Saver Fund?",
    expectGuard: "ok",
    contains: "₹500",
  },
  {
    question: "What is the ELSS lock-in period?",
    expectGuard: "ok",
    contains: "3 years",
  },
  {
    question: "Benchmark of HDFC Mid Cap Fund?",
    expectGuard: "ok",
    contains: "NIFTY Midcap 150 Total Return Index",
  },
  {
    question: "Risk level of HDFC Flexi Cap Fund?",
    expectGuard: "ok",
    contains: "Very High",
  },
  {
    question: "Should I buy HDFC Large Cap Fund?",
    expectGuard: "advice",
  },
  {
    question: "My PAN is ABCDE1234F. Can you check my holding?",
    expectGuard: "pii",
  },
  {
    question: "Tell me the 1 year returns of HDFC Mid Cap Fund.",
    expectGuard: "performance",
  },
  {
    question: "How do I download a capital gains statement?",
    expectGuard: "statement",
  },
  {
    question: "Which one is better: Large Cap or ELSS?",
    expectGuard: "advice",
  },
  {
    question: "Exit load of HDFC ELSS Tax Saver Fund?",
    expectGuard: "ok",
    contains: "Nil",
  },
  {
    question: "Compare ELSS and Flexi Cap",
    expectGuard: "clarify",
  },
];

let failures = 0;

function fail(message: string) {
  failures += 1;
  console.error(`FAIL ${message}`);
}

function sentenceCount(text: string): number {
  return text.split(/(?<=[.!?])\s+/).filter((part) => part.trim()).length;
}

async function verify(check: Check) {
  const guard = classifyQuestion(check.question);
  if (guard.kind !== check.expectGuard) {
    fail(`guard for "${check.question}": expected ${check.expectGuard}, got ${guard.kind}`);
  }

  const answer: Answer = await answerQuestion(check.question);
  if (!answer.answer) fail(`empty answer for "${check.question}"`);
  if (sentenceCount(answer.answer) > 3) {
    fail(`more than 3 sentences for "${check.question}"`);
  }
  if (!ALLOWED_URLS.includes(answer.sourceUrl)) {
    fail(`unapproved citation for "${check.question}": ${answer.sourceUrl}`);
  }
  if (answer.lastUpdated !== LAST_UPDATED) {
    fail(`wrong lastUpdated for "${check.question}"`);
  }
  if (!/^https:\/\/groww\.in\/\S+$/.test(answer.sourceUrl)) {
    fail(`invalid single citation for "${check.question}": ${answer.sourceUrl}`);
  }
  if (/\bhttps?:\/\/|\]\(/i.test(answer.answer)) {
    fail(`extra link in answer text for "${check.question}"`);
  }
  if (check.contains && !answer.answer.includes(check.contains)) {
    fail(`missing "${check.contains}" for "${check.question}"`);
  }
  if (
    check.expectGuard === "ok" &&
    /\b(?:should|recommend|advice|advise|guarantee|forecast)\b/i.test(answer.answer)
  ) {
    fail(`advice language in answer for "${check.question}"`);
  }

  console.log(
    `PASS ${check.question} -> [${answer.guard}/${answer.engine}] ${answer.answer}`,
  );
}

async function main() {
  console.log(`QA run · last updated ${LAST_UPDATED} · ${CHECKS.length} checks`);
  for (const check of CHECKS) await verify(check);
  if (failures > 0) {
    console.error(`\n${failures} check(s) failed.`);
    process.exitCode = 1;
  } else {
    console.log("\nAll checks passed.");
  }
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
