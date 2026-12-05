import { incrementWatch } from "../library/ops";
import { activePlaylist, dropFromPlaylists, type AppState, type PlayMode } from "../storage/types";
import { nextVideo, previousVideo, shuffledCopy, shuffleFrom, startVideo } from "./nextVideo";

// 再生セッションの判断を、React に依存しない純粋関数としてまとめる。
// 各関数は「ライブラリの state」と「セッション」を受け取り、次の state・セッション・
// 再生する動画（SessionStep）を返す。フック（usePlaybackSession）はそれを実行するだけ。

export type YearQueue = { year: number; videoIds: string[] };

export type Session = {
  /** シャッフルで1周する並び。 */
  shuffleOrder: string[];
  /** 連続再生中か（プレーヤーが動画を再生しようとしているか）。 */
  active: boolean;
  autoplayBlocked: boolean;
  skipNotice: string | null;
  /** 年の自動プレイリスト。 */
  yearQueue: YearQueue | null;
  /** true なら年のキュー、false なら保存したプレイリストを再生する。 */
  usingYearQueue: boolean;
  /** キューに関係なく1本だけ再生しているか。 */
  oneShot: boolean;
  /** 連続してエラーになった回数。 */
  errorStreak: number;
};

/** 描画に使う値だけを取り出したもの。 */
export type SessionView = {
  sessionActive: boolean;
  autoplayBlocked: boolean;
  skipNotice: string | null;
  yearQueue: YearQueue | null;
  usingYearQueue: boolean;
};

export type SessionStep = {
  state: AppState;
  session: Session;
  /** プレーヤーに読み込んで再生させる動画。null なら何もしない。 */
  play: string | null;
};

export type AdvanceKind = "next" | "prev" | "ended" | "error";

export function initialSession(): Session {
  return {
    shuffleOrder: [],
    active: false,
    autoplayBlocked: false,
    skipNotice: null,
    yearQueue: null,
    usingYearQueue: true,
    oneShot: false,
    errorStreak: 0,
  };
}

export function sessionView(session: Session): SessionView {
  return {
    sessionActive: session.active,
    autoplayBlocked: session.autoplayBlocked,
    skipNotice: session.skipNotice,
    yearQueue: session.yearQueue,
    usingYearQueue: session.usingYearQueue,
  };
}

export function sameView(a: SessionView, b: SessionView): boolean {
  return (
    a.sessionActive === b.sessionActive &&
    a.autoplayBlocked === b.autoplayBlocked &&
    a.skipNotice === b.skipNotice &&
    a.yearQueue === b.yearQueue &&
    a.usingYearQueue === b.usingYearQueue
  );
}

function isEmbedBlocked(code: number): boolean {
  return code === 101 || code === 150;
}

function withCurrentVideo(s: AppState, videoId: string | null): AppState {
  return s.currentVideoId === videoId ? s : { ...s, currentVideoId: videoId };
}

function patch(session: Session, changes: Partial<Session>): Session {
  return { ...session, ...changes };
}

/** いまのキュー（埋め込み不可と分かっている動画を除く）。 */
export function queueIds(s: AppState, session: Session): string[] {
  const year = session.usingYearQueue ? session.yearQueue : null;
  const ids = year ? year.videoIds : (activePlaylist(s)?.videoIds ?? []);
  return ids.filter((id) => !s.unplayableIds.includes(id));
}

function nextInput(s: AppState, session: Session, videoIds: string[]) {
  return {
    mode: s.playMode,
    videoIds,
    currentVideoId: s.currentVideoId,
    watchCounts: s.watchCounts,
    shuffleOrder: session.shuffleOrder,
  };
}

/**
 * requested から再生を始める。requested がライブラリにあってキューにない動画なら、
 * キューに関係なくその動画だけを再生する。null ならキューの決まった位置から始める。
 */
export function startSession(
  s: AppState,
  session: Session,
  requested: string | null,
  options?: { once?: boolean },
): SessionStep {
  const base = patch(session, { oneShot: Boolean(options?.once), autoplayBlocked: false });
  const ids = queueIds(s, base);
  if (requested && s.videos[requested] && !ids.includes(requested)) {
    return { state: withCurrentVideo(s, requested), session: patch(base, { active: true }), play: requested };
  }
  const current = requested && ids.includes(requested) ? requested : null;
  const order = s.playMode === "shuffle" ? shuffledCopy(ids) : base.shuffleOrder;
  const result = startVideo({ ...nextInput(s, base, ids), currentVideoId: current, shuffleOrder: order });
  return {
    state: withCurrentVideo(s, result.videoId),
    session: patch(base, { shuffleOrder: result.shuffleOrder, active: Boolean(result.videoId) }),
    play: result.videoId,
  };
}

