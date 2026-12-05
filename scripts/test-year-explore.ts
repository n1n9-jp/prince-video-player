import assert from "node:assert/strict";
import { catalogIndex } from "../src/catalog/index.ts";
import { UNTITLED_LIVE_ID, buildYearIndex, parseYearPlaylistId, pickRandomSelection, songYear, videosForYear, yearPlaylistId, yearPlaylists } from "../src/catalog/yearIndex.ts";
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

// 公演年: ライブなどの記録は題名の公演年に入り、曲の初出年には入らない。スタジオ版は初出年のまま。
const liveVideos = {
  studio: video("studio"),
  live: { ...video("live"), title: "PRINCE Live⚜️ When Doves Cry - Tokyo Dome 1990 [Live Audio]" },
  syracuse: video("syracuse"),
};
const live = buildYearIndex(liveVideos, {
  studio: tagging("when-doves-cry"),
  live: tagging("when-doves-cry"),
  // 手動タグでも公演に一致していれば公演年
  syracuse: { ...tagging("purple-rain"), concertId: "syracuse-1985-03-30" },
});
assert.deepEqual(live.songsByYear.get(1984)?.map((entry) => [entry.song.id, entry.videoIds]), [["when-doves-cry", ["studio"]]]);
assert.deepEqual(live.songsByYear.get(1990)?.map((entry) => [entry.song.id, entry.year, entry.videoIds]), [["when-doves-cry", 1990, ["live"]]]);
assert.deepEqual(live.songsByYear.get(1985)?.map((entry) => [entry.song.id, entry.videoIds]), [["purple-rain", ["syracuse"]]]);
const purpleRain = catalogIndex.songsById.get("purple-rain");
assert.ok(purpleRain);
assert.equal(songYear(purpleRain), 1984);
assert.deepEqual(live.bars, [
  { year: 1984, count: 1 },
  { year: 1985, count: 1 },
  { year: 1990, count: 1 },
]);
assert.deepEqual(videosForYear(live, 1990), ["live"]);

// 曲タグのないライブは、公演年の「曲名なし」の枠に入る。印のない動画と、曲タグのある動画は入らない。
{
  const vids = {
    l1: { ...video("l1"), title: "17th November 1990 ~ Nulle Part Ailleurs" },
    l2: { ...video("l2"), title: "PRINCE LIVE 1990 WEMBLEY" },
    s1: { ...video("s1"), title: "Some studio thing" },
    t1: { ...video("t1"), title: "Prince - When Doves Cry Live 1990" },
  };
  const idx = buildYearIndex(vids, { t1: tagging("when-doves-cry") });
  const list = idx.songsByYear.get(1990);
  assert.ok(list);
  assert.deepEqual(list.map((e) => e.song.id), ["when-doves-cry", UNTITLED_LIVE_ID]);
  assert.deepEqual(list[1]?.videoIds, ["l1", "l2"]);
  assert.deepEqual(videosForYear(idx, 1990), ["t1", "l1", "l2"]);
  assert.deepEqual(idx.bars, [{ year: 1990, count: 2 }]);
}

console.log("ok year explore index");
