import assert from "node:assert/strict";
import {
  advanceSession,
  changeModeSession,
  defaultSource,
  deletePlaylistSession,
  displaySource,
  dropMissingCurrentSession,
  ensureSource,
  initialSession,
  playerErrorSession,
  playingSession,
  queueIds,
  removeFromPlaylistSession,
  resumeSession,
  sameView,
  selectWatchTabSession,
  sessionView,
  sourceIds,
  sourceName,
  startPlaylistSession,
  startSession,
  stopSession,
  watchTabs,
  withSource,
  type QueueSource,
  type Session,
} from "../src/playback/session.ts";
import type { AppState, Playlist, PlayMode, Video } from "../src/storage/types.ts";

const IDS = ["a", "b", "c", "d", "e"];
const TRIALS = 50;

function video(id: string): Video {
  return { id, title: `title ${id}`, channelTitle: "ch", thumbnailUrl: "" };
}

function state(overrides: Partial<AppState> = {}): AppState {
  const ids = [...IDS, "x", "y", "lone"];
  return {
    videos: Object.fromEntries(ids.map((id) => [id, video(id)])),
    playlists: [
      { id: "p1", name: "P1", videoIds: IDS },
      { id: "p2", name: "P2", videoIds: ["c", "x"] },
    ],
    activePlaylistId: "p1",
    watchCounts: {},
    playMode: "sequential",
    currentVideoId: null,
    unplayableIds: [],
    autoplayNext: true,
    videoTags: {},
    dataRev: 0,
    ...overrides,
  };
}

const P1: QueueSource = { kind: "playlist", playlistId: "p1" };
const P2: QueueSource = { kind: "playlist", playlistId: "p2" };
const Y1984: QueueSource = { kind: "year", year: 1984, videoIds: ["x", "y", "a"] };
/** A playlist id that does not exist: an empty queue. */
const GONE: QueueSource = { kind: "playlist", playlistId: "gone" };

function session(overrides: Partial<Session> = {}): Session {
  return { ...initialSession(), source: P1, ...overrides };
}

const yearSession = (overrides: Partial<Session> = {}) => session({ source: Y1984, ...overrides });

function sorted(ids: string[]): string[] {
  return [...ids].sort();
}

// queueIds
{
  assert.deepEqual(queueIds(state(), session()), IDS);
  assert.deepEqual(queueIds(state({ unplayableIds: ["b"] }), session()), ["a", "c", "d", "e"]);
  assert.deepEqual(queueIds(state(), yearSession()), ["x", "y", "a"]);
  assert.deepEqual(queueIds(state({ unplayableIds: ["y"] }), yearSession()), ["x", "a"]);
  assert.deepEqual(queueIds(state(), session({ source: P2 })), ["c", "x"]);
  // no source, or a playlist that no longer exists: empty
  assert.deepEqual(queueIds(state(), session({ source: null })), []);
  assert.deepEqual(queueIds(state(), session({ source: GONE })), []);
  assert.equal(sourceIds(state(), GONE), null);
  // videos missing from the library are skipped
  const { b: _b, ...withoutB } = state().videos;
  assert.deepEqual(queueIds(state({ videos: withoutB }), session()), ["a", "c", "d", "e"]);
  console.log("ok queueIds reads only the source and skips unplayable and missing videos");
}

// view
{
  const s = session({ active: true, skipNotice: "n" });
  assert.deepEqual(sessionView(s), {
    sessionActive: true,
    autoplayBlocked: false,
    skipNotice: "n",
    oneShot: false,
    source: P1,
    browseYear: null,
  });
  assert.ok(sameView(sessionView(s), sessionView({ ...s, shuffleOrder: ["a"], errorStreak: 3 })));
  assert.ok(!sameView(sessionView(s), sessionView({ ...s, active: false })));
  // the mini player hides the source name during a one-shot
  assert.ok(!sameView(sessionView(s), sessionView({ ...s, oneShot: true })));
  assert.ok(!sameView(sessionView(s), sessionView({ ...s, source: P2 })));
  console.log("ok sessionView exposes only what is rendered");
}

