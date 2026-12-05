import assert from "node:assert/strict";
import { hydrateState } from "../src/storage/hydrate.ts";
import { emptyState, type AppState, type Video } from "../src/storage/types.ts";
import {
  REFRESH_COOLDOWN_MS,
  foldRemote,
  foldSaveResult,
  hasUnsavedChanges,
  retryDelay,
  saveStatus,
  shouldConfirmLeave,
  shouldRefresh,
} from "../src/storage/useLibrarySync.ts";

function video(id: string): Video {
  return { id, title: id, channelTitle: "ch", thumbnailUrl: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` };
}

function library(): AppState {
  return {
    videos: { a: video("a"), b: video("b"), c: video("c") },
    playlists: [{ id: "p1", name: "Mine", videoIds: ["a", "b", "c"] }],
    activePlaylistId: "p1",
    watchCounts: { a: 2 },
    playMode: "sequential",
    currentVideoId: "a",
    unplayableIds: [],
    autoplayNext: true,
    videoTags: {},
    dataRev: 4,
  };
}

// hasUnsavedChanges: reference comparison, starter data is never uploaded.
{
  const synced = library();
  assert.equal(hasUnsavedChanges(synced, synced), false, "same reference is saved");
  assert.equal(hasUnsavedChanges(structuredClone(synced), synced), true, "a new reference counts as a change");
  assert.equal(hasUnsavedChanges(synced, null), true, "nothing known to match the server yet");
  const starter = hydrateState(emptyState());
  assert.equal(hasUnsavedChanges(starter, null), false, "starter-shaped state is not sent");
  console.log("ok hasUnsavedChanges compares references and skips starter data");
}

// shouldRefresh: no overlap, 3 second cooldown measured from the previous start.
{
  assert.equal(shouldRefresh({ inFlight: false, lastStartedAt: null, now: 1000 }), true);
  assert.equal(shouldRefresh({ inFlight: true, lastStartedAt: null, now: 1000 }), false);
  assert.equal(shouldRefresh({ inFlight: false, lastStartedAt: 1000, now: 1000 + REFRESH_COOLDOWN_MS - 1 }), false);
  assert.equal(shouldRefresh({ inFlight: false, lastStartedAt: 1000, now: 1000 + REFRESH_COOLDOWN_MS }), true);
  assert.equal(shouldRefresh({ inFlight: true, lastStartedAt: 0, now: 100_000 }), false);
  console.log("ok shouldRefresh skips overlapping refetches and ones within the cooldown");
}

// foldRemote: same content from the server changes nothing and keeps references.
{
  const local = library();
  const result = foldRemote(local, structuredClone(local), local);
  assert.equal(result.next, null);
  assert.equal(result.synced, local);
  console.log("ok foldRemote with identical remote does nothing");
}

// foldRemote: a clean local state adopts the remote result as the synced reference (no save follows).
{
  const local = library();
  const remote: AppState = {
    ...structuredClone(local),
    playlists: [{ id: "p1", name: "Mine", videoIds: ["c", "a", "b"] }],
    watchCounts: { a: 5 },
    currentVideoId: "c",
    dataRev: 5,
  };
  const result = foldRemote(local, remote, local);
  assert.ok(result.next);
  assert.deepEqual(result.next.playlists[0]?.videoIds, ["c", "a", "b"]);
  assert.equal(result.next.watchCounts.a, 5);
  assert.equal(result.next.currentVideoId, "a", "the playing video is not rewound to the server's");
  assert.equal(result.synced, result.next, "remembered as matching the server");
  assert.equal(hasUnsavedChanges(result.next, result.synced), false);
  console.log("ok foldRemote on a clean state adopts the merge without causing a save");
}

// foldRemote: unsaved local edits survive and are still marked unsaved.
{
  const synced = library();
  // A local edit made after the last save: reordered playlist (dataRev bumped) and a play counted.
  const local: AppState = {
    ...synced,
    playlists: [{ id: "p1", name: "Mine", videoIds: ["b", "a", "c"] }],
    watchCounts: { a: 2, b: 1 },
    dataRev: 5,
  };
  const remote: AppState = { ...structuredClone(synced), watchCounts: { a: 3 } };
  const result = foldRemote(local, remote, synced);
  assert.ok(result.next);
  assert.deepEqual(result.next.playlists[0]?.videoIds, ["b", "a", "c"], "local reorder kept");
  assert.deepEqual(result.next.watchCounts, { a: 3, b: 1 }, "counts take the larger value per video");
  assert.equal(result.synced, synced, "the previous synced reference is kept");
  assert.equal(hasUnsavedChanges(result.next, result.synced), true, "local edits still get saved");
  console.log("ok foldRemote keeps unsaved local edits and leaves them pending");
}

// foldRemote: unsaved local edits with nothing new remotely -> no replace, still unsaved.
{
  const synced = library();
  const local: AppState = { ...synced, watchCounts: { a: 9 } };
  const result = foldRemote(local, structuredClone(synced), synced);
  assert.equal(result.next, null);
  assert.equal(result.synced, synced);
  assert.equal(hasUnsavedChanges(local, result.synced), true);
  console.log("ok foldRemote with nothing new keeps local edits pending");
}

// The state the page shows after a save answer, and whether another PUT would follow.
function afterSave(current: AppState, sent: AppState, synced: AppState | null, result: Parameters<typeof foldSaveResult>[3]) {
  const outcome = foldSaveResult(current, sent, synced, result);
  const shown = outcome.next ?? current;
  return { ...outcome, shown, putAgain: hasUnsavedChanges(shown, outcome.synced) };
}

// foldSaveResult: 200 echoing what was sent marks it saved; no further PUT.
{
  const synced = library();
  const sent: AppState = { ...synced, playlists: [{ id: "p1", name: "Mine", videoIds: ["b", "a", "c"] }], dataRev: 5 };
  const r = afterSave(sent, sent, synced, { ok: true, saved: structuredClone(sent) });
  assert.equal(r.next, null, "nothing to replace");
  assert.equal(r.synced, sent);
  assert.equal(r.notice, null);
  assert.equal(r.failed, false);
  assert.equal(r.putAgain, false);
  // A 200 without a readable body keeps the old behaviour.
  const bare = afterSave(sent, sent, synced, { ok: true, saved: null });
  assert.equal(bare.synced, sent);
  assert.equal(bare.putAgain, false);
  console.log("ok foldSaveResult: an accepted save is remembered and does not repeat");
}

// foldSaveResult: 200 where the server kept its newer catalog -> adopt it, notice, no PUT loop.
{
  const synced = library();
  const sent: AppState = { ...synced, playlists: [{ id: "p1", name: "Mine", videoIds: ["b", "a", "c"] }], dataRev: 5 };
  const stored: AppState = {
    ...structuredClone(sent),
    playlists: [{ id: "p1", name: "Mine", videoIds: ["c", "b", "a"] }],
    dataRev: 7,
  };
  // playMode changed locally while the PUT was in flight: it stays, and is still unsaved.
  const r = afterSave({ ...sent, playMode: "shuffle" }, sent, synced, { ok: true, saved: stored });
  assert.ok(r.next);
  assert.deepEqual(r.shown.playlists[0]?.videoIds, ["c", "b", "a"], "the server's order is shown");
  assert.equal(r.shown.dataRev, 7);
  assert.equal(r.shown.playMode, "shuffle");
  assert.equal(r.notice, "overridden");
  assert.equal(r.putAgain, true, "the in-flight change is still saved");

  const clean = afterSave(sent, sent, synced, { ok: true, saved: stored });
  assert.ok(clean.next);
  assert.deepEqual(clean.shown.playlists[0]?.videoIds, ["c", "b", "a"]);
  assert.equal(clean.notice, "overridden");
  assert.equal(clean.synced, clean.next, "remembered as matching the server");
  assert.equal(clean.putAgain, false, "adopting the stored state does not trigger another PUT");
  // Even if it were saved again, the same answer leaves nothing to do.
  const again = afterSave(clean.shown, clean.shown, clean.synced, { ok: true, saved: structuredClone(stored) });
  assert.equal(again.next, null);
  assert.equal(again.notice, null);
  assert.equal(again.putAgain, false);
  console.log("ok foldSaveResult: a 200 that kept the server catalog is adopted with a notice and no loop");
}

// foldSaveResult: the server kept its catalog and catalog edits were made during the PUT:
// the server's catalog is taken, however many edits there were, so the next save cannot overwrite it.
{
  const synced = library();
  const sent: AppState = { ...synced, playlists: [{ id: "p1", name: "Mine", videoIds: ["b", "a", "c"] }], dataRev: 5 };
  const stored: AppState = {
    ...structuredClone(sent),
    playlists: [{ id: "p1", name: "Mine", videoIds: ["c", "b", "a"] }],
    watchCounts: { a: 6 },
    dataRev: 7,
  };
  // Three catalog edits during the PUT: the local dataRev (8) is above the stored one (7).
  const during: AppState = {
    ...sent,
    playlists: [{ id: "p1", name: "Mine", videoIds: ["a", "c", "b"] }],
    watchCounts: { a: 2, b: 1 },
    playMode: "shuffle",
    currentVideoId: "b",
    dataRev: 8,
  };
  const r = afterSave(during, sent, synced, { ok: true, saved: stored });
  assert.equal(r.notice, "overridden");
  assert.ok(r.next);
  assert.deepEqual(r.shown.playlists, stored.playlists, "the server's catalog, not the in-flight one");
  assert.equal(r.shown.dataRev, 7);
  assert.deepEqual(r.shown.watchCounts, { a: 6, b: 1 }, "larger count per video");
  assert.equal(r.shown.playMode, "shuffle", "local-only fields stay");
  assert.equal(r.shown.currentVideoId, "b");
  // A PUT still follows (the play mode and counts are not on the server), but it carries
  // the server's catalog and dataRev, so it cannot overwrite them.
  assert.equal(r.putAgain, true);

  // The server accepting that next PUT as is (equal dataRev): nothing more to fold or save.
  const next = afterSave(r.shown, r.shown, r.synced, { ok: true, saved: structuredClone(r.shown) });
  assert.equal(next.notice, null);
  assert.equal(next.putAgain, false);

  // Exactly as many edits as the dataRev gap (2): the same result.
  const same = afterSave({ ...sent, playlists: during.playlists, dataRev: 7 }, sent, synced, { ok: true, saved: stored });
  assert.equal(same.notice, "overridden");
  assert.deepEqual(same.shown.playlists, stored.playlists);

  // A video added during the PUT is dropped with the rest of the catalog.
  const added: AppState = { ...during, videos: { ...during.videos, d: video("d") }, dataRev: 9 };
  const dropped = afterSave(added, sent, synced, { ok: true, saved: stored });
  assert.equal("d" in dropped.shown.videos, false);
  assert.equal(dropped.shown.dataRev, 7);
  console.log("ok foldSaveResult: an overridden save takes the server catalog even after edits during the PUT");
}

// foldSaveResult: the server kept its catalog and nothing was edited during the PUT.
{
  const synced = library();
  const sent: AppState = { ...synced, playlists: [{ id: "p1", name: "Mine", videoIds: ["b", "a", "c"] }], dataRev: 5 };
  const stored: AppState = {
    ...structuredClone(sent),
    playlists: [{ id: "p1", name: "Mine", videoIds: ["c", "b", "a"] }],
    dataRev: 7,
  };
  const r = afterSave(sent, sent, synced, { ok: true, saved: stored });
  assert.equal(r.notice, "overridden");
  assert.deepEqual(r.shown.playlists, stored.playlists);
  assert.equal(r.shown.dataRev, 7);
  assert.equal(r.synced, r.next, "remembered as matching the server");
  assert.equal(r.putAgain, false, "no PUT follows");
  console.log("ok foldSaveResult: an overridden save with no edits during the PUT is adopted without another PUT");
}

// foldSaveResult: an edit made while the PUT was in flight survives an ordinary 200.
{
  const synced = library();
  const sent: AppState = { ...synced, playlists: [{ id: "p1", name: "Mine", videoIds: ["b", "a", "c"] }], dataRev: 5 };
  const later: AppState = { ...sent, playlists: [{ id: "p1", name: "Mine", videoIds: ["b", "c", "a"] }], dataRev: 6 };
  const r = afterSave(later, sent, synced, { ok: true, saved: structuredClone(sent) });
  assert.equal(r.next, null);
  assert.equal(r.synced, sent);
  assert.equal(r.notice, null);
  assert.equal(r.putAgain, true, "the later edit is saved next");
  console.log("ok foldSaveResult keeps edits made during the PUT pending");
}

// foldSaveResult: 409 takes the server's catalog, larger counts, keeps local-only fields.
{
  const synced = library();
  const sent: AppState = {
    ...synced,
    playlists: [{ id: "p1", name: "Mine", videoIds: ["b", "a", "c"] }],
    watchCounts: { a: 3 },
    playMode: "leastPlayed",
    currentVideoId: "b",
    dataRev: 9,
  };
  const kept: AppState = {
    ...structuredClone(synced),
    playlists: [{ id: "p1", name: "Mine", videoIds: ["c", "a", "b"] }],
    watchCounts: { a: 1, c: 4 },
    playMode: "sequential",
    currentVideoId: "a",
    dataRev: 6,
  };
  const r = afterSave(sent, sent, synced, { ok: false, kept, reason: "refusing to shrink library", retryable: false, status: 409 });
  assert.ok(r.next);
  assert.deepEqual(r.shown.playlists[0]?.videoIds, ["c", "a", "b"], "the server's catalog, though its dataRev is lower");
  assert.equal(r.shown.dataRev, 6);
  assert.deepEqual(r.shown.watchCounts, { a: 3, c: 4 });
  assert.equal(r.shown.playMode, "leastPlayed", "the play mode is not reset");
  assert.equal(r.shown.currentVideoId, "b");
  assert.equal(r.notice, "rejected");
  assert.equal(r.failed, false);
  assert.equal(r.putAgain, false, "no PUT follows the refusal");
  // A non-catalog edit made during the PUT stays and is saved next.
  const during = afterSave({ ...sent, autoplayNext: false }, sent, synced, { ok: false, kept, reason: "x", retryable: false, status: 409 });
  assert.equal(during.shown.autoplayNext, false);
  assert.deepEqual(during.shown.playlists[0]?.videoIds, ["c", "a", "b"]);
  assert.equal(during.putAgain, true);
  console.log("ok foldSaveResult: a 409 adopts the server catalog and keeps local settings");
}

// foldSaveResult: network or 5xx changes nothing and asks for a retry.
{
  const synced = library();
  const sent: AppState = { ...synced, dataRev: 5 };
  const r = afterSave(sent, sent, synced, { ok: false, kept: null, reason: "save failed (500)", retryable: true, status: 500 });
  assert.equal(r.next, null);
  assert.equal(r.synced, synced, "still unsaved");
  assert.equal(r.failed, true);
  assert.equal(r.retryable, true);
  assert.equal(r.notice, null);
  assert.equal(r.putAgain, true);
  console.log("ok foldSaveResult: a failed save stays pending and asks for a retry");
}

// foldSaveResult: a failure that resending cannot fix is not retryable, and stays unsaved.
{
  const synced = library();
  const sent: AppState = { ...synced, dataRev: 5 };
  const r = afterSave(sent, sent, synced, { ok: false, kept: null, reason: "too large", retryable: false, status: 413 });
  assert.equal(r.next, null);
  assert.equal(r.synced, synced);
  assert.equal(r.failed, true);
  assert.equal(r.retryable, false);
  assert.equal(r.status, 413, "the HTTP status is carried to the status line");
  assert.equal(r.notice, null);
  assert.equal(r.putAgain, true, "a later edit or a refocus still tries to save");
  console.log("ok foldSaveResult: a failure that cannot succeed on resend is marked not retryable");
}

// retryDelay: 5 s doubling, capped at 60 s.
{
  assert.deepEqual([1, 2, 3, 4, 5, 6, 20].map(retryDelay), [5000, 10_000, 20_000, 40_000, 60_000, 60_000, 60_000]);
  assert.equal(retryDelay(0), 5000);
  console.log("ok retryDelay backs off from 5 s to at most 60 s");
}

// saveStatus: nothing shown normally; retrying outranks a notice.
{
  assert.deepEqual(saveStatus({ saving: false, failures: 0, notice: null }), { state: "saved", message: null });
  assert.deepEqual(saveStatus({ saving: true, failures: 0, notice: null }), { state: "saving", message: null });
  assert.deepEqual(saveStatus({ saving: true, failures: 2, notice: null }), {
    state: "retrying",
    message: "保存できていません。再試行します。",
  });
  assert.deepEqual(saveStatus({ saving: false, failures: 0, notice: "overridden" }), {
    state: "overridden",
    message: "別の端末の変更を読み込みました。直前の編集は反映されていません。",
  });
  assert.deepEqual(saveStatus({ saving: true, failures: 0, notice: "rejected" }), {
    state: "rejected",
    message: "サーバーが変更を受け付けなかったため、元に戻しました。",
  });
  assert.equal(saveStatus({ saving: false, failures: 1, notice: "rejected" }).state, "retrying");
  const failedMessage = "保存できません。この後の編集も保存されず、再読み込みすると失われます。";
  const tooLargeMessage = "ライブラリが大きすぎて保存できません。動画を減らすと保存できます。";
  assert.deepEqual(saveStatus({ saving: false, failures: 0, notice: null, rejectedSave: true }), {
    state: "failed",
    message: failedMessage,
  });
  assert.equal(saveStatus({ saving: true, failures: 0, notice: null, rejectedSave: true }).message, failedMessage, "kept while saving again");
  assert.equal(saveStatus({ saving: false, failures: 0, notice: "overridden", rejectedSave: true }).state, "failed");
  assert.equal(saveStatus({ saving: false, failures: 2, notice: null, rejectedSave: true }).state, "retrying");
  // 413 gets its own message; every other refusal (and an unknown status) gets the general one.
  assert.deepEqual(saveStatus({ saving: false, failures: 0, notice: null, rejectedSave: true, rejectedStatus: 413 }), {
    state: "failed",
    message: tooLargeMessage,
  });
  for (const rejectedStatus of [400, 403, 409, null, undefined]) {
    assert.equal(saveStatus({ saving: false, failures: 0, notice: null, rejectedSave: true, rejectedStatus }).message, failedMessage, String(rejectedStatus));
  }
  assert.equal(saveStatus({ saving: true, failures: 0, notice: null, rejectedSave: true, rejectedStatus: 413 }).message, tooLargeMessage);
  // Priority is unchanged: retrying > cannot save > notice; a stale status alone shows nothing.
  assert.equal(saveStatus({ saving: false, failures: 1, notice: null, rejectedSave: true, rejectedStatus: 413 }).state, "retrying");
  assert.equal(saveStatus({ saving: false, failures: 0, notice: "rejected", rejectedSave: true, rejectedStatus: 413 }).message, tooLargeMessage);
  assert.deepEqual(saveStatus({ saving: false, failures: 0, notice: null, rejectedSave: false, rejectedStatus: 413 }), { state: "saved", message: null });
  assert.equal(saveStatus({ saving: false, failures: 0, notice: null, rejectedSave: false }).state, "saved");
  console.log("ok saveStatus shows a message only when retrying or after the server kept its catalog");
}

// shouldConfirmLeave: asks whenever edits are not on the server, whatever the save is doing.
{
  const synced = library();
  const edited: AppState = { ...synced, dataRev: 5 };
  // Saved: the local state is the one the server has.
  assert.equal(shouldConfirmLeave(synced, synced), false, "nothing to lose");
  // Edited, the save is still waiting for its delay or running: not synced yet.
  assert.equal(shouldConfirmLeave(edited, synced), true, "pending or in-flight save");
  // The first save is not done yet: nothing known to match the server.
  assert.equal(shouldConfirmLeave(edited, null), true);
  // Retrying after a network failure or 5xx: the result leaves the synced reference alone.
  for (const status of [null, 500, 503]) {
    const r = afterSave(edited, edited, synced, { ok: false, kept: null, reason: "x", retryable: true, status });
    assert.equal(r.retryable, true);
    assert.equal(shouldConfirmLeave(edited, r.synced), true, `retrying (${status})`);
  }
  // Refused for good (400, 413): still unsaved.
  for (const status of [400, 413]) {
    const r = afterSave(edited, edited, synced, { ok: false, kept: null, reason: "x", retryable: false, status });
    assert.equal(r.retryable, false);
    assert.equal(shouldConfirmLeave(edited, r.synced), true, `refused (${status})`);
  }
  // Saved: synced follows the sent state, so nothing is asked.
  const ok = afterSave(edited, edited, synced, { ok: true, saved: null });
  assert.equal(shouldConfirmLeave(edited, ok.synced), false, "saved state matches");
  // Edited again while that save was in flight: the newer edit is unsaved.
  const newer: AppState = { ...edited, dataRev: 6 };
  assert.equal(shouldConfirmLeave(newer, ok.synced), true, "an edit made during the save");
  // Starter-shaped data is never uploaded, so it is not worth a prompt.
  assert.equal(shouldConfirmLeave(hydrateState(emptyState()), null), false);
  console.log("ok shouldConfirmLeave asks whenever edits are unsaved, however the save is going");
}
