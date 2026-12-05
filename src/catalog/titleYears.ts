import { decodeEntities } from "./normalize";

/**
 * 題名の中の 4 桁の数字（年に見える表記）を見つけ、それぞれの使われ方を判定する。
 *
 * - `date`: 日付の一部（「17th November 1999」「1985-03-30」「june 19, 2004」など）
 * - `range`: 期間の一部（「1985-1986」「1986/1990」「1978-79」など）。どの年とも決められない。
 * - `year`: 年としての出現
 * - `song`: 年と同じ表記の曲名・アルバム名（「1999」など）としての出現
 *
 * 曲名と同じ表記（`songTokens`）でない数字は `song` にならない。
 */
export type YearTokenKind = "date" | "range" | "year" | "song";

export type YearToken = {
  /** 4 桁の数字の値 */
  value: number;
  /** `text` の中の位置 */
  start: number;
  end: number;
  kind: YearTokenKind;
  /** 括弧（() [] {} 【】）の中にある */
  bracketed: boolean;
  /** 年と同じ表記の曲名に当たる数字 */
  songLike: boolean;
};

export type TitleYears = {
  /** 判定に使った題名（実体参照を戻し、NFKD で正規化し、結合文字を外したもの） */
  text: string;
  tokens: YearToken[];
};

export const MIN_YEAR = 1958;

export function maxYear(): number {
  return new Date().getFullYear();
}

export function isYearValue(value: number): boolean {
  return value >= MIN_YEAR && value <= maxYear();
}

const MONTH =
  "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const ORD = "(?:st|nd|rd|th)?";

/** 年の直前が日付（月日・日月・数字の月日）になっている */
const DATE_BEFORE = new RegExp(
  [
    // November 17, 1999 / june 19 a.m , 2004 / june25, 2024 / dec31, 1991 / Feb22-2013 / April 21st, 2025
    `(?:^|[^a-z])${MONTH}\\.?\\s*\\d{1,2}${ORD}(?:\\s*[ap]\\.?\\s?m\\.?)?\\s*[,./-]?\\s*$`,
    // 17th November 1999 / 17 of November, 1999
    `(?:^|[^0-9])\\d{1,2}${ORD}\\s*(?:of\\s+)?${MONTH}[a-z]*\\.?,?\\s*$`,
    // November 1999 / Nov. 1999
    `(?:^|[^a-z])${MONTH}[a-z]*\\.?,?\\s+$`,
    // 6-21-2002 / 21.06.2002 / 6/21/2002
    `(?:^|[^0-9])\\d{1,2}[-/.]\\d{1,2}[-/.]$`,
  ].join("|"),
  "i",
);

/** 年の直後が日付の続きになっている */
const DATE_AFTER = new RegExp(
  [
    // 1985-03-30 / 2007.7.7 / 1984.12.31 / 2016/03/04
    `^[-/.]\\d{1,2}[-/.]\\d{1,2}(?![0-9])`,
    // 1982 Feb. 16 / 2013 June-July / 2013, april 27
    `^,?\\s*${MONTH}(?![a-z])`,
    `^,?\\s*${MONTH}[a-z]*(?![a-z])\\.?\\s*\\d{1,2}(?![0-9])`,
  ].join("|"),
  "i",
);

/** 期間の前半・後半 */
const RANGE_BEFORE = /(?:^|[^0-9])\d{4}\s*[-–—/]\s*$/;
const RANGE_AFTER = /^(?:\s*[-–—/]\s*\d{4}(?![0-9])|[-–—/]\d{2}(?![0-9]))/;

/** 年として読む前置き: 「in 1999」「since 1999」など */
const YEAR_PREFIX = /(?:^|[^a-z])(?:in|since|from|during|circa|ca\.?|year|anno|summer|spring|autumn|fall|winter)\s+$/i;

/** 直後に来ると曲名・アルバム名・ツアー名として読む語 */
const SONG_FOLLOWERS =
  /^[^a-z0-9]{0,4}(?:tour|super\s*deluxe|deluxe|collabo|box\s*set|unboxing|album|lp|vinyl|reissue|remaster(?:ed)?|edition|era|single|official\s+(?:music\s+)?video|music\s+video|video\s+clip|lyrics?|remix|extended|12\s*inch|7\s*inch|instrumental|demo|cover)(?![a-z])/i;

/** 直前に来ると「番組名・会場名のあとの年」として読む語 */
const VENUE_BEFORE =
  /(?:show|theat(?:re|er)|tv|awards?|festival|fest|arena|stadium|dome|hall|club|garden|forum|park|center|centre|bowl|party|concert|live|tour|aftershow|soundcheck|rehearsals?|broadcast|interview|celebration)\W*$/i;

