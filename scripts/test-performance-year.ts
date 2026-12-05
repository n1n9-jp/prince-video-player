import assert from "node:assert/strict";
import { tagTitle } from "../src/catalog/match.ts";
import { performanceYear } from "../src/catalog/performanceYear.ts";
import { analyzeTitleYears } from "../src/catalog/titleYears.ts";

// 題名 → 公演・放送の年（undefined は「曲の初出年に任せる」）と、付く曲・付かない曲。
type Case = { title: string; year: number | undefined; songs?: string[]; notSongs?: string[] };

const cases: Case[] = [
  // 「1999」が年: 番組名の直後
  {
    title: "NEW EDIT | PRINCE - Baby Knows | Harald Schmidt Show 1999",
    year: 1999,
    songs: ["baby-knows"],
    notSongs: ["1999"],
  },
  // 「1999」が曲名: カンマ区切りの曲の並び。公演はカタログの The Forum 2011
  {
    title: "PRINCE BluRay | Live at The Forum 2011 - Let´s Go Crazy, Delirious, 1999, Little Red Corvette",
    year: 2011,
    songs: ["1999", "delirious", "little-red-corvette"],
  },
  // 「1999 Tour」はツアー名。公演年は括弧の 1983
  { title: "The Time, 1999 Tour, Virginia (1983) | Prince 6 Degrees @duane.PrinceDMSR", year: 1983, songs: ["1999"] },
  // 日付の一部
  { title: "17th November 1999 ~ Nulle Part Ailleurs", year: 1999, notSongs: ["1999"] },
  // 「in 1999」
  { title: "💜Prince & Mayte on the Red Carpet in 1999", year: undefined, notSongs: ["1999"] },
  // 括弧の中に単独（ライブの印なし: 曲の初出年に任せる）
  { title: "Morgana Lefay, Darling Nikki (1999) | Prince 6 Degrees @duane.PrinceDMSR", year: undefined, songs: ["darling-nikki"], notSongs: ["1999"] },
  // 直後が Collabo / Unboxing
  { title: "prinCe music⚜️ THE 1999 Collabo Experience- 35 Anniversary (U.S.only)", year: undefined, songs: ["1999"] },
  { title: "Prince 1999 Unboxing Super Deluxe 5-CD + 1-DVD Box Set In-Depth Look (2021)", year: undefined, songs: ["1999"] },
  // 会場名の直後
  { title: "PRINCE @The Mermaid Theatre 1999 [Live Audio+Timestamps]", year: 1999, notSongs: ["1999"] },
  // 括弧の外の年を、括弧の中の再上映の日付より優先する
  { title: "PRINCE - Purple Rain Greensboro 2011 (Paisley Park Big Screen April 21st, 2025)", year: 2011, songs: ["purple-rain"] },
  // ISO の日付・点区切りの日付
  { title: "Prince Concert 021 (video) | Take Me With U, The Earth Tour, London, England (2007-09-21)", year: 2007, songs: ["take-me-with-u"] },
  { title: "PRINCE⚜️ TARGET CENTER Mpls 2007.7.7 [Full Show - Live Audio]", year: 2007 },
  { title: "Prince - Annie Christian Live 1981", year: 1981, songs: ["annie-christian"] },
  // 期間・どちらとも決められない年は年なし
  { title: "Prince Live (1985-1986)", year: undefined },
  { title: "Cat Glover 1964-2024 - I Wish U Heaven", year: undefined },
  { title: "Interview | Morris Day, B.E.T. Video Soul (1987 or 1988) @duane.PrinceDMSR", year: undefined },
  // 印がない・演奏の記録でない
  { title: "Prince Unreleased 042 | She’s Always In My Hair [demo] (1983) @duane.PrinceDMSR", year: undefined },
  { title: "PURPLE RAIN in 4K + Digital coming june25, 2024 | Prince & The Revolution", year: undefined },
  { title: "Prince - 1999 (Official Music Video)", year: undefined, songs: ["1999"] },
];

for (const c of cases) {
  const tagging = tagTitle(c.title) ?? undefined;
  assert.equal(performanceYear(c.title, tagging), c.year, `year: ${c.title}`);
  const songIds = tagging?.songIds ?? [];
  for (const id of c.songs ?? []) assert.ok(songIds.includes(id), `${c.title} should tag ${id}; got ${songIds.join(",")}`);
  for (const id of c.notSongs ?? []) assert.ok(!songIds.includes(id), `${c.title} should not tag ${id}; got ${songIds.join(",")}`);
}

// 公演に一致していれば、公演の日付の年
assert.equal(performanceYear("Prince - whatever", { songIds: [], releaseIds: [], concertId: "syracuse-1985-03-30", source: "manual", confidence: "high" }), 1985);

// 年の範囲: 1958〜今年
assert.equal(performanceYear("Prince Live 1957"), undefined);
assert.equal(performanceYear(`Prince Live ${new Date().getFullYear() + 1}`), undefined);
assert.equal(performanceYear("Prince Live 1958"), 1958);

// 出現ごとの判定
const kinds = (title: string) =>
  analyzeTitleYears(title, new Set(["1999"]), () => false).tokens.map((token) => `${token.value}:${token.kind}`);
assert.deepEqual(kinds("Live at The Forum 2011 - Let´s Go Crazy, Delirious, 1999, Little Red Corvette"), ["2011:year", "1999:song"]);
assert.deepEqual(kinds("28th November 1999 ~ TROS TV Show"), ["1999:date"]);
assert.deepEqual(kinds("Prince Concert 07 (audio) | The Time, Kansas City, Missouri, 1999 Tour (1983)"), ["1999:song", "1983:year"]);
assert.deepEqual(kinds("Prince Unreleased 035 | If I Love You Tonight (1979 - 1993)"), ["1979:range", "1993:range"]);

console.log(`ok performance year (${cases.length} titles)`);
