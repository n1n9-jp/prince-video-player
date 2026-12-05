import assert from "node:assert/strict";
import {
  isEmbedBlocked,
  resolvePlaybackError,
  type PlaybackErrorAction,
  type PlaybackErrorInput,
} from "../src/playback/playbackError.ts";
import type { PlayMode } from "../src/storage/types.ts";

const IDS = ["a", "b", "c", "d", "e"];
const MODES: PlayMode[] = ["sequential", "shuffle", "leastPlayed"];
const SOURCES = ["year", "saved"] as const;
const TRIALS = 50;
const BLOCKED_NOTICE = "この動画は埋め込みできません。";
const FAILED_NOTICE = "この動画を再生できませんでした。";
const DROPPED_NOTICE = "埋め込みできない動画をプレイリストから削除しました。";
const NONE_NOTICE = "再生できる動画が見つかりませんでした。";

function input(overrides: Partial<PlaybackErrorInput> = {}): PlaybackErrorInput {
  return {
    code: 101,
    currentVideoId: "c",
    queueIds: IDS,
    queueSource: "year",
    oneShot: false,
    mode: "sequential",
    watchCounts: {},
    shuffleOrder: [],
    errorStreak: 0,
    ...overrides,
  };
}

function sorted(ids: string[]): string[] {
  return [...ids].sort();
}

function advance(action: PlaybackErrorAction) {
  assert.equal(action.type, "advance");
  if (action.type !== "advance") throw new Error("unreachable");
  return action;
}

// isEmbedBlocked
{
  assert.equal(isEmbedBlocked(101), true);
  assert.equal(isEmbedBlocked(150), true);
  for (const code of [2, 5, 100, 153, 0]) assert.equal(isEmbedBlocked(code), false);
  console.log("ok isEmbedBlocked is true only for 101 and 150");
}

// 1. code 153 is ignored
{
  for (const mode of MODES) {
    for (const oneShot of [false, true]) {
      assert.deepEqual(resolvePlaybackError(input({ code: 153, mode, oneShot })), { type: "ignore" });
    }
  }
  assert.deepEqual(resolvePlaybackError(input({ code: 153, currentVideoId: null, queueIds: [] })), { type: "ignore" });
  console.log("ok 153 is ignored in every mode, one-shot or not");
}

// 2. one-shot or current video outside the queue stops
{
  const keep = { markUnplayable: null, dropFromPlaylists: null };
  const stopBlocked = { type: "stop", notice: BLOCKED_NOTICE, errorStreak: 0, ...keep };
  const stopFailed = { type: "stop", notice: FAILED_NOTICE, errorStreak: 0, ...keep };
  for (const mode of MODES) {
    for (const source of SOURCES) {
      for (const code of [101, 150]) {
        const base = { mode, queueSource: source, code, errorStreak: 2 };
        assert.deepEqual(resolvePlaybackError(input({ ...base, oneShot: true })), stopBlocked);
        assert.deepEqual(resolvePlaybackError(input({ ...base, currentVideoId: "zzz" })), stopBlocked);
        assert.deepEqual(resolvePlaybackError(input({ ...base, currentVideoId: null })), stopBlocked);
        assert.deepEqual(resolvePlaybackError(input({ ...base, queueIds: [] })), stopBlocked);
      }
      for (const code of [2, 5, 100]) {
        const base = { mode, queueSource: source, code, errorStreak: 3 };
        assert.deepEqual(resolvePlaybackError(input({ ...base, oneShot: true })), stopFailed);
        assert.deepEqual(resolvePlaybackError(input({ ...base, currentVideoId: "zzz" })), stopFailed);
      }
    }
  }
  // one-shot wins even when the video is in the queue
  assert.equal(resolvePlaybackError(input({ oneShot: true, currentVideoId: "a" })).type, "stop");
  console.log("ok one-shot and out-of-queue errors stop with the right notice");
}

// 3a. embed blocked, nothing left -> remove the video, then stop
{
  for (const mode of MODES) {
    for (const code of [101, 150]) {
      const only = { code, mode, queueIds: ["only"], currentVideoId: "only", shuffleOrder: ["only"], errorStreak: 2 };
      assert.deepEqual(resolvePlaybackError(input({ ...only, queueSource: "year" })), {
        type: "stop",
        notice: BLOCKED_NOTICE,
        errorStreak: 0,
        markUnplayable: "only",
        dropFromPlaylists: null,
      });
      assert.deepEqual(resolvePlaybackError(input({ ...only, queueSource: "saved" })), {
        type: "stop",
        notice: DROPPED_NOTICE,
        errorStreak: 0,
        markUnplayable: "only",
        dropFromPlaylists: "only",
      });
    }
  }
  console.log("ok embed-blocked single-video queue marks or drops the video, then stops");
}