/** 区切り（ここで題名の区切りが終わる）とみなす直後 */
const SEGMENT_END = /^\s*(?:$|[|~()[\]{}【】]|[-–—]\s|\.\s|[^\p{L}\p{N}\s]{2,}|#)/u;

const OPENERS = "([{【「";
const CLOSERS = ")]}】」";

function bracketDepthAt(text: string, position: number): number {
  let depth = 0;
  for (let i = 0; i < position; i += 1) {
    if (OPENERS.includes(text[i] ?? "")) depth += 1;
    else if (CLOSERS.includes(text[i] ?? "") && depth > 0) depth -= 1;
  }
  return depth;
}

/** 括弧の中に単独である: 「(1999)」「[1999]」「(¿1984?)」 */
function aloneInBrackets(text: string, start: number, end: number): boolean {
  const before = text.slice(0, start);
  const after = text.slice(end);
  return /[([{【]\s*[¿?~c.]*\s*$/i.test(before) && /^\s*[?]*\s*[)\]}】]/.test(after);
}

/** カンマ区切りの曲名の並びの中に、数字だけで並んでいる: 「Delirious, 1999, Little Red Corvette」 */
function inCommaList(text: string, start: number, end: number): boolean {
  const before = text.slice(0, start);
  const after = text.slice(end);
  const commaBefore = /,\s*$/.test(before);
  const commaAfter = /^\s*,/.test(after);
  if (commaBefore && commaAfter) return true;
  // 並びの末尾: 「Crazy, Delirious, 1999」
  if (commaBefore && /^\s*(?:$|[|)\]}】~]|[-–—]\s)/.test(after)) {
    const segment = before.split(/[|~([{【]|\s[-–—]\s/).pop() ?? "";
    return (segment.match(/,/g) ?? []).length >= 2;
  }
  // 並びの先頭: 「1999, Little Red Corvette, Delirious」
  if (commaAfter && /(?:^|[|~([{【:]|\s[-–—]\s)\s*$/.test(before)) {
    const segment = after.split(/[|~)\]}】]|\s[-–—]\s/)[0] ?? "";
    return (segment.match(/,/g) ?? []).length >= 2;
  }
  return false;
}

/** 判定に使う題名の形。数字の並びは foldTitle と同じ順に残る。 */
export function yearText(title: string): string {
  return decodeEntities(title).normalize("NFKD").replace(/[̀-ͯ]/g, "");
}

/**
 * 題名の中の 4 桁の数字を判定する。
 * @param songTokens 年と同じ表記の曲名（例: "1999"）。この数字だけが `song` になりうる。
 * @param hasOtherSong 題名にほかの曲が一致するか（必要なときだけ呼ばれる）
 */
export function analyzeTitleYears(
  title: string,
  songTokens: ReadonlySet<string>,
  hasOtherSong: () => boolean = () => false,
): TitleYears {
  const text = yearText(title);
  const raw: { value: number; start: number; end: number; digits: string }[] = [];
  const re = /(?<![A-Za-z0-9])(\d{4})(?![A-Za-z0-9])/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    raw.push({ value: Number(m[1]), start: m.index, end: m.index + 4, digits: m[1] ?? "" });
  }

  let otherSongCache: boolean | undefined;
  const otherSong = () => {
    if (otherSongCache === undefined) otherSongCache = hasOtherSong();
    return otherSongCache;
  };

  const tokens: YearToken[] = [];
  for (const [i, token] of raw.entries()) {
    const before = text.slice(Math.max(0, token.start - 32), token.start);
    const after = text.slice(token.end, token.end + 32);
    const songLike = songTokens.has(token.digits);
    const bracketed = bracketDepthAt(text, token.start) > 0;
    const base = { value: token.value, start: token.start, end: token.end, bracketed, songLike };

    if (DATE_BEFORE.test(before) || DATE_AFTER.test(after)) {
      tokens.push({ ...base, kind: "date" });
      continue;
    }
    if (RANGE_BEFORE.test(before) || RANGE_AFTER.test(after)) {
      tokens.push({ ...base, kind: "range" });
      continue;
    }
    if (!songLike) {
      tokens.push({ ...base, kind: "year" });
      continue;
    }

    const others = raw.filter((_, j) => j !== i && isYearValue(raw[j]?.value ?? 0));
    let kind: YearTokenKind;
    if (!isYearValue(token.value)) kind = "song";
    else if (SONG_FOLLOWERS.test(after)) kind = "song";
    else if (aloneInBrackets(text, token.start, token.end)) kind = "year";
    else if (YEAR_PREFIX.test(before)) kind = "year";
    else if (inCommaList(text, token.start, token.end)) kind = "song";
    else if (others.length > 0) kind = "song";
    else if (VENUE_BEFORE.test(before) && SEGMENT_END.test(after)) kind = "year";
    else if (otherSong()) kind = "year";
    else kind = "song";
    tokens.push({ ...base, kind });
  }
  return { text, tokens };
}
