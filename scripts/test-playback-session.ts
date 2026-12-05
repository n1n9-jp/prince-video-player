import assert from "node:assert/strict";
import {
  advanceSession,
  changeModeSession,
  initialSession,
  playerErrorSession,
  playingSession,
  queueIds,
  sameView,
  sessionView,
  startPlaylistSession,
  startSession,
  stopSession,
  type Session,
} from "../src/playback/session.ts";
import type { AppState, PlayMode, Video } from "../src/storage/types.ts";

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
    starterVersion: 0,
    videoTags: {},
    dataRev: 0,
    ...overrides,
  };
}

function session(overrides: Partial<Session> = {}): Session {
  return { ...initialSession(), usingYearQueue: false, ...overrides };
}

const yearSession = (overrides: Partial<Session> = {}) =>
  session({ yearQueue: { year: 1984, videoIds: ["x", "y", "a"] }, usingYearQueue: true, ...overrides });

function sorted(ids: string[]): string[] {
  return [...ids].sort();
}

// queueIds
{
  assert.deepEqual(queueIds(state(), session()), IDS);
  assert.deepEqual(queueIds(state({ unplayableIds: ["b"] }), session()), ["a", "c", "d", "e"]);
  assert.deepEqual(queueIds(state(), yearSession()), ["x", "y", "a"]);
  assert.deepEqual(queueIds(state({ unplayableIds: ["y"] }), yearSession()), ["x", "a"]);
  // year mode without a year queue falls back to the saved playlist
  assert.deepEqual(queueIds(state(), session({ usingYearQueue: true })), IDS);
  assert.deepEqual(queueIds(state({ activePlaylistId: null }), session()), []);
  console.log("ok queueIds picks the year queue or the saved playlist and skips unplayable");
}

// view
{
  const s = session({ active: true, skipNotice: "n" });
  assert.deepEqual(sessionView(s), {
    sessionActive: true,
    autoplayBlocked: false,
    skipNotice: "n",
    yearQueue: null,
    usingYearQueue: false,
  });
  assert.ok(sameView(sessionView(s), sessionView({ ...s, shuffleOrder: ["a"], errorStreak: 3, oneShot: true })));
  assert.ok(!sameView(sessionView(s), sessionView({ ...s, active: false })));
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
  const empty = startSession(state({ activePlaylistId: null }), session({ active: true }), null);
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
  const empty = advanceSession(state({ activePlaylistId: null, currentVideoId: "a" }), session({ active: true }), "next");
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
    const r = startPlaylistSession(state({ playMode: "shuffle", currentVideoId: "c" }), session(), "a");
    assert.equal(r.play, r.session.shuffleOrder[0]);
    assert.equal(r.state.currentVideoId, r.play);
    assert.deepEqual(sorted(r.session.shuffleOrder), sorted(IDS));
    assert.equal(r.session.active, true);
    heads.add(r.play as string);
  }
  assert.ok(heads.size > 1, "shuffle head should vary");
  // other modes start at the first video
  for (const mode of ["sequential", "leastPlayed"] as PlayMode[]) {
    const r = startPlaylistSession(state({ playMode: mode, watchCounts: { a: 9 } }), session(), "a");
    assert.equal(r.play, "a");
  }
  // year queue in shuffle
  for (let i = 0; i < TRIALS; i += 1) {
    const r = startPlaylistSession(state({ playMode: "shuffle" }), yearSession(), "x");
    assert.deepEqual(sorted(r.session.shuffleOrder), ["a", "x", "y"]);
    assert.equal(r.play, r.session.shuffleOrder[0]);
  }
  // an empty queue keeps the old fallback (first, then the current video)
  const empty = startPlaylistSession(
    state({ playMode: "shuffle", currentVideoId: "lone" }),
    session({ yearQueue: { year: 1, videoIds: [] }, usingYearQueue: true }),
    null,
  );
  assert.equal(empty.play, "lone");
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
    session({ yearQueue: { year: 1, videoIds: ["x"] }, usingYearQueue: true, active: true }),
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
    state({ currentVideoId: "x", activePlaylistId: "p2", unplayableIds: ["c"] }),
    session({ active: true }),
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
