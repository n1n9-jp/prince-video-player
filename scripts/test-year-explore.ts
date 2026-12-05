import assert from "node:assert/strict";
import { catalogIndex } from "../src/catalog/index.ts";
import { buildYearIndex, parseYearPlaylistId, pickRandomSelection, songYear, videosForYear, yearPlaylistId, yearPlaylists } from "../src/catalog/yearIndex.ts";
import type { Video } from "../src/storage/types.ts";
import type { VideoTagging } from "../src/catalog/types.ts";

function video(id: string): Video {
  return { id, title: id, channelTitle: "ch", thumbnailUrl: "" };
}

function tagging(...songIds: string[]): VideoTagging {
  return { songIds, releaseIds: [], source: "manual", confidence: "high" };
}

const doves = catalogIndex.songsById.get("when-doves-cry");
assert.ok(doves);
assert.equal(songYear(doves), 1984);

assert.equal(
  songYear({
    id: "no-year",
    title: "No Year",
    aliases: [],
    kind: "official",
    firstReleaseId: "purple-rain",
    confidence: "high",
  }),
  1984,
);

const videos = { a: video("a"), b: video("b") };
const index = buildYearIndex(videos, {
  a: tagging("when-doves-cry", "not-a-catalog-song"),
  b: tagging("when-doves-cry"),
  missing: tagging("when-doves-cry"),
});

assert.equal(index.bars.length, 1);
assert.deepEqual(index.bars[0], { year: 1984, count: 1 });
assert.equal(index.songsByYear.has(1985), false);

const songs = index.songsByYear.get(1984);
assert.ok(songs);
assert.equal(songs.length, 1);
assert.equal(songs[0]?.song.id, "when-doves-cry");
assert.deepEqual(songs[0]?.videoIds, ["a", "b"]);

assert.deepEqual(videosForYear(index, 1984), ["a", "b"]);
assert.deepEqual(videosForYear(index, 1985), []);
assert.equal(yearPlaylistId(1984), "year-1984");
assert.equal(parseYearPlaylistId("year-1984"), 1984);
assert.equal(parseYearPlaylistId("live"), null);

assert.equal(buildYearIndex({}, { a: tagging("when-doves-cry") }).bars.length, 0);

assert.equal(pickRandomSelection({ bars: [], songsByYear: new Map() }), null);
const only = pickRandomSelection(index);
assert.deepEqual(only, { year: 1984, songId: "when-doves-cry" });

// 自動プレイリスト: 年の降順、blocked と未登録の動画は除き、空の年は出さない。
const multi = buildYearIndex(
  { a: video("a"), b: video("b"), c: video("c") },
  { a: tagging("when-doves-cry"), b: tagging("when-doves-cry"), c: tagging("raspberry-beret") },
);
const raspberry = catalogIndex.songsById.get("raspberry-beret");
assert.ok(raspberry);
const raspberryYear = songYear(raspberry);
assert.ok(raspberryYear != null && raspberryYear !== 1984);
const multiVideos = { a: video("a"), b: video("b"), c: video("c") };
const sorted = yearPlaylists(multi, multiVideos, new Set());
assert.equal(sorted.length, 2);
assert.deepEqual(
  sorted.map((list) => list.year),
  [1984, raspberryYear].sort((x, y) => y - x),
);
assert.deepEqual(sorted.find((list) => list.year === 1984)?.videoIds, ["a", "b"]);

const withBlocked = yearPlaylists(multi, multiVideos, new Set(["a"]));
assert.deepEqual(withBlocked.find((list) => list.year === 1984)?.videoIds, ["b"]);

const emptied = yearPlaylists(multi, multiVideos, new Set(["c"]));
assert.deepEqual(emptied.map((list) => list.year), [1984]);
assert.deepEqual(yearPlaylists(multi, { a: video("a"), b: video("b") }, new Set(["a", "b"])), []);

console.log("ok year explore index");