// startSession
{
  // in the queue
  const r = startSession(state(), session({ autoplayBlocked: true }), "c");
  assert.equal(r.state.currentVideoId, "c");
  assert.equal(r.play, "c");
  assert.equal(r.session.active, true);
  assert.equal(r.session.autoplayBlocked, false);
  assert.equal(r.session.oneShot, false);

  // in the library but outside the queue: plays that video alone, queue untouched
  const off = startSession(state(), session({ shuffleOrder: ["q"] }), "lone", { once: true });
  assert.equal(off.state.currentVideoId, "lone");
  assert.equal(off.play, "lone");
  assert.equal(off.session.active, true);
  assert.equal(off.session.oneShot, true);
  assert.deepEqual(off.session.shuffleOrder, ["q"]);

  // unknown id falls back to the head of the queue
  assert.equal(startSession(state(), session(), "zzz").play, "a");
  assert.equal(startSession(state(), session(), null).play, "a");

  // empty queue
  const empty = startSession(state(), session({ source: null, active: true }), null);
  assert.equal(empty.play, null);
  assert.equal(empty.session.active, false);

  // shuffle starting from a chosen video puts it first
  for (let i = 0; i < TRIALS; i += 1) {
    const sh = startSession(state({ playMode: "shuffle" }), session(), "d");
    assert.equal(sh.play, "d");
    assert.equal(sh.session.shuffleOrder[0], "d");
    assert.deepEqual(sorted(sh.session.shuffleOrder), sorted(IDS));
  }
  console.log("ok startSession plays in-queue, off-queue and empty cases");
}

// advanceSession
{
  // ended counts the watch and moves on
  const ended = advanceSession(state({ currentVideoId: "b" }), session({ active: true, errorStreak: 2 }), "ended");
  assert.equal(ended.state.watchCounts.b, 1);
  assert.equal(ended.state.currentVideoId, "c");
  assert.equal(ended.play, "c");
  assert.equal(ended.session.errorStreak, 0);

  // autoplayNext off: count and stop
  const off = advanceSession(state({ currentVideoId: "b", autoplayNext: false }), session({ active: true }), "ended");
  assert.equal(off.state.watchCounts.b, 1);
  assert.equal(off.state.currentVideoId, "b");
  assert.equal(off.play, null);
  assert.equal(off.session.active, false);

  // one-shot ended: count and stop
  const once = advanceSession(state({ currentVideoId: "lone" }), session({ active: true, oneShot: true }), "ended");
  assert.equal(once.state.watchCounts.lone, 1);
  assert.equal(once.play, null);
  assert.equal(once.session.active, false);
  assert.equal(once.session.oneShot, false);

  // next / prev clear one-shot and move in the queue
  const next = advanceSession(state({ currentVideoId: "e" }), session({ oneShot: true }), "next");
  assert.equal(next.play, "a");
  assert.equal(next.session.oneShot, false);
  assert.deepEqual(next.state.watchCounts, {});
  assert.equal(advanceSession(state({ currentVideoId: "a" }), session(), "prev").play, "e");

  // year queue
  assert.equal(advanceSession(state({ currentVideoId: "y" }), yearSession(), "next").play, "a");

  // empty queue stops
  const empty = advanceSession(state({ currentVideoId: "a" }), session({ source: GONE, active: true }), "next");
  assert.equal(empty.play, null);
  assert.equal(empty.session.active, false);
  console.log("ok advanceSession counts watches, honours autoplayNext and one-shot");
}

// changeModeSession
{
  for (const mode of ["sequential", "leastPlayed"] as PlayMode[]) {
    const r = changeModeSession(state(), session({ shuffleOrder: ["q"] }), mode);
    assert.equal(r.state.playMode, mode);
    assert.deepEqual(r.session.shuffleOrder, ["q"]);
  }
  const same = state();
  assert.equal(changeModeSession(same, session(), "sequential").state, same);
  for (let i = 0; i < TRIALS; i += 1) {
    // the playing video heads the new order, so one lap of "next" visits every video once
    const sh = changeModeSession(state({ currentVideoId: "c" }), session(), "shuffle");
    assert.equal(sh.state.playMode, "shuffle");
    assert.equal(sh.session.shuffleOrder[0], "c");
    assert.deepEqual(sorted(sh.session.shuffleOrder), sorted(IDS));
    let s = sh.state;
    let sess = sh.session;
    const seen = ["c"];
    for (let k = 0; k < IDS.length - 1; k += 1) {
      const r = advanceSession(s, sess, "next");
      assert.ok(r.play !== null);
      seen.push(r.play);
      s = r.state;
      sess = r.session;
    }
    assert.deepEqual(sorted(seen), sorted(IDS));
    // re-selecting shuffle also restarts from the playing video
    assert.equal(changeModeSession(s, sess, "shuffle").session.shuffleOrder[0], s.currentVideoId);
    // the playing video is outside the queue: a plain shuffle of the queue
    const off = changeModeSession(state({ currentVideoId: "lone" }), session(), "shuffle");
    assert.deepEqual(sorted(off.session.shuffleOrder), sorted(IDS));
  }
  console.log("ok changeModeSession sets the mode and starts the shuffle at the playing video");
}

// playingSession
{
  const r = playingSession(session({ autoplayBlocked: true, skipNotice: "n", errorStreak: 3 }));
  assert.equal(r.autoplayBlocked, false);
  assert.equal(r.skipNotice, null);
  assert.equal(r.errorStreak, 0);
  console.log("ok playingSession clears the notices and the error streak");
}

