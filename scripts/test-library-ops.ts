import assert from "node:assert/strict";
import * as ops from "../src/library/ops.ts";
import type { AppState, Video } from "../src/storage/types.ts";

function video(id: string, title = id): Video {
  return { id, title, channelTitle: "ch", thumbnailUrl: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` };
}

function sample(): AppState {
  return {
    videos: { a: video("a"), b: video("b"), c: video("c") },
    playlists: [
      { id: "p1", name: "One", videoIds: ["a", "b", "c"] },
      { id: "p2", name: "Two", videoIds: ["b"] },
      { id: "p3", name: "Three", videoIds: [] },
    ],
    activePlaylistId: "p1",
    watchCounts: { a: 2 },
    playMode: "sequential",
    currentVideoId: "b",
    unplayableIds: ["x"],
    autoplayNext: true,
    starterVersion: 1,
    videoTags: {},
    dataRev: 3,
  };
}

// swapAt
{
  const arr = [1, 2, 3];
  assert.deepEqual(ops.swapAt(arr, 0, 1), [2, 1, 3]);
  assert.deepEqual(arr, [1, 2, 3]);
  assert.equal(ops.swapAt(arr, 0, -1), arr);
  assert.equal(ops.swapAt(arr, 2, 3), arr);
  assert.equal(ops.swapAt(arr, 1, 1), arr);
  console.log("ok swapAt");
}

// updatePlaylist
{
  const s = sample();
  const next = ops.updatePlaylist(s, "p2", (p) => ({ ...p, name: "Zwei" }));
  assert.equal(next.playlists[1]?.name, "Zwei");
  assert.equal(next.playlists[0], s.playlists[0]);
  assert.equal(ops.updatePlaylist(s, "p2", (p) => p), s);
  assert.equal(ops.updatePlaylist(s, "missing", (p) => ({ ...p, name: "z" })), s);
  assert.equal(ops.updatePlaylist(s, null, (p) => ({ ...p, name: "z" })), s);
  console.log("ok updatePlaylist");
}

// addVideo
{
  const s = sample();
  const next = ops.addVideo(s, video("d", "Purple Rain (Live)"));
  assert.ok(next.videos.d);
  assert.equal(s.videos.d, undefined);
  assert.ok(next.videoTags.d, "auto tags applied to the new video");
  assert.equal(ops.addVideo(s, video("a")), s, "identical video is a no-op");
  const renamed = ops.addVideo(s, video("a", "renamed"));
  assert.equal(renamed.videos.a?.title, "renamed", "a changed video replaces the stored one");
  console.log("ok addVideo");
}

// addVideos
{
  const s = sample();
  const next = ops.addVideos(s, [video("a", "other"), video("x"), video("d"), video("d", "dup")]);
  assert.equal(next.videos.a, s.videos.a, "existing video wins");
  assert.equal(next.videos.x, undefined, "unplayable excluded");
  assert.equal(next.videos.d?.title, "d", "first of duplicates wins");
  assert.equal(ops.addVideos(s, [video("a", "other"), video("x")]), s);
  assert.equal(ops.addVideos(s, []), s);
  console.log("ok addVideos");
}

// addToPlaylist
{
  const s = sample();
  const next = ops.addToPlaylist(s, "p2", "a");
  assert.deepEqual(next.playlists[1]?.videoIds, ["b", "a"]);
  assert.equal(ops.addToPlaylist(s, "p2", "b"), s, "duplicate");
  assert.equal(ops.addToPlaylist(s, "p2", "x"), s, "unplayable");
  assert.equal(ops.addToPlaylist(s, "missing", "a"), s);
  assert.equal(ops.addToPlaylist(s, null, "a"), s);
  console.log("ok addToPlaylist");
}

// removeVideo
{
  const s = { ...sample(), videoTags: { b: { songIds: ["s1"], releaseIds: [], source: "manual" as const, confidence: "high" as const } } };
  const next = ops.removeVideo(s, "b");
  assert.equal(next.videos.b, undefined);
  assert.equal(next.videoTags.b, undefined);
  assert.deepEqual(next.playlists.map((p) => p.videoIds), [["a", "c"], [], []]);
  assert.equal(next.currentVideoId, null);
  assert.equal(next.playlists[2], s.playlists[2], "untouched playlists keep identity");
  const other = ops.removeVideo(s, "c");
  assert.equal(other.currentVideoId, "b");
  assert.equal(ops.removeVideo(s, "missing"), s);
  console.log("ok removeVideo");
}

// removeFromPlaylist
{
  const s = sample();
  const next = ops.removeFromPlaylist(s, "p1", "b");
  assert.deepEqual(next.playlists[0]?.videoIds, ["a", "c"]);
  assert.deepEqual(next.playlists[1]?.videoIds, ["b"], "other playlists untouched");
  // whether playback stops is decided by removeFromPlaylistSession, not here
  assert.equal(next.currentVideoId, "b");
  const notCurrent = ops.removeFromPlaylist(s, "p1", "a");
  assert.equal(notCurrent.currentVideoId, "b");
  assert.equal(ops.removeFromPlaylist(s, "p1", "missing"), s);
  assert.equal(ops.removeFromPlaylist(s, "missing", "b"), s);
  console.log("ok removeFromPlaylist");
}

// moveInPlaylist
{
  const s = sample();
  assert.deepEqual(ops.moveInPlaylist(s, "p1", 0, 1).playlists[0]?.videoIds, ["b", "a", "c"]);
  assert.deepEqual(ops.moveInPlaylist(s, "p1", 2, -1).playlists[0]?.videoIds, ["a", "c", "b"]);
  assert.equal(ops.moveInPlaylist(s, "p1", 0, -1), s, "first cannot move up");
  assert.equal(ops.moveInPlaylist(s, "p1", 2, 1), s, "last cannot move down");
  assert.equal(ops.moveInPlaylist(s, "p1", 5, -1), s, "index out of range");
  assert.equal(ops.moveInPlaylist(s, "missing", 0, 1), s);
  console.log("ok moveInPlaylist");
}

// movePlaylist
{
  const s = sample();
  assert.deepEqual(ops.movePlaylist(s, "p1", 1).playlists.map((p) => p.id), ["p2", "p1", "p3"]);
  assert.deepEqual(ops.movePlaylist(s, "p3", -1).playlists.map((p) => p.id), ["p1", "p3", "p2"]);
  assert.equal(ops.movePlaylist(s, "p1", -1), s);
  assert.equal(ops.movePlaylist(s, "p3", 1), s);
  assert.equal(ops.movePlaylist(s, "missing", 1), s);
  console.log("ok movePlaylist");
}

// createPlaylist
{
  const s = sample();
  const next = ops.createPlaylist(s, "new");
  assert.deepEqual(next.playlists[3], { id: "new", name: "List 4", videoIds: [] });
  assert.equal(next.activePlaylistId, "new");
  console.log("ok createPlaylist");
}

// renamePlaylist
{
  const s = sample();
  assert.equal(ops.renamePlaylist(s, "p2", "  Zwei ").playlists[1]?.name, "Zwei");
  assert.equal(ops.renamePlaylist(s, "p2", "   "), s);
  assert.equal(ops.renamePlaylist(s, "p2", "Two"), s);
  assert.equal(ops.renamePlaylist(s, "missing", "z"), s);
  console.log("ok renamePlaylist");
}

// deletePlaylist
{
  const s = sample();
  const next = ops.deletePlaylist(s, "p1");
  assert.deepEqual(next.playlists.map((p) => p.id), ["p2", "p3"]);
  assert.equal(next.activePlaylistId, "p2");
  assert.equal(next.currentVideoId, "b");
  assert.equal(ops.deletePlaylist(s, "missing"), s);

  const single: AppState = { ...s, playlists: [{ id: "only", name: "Only", videoIds: ["a"] }], activePlaylistId: "only" };
  const reset = ops.deletePlaylist(single, "only");
  assert.equal(reset.playlists.length, 1);
  assert.notEqual(reset.playlists[0]?.id, "only");
  assert.deepEqual(reset.playlists[0]?.videoIds, []);
  assert.equal(reset.activePlaylistId, reset.playlists[0]?.id);
  // currentVideoId is left to deletePlaylistSession
  assert.equal(reset.currentVideoId, "b");
  console.log("ok deletePlaylist");
}

// addSongTag / removeSongTag
{
  const s = sample();
  const tagged = ops.addSongTag(s, "a", "s1");
  assert.deepEqual(tagged.videoTags.a?.songIds, ["s1"]);
  assert.equal(tagged.videoTags.a?.source, "manual");
  assert.equal(ops.addSongTag(tagged, "a", "s1"), tagged, "already tagged manually");
  const auto: AppState = {
    ...s,
    videoTags: { a: { songIds: ["s1"], releaseIds: [], source: "auto", confidence: "medium" } },
  };
  assert.equal(ops.addSongTag(auto, "a", "s1").videoTags.a?.source, "manual", "auto tag becomes manual");

  const two = ops.addSongTag(tagged, "a", "s2");
  assert.deepEqual(ops.removeSongTag(two, "a", "s1").videoTags.a?.songIds, ["s2"]);
  const cleared = ops.removeSongTag(tagged, "a", "s1");
  assert.equal("a" in cleared.videoTags, false, "last song removes the entry");
  assert.equal(ops.removeSongTag(tagged, "a", "missing"), tagged);
  assert.equal(ops.removeSongTag(s, "missing", "s1"), s);
  console.log("ok songTags");
}

// incrementWatch
{
  const s = sample();
  const next = ops.incrementWatch(s, "a");
  assert.equal(next.watchCounts.a, 3);
  assert.equal(s.watchCounts.a, 2);
  assert.equal(ops.incrementWatch(next, "b").watchCounts.b, 1);
  console.log("ok incrementWatch");
}

// clearUnplayable
{
  const s = { ...sample(), unplayableIds: ["x", "y"] };
  const next = ops.clearUnplayable(s, "x");
  assert.deepEqual(next.unplayableIds, ["y"]);
  assert.deepEqual(s.unplayableIds, ["x", "y"], "input is not mutated");
  assert.equal(next.videos, s.videos);
  assert.equal(ops.clearUnplayable(s, "missing"), s);
  console.log("ok clearUnplayable");
}
