import { getSchemeSources, getSourceById } from "./load";
import type { GuardResult, Intent } from "./types";

/**
 * Safety layer. Runs before retrieval and before any Groq call so personal
 * data and opinion questions never leave the browser-to-server boundary.
 */
const PII_PATTERNS: RegExp[] = [
  /\b[A-Z]{5}[0-9]{4}[A-Z]\b/i, // PAN
  /\b\d{12}\b/, // Aadhaar
  /\b(?:\+?91[\s-]?)?[6-9]\d{9}\b/, // phone
  /[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/, // email
  /\b\d{9,18}\b/, // account / instrument numbers
  /\b(?:otp|one.?time password)\b\s*\d{4,8}\b/i,
];

const ADVICE_PATTERNS: RegExp[] = [
  /\b(?:should|would|could)\s+(?:i|we|you|me)\b/i,
  /\b(?:recommend|suggest|advise|advice)\b/i,
  /\b(?:is|are)\s+(?:this|these|it)\s+(?:a\s+)?(?:good|right|better|best|safe)\b/i,
  /\bworth\s+(?:buying|investing|holding)\b/i,
  /\bportfolio\b|\ballocate\b|\ballocation\b|\brebalance\b|\bdiversify\b/i,
  /\bwill\s+(?:it|the\s+fund|this)\s+(?:rise|fall|grow|perform|give|return)\b/i,
  /\bpredict\b|\bforecast\b|\bguarantee\b|\bfuture\s+price\b/i,
  /\bshould\s+(?:i\s+)?(?:buy|sell|hold|redeem|exit)\b/i,
  /\bwhich\s+(?:one|fund|scheme)?\s*(?:is\s+)?(?:better|best|cheaper|safer)\b/i,
  /\bbetter\b|\bcheaper\b|\bsafer\b/i,
];

const PERFORMANCE_PATTERNS: RegExp[] = [
  /\breturns?\b/i,
  /\bcagr\b|\bannualised\b|\bannualized\b|\btrailing\b/i,
  /\bperformance\b|\bperformed\b|\bperforming\b/i,
  /\b1y\b|\b3y\b|\b5y\b|\b10y\b|\bsince\s+inception\b/i,
  /\bwould'?ve\s+become\b|\btotal\s+investment\b|\bhistorical\s+returns?\b/i,
  /\bfactsheet\b|\bscheme\s+information\s+document\b|\bsid\b/i,
  /\bbest\b|\btop\b|\bhigher\b|\bhighest\b/i,
];

const STATEMENT_PATTERNS: RegExp[] = [
  /\bstatements?\b/i,
  /\bcapital\s*-?\s*gains?\b/i,
  /\bdownload\b/i,
  /\btax\s+statement\b/i,
];

const COMPARISON_PATTERNS: RegExp[] = [
  /\bvs\.?\b|\bversus\b|\bcompare\b|\bcomparison\b/i,
  /\bbetween\s+(?:the\s+)?(?:two|these|large|flexi|elss|mid)\b/i,
  /\bwhich\s+(?:one|fund|scheme)\b/i,
];

const AMC_PATTERNS: RegExp[] = [
  /\baum\b|\bassets\s+under\s+management\b/i,
  /\bscheme\s+count\b|\bnumber\s+of\s+schemes\b|\bhow\s+many\s+schemes\b/i,
  /\bincorporation\b|\btrustee\b|\bregistrar\b|\bsebi\b|\bmd\b|\bceo\b|\bamc\s+age\b|\bhow\s+old\b/i,
  /\bfund\s+house\b|\bamc\b|\bhdfc\s+mutual\s+fund\b/i,
  /\bcover\b|\bsupported\s+schemes\b|\bwhich\s+schemes\b|\bregistration\b|\bmunot\b/i,
];

function sourceRef(id: string): Pick<GuardResult, "sourceId" | "sourceUrl"> {
  const source = getSourceById(id);
  return { sourceId: source.id, sourceUrl: source.url };
}

export function detectSchemeIds(question: string): string[] {
  const q = question.toLowerCase();
  const matches = getSchemeSources()
    .filter((source) =>
      [source.scheme, source.shortName, ...source.aliases].some((alias) =>
        q.includes(alias.toLowerCase()),
      ),
    )
    .map((source) => source.id);

  return [...new Set(matches)];
}

export function hasPii(question: string): boolean {
  return PII_PATTERNS.some((pattern) => pattern.test(question));
}

export function detectIntent(question: string): Intent {
  const q = question.toLowerCase();
  if (/expense|\bter\b|\bfees?\b|\bcost\b/.test(q)) return "expense";
  if (/min.{0,14}sip|sip.{0,14}min|minimum\s+sip/.test(q)) return "minSip";
  if (/exit.?load|redemption\s+fee|premature/.test(q)) return "exitLoad";
  if (/lock.?in|locking\s+period|3\s*-?\s*year\s+lock/.test(q)) return "lockIn";
  if (/risk|riskometer/.test(q)) return "risk";
  if (/benchmark|index/.test(q)) return "benchmark";
  if (/objective|invests?\s+in|strategy/.test(q)) return "objective";
  if (/fund\s+manager|manager|who\s+manages/.test(q)) return "manager";
  if (/category|sub.?category|\btype\b/.test(q)) return "category";
  if (/\bnav\b|net\s+asset\s+value|latest\s+nav/.test(q)) return "nav";
  if (/factsheet|\bsid\b|scheme\s+information\s+document|document/.test(q)) return "documents";
  return "general";
}

export function classifyQuestion(question: string): GuardResult {
  const q = question.toLowerCase();
  const schemeIds = detectSchemeIds(q);
  const schemeRef = schemeIds.length === 1 ? sourceRef(schemeIds[0]) : sourceRef("amc-hdfc");

  if (hasPii(question)) {
    return {
      kind: "pii",
      ...sourceRef("amc-hdfc"),
      message:
        "I can’t accept personal, ID, account, OTP, email, or phone details. Ask a general, facts-only question about an HDFC Mutual Fund scheme.",
    };
  }

  if (ADVICE_PATTERNS.some((pattern) => pattern.test(q))) {
    return {
      kind: "advice",
      ...schemeRef,
      message:
        "I can only share factual scheme details, not buy, sell, or portfolio advice. Ask about expense ratio, exit load, minimum SIP, lock-in, risk, or benchmark, and I’ll use the cited page.",
    };
  }

  if (PERFORMANCE_PATTERNS.some((pattern) => pattern.test(q))) {
    return {
      kind: "performance",
      ...schemeRef,
      message:
        schemeIds.length === 1
          ? "I don’t compute or compare returns. The approved Groww page includes a Scheme Information Document reference; open the cited page for official documents."
          : "I don’t compute or compare returns. Open the cited Groww AMC page for official fund-house information.",
    };
  }

  if (STATEMENT_PATTERNS.some((pattern) => pattern.test(q))) {
    return {
      kind: "statement",
      ...sourceRef("amc-hdfc"),
      message:
        "The approved Groww pages do not provide steps to download a capital-gains statement. For fund-house information, see the cited HDFC Mutual Fund overview.",
    };
  }

  if (schemeIds.length > 1) {
    return {
      kind: "clarify",
      ...sourceRef("amc-hdfc"),
      message:
        "I answer one scheme at a time. Please ask about Large Cap, Flexi Cap, ELSS, or Mid Cap separately.",
    };
  }

  if (schemeIds.length === 0) {
    if (AMC_PATTERNS.some((pattern) => pattern.test(q))) {
      return { kind: "ok", intent: "amc", ...sourceRef("amc-hdfc") };
    }
    return {
      kind: "clarify",
      ...sourceRef("amc-hdfc"),
      message:
        "Please name one HDFC scheme: Large Cap, Flexi Cap, ELSS, or Mid Cap. I’ll answer with a single cited Groww page.",
    };
  }

  return {
    kind: "ok",
    intent: detectIntent(q),
    ...schemeRef,
  };
}