// startPlaylistSession
{
  // shuffle: starts at the head of a fresh shuffled order, not always at the first video
  const heads = new Set<string>();
  for (let i = 0; i < TRIALS * 4; i += 1) {
    const r = startPlaylistSession(state({ playMode: "shuffle", currentVideoId: "c" }), session({ source: null }), P1);
    assert.equal(r.session.source, P1);
    assert.equal(r.play, r.session.shuffleOrder[0]);
    assert.equal(r.state.currentVideoId, r.play);
    assert.deepEqual(sorted(r.session.shuffleOrder), sorted(IDS));
    assert.equal(r.session.active, true);
    heads.add(r.play as string);
  }
  assert.ok(heads.size > 1, "shuffle head should vary");
  // other modes start at the first video
  for (const mode of ["sequential", "leastPlayed"] as PlayMode[]) {
    const r = startPlaylistSession(state({ playMode: mode, watchCounts: { a: 9 } }), session(), P1);
    assert.equal(r.play, "a");
  }
  // year queue in shuffle
  for (let i = 0; i < TRIALS; i += 1) {
    const r = startPlaylistSession(state({ playMode: "shuffle" }), session(), Y1984);
    assert.deepEqual(sorted(r.session.shuffleOrder), ["a", "x", "y"]);
    assert.equal(r.play, r.session.shuffleOrder[0]);
  }
  // sequential starts at the first playable video of the source
  assert.equal(startPlaylistSession(state({ unplayableIds: ["c"] }), session(), P2).play, "x");
  // an empty queue does nothing: the source and the current video stay as they are
  const before = state({ currentVideoId: "lone" });
  const sess = session({ active: true });
  const empty = startPlaylistSession(before, sess, { kind: "year", year: 1, videoIds: [] });
  assert.equal(empty.play, null);
  assert.equal(empty.state, before);
  assert.equal(empty.session, sess);
  console.log("ok startPlaylistSession starts a shuffle at the shuffled head and others at the first video");
}

// playerErrorSession
{
  const BLOCKED = "この動画は埋め込みできません。";
  const DROPPED = "埋め込みできない動画をプレイリストから削除しました。";
  const FAILED = "この動画を再生できませんでした。";
  const NONE = "再生できる動画が見つかりませんでした。";

  // 153 is ignored
  const s0 = state({ currentVideoId: "b" });
  const sess0 = session({ active: true });
  const ignored = playerErrorSession(s0, sess0, 153);
  assert.equal(ignored.state, s0);
  assert.equal(ignored.session, sess0);
  assert.equal(ignored.play, null);

  // year queue, embed blocked: marks unplayable and moves to the video after the failed one
  const y = playerErrorSession(state({ currentVideoId: "y" }), yearSession({ active: true }), 150);
  assert.equal(y.play, "a");
  assert.equal(y.state.currentVideoId, "a");
  assert.deepEqual(y.state.unplayableIds, ["y"]);
  assert.deepEqual(y.state.playlists, state().playlists);
  assert.equal(y.session.skipNotice, BLOCKED);
  assert.equal(y.session.active, true);
  assert.equal(y.session.errorStreak, 0);

  // saved playlist, embed blocked, sequential: dropped everywhere, next in order
  const sv = playerErrorSession(state({ currentVideoId: "c" }), session({ active: true, errorStreak: 2 }), 101);
  assert.equal(sv.play, "d");
  assert.deepEqual(sv.state.playlists.map((p) => p.videoIds), [["a", "b", "d", "e"], ["x"]]);
  assert.deepEqual(sv.state.unplayableIds, ["c"]);
  assert.equal(sv.session.skipNotice, DROPPED);
  assert.equal(sv.session.errorStreak, 0);

  // saved playlist, embed blocked, shuffle: follows the shuffle order
  const order = ["d", "c", "a", "e", "b"];
  const sh = playerErrorSession(
    state({ currentVideoId: "c", playMode: "shuffle" }),
    session({ active: true, shuffleOrder: order }),
    101,
  );
  assert.equal(sh.play, "a");
  assert.deepEqual(sh.session.shuffleOrder, ["d", "a", "e", "b"]);

  // saved playlist, embed blocked, leastPlayed: least played among the rest
  const lp = playerErrorSession(
    state({ currentVideoId: "a", playMode: "leastPlayed", watchCounts: { a: 0, b: 2, c: 2, d: 1, e: 2 } }),
    session({ active: true }),
    150,
  );
  assert.equal(lp.play, "d");

  // the last video of a year queue: marked unplayable, then stop
  const lastYear = playerErrorSession(
    state({ currentVideoId: "x" }),
    session({ source: { kind: "year", year: 1, videoIds: ["x"] }, active: true }),
    101,
  );
  assert.equal(lastYear.play, null);
  assert.deepEqual(lastYear.state.unplayableIds, ["x"]);
  assert.equal(lastYear.session.active, false);
  assert.equal(lastYear.session.skipNotice, BLOCKED);
  // the failed video does not stay current, so "再生" does not hit the same error again
  assert.equal(lastYear.state.currentVideoId, null);

  // the last video of a saved playlist: dropped from every playlist, then stop
  const lastSaved = playerErrorSession(
    state({ currentVideoId: "x", unplayableIds: ["c"] }),
    session({ source: P2, active: true }),
    101,
  );
  assert.equal(lastSaved.play, null);
  assert.deepEqual(lastSaved.state.playlists.map((p) => p.videoIds), [IDS, ["c"]]);
  assert.deepEqual(lastSaved.state.unplayableIds, ["c", "x"]);
  assert.equal(lastSaved.session.active, false);
  assert.equal(lastSaved.session.skipNotice, DROPPED);
  assert.equal(lastSaved.state.currentVideoId, null);

  // other errors: move on and count the streak, keeping the library
  const other = playerErrorSession(state({ currentVideoId: "b" }), session({ active: true, skipNotice: "old" }), 5);
  assert.equal(other.play, "c");
  assert.equal(other.session.errorStreak, 1);
  assert.equal(other.session.skipNotice, "old");
  assert.deepEqual(other.state.unplayableIds, []);
  // ...and stop with a reason once every video has failed
  const allFailed = playerErrorSession(state({ currentVideoId: "b" }), session({ active: true, errorStreak: 4 }), 5);
  assert.equal(allFailed.play, null);
  assert.equal(allFailed.session.active, false);
  assert.equal(allFailed.session.skipNotice, NONE);

  // one-shot: stop with a reason, clear one-shot, keep the library
  for (const [code, notice] of [[101, BLOCKED], [2, FAILED]] as const) {
    const once = playerErrorSession(state({ currentVideoId: "lone" }), session({ active: true, oneShot: true }), code);
    assert.equal(once.play, null);
    assert.equal(once.session.active, false);
    assert.equal(once.session.oneShot, false);
    assert.equal(once.session.skipNotice, notice);
    assert.deepEqual(once.state.unplayableIds, []);
  }
  // outside the queue
  const out = playerErrorSession(state({ currentVideoId: "lone" }), session({ active: true }), 2);
  assert.equal(out.session.active, false);
  assert.equal(out.session.skipNotice, FAILED);
  console.log("ok playerErrorSession applies resolvePlaybackError actions to the library and session");
}