/** 次へ・前へ・最後まで見た・エラーで、次の動画へ進む。 */
export function advanceSession(s: AppState, session: Session, kind: AdvanceKind): SessionStep {
  let sess = kind === "next" || kind === "prev" ? patch(session, { oneShot: false }) : session;
  if (sess.oneShot && (kind === "ended" || kind === "error")) {
    const id = s.currentVideoId;
    const state = kind === "ended" && id ? incrementWatch(s, id) : s;
    return { state, session: patch(sess, { oneShot: false, active: false }), play: null };
  }
  const ids = queueIds(s, sess);
  if (ids.length === 0) return { state: s, session: patch(sess, { active: false }), play: null };
  if (kind === "ended") sess = patch(sess, { errorStreak: 0 });
  if (kind === "error") {
    sess = patch(sess, { errorStreak: sess.errorStreak + 1 });
    if (sess.errorStreak >= ids.length) return { state: s, session: patch(sess, { active: false }), play: null };
  }
  const watchedId = kind === "ended" ? s.currentVideoId : null;
  const counted = watchedId ? incrementWatch(s, watchedId) : s;
  if (kind === "ended" && !s.autoplayNext) {
    return { state: counted, session: patch(sess, { active: false }), play: null };
  }
  const input = { ...nextInput(s, sess, ids), watchCounts: counted.watchCounts };
  const result = kind === "prev" ? previousVideo(input) : nextVideo(input);
  sess = patch(sess, { shuffleOrder: result.shuffleOrder });
  if (!result.videoId) sess = patch(sess, { active: false });
  return { state: withCurrentVideo(counted, result.videoId), session: sess, play: result.videoId };
}

/** プレーヤーのエラーへの対応。 */
export function playerErrorSession(s: AppState, session: Session, code: number): SessionStep {
  if (code === 153) return { state: s, session, play: null };
  const blocked = isEmbedBlocked(code);
  if (session.oneShot) {
    const sess = patch(session, { oneShot: false, active: false });
    return { state: s, session: blocked ? patch(sess, { skipNotice: "この動画は埋め込みできません。" }) : sess, play: null };
  }
  const id = s.currentVideoId;
  const ids = queueIds(s, session);
  if (!id || !ids.includes(id)) {
    const sess = patch(session, { active: false });
    return { state: s, session: blocked ? patch(sess, { skipNotice: "この動画は埋め込みできません。" }) : sess, play: null };
  }
  if (blocked && session.usingYearQueue) {
    const marked = s.unplayableIds.includes(id) ? s : { ...s, unplayableIds: [...s.unplayableIds, id] };
    return advanceSession(marked, patch(session, { skipNotice: "この動画は埋め込みできません。", errorStreak: 0 }), "error");
  }
  if (blocked) {
    const index = activePlaylist(s)?.videoIds.indexOf(id) ?? -1;
    const dropped = dropFromPlaylists(s, id);
    const remaining = activePlaylist(dropped)?.videoIds ?? [];
    const nextId = index >= 0 ? (remaining[index] ?? remaining[0] ?? null) : (remaining[0] ?? null);
    const sess = patch(session, {
      shuffleOrder: session.shuffleOrder.filter((videoId) => videoId !== id),
      skipNotice: "埋め込みできない動画をプレイリストから削除しました。",
      errorStreak: 0,
    });
    return {
      state: { ...dropped, currentVideoId: nextId },
      session: nextId ? sess : patch(sess, { active: false }),
      play: nextId,
    };
  }
  return advanceSession(s, session, "error");
}

/** 再生モードを切り替える。 */
export function changeModeSession(s: AppState, session: Session, mode: PlayMode): SessionStep {
  // 再生中の動画を先頭に置き、その周で残りをちょうど1回ずつ再生する。
  const sess =
    mode === "shuffle" ? patch(session, { shuffleOrder: shuffleFrom(queueIds(s, session), s.currentVideoId) }) : session;
  return { state: s.playMode === mode ? s : { ...s, playMode: mode }, session: sess, play: null };
}

/** 動画の再生が始まったとき。 */
export function playingSession(session: Session): Session {
  return patch(session, { autoplayBlocked: false, skipNotice: null });
}
