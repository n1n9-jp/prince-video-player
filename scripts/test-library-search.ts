import assert from "node:assert/strict";
import type { Concert, Song, VideoTagging } from "../src/catalog/types.ts";
import { buildSearchIndex, searchVideos, type CatalogLookup, type SearchOptions } from "../src/library/search.ts";
import type { Video } from "../src/storage/types.ts";

function video(id: string, title: string, channelTitle = "Channel"): Video {
  return { id, title, channelTitle, thumbnailUrl: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` };
}

function song(id: string, title: string, kind: Song["kind"]): Song {
  return { id, title, aliases: [], kind, confidence: "high" };
}

const concert: Concert = {
  id: "c1",
  date: "1985-02-18",
  venue: "Carrier Dome",
  aliases: ["Syracuse 1985"],
  setlist: [],
  confidence: "confirmed",
};

const lookup: CatalogLookup = {
  songsById: new Map([
    ["s-rain", song("s-rain", "Purple Rain", "official")],
    ["s-kiss", song("s-kiss", "Kiss", "laterReleased")],
    ["s-vault", song("s-vault", "Moonbeam Levels", "unreleased")],
    ["s-cover", song("s-cover", "Nothing Compares 2 U", "cover")],
  ]),
  concertsById: new Map([["c1", concert]]),
};

function tag(songIds: string[], concertId?: string): VideoTagging {
  return { songIds, releaseIds: [], concertId, source: "manual", confidence: "high" };
}

const videos: Video[] = [
  video("aaaaaaaaaaa", "Prince - Purple Rain (Live)", "Prince Vault"),
  video("bbbbbbbbbbb", "Kiss 1986 official video", "Prince Official"),
  video("ccccccccccc", "プリンス 未発表 デモ", "ファンチャンネル"),
  video("ddddddddddd", "Nothing Compares 2 U - cover", "Someone Else"),
  video("eeeeeeeeeee", "Untagged rehearsal clip", "Misc"),
  video("fffffffffff", "Syracuse show", "Misc"),
];

const tags: Record<string, VideoTagging> = {
  aaaaaaaaaaa: tag(["s-rain"], "c1"),
  bbbbbbbbbbb: tag(["s-kiss"]),
  ccccccccccc: tag(["s-vault"]),
  ddddddddddd: tag(["s-cover"]),
  fffffffffff: tag([], "c1"),
};

const index = buildSearchIndex(videos, tags, lookup);

function run(overrides: Partial<SearchOptions> = {}): string[] {
  const options: SearchOptions = {
    query: "",
    kind: "all",
    showListed: true,
    showUnplayable: true,
    playlistIds: new Set(),
    blockedIds: new Set(),
    ...overrides,
  };
  return searchVideos(index, options, lookup).map((v) => v.id);
}

{
  assert.equal(index.length, videos.length);
  assert.ok(index[0].hay.includes("purple rain"));
  assert.ok(index[0].hay.includes("syracuse 1985"));
  assert.equal(index[4].tagging, undefined);
  console.log("ok build index");
}

{
  assert.deepEqual(run({ query: "" }), videos.map((v) => v.id));
  assert.deepEqual(run({ query: "   " }), videos.map((v) => v.id));
  console.log("ok empty query returns everything in order");
}

{
  assert.deepEqual(run({ query: "kiss" }), ["bbbbbbbbbbb"]);
  assert.deepEqual(run({ query: "KISS" }), ["bbbbbbbbbbb"]);
  assert.deepEqual(run({ query: "official" }), ["bbbbbbbbbbb"]);
  assert.deepEqual(run({ query: "ccccccccccc" }), ["ccccccccccc"]);
  assert.deepEqual(run({ query: "nonexistent" }), []);
  console.log("ok english query");
}

{
  assert.deepEqual(run({ query: "プリンス" }), ["ccccccccccc"]);
  assert.deepEqual(run({ query: "未発表 デモ" }), ["ccccccccccc"]);
  assert.deepEqual(run({ query: "ファン" }), ["ccccccccccc"]);
  assert.deepEqual(run({ query: "存在しない" }), []);
  console.log("ok japanese query");
}

{
  assert.deepEqual(run({ query: "purple rain" }), ["aaaaaaaaaaa"]);
  assert.deepEqual(run({ query: "prince purple" }), ["aaaaaaaaaaa"]);
  assert.deepEqual(run({ query: "prince" }), ["aaaaaaaaaaa", "bbbbbbbbbbb"]);
  assert.deepEqual(run({ query: "purple kiss" }), []);
  assert.deepEqual(run({ query: "  purple    rain " }), ["aaaaaaaaaaa"]);
  console.log("ok multiple words are ANDed");
}

{
  // Folded matching ignores punctuation and accents: "2U" vs "2 U", curly apostrophes, etc.
  assert.deepEqual(run({ query: "compares-2-u" }), ["ddddddddddd"]);
  assert.deepEqual(run({ query: "(live)" }), ["aaaaaaaaaaa"]);
  console.log("ok folded matching");
}

{
  // The video title has no "moonbeam"; it only matches through the tagged song title.
  assert.deepEqual(run({ query: "moonbeam" }), ["ccccccccccc"]);
  assert.deepEqual(run({ query: "moonbeam levels" }), ["ccccccccccc"]);
  // Concert aliases are searchable too.
  assert.deepEqual(run({ query: "syracuse 1985" }), ["aaaaaaaaaaa", "fffffffffff"]);
  console.log("ok song title and concert alias tags match");
}

{
  assert.deepEqual(run({ kind: "official" }), ["aaaaaaaaaaa", "bbbbbbbbbbb"]);
  assert.deepEqual(run({ kind: "live" }), ["aaaaaaaaaaa", "fffffffffff"]);
  assert.deepEqual(run({ kind: "unreleased" }), ["ccccccccccc"]);
  assert.deepEqual(run({ kind: "cover" }), ["ddddddddddd"]);
  assert.deepEqual(run({ kind: "all" }).length, videos.length);
  assert.deepEqual(run({ kind: "official", query: "purple" }), ["aaaaaaaaaaa"]);
  assert.deepEqual(run({ kind: "cover", query: "purple" }), []);
  console.log("ok kind filters");
}

{
  const playlistIds = new Set(["aaaaaaaaaaa", "eeeeeeeeeee"]);
  const blockedIds = new Set(["bbbbbbbbbbb", "eeeeeeeeeee"]);
  assert.deepEqual(run({ playlistIds, blockedIds }).length, videos.length);
  assert.deepEqual(run({ playlistIds, blockedIds, showListed: false }), [
    "bbbbbbbbbbb",
    "ccccccccccc",
    "ddddddddddd",
    "fffffffffff",
  ]);
  assert.deepEqual(run({ playlistIds, blockedIds, showUnplayable: false }), [
    "aaaaaaaaaaa",
    "ccccccccccc",
    "ddddddddddd",
    "fffffffffff",
  ]);
  assert.deepEqual(run({ playlistIds, blockedIds, showListed: false, showUnplayable: false }), [
    "ccccccccccc",
    "ddddddddddd",
    "fffffffffff",
  ]);
  assert.deepEqual(run({ playlistIds, blockedIds, showListed: false, query: "purple" }), []);
  console.log("ok listed and unplayable toggles");
}