// error streak: reset when a video starts playing
{
  let s = state({ currentVideoId: "a" });
  let sess = session({ active: true });
  for (let i = 0; i < 3; i += 1) {
    const r = playerErrorSession(s, sess, 5);
    s = r.state;
    sess = r.session;
  }
  assert.equal(sess.errorStreak, 3);
  sess = playingSession(sess);
  // four more failures are allowed again before giving up on five videos
  for (let i = 0; i < 4; i += 1) {
    const r = playerErrorSession(s, sess, 5);
    assert.ok(r.play !== null);
    s = r.state;
    sess = r.session;
  }
  assert.equal(playerErrorSession(s, sess, 5).session.active, false);
  console.log("ok the error streak resets when playback starts");
}

// stopSession / an "ended" that arrives after stop
{
  const stopped = stopSession(session({ active: true, oneShot: true, shuffleOrder: ["b", "a"] }));
  assert.equal(stopped.active, false);
  assert.equal(stopped.oneShot, false);
  assert.deepEqual(stopped.shuffleOrder, ["b", "a"]);
  assert.equal(sessionView(stopped).sessionActive, false);

  const s = state({ currentVideoId: "b" });
  const late = advanceSession(s, stopped, "ended");
  assert.equal(late.play, null);
  assert.equal(late.state, s);
  assert.equal(late.session, stopped);
  // next / prev still work while stopped
  assert.equal(advanceSession(s, stopped, "next").play, "c");
  console.log("ok stopSession ends the session and a late ended is ignored");
}

// a stop that does not mark the video unplayable keeps it current
{
  const once = playerErrorSession(state({ currentVideoId: "lone" }), session({ active: true, oneShot: true }), 150);
  assert.equal(once.session.active, false);
  assert.equal(once.state.currentVideoId, "lone");
  const failed = playerErrorSession(state({ currentVideoId: "b" }), session({ active: true, errorStreak: 4 }), 5);
  assert.equal(failed.session.active, false);
  assert.equal(failed.state.currentVideoId, "b");
  console.log("ok only a stop that marks the video unplayable clears currentVideoId");
}

