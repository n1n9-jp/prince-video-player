import assert from "node:assert/strict";
import { hydrateState } from "../src/storage/hydrate.ts";
import { mergeRemote } from "../src/storage/syncMerge.ts";
import type { AppState, Video } from "../src/storage/types.ts";

function video(id: string): Video {
  return { id, title: id, channelTitle: "ch", thumbnailUrl: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` };
}

function base(): AppState {
  return {
    videos: { a: video("a"), b: video("b") },
    playlists: [{ id: "p1", name: "Mine", videoIds: ["a", "b"] }],
    activePlaylistId: "p1",
    watchCounts: { a: 2 },
    playMode: "shuffle",
    currentVideoId: "a",
    unplayableIds: [],
    autoplayNext: false,
    starterVersion: 3,
    videoTags: {},
    dataRev: 5,
  };
}

// Same content from the server: keep the very same object.
{
  const local = base();
  const remote = structuredClone(local);
  assert.equal(mergeRemote(local, remote), local);
  console.log("ok identical remote keeps the local reference");
}

// Higher remote dataRev: adopt its catalog, keep the local view settings.
{
  const local = base();
  const remote: AppState = {
    ...structuredClone(local),
    videos: { a: video("a"), c: video("c") },
    playlists: [{ id: "p1", name: "Renamed", videoIds: ["c", "a"] }],
    playMode: "sequential",
    autoplayNext: true,
    starterVersion: 9,
    dataRev: 6,
  };
  const result = mergeRemote(local, remote);
  assert.notEqual(result, local);
  assert.deepEqual(result.videos, remote.videos);
  assert.deepEqual(result.playlists, remote.playlists);
  assert.equal(result.dataRev, 6);
  assert.equal(result.playMode, "shuffle");
  assert.equal(result.autoplayNext, false);
  assert.equal(result.starterVersion, 3);
  assert.equal(result.currentVideoId, "a");
  assert.equal(result.activePlaylistId, "p1");
  console.log("ok newer remote catalog is adopted, local settings kept");
}

// Equal or lower remote dataRev: keep the local catalog by reference.
{
  for (const rev of [5, 4]) {
    const local = base();
    const remote: AppState = {
      ...structuredClone(local),
      videos: { z: video("z") },
      playlists: [{ id: "pz", name: "Other", videoIds: ["z"] }],
      dataRev: rev,
    };
    const result = mergeRemote(local, remote);
    assert.equal(result, local);
    assert.equal(result.videos, local.videos);
    assert.equal(result.playlists, local.playlists);
    assert.equal(result.dataRev, 5);
  }
  const local = base();
  const remote: AppState = { ...structuredClone(local), videos: { z: video("z") }, watchCounts: { a: 7 }, dataRev: 4 };
  const result = mergeRemote(local, remote);
  assert.equal(result.videos, local.videos);
  assert.equal(result.playlists, local.playlists);
  assert.equal(result.unplayableIds, local.unplayableIds);
  assert.equal(result.videoTags, local.videoTags);
  assert.equal(result.watchCounts.a, 7);
  console.log("ok equal or older remote keeps the local catalog by reference");
}

// Watch counts: the larger value per video wins.
{
  const local: AppState = { ...base(), watchCounts: { a: 5, b: 1, d: 2 } };
  const remote: AppState = { ...structuredClone(local), watchCounts: { a: 3, b: 4, c: 6, d: 2 } };
  const result = mergeRemote(local, remote);
  assert.deepEqual(result.watchCounts, { a: 5, b: 4, c: 6, d: 2 });
  assert.notEqual(result, local);
  // Local-only growth: the reference to watchCounts and the whole state is kept.
  const behind: AppState = { ...structuredClone(local), watchCounts: { a: 1 } };
  const kept = mergeRemote(local, behind);
  assert.equal(kept, local);
  assert.equal(kept.watchCounts, local.watchCounts);
  // Counts for videos no longer in the catalog are kept.
  const orphan: AppState = { ...structuredClone(local), watchCounts: { gone: 9 } };
  assert.equal(mergeRemote(local, orphan).watchCounts.gone, 9);
  console.log("ok watchCounts take the larger value per video");
}

// Adopting a catalog that drops what local points at.
{
  const local: AppState = { ...base(), activePlaylistId: "p1", currentVideoId: "a" };
  const remote: AppState = {
    ...structuredClone(local),
    videos: { c: video("c") },
    playlists: [
      { id: "p2", name: "New", videoIds: ["c"] },
      { id: "p3", name: "Third", videoIds: [] },
    ],
    dataRev: 6,
  };
  const result = mergeRemote(local, remote);
  assert.equal(result.activePlaylistId, "p2");
  assert.equal(result.currentVideoId, null);

  const blocked: AppState = { ...structuredClone(local), unplayableIds: ["a"], dataRev: 6 };
  const result2 = mergeRemote(local, blocked);
  assert.equal(result2.currentVideoId, null);
  assert.equal(result2.activePlaylistId, "p1");

  const valid = mergeRemote(local, { ...structuredClone(local), dataRev: 6 });
  assert.equal(valid.currentVideoId, "a");
  assert.equal(valid.activePlaylistId, "p1");
  console.log("ok dangling activePlaylistId and currentVideoId are corrected");
}

// Unplayable videos are stripped from adopted playlists, as hydrateState does.
{
  const local = base();
  const remote: AppState = {
    ...structuredClone(local),
    playlists: [{ id: "p1", name: "Mine", videoIds: ["a", "b"] }],
    unplayableIds: ["b"],
    dataRev: 6,
  };
  const result = mergeRemote(local, remote);
  assert.deepEqual(result.playlists[0]?.videoIds, ["a"]);
  assert.deepEqual(result.playlists, hydrateState(remote).playlists);
  assert.deepEqual(result.unplayableIds, ["b"]);
  console.log("ok adopted playlists drop unplayable videos");
}

// Arguments are never mutated.
{
  const local = base();
  const remote: AppState = {
    ...structuredClone(local),
    videos: { c: video("c") },
    playlists: [{ id: "p2", name: "New", videoIds: ["c", "x"] }],
    unplayableIds: ["x"],
    watchCounts: { a: 9, c: 1 },
    dataRev: 6,
  };
  const localBefore = structuredClone(local);
  const remoteBefore = structuredClone(remote);
  mergeRemote(local, remote);
  mergeRemote(local, remote, { catalog: "remote" });
  assert.deepEqual(local, localBefore);
  assert.deepEqual(remote, remoteBefore);
  console.log("ok arguments are not mutated");
}

// catalog: "remote" takes the server's catalog even when its dataRev is not higher.
{
  const local: AppState = {
    ...base(),
    playlists: [{ id: "p1", name: "Mine", videoIds: ["b", "a"] }],
    watchCounts: { a: 4, b: 1 },
    dataRev: 8,
  };
  const remote: AppState = {
    ...structuredClone(base()),
    videos: { a: video("a"), b: video("b"), c: video("c") },
    playlists: [{ id: "p1", name: "Mine", videoIds: ["a", "c", "b"] }],
    watchCounts: { a: 3, c: 2 },
    playMode: "sequential",
    currentVideoId: "c",
    autoplayNext: true,
    dataRev: 5,
  };
  const result = mergeRemote(local, remote, { catalog: "remote" });
  assert.deepEqual(result.playlists, remote.playlists);
  assert.deepEqual(Object.keys(result.videos).sort(), ["a", "b", "c"]);
  assert.equal(result.dataRev, 5, "the server's dataRev comes with its catalog");
  assert.deepEqual(result.watchCounts, { a: 4, b: 1, c: 2 }, "counts still take the larger value");
  assert.equal(result.playMode, "shuffle", "local-only fields stay");
  assert.equal(result.currentVideoId, "a");
  assert.equal(result.autoplayNext, false);
  // Without the option (or with "byRev") the same inputs keep the local catalog.
  assert.equal(mergeRemote(local, remote).playlists, local.playlists);
  assert.equal(mergeRemote(local, remote, { catalog: "byRev" }).playlists, local.playlists);
  console.log("ok catalog: remote adopts the server catalog regardless of dataRev");
}
