import { catalogIndex, type CatalogIndex } from "./index";
import { hasNonYearSongMatch, yearLikeSongTokens } from "./match";
import { analyzeTitleYears, isYearValue, type YearToken } from "./titleYears";
import type { VideoTagging } from "./types";

/** 演奏・放送の記録と分かる語 */
const PERFORMANCE_WORD_LIST = [
  "live",
  "concerts?",
  "tour",
  "after\\s*-?\\s*shows?",
  "sound\\s*-?\\s*checks?",
  "rehearsals?",
  "shows?",
  "tve?",
  "mtv",
  "vh1",
  "bet",
  "awards?",
  "grammys?",
  "festival",
  "fest",
  "theat(?:re|er)",
  "arena",
  "stadium",
  "dome",
  "amphitheat(?:re|er)",
  "halftime",
  "super\\s+bowl",
  "broadcast",
  "per4m\\w*",
  "perform\\w*",
  "gig",
  "jam",
  "pro\\s*-?\\s*shot",
  "soundboard",
  "sbd",
  "audience",
  "bootleg",
  "nites",
  "jazz",
  "glam\\s+slam",
  "(?:at|@)\\s*(?:the\\s+)?first\\s+ave(?:nue)?",
  "first\\s+ave(?:nue)?\\.?\\s+(?:19|20)\\d\\d",
  "madison\\s+square\\s+garden",
  "msg",
  "(?:private(?:ly)?\\s+)?filmed",
  "(?:at|@)\\s*paisley\\s+park",
  "celebration",
  "party",
  "interview",
  "press\\s+conference",
  "premiere",
  "ceremony",
];
const PERFORMANCE_WORDS = new RegExp(`(?<![a-z0-9])(?:${PERFORMANCE_WORD_LIST.join("|")})(?![a-z0-9])`, "i");

/** 「@会場名」（「@duane.PrinceDMSR」のようなチャンネル名は除く） */
const AT_VENUE = /(?:^|[^\w])@\s?(?![\w]+\.\w)[a-z]/i;

/** 演奏の記録でないと読む語（強い語「live」などがあれば打ち消さない） */
const NOT_PERFORMANCE =
  /(?<![a-z])(?:unboxing|trailer|reissue|super\s*deluxe|deluxe\s+edition|anniversary|box\s*set|vinyl|coming|out\s+now|on\s+sale|pre-?order|released|record\s+store\s+day|copies|documentary|unreleased|demo|instagram|tweet)(?![a-z])/i;
const STRONG_PERFORMANCE =
  /(?<![a-z])(?:live|concerts?|after\s*-?\s*shows?|sound\s*-?\s*checks?|rehearsals?|tour|per4m\w*|perform\w*)(?![a-z])/i;

export type PerformanceYearOptions = {
  index?: CatalogIndex;
};

function concertYear(tagging: VideoTagging | undefined, index: CatalogIndex): number | undefined {
  if (!tagging?.concertId) return undefined;
  const concert = index.concertsById.get(tagging.concertId);
  const year = concert ? Number(concert.date.slice(0, 4)) : Number.NaN;
  return Number.isFinite(year) && isYearValue(year) ? year : undefined;
}

/** 年の候補（日付・年としての出現）。曲名としての出現と期間は除く。 */
function candidates(tokens: YearToken[]): YearToken[] {
  return tokens.filter((token) => (token.kind === "date" || token.kind === "year") && isYearValue(token.value));
}

/**
 * 候補が複数の年にまたがるときの決め方。
 * 1. 括弧の外の候補が 1 つの年だけなら、その年（括弧の中は再上映・公開日などの注記とみなす）。
 * 2. そうでなく、日付の候補が 1 つの年だけなら、その年。
 * 3. それ以外は決めない。
 */
function pick(found: YearToken[]): number | undefined {
  const years = new Set(found.map((token) => token.value));
  if (years.size === 1) return found[0]?.value;
  const outside = new Set(found.filter((token) => !token.bracketed).map((token) => token.value));
  if (outside.size === 1) return [...outside][0];
  const dated = new Set(found.filter((token) => token.kind === "date").map((token) => token.value));
  if (dated.size === 1) return [...dated][0];
  return undefined;
}

export type PerformanceYearDetail = {
  year: number | undefined;
  /** 演奏・放送の記録と判定したか */
  performance: boolean;
  reason: "concert" | "title" | "none" | "ambiguous" | "no-year" | "not-performance";
};

/**
 * 題名から、演奏・放送の記録の年（公演年・放送年）を判定する。
 * 演奏の記録と分からない題名と、年を決めきれない題名は undefined。
 */
export function performanceYearDetail(
  title: string,
  tagging?: VideoTagging,
  options: PerformanceYearOptions = {},
): PerformanceYearDetail {
  const index = options.index ?? catalogIndex;
  const fromConcert = concertYear(tagging, index);
  if (fromConcert != null) return { year: fromConcert, performance: true, reason: "concert" };

  const analysis = analyzeTitleYears(title, yearLikeSongTokens(index), () => hasNonYearSongMatch(title, index));
  const found = candidates(analysis.tokens);
  const hasDate = found.some((token) => token.kind === "date");
  const words = PERFORMANCE_WORDS.test(analysis.text) || AT_VENUE.test(analysis.text);
  if (!hasDate && !words) return { year: undefined, performance: false, reason: "none" };
  if (NOT_PERFORMANCE.test(analysis.text) && !STRONG_PERFORMANCE.test(analysis.text)) {
    return { year: undefined, performance: false, reason: "not-performance" };
  }
  if (found.length === 0) return { year: undefined, performance: true, reason: "no-year" };
  if (analysis.tokens.some((token) => token.kind === "range")) {
    return { year: undefined, performance: true, reason: "ambiguous" };
  }
  const year = pick(found);
  return year == null
    ? { year: undefined, performance: true, reason: "ambiguous" }
    : { year, performance: true, reason: "title" };
}

export function performanceYear(
  title: string,
  tagging?: VideoTagging,
  options: PerformanceYearOptions = {},
): number | undefined {
  return performanceYearDetail(title, tagging, options).year;
}