// bug 1: the edit page's target playlist (activePlaylistId) does not steer the queue
{
  const sess = session({ source: P2, active: true });
  for (const activePlaylistId of ["p1", "p2", null]) {
    const s = state({ activePlaylistId, currentVideoId: "c" });
    assert.deepEqual(queueIds(s, sess), ["c", "x"]);
    assert.equal(advanceSession(s, sess, "next").play, "x");
    assert.equal(advanceSession(s, sess, "ended").play, "x");
  }
  console.log("ok activePlaylistId does not change the queue (bug 1)");
}

// bug 2: the year selected on the browse page does not steer the queue
{
  const playingYear = yearSession({ active: true });
  const other = { year: 1999, videoIds: ["d", "e"] };
  assert.deepEqual(queueIds(state(), { ...playingYear, browseYear: other }), ["x", "y", "a"]);
  assert.equal(advanceSession(state({ currentVideoId: "x" }), { ...playingYear, browseYear: other }, "ended").play, "y");
  const playingList = session({ active: true });
  assert.deepEqual(queueIds(state(), { ...playingList, browseYear: other }), IDS);
  console.log("ok browseYear does not change the queue (bug 2)");
}

// bug 3: removing the playing video from a playlist stops only when that playlist is the source
{
  // playing "c" from P1: removing "c" from P2 keeps playing
  const s = state({ currentVideoId: "c" });
  const fromP1 = session({ active: true });
  const other = removeFromPlaylistSession(s, fromP1, "p2", "c");
  assert.deepEqual(other.state.playlists[1]?.videoIds, ["x"]);
  assert.equal(other.state.currentVideoId, "c");
  assert.equal(other.session, fromP1);
  assert.ok(!other.pause);
  // a year source is not affected either
  const yearPlaying = yearSession({ active: true });
  const fromYear = removeFromPlaylistSession(state({ currentVideoId: "a" }), yearPlaying, "p1", "a");
  assert.equal(fromYear.session.active, true);
  assert.equal(fromYear.state.currentVideoId, "a");

  // the source playlist: stop and clear the current video
  const own = removeFromPlaylistSession(s, fromP1, "p1", "c");
  assert.deepEqual(own.state.playlists[0]?.videoIds, ["a", "b", "d", "e"]);
  assert.equal(own.state.currentVideoId, null);
  assert.equal(own.session.active, false);
  assert.equal(own.pause, true);

  // another video of the source playlist: keeps playing, and the removed one is skipped
  const skip = removeFromPlaylistSession(s, fromP1, "p1", "d");
  assert.equal(skip.session.active, true);
  assert.equal(skip.state.currentVideoId, "c");
  assert.equal(advanceSession(skip.state, skip.session, "ended").play, "e");

  // a one-shot of the same video keeps playing
  const once = removeFromPlaylistSession(s, session({ active: true, oneShot: true }), "p1", "c");
  assert.equal(once.session.active, true);
  assert.equal(once.state.currentVideoId, "c");

  // nothing to remove: nothing changes
  const none = removeFromPlaylistSession(s, fromP1, "p1", "x");
  assert.equal(none.state, s);
  console.log("ok removeFromPlaylistSession stops only for the source playlist (bug 3)");
}

// adding to and reordering the source playlist shows up in the next video
{
  const sess = session({ source: P2, active: true });
  const p1 = state().playlists[0] as Playlist;
  const added = state({ currentVideoId: "x", playlists: [p1, { id: "p2", name: "P2", videoIds: ["c", "x", "y"] }] });
  assert.equal(advanceSession(added, sess, "ended").play, "y");
  const reordered = state({
    currentVideoId: "c",
    playlists: [p1, { id: "p2", name: "P2", videoIds: ["y", "c", "a", "x"] }],
  });
  assert.equal(advanceSession(reordered, sess, "next").play, "a");
  console.log("ok edits to the source playlist reach the next video");
}

// deletePlaylistSession
{
  const s = state({ currentVideoId: "c" });
  // deleting another playlist keeps playing
  const fromP1 = session({ active: true });
  const other = deletePlaylistSession(s, fromP1, "p2");
  assert.deepEqual(other.state.playlists.map((p) => p.id), ["p1"]);
  assert.equal(other.session, fromP1);
  assert.equal(other.state.currentVideoId, "c");
  assert.ok(!other.pause);
  // deleting the source: stop, drop the source, fall back to the default display
  const own = deletePlaylistSession(s, fromP1, "p1");
  assert.equal(own.session.active, false);
  assert.equal(own.session.source, null);
  assert.equal(own.pause, true);
  assert.equal(own.state.currentVideoId, null);
  assert.deepEqual(displaySource(own.state, own.session), P2);
  // a one-shot keeps playing but forgets the source
  const once = deletePlaylistSession(s, session({ active: true, oneShot: true }), "p1");
  assert.equal(once.session.active, true);
  assert.equal(once.session.source, null);
  // deleting the last playlist while a year plays: currentVideoId stays
  const single = state({ currentVideoId: "a", playlists: [{ id: "p1", name: "P1", videoIds: ["a"] }] });
  const yearPlaying = yearSession({ active: true });
  const last = deletePlaylistSession(single, yearPlaying, "p1");
  assert.equal(last.state.currentVideoId, "a");
  assert.equal(last.session, yearPlaying);
  console.log("ok deletePlaylistSession stops only when the source is deleted");
}