// 3b. embed blocked, sequential
{
  const next = (current: string, queueIds = IDS) =>
    advance(resolvePlaybackError(input({ currentVideoId: current, queueIds, mode: "sequential" }))).nextId;
  assert.equal(next("a"), "b"); // head
  assert.equal(next("c"), "d"); // middle
  assert.equal(next("e"), "a"); // tail wraps to head
  assert.equal(next("a", ["a", "b"]), "b");
  assert.equal(next("b", ["a", "b"]), "a");
  // shuffleOrder is passed through untouched
  const kept = ["x", "y"];
  assert.equal(advance(resolvePlaybackError(input({ mode: "sequential", shuffleOrder: kept }))).shuffleOrder, kept);
  console.log("ok embed-blocked sequential picks the next in the original queue");
}

// 3c. embed blocked, leastPlayed
{
  const counts = { a: 3, b: 1, c: 0, d: 1, e: 5 };
  // the failed video "c" has the minimum but must not be chosen
  for (const code of [101, 150]) {
    for (let i = 0; i < TRIALS; i += 1) {
      const r = advance(resolvePlaybackError(input({ code, mode: "leastPlayed", watchCounts: counts })));
      assert.ok(r.nextId === "b" || r.nextId === "d");
    }
  }
  const unique = { a: 0, b: 2, c: 1, d: 2, e: 2 };
  assert.equal(advance(resolvePlaybackError(input({ mode: "leastPlayed", currentVideoId: "a", watchCounts: unique }))).nextId, "c");
  assert.equal(advance(resolvePlaybackError(input({ mode: "leastPlayed", queueIds: ["a", "b"], currentVideoId: "a" }))).nextId, "b");
  console.log("ok embed-blocked leastPlayed picks the minimum among the rest");
}

// 3d. embed blocked, shuffle
{
  const order = ["c", "a", "e", "b", "d"];
  const run = (current: string, shuffleOrder: string[], queueIds = IDS) =>
    advance(resolvePlaybackError(input({ mode: "shuffle", currentVideoId: current, shuffleOrder, queueIds })));

  // head, middle: next in shuffleOrder; the order without the failed video is returned
  const head = run("c", order);
  assert.equal(head.nextId, "a");
  assert.deepEqual(head.shuffleOrder, ["a", "e", "b", "d"]);
  const middle = run("e", order);
  assert.equal(middle.nextId, "b");
  assert.deepEqual(middle.shuffleOrder, ["c", "a", "b", "d"]);

  // tail: rebuilt from the rest
  for (let i = 0; i < TRIALS; i += 1) {
    const r = run("d", order);
    assert.deepEqual(sorted(r.shuffleOrder), ["a", "b", "c", "e"]);
    assert.equal(r.nextId, r.shuffleOrder[0]);
  }

  // empty or mismatched shuffleOrder: rebuilt from the rest
  for (const bad of [[], ["a", "b"], ["a", "b", "c", "d", "z"], ["a", "b", "c", "d"]]) {
    for (let i = 0; i < TRIALS; i += 1) {
      const r = run("c", bad);
      assert.deepEqual(sorted(r.shuffleOrder), ["a", "b", "d", "e"]);
      assert.equal(r.nextId, r.shuffleOrder[0]);
    }
  }

  // two-video queue
  const two = run("a", ["a", "b"], ["a", "b"]);
  assert.equal(two.nextId, "b");
  assert.deepEqual(two.shuffleOrder, ["b"]);
  const twoTail = run("b", ["a", "b"], ["a", "b"]);
  assert.equal(twoTail.nextId, "a");
  assert.deepEqual(twoTail.shuffleOrder, ["a"]);
  console.log("ok embed-blocked shuffle follows shuffleOrder and rebuilds at the tail or on mismatch");
}

// 3e. embed blocked, source-specific side effects
{
  for (const mode of MODES) {
    for (const code of [101, 150]) {
      for (const current of ["a", "c", "e"]) {
        const y = advance(
          resolvePlaybackError(input({ mode, code, currentVideoId: current, queueSource: "year", shuffleOrder: IDS, errorStreak: 2 })),
        );
        assert.equal(y.markUnplayable, current);
        assert.equal(y.dropFromPlaylists, null);
        assert.equal(y.notice, BLOCKED_NOTICE);
        assert.equal(y.errorStreak, 0);
        assert.notEqual(y.nextId, current);
        assert.ok(IDS.includes(y.nextId));

        const s = advance(
          resolvePlaybackError(input({ mode, code, currentVideoId: current, queueSource: "saved", shuffleOrder: IDS, errorStreak: 2 })),
        );
        assert.equal(s.markUnplayable, current);
        assert.equal(s.dropFromPlaylists, current);
        assert.equal(s.notice, DROPPED_NOTICE);
        assert.equal(s.errorStreak, 0);
        assert.notEqual(s.nextId, current);
        assert.ok(IDS.includes(s.nextId));
      }
    }
  }
  console.log("ok embed-blocked year marks unplayable, saved also drops from playlists, streak resets");
}

