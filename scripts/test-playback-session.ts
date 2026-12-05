import assert from "node:assert/strict";
import {
  advanceSession,
  changeModeSession,
  initialSession,
  playingSession,
  queueIds,
  sameView,
  sessionView,
  startSession,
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
  const r = playingSession(session({ autoplayBlocked: true, skipNotice: "n" }));
  assert.equal(r.autoplayBlocked, false);
  assert.equal(r.skipNotice, null);
  console.log("ok playingSession clears the autoplay and skip notices");
}