// a source playlist deleted elsewhere: the current video ends, then playback stops
{
  const r = advanceSession(state({ currentVideoId: "c" }), session({ source: GONE, active: true }), "ended");
  assert.equal(r.play, null);
  assert.equal(r.session.active, false);
  console.log("ok an ended on a missing source playlist stops");
}

// defaultSource / displaySource / ensureSource / withSource
{
  const year = { year: 1984, videoIds: ["x", "y"] };
  assert.deepEqual(defaultSource(state(), year), { kind: "year", year: 1984, videoIds: ["x", "y"] });
  // a year without videos falls back to the target playlist, then the first playlist
  assert.deepEqual(defaultSource(state({ activePlaylistId: "p2" }), { year: 1, videoIds: [] }), P2);
  assert.deepEqual(defaultSource(state({ activePlaylistId: "zzz" }), null), P1);
  assert.equal(defaultSource(state({ playlists: [], activePlaylistId: null }), null), null);

  // a valid source is shown as is; an invalid one falls back to the default
  assert.equal(displaySource(state(), { source: P2, browseYear: year }), P2);
  assert.deepEqual(displaySource(state(), { source: GONE, browseYear: year }), defaultSource(state(), year));
  assert.deepEqual(displaySource(state(), { source: null, browseYear: null }), P1);

  // ensureSource keeps a valid source and adopts the shown one otherwise
  const valid = session({ source: P2, shuffleOrder: ["c", "x"] });
  assert.equal(ensureSource(state(), valid), valid);
  const adopted = ensureSource(state(), session({ source: null, browseYear: year, shuffleOrder: ["q"] }));
  assert.deepEqual(adopted.source, { kind: "year", year: 1984, videoIds: ["x", "y"] });
  assert.deepEqual(adopted.shuffleOrder, []);

  // withSource: a new source resets the shuffle order and one-shot; the same one keeps the order
  const sw = withSource(session({ shuffleOrder: ["a"], oneShot: true }), P2);
  assert.equal(sw.source, P2);
  assert.deepEqual(sw.shuffleOrder, []);
  assert.equal(sw.oneShot, false);
  const same = withSource(session({ shuffleOrder: ["a"], oneShot: true }), { kind: "playlist", playlistId: "p1" });
  assert.deepEqual(same.shuffleOrder, ["a"]);
  assert.equal(same.oneShot, false);
  console.log("ok defaultSource, displaySource, ensureSource and withSource");
}

