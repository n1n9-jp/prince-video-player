import { incrementWatch } from "../library/ops";
import { activePlaylist, dropFromPlaylists, type AppState, type PlayMode } from "../storage/types";
import { nextVideo, previousVideo, shuffledCopy, shuffleFrom, startVideo } from "./nextVideo";
import { resolvePlaybackError } from "./playbackError";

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

export type AdvanceKind = "next" | "prev" | "ended";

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

/**
 * プレイリスト全体を再生する。シャッフルではシャッフルした並びの先頭から、
 * それ以外では first（プレイリストの1本目）から始める。
 */
export function startPlaylistSession(s: AppState, session: Session, first: string | null): SessionStep {
  const fromShuffleHead = s.playMode === "shuffle" && queueIds(s, session).length > 0;
  return startSession(s, session, fromShuffleHead ? null : (first ?? s.currentVideoId));
}

/** 次へ・前へ・最後まで見たときに、次の動画へ進む。 */
export function advanceSession(s: AppState, session: Session, kind: AdvanceKind): SessionStep {
  // 止めた後に届いた「終了」（stop の一時停止より先に動画が終わった場合など）では進まない。
  if (kind === "ended" && !session.active) return { state: s, session, play: null };
  let sess = kind === "next" || kind === "prev" ? patch(session, { oneShot: false }) : session;
  if (sess.oneShot && kind === "ended") {
    const id = s.currentVideoId;
    const state = id ? incrementWatch(s, id) : s;
    return { state, session: patch(sess, { oneShot: false, active: false }), play: null };
  }
  const ids = queueIds(s, sess);
  if (ids.length === 0) return { state: s, session: patch(sess, { active: false }), play: null };
  if (kind === "ended") sess = patch(sess, { errorStreak: 0 });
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

/** プレーヤーのエラーへの対応。判断は resolvePlaybackError に任せ、その Action を state とセッションへ反映する。 */
export function playerErrorSession(s: AppState, session: Session, code: number): SessionStep {
  const year = session.usingYearQueue && session.yearQueue !== null;
  const action = resolvePlaybackError({
    code,
    currentVideoId: s.currentVideoId,
    queueIds: queueIds(s, session),
    queueSource: year ? "year" : "saved",
    oneShot: session.oneShot,
    mode: s.playMode,
    watchCounts: s.watchCounts,
    shuffleOrder: session.shuffleOrder,
    errorStreak: session.errorStreak,
  });
  if (action.type === "ignore") return { state: s, session, play: null };

  let state = s;
  const marked = action.markUnplayable;
  if (marked !== null && !state.unplayableIds.includes(marked)) {
    state = { ...state, unplayableIds: [...state.unplayableIds, marked] };
  }
  if (action.dropFromPlaylists !== null) state = dropFromPlaylists(state, action.dropFromPlaylists);
  const notice = action.notice ?? session.skipNotice;

  if (action.type === "stop") {
    // 埋め込み不可と記録した動画を currentVideoId に残すと、「再生」で同じ動画がまたエラーになる。
    if (marked !== null && state.currentVideoId === marked) state = withCurrentVideo(state, null);
    return {
      state,
      session: patch(session, { oneShot: false, active: false, skipNotice: notice, errorStreak: action.errorStreak }),
      play: null,
    };
  }
  return {
    state: withCurrentVideo(state, action.nextId),
    session: patch(session, {
      shuffleOrder: action.shuffleOrder,
      skipNotice: notice,
      errorStreak: action.errorStreak,
    }),
    play: action.nextId,
  };
}

/** 再生モードを切り替える。 */
export function changeModeSession(s: AppState, session: Session, mode: PlayMode): SessionStep {
  // 再生中の動画を先頭に置き、その周で残りをちょうど1回ずつ再生する。
  const sess =
    mode === "shuffle" ? patch(session, { shuffleOrder: shuffleFrom(queueIds(s, session), s.currentVideoId) }) : session;
  return { state: s.playMode === mode ? s : { ...s, playMode: mode }, session: sess, play: null };
}

/** 再生セッションを終える（プレーヤーの一時停止はフックが行う）。 */
export function stopSession(session: Session): Session {
  return patch(session, { active: false, oneShot: false });
}

/** 動画の再生が始まったとき。連続エラーの回数もここで 0 に戻す。 */
export function playingSession(session: Session): Session {
  return patch(session, { autoplayBlocked: false, skipNotice: null, errorStreak: 0 });
}