// 3f. shuffle result never contains the failed video and matches the remaining set
{
  for (const source of SOURCES) {
    for (let i = 0; i < TRIALS; i += 1) {
      for (const current of IDS) {
        const order = [...IDS].sort(() => Math.random() - 0.5);
        const r = advance(
          resolvePlaybackError(input({ mode: "shuffle", queueSource: source, currentVideoId: current, shuffleOrder: order })),
        );
        assert.ok(!r.shuffleOrder.includes(current));
        assert.deepEqual(sorted(r.shuffleOrder), sorted(IDS.filter((id) => id !== current)));
        assert.notEqual(r.nextId, current);
        assert.ok(r.shuffleOrder.includes(r.nextId));
      }
    }
  }
  console.log("ok embed-blocked shuffle order excludes the failed video and matches the rest");
}

// 4. other errors
{
  // sequential: queue head / middle / tail
  const seqNext = (current: string) => advance(resolvePlaybackError(input({ code: 2, currentVideoId: current }))).nextId;
  assert.equal(seqNext("a"), "b");
  assert.equal(seqNext("c"), "d");
  assert.equal(seqNext("e"), "a");
  for (const code of [2, 5, 100]) {
    for (const source of SOURCES) {
      const r = advance(resolvePlaybackError(input({ code, queueSource: source, errorStreak: 1 })));
      assert.equal(r.notice, null);
      assert.equal(r.markUnplayable, null);
      assert.equal(r.dropFromPlaylists, null);
      assert.equal(r.errorStreak, 2);
      assert.equal(r.nextId, "d");
    }
  }

  // leastPlayed
  const counts = { a: 3, b: 1, c: 0, d: 1, e: 5 };
  const lp = advance(resolvePlaybackError(input({ code: 5, mode: "leastPlayed", watchCounts: counts, currentVideoId: "a" })));
  assert.equal(lp.nextId, "c");
  assert.equal(lp.errorStreak, 1);

  // shuffle: next in order, and a tail rebuilds from the whole queue
  const order = ["c", "a", "e", "b", "d"];
  const sh = advance(resolvePlaybackError(input({ code: 2, mode: "shuffle", shuffleOrder: order })));
  assert.equal(sh.nextId, "a");
  assert.deepEqual(sh.shuffleOrder, order);
  for (let i = 0; i < TRIALS; i += 1) {
    const tail = advance(resolvePlaybackError(input({ code: 2, mode: "shuffle", currentVideoId: "d", shuffleOrder: order })));
    assert.deepEqual(sorted(tail.shuffleOrder), sorted(IDS));
    assert.equal(tail.nextId, tail.shuffleOrder[0]);
  }

  // streak limit: errorStreak + 1 >= queue length stops
  for (const mode of MODES) {
    assert.deepEqual(resolvePlaybackError(input({ code: 2, mode, errorStreak: 4 })), { type: "stop", notice: NONE_NOTICE, errorStreak: 0, markUnplayable: null, dropFromPlaylists: null });
    assert.equal(resolvePlaybackError(input({ code: 2, mode, errorStreak: 3, shuffleOrder: IDS })).type, "advance");
    assert.equal(resolvePlaybackError(input({ code: 2, mode, errorStreak: 9 })).type, "stop");
  }
  // single-video queue stops on the first transient error
  for (const mode of MODES) {
    const r = resolvePlaybackError(input({ code: 100, mode, queueIds: ["only"], currentVideoId: "only" }));
    assert.deepEqual(r, { type: "stop", notice: NONE_NOTICE, errorStreak: 0, markUnplayable: null, dropFromPlaylists: null });
  }
  // two-video queue: one failure advances, the second stops
  const two = { code: 2, queueIds: ["a", "b"] };
  assert.equal(advance(resolvePlaybackError(input({ ...two, currentVideoId: "a", errorStreak: 0 }))).nextId, "b");
  assert.equal(resolvePlaybackError(input({ ...two, currentVideoId: "b", errorStreak: 1 })).type, "stop");
  console.log("ok other errors advance with streak+1 and stop when every video has failed");
}