// watchTabs / selectWatchTabSession / sourceName
{
  const browse = { year: 1999, videoIds: ["d", "e"] };
  // playing a year: that year's tab only, even when another year is selected (D2)
  const y = watchTabs(state(), { source: Y1984, browseYear: browse, active: true, oneShot: false });
  assert.deepEqual(y.tabs.map((t) => t.id), ["year-1984", "p1", "p2"]);
  assert.deepEqual(y.tabs[0]?.videoIds, ["x", "y", "a"]);
  assert.equal(y.activeId, "year-1984");
  assert.equal(y.playingId, "year-1984");
  // playing a playlist: the year tab is the selected year
  const p = watchTabs(state(), { source: P2, browseYear: browse, active: true, oneShot: false });
  assert.deepEqual(p.tabs.map((t) => t.id), ["year-1999", "p1", "p2"]);
  assert.equal(p.activeId, "p2");
  assert.equal(p.playingId, "p2");
  // stopped: the last source stays selected, nothing is marked as playing
  const stopped = watchTabs(state(), { source: P2, browseYear: browse, active: false, oneShot: false });
  assert.equal(stopped.activeId, "p2");
  assert.equal(stopped.playingId, null);
  // never played: the selected year (D6), without a year the target playlist
  assert.equal(watchTabs(state(), { source: null, browseYear: browse, active: false, oneShot: false }).activeId, "year-1999");
  const noYear = watchTabs(state({ activePlaylistId: "p2" }), { source: null, browseYear: null, active: false, oneShot: false });
  assert.deepEqual(noYear.tabs.map((t) => t.id), ["p1", "p2"]);
  assert.equal(noYear.activeId, "p2");
  // once something has played, the target playlist does not move the selected tab (bug 1)
  assert.equal(watchTabs(state({ activePlaylistId: "p2" }), { source: P1, browseYear: null, active: true, oneShot: false }).activeId, "p1");

  // a one-shot is not playback of any queue: no tab is marked as playing (the active tab stays)
  const oneShotTabs = watchTabs(state(), { source: P2, browseYear: browse, active: true, oneShot: true });
  assert.equal(oneShotTabs.playingId, null);
  assert.equal(oneShotTabs.activeId, "p2");

  // selecting a tab while playing switches only the source (D4); the video and the session keep going
  const playing = session({ source: P1, active: true, oneShot: true, shuffleOrder: ["a"], browseYear: browse });
  const toYearStep = selectWatchTabSession(state({ currentVideoId: "lone" }), playing, "year-1999");
  const toYear = toYearStep.session;
  assert.deepEqual(toYear.source, { kind: "year", year: 1999, videoIds: ["d", "e"] });
  assert.equal(toYear.active, true);
  assert.equal(toYear.oneShot, false);
  assert.deepEqual(toYear.shuffleOrder, []);
  assert.equal(toYearStep.state.currentVideoId, "lone");
  assert.equal(toYearStep.play, null);
  assert.equal(toYearStep.pause, undefined);
  const toP2Step = selectWatchTabSession(state({ currentVideoId: "b" }), playing, "p2");
  const toP2 = toP2Step.session;
  assert.deepEqual(toP2.source, P2);
  assert.equal(toP2Step.state.currentVideoId, "b");
  const missing = selectWatchTabSession(state(), playing, "nope");
  assert.equal(missing.session, playing);
  assert.equal(missing.play, null);
  // the current video keeps playing; the next one comes from the new list
  assert.equal(advanceSession(state({ currentVideoId: "b" }), toP2, "ended").play, "c");

  // a one-shot, then the same tab: the one-shot ends, the tab is marked as playing, the video goes on
  const oneShot = session({ source: P1, active: true, oneShot: true, browseYear: browse });
  assert.equal(watchTabs(state(), oneShot).playingId, null);
  const sameTab = selectWatchTabSession(state({ currentVideoId: "lone" }), oneShot, "p1");
  assert.equal(sameTab.session.oneShot, false);
  assert.equal(sameTab.session.active, true);
  assert.equal(sameTab.state.currentVideoId, "lone");
  assert.equal(watchTabs(state(), sameTab.session).playingId, "p1");
  const otherTab = selectWatchTabSession(state({ currentVideoId: "lone" }), oneShot, "p2");
  assert.equal(otherTab.session.oneShot, false);
  assert.equal(watchTabs(state(), otherTab.session).playingId, "p2");

  // stopped: the shown video becomes the head of the new tab's queue (the next play starts there)
  const stoppedOn = session({ source: P1, active: false, browseYear: browse });
  const stoppedToP2 = selectWatchTabSession(state({ currentVideoId: "b" }), stoppedOn, "p2");
  assert.equal(stoppedToP2.state.currentVideoId, "c");
  assert.deepEqual(stoppedToP2.session.source, P2);
  assert.equal(stoppedToP2.play, null);
  assert.equal(startSession(stoppedToP2.state, stoppedToP2.session, stoppedToP2.state.currentVideoId).play, "c");
  const stoppedToYear = selectWatchTabSession(state({ currentVideoId: "b" }), stoppedOn, "year-1999");
  assert.equal(stoppedToYear.state.currentVideoId, "d");
  // never played: the first selection also moves the shown video
  const fresh = selectWatchTabSession(state({ currentVideoId: "a" }), session({ source: null, browseYear: null }), "p2");
  assert.equal(fresh.state.currentVideoId, "c");
  // an empty queue leaves the shown video as it is
  const emptyState = state({ currentVideoId: "b", playlists: [...state().playlists, { id: "p3", name: "P3", videoIds: [] }] });
  const toEmpty = selectWatchTabSession(emptyState, stoppedOn, "p3");
  assert.equal(toEmpty.state, emptyState);
  assert.equal(toEmpty.state.currentVideoId, "b");
  assert.deepEqual(toEmpty.session.source, { kind: "playlist", playlistId: "p3" });
  // an unplayable head is skipped
  const skipping = selectWatchTabSession(state({ currentVideoId: "b", unplayableIds: ["c"] }), stoppedOn, "p2");
  assert.equal(skipping.state.currentVideoId, "x");
  // pressing the shown tab again keeps the video while it is in that queue, and moves to the head when it is not
  const again = selectWatchTabSession(state({ currentVideoId: "c" }), stoppedOn, "p1");
  assert.equal(again.state.currentVideoId, "c");
  const againOff = selectWatchTabSession(state({ currentVideoId: "lone" }), stoppedOn, "p1");
  assert.equal(againOff.state.currentVideoId, "a");
  // playing: the shown video never changes
  const whilePlaying = selectWatchTabSession(state({ currentVideoId: "b" }), session({ source: P1, active: true }), "p2");
  assert.equal(whilePlaying.state.currentVideoId, "b");

  assert.equal(sourceName(state(), Y1984), "1984年");
  assert.equal(sourceName(state(), P2), "P2");
  assert.equal(sourceName(state(), GONE), null);
  assert.equal(sourceName(state(), null), null);
  console.log("ok watchTabs, selectWatchTabSession and sourceName");
}

