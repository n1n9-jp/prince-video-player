import type { PlayMode } from "../storage/types";
import { nextVideo, sameSet } from "./nextVideo";

export type PlaybackErrorInput = {
  code: number;
  currentVideoId: string | null;
  /** 現在のキュー（失敗した動画を含みうる）。 */
  queueIds: string[];
  queueSource: "year" | "saved";
  oneShot: boolean;
  mode: PlayMode;
  watchCounts: Record<string, number>;
  shuffleOrder: string[];
  /** 連続してエラーになった回数（今回を含まない）。 */
  errorStreak: number;
};

type Removal = {
  /** unplayableIds へ加える動画ID。 */
  markUnplayable: string | null;
  /** 全プレイリストから外す動画ID。 */
  dropFromPlaylists: string | null;
};

export type PlaybackErrorAction =
  | { type: "ignore" }
  | ({ type: "stop"; notice: string | null; errorStreak: number } & Removal)
  | ({ type: "advance"; nextId: string; shuffleOrder: string[]; notice: string | null; errorStreak: number } & Removal);

const KEEP: Removal = { markUnplayable: null, dropFromPlaylists: null };

const NOTICE_EMBED_BLOCKED = "この動画は埋め込みできません。";
const NOTICE_FAILED = "この動画を再生できませんでした。";
const NOTICE_DROPPED = "埋め込みできない動画をプレイリストから削除しました。";
const NOTICE_NONE_PLAYABLE = "再生できる動画が見つかりませんでした。";

/** 101 / 150 は埋め込みが許可されていない動画。 */
export function isEmbedBlocked(code: number): boolean {
  return code === 101 || code === 150;
}

/** 失敗した動画を除いたキューで、再生モードに従って次の動画を選ぶ。remaining は空でない。 */
function pickAfterRemoval(input: PlaybackErrorInput, failedId: string, remaining: string[]) {
  const { mode, queueIds, watchCounts } = input;

  if (mode === "shuffle") {
    const valid = input.shuffleOrder.length > 0 && sameSet(queueIds, input.shuffleOrder);
    if (!valid) {
      return nextVideo({ mode, videoIds: remaining, currentVideoId: null, watchCounts, shuffleOrder: [] });
    }
    const at = input.shuffleOrder.indexOf(failedId);
    const filtered = input.shuffleOrder.filter((id) => id !== failedId);
    // 失敗した動画の直前を現在地として渡すと、nextVideo が「並びの次」を返し、
    // 失敗した動画が末尾だったときは remaining から並びを作り直す。
    const before = at > 0 ? (input.shuffleOrder[at - 1] ?? null) : null;
    return nextVideo({ mode, videoIds: remaining, currentVideoId: before, watchCounts, shuffleOrder: filtered });
  }

  if (mode === "sequential") {
    // 元のキュー上で失敗した動画の次を選ぶ（失敗した動画は選ばれない）。
    return nextVideo({ mode, videoIds: queueIds, currentVideoId: failedId, watchCounts, shuffleOrder: input.shuffleOrder });
  }

  return nextVideo({ mode, videoIds: remaining, currentVideoId: failedId, watchCounts, shuffleOrder: input.shuffleOrder });
}

export function resolvePlaybackError(input: PlaybackErrorInput): PlaybackErrorAction {
  const { code, currentVideoId, queueIds } = input;
  if (code === 153) return { type: "ignore" };

  const blocked = isEmbedBlocked(code);

  if (input.oneShot || currentVideoId === null || !queueIds.includes(currentVideoId)) {
    return { type: "stop", notice: blocked ? NOTICE_EMBED_BLOCKED : NOTICE_FAILED, errorStreak: 0, ...KEEP };
  }

  if (blocked) {
    // 年のキューでは unplayableIds へ加え、保存したプレイリストでは全プレイリストからも外す。
    const saved = input.queueSource === "saved";
    const removal: Removal = { markUnplayable: currentVideoId, dropFromPlaylists: saved ? currentVideoId : null };
    const notice = saved ? NOTICE_DROPPED : NOTICE_EMBED_BLOCKED;
    const remaining = queueIds.filter((id) => id !== currentVideoId);
    const first = remaining[0];
    if (first === undefined) return { type: "stop", notice, errorStreak: 0, ...removal };
    const picked = pickAfterRemoval(input, currentVideoId, remaining);
    const nextId = picked.videoId !== null && remaining.includes(picked.videoId) ? picked.videoId : first;
    return {
      type: "advance",
      nextId,
      shuffleOrder: input.mode === "shuffle" ? picked.shuffleOrder : input.shuffleOrder,
      notice,
      errorStreak: 0,
      ...removal,
    };
  }

  if (input.errorStreak + 1 >= queueIds.length) {
    return { type: "stop", notice: NOTICE_NONE_PLAYABLE, errorStreak: 0, ...KEEP };
  }
  const picked = nextVideo({
    mode: input.mode,
    videoIds: queueIds,
    currentVideoId,
    watchCounts: input.watchCounts,
    shuffleOrder: input.shuffleOrder,
  });
  if (picked.videoId === null) return { type: "stop", notice: NOTICE_NONE_PLAYABLE, errorStreak: 0, ...KEEP };
  return {
    type: "advance",
    nextId: picked.videoId,
    shuffleOrder: picked.shuffleOrder,
    notice: null,
    errorStreak: input.errorStreak + 1,
    ...KEEP,
  };
}