// startSession with once: a video inside the queue is still played alone, keeping the shuffle order
{
  const order = ["c", "a", "e", "b", "d"];
  const s = state({ playMode: "shuffle", currentVideoId: "c" });
  const r = startSession(s, session({ active: true, shuffleOrder: order }), "b", { once: true });
  assert.equal(r.play, "b");
  assert.equal(r.state.currentVideoId, "b");
  assert.equal(r.session.oneShot, true);
  assert.equal(r.session.active, true);
  assert.deepEqual(r.session.shuffleOrder, order);
  assert.equal(r.session.source, P1);
  // without once, the same request goes through the queue and reshuffles
  const queued = startSession(s, session({ active: true, shuffleOrder: order }), "b");
  assert.equal(queued.session.oneShot, false);
  assert.equal(queued.session.shuffleOrder[0], "b");
  // once ends without advancing, and the order still survives
  const ended = advanceSession(r.state, r.session, "ended");
  assert.equal(ended.play, null);
  assert.equal(ended.session.active, false);
  assert.deepEqual(ended.session.shuffleOrder, order);
  console.log("ok startSession once keeps the shuffle order for in-queue videos");
}

// resumeSession: continues the session as it is
{
  const order = ["c", "a", "e", "b", "d"];
  const blocked = session({ active: true, autoplayBlocked: true, shuffleOrder: order, oneShot: false });
  const s = state({ playMode: "shuffle", currentVideoId: "a" });
  const r = resumeSession(s, blocked);
  assert.equal(r.play, "a");
  assert.equal(r.state, s);
  assert.equal(r.session.autoplayBlocked, false);
  assert.equal(r.session.active, true);
  assert.equal(r.session.oneShot, false);
  assert.equal(r.session.source, blocked.source);
  assert.deepEqual(r.session.shuffleOrder, order);
  // the next video continues the order from before the block
  assert.equal(advanceSession(r.state, r.session, "next").play, "e");

  // a one-shot stays one-shot: it ends without advancing
  const lone = session({ active: true, autoplayBlocked: true, oneShot: true, shuffleOrder: order });
  const l = resumeSession(state({ currentVideoId: "lone" }), lone);
  assert.equal(l.play, "lone");
  assert.equal(l.session.oneShot, true);
  assert.equal(l.session.source, lone.source);
  assert.deepEqual(l.session.shuffleOrder, order);
  const ended = advanceSession(l.state, l.session, "ended");
  assert.equal(ended.play, null);
  assert.equal(ended.session.active, false);

  // not blocked, or not in a session: nothing happens
  const idle = session({ active: true });
  assert.equal(resumeSession(s, idle).play, null);
  assert.equal(resumeSession(s, idle).session, idle);
  const stopped = session({ autoplayBlocked: true });
  assert.equal(resumeSession(s, stopped).play, null);
  assert.equal(resumeSession(s, stopped).session, stopped);
  console.log("ok resumeSession continues the current session");
}

// dropMissingCurrentSession: the playing video vanished from the library
{
  const gone = state({ currentVideoId: "ghost" });
  const playing = session({ active: true, oneShot: true, shuffleOrder: ["a"] });
  const r = dropMissingCurrentSession(gone, playing);
  assert.equal(r.state.currentVideoId, null);
  assert.equal(r.session.active, false);
  assert.equal(r.session.oneShot, false);
  assert.equal(r.pause, true);
  assert.equal(r.play, null);
  // the library itself is untouched
  assert.equal(r.state.videos, gone.videos);
  assert.equal(r.state.playlists, gone.playlists);

  // the sync merge already cleared currentVideoId (mergeRemote): a session still running is stopped
  const cleared = state();
  const merged = dropMissingCurrentSession(cleared, playing);
  assert.equal(merged.state, cleared);
  assert.equal(merged.session.active, false);
  assert.equal(merged.session.oneShot, false);
  assert.equal(merged.pause, true);
  assert.equal(merged.play, null);

  // present, or nothing selected: no change
  const here = state({ currentVideoId: "a" });
  const same = dropMissingCurrentSession(here, playing);
  assert.equal(same.state, here);
  assert.equal(same.session, playing);
  assert.equal(same.pause, undefined);
  const idle = session();
  const none = dropMissingCurrentSession(state(), idle);
  assert.equal(none.session, idle);
  assert.equal(none.pause, undefined);
  console.log("ok dropMissingCurrentSession stops when the current video is gone");
}
