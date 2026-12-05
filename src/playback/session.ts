import { parseYearPlaylistId, yearPlaylistId } from "../catalog/yearIndex";
import { deletePlaylist, incrementWatch, removeFromPlaylist } from "../library/ops";
import { activePlaylist, dropFromPlaylists, type AppState, type PlayMode, type Playlist } from "../storage/types";
import { nextVideo, previousVideo, shuffledCopy, shuffleFrom, startVideo } from "./nextVideo";
import { resolvePlaybackError } from "./playbackError";

// 再生セッションの判断を、React に依存しない純粋関数としてまとめる。
// 各関数は「ライブラリの state」と「セッション」を受け取り、次の state・セッション・
// 再生する動画（SessionStep）を返す。フック（usePlaybackSession）はそれを実行するだけ。

export type YearQueue = { year: number; videoIds: string[] };

/**
 * 再生中のキューの元。再生を始める操作（と再生ページのタブ）でだけ変わる。
 * - year: 再生を始めた時点の動画ID列の写し（「さがす」で別の年を選んでも変わらない）。
 * - playlist: 保存したプレイリストのID。中身はその都度 state から読むので、編集がそのまま反映される。
 */
export type QueueSource =
  | { kind: "year"; year: number; videoIds: string[] }
  | { kind: "playlist"; playlistId: string };

export type Session = {
  /** シャッフルで1周する並び。 */
  shuffleOrder: string[];
  /** 連続再生中か（プレーヤーが動画を再生しようとしているか）。 */
  active: boolean;
  autoplayBlocked: boolean;
  skipNotice: string | null;
  /** キューに関係なく1本だけ再生しているか。 */
  oneShot: boolean;
  /** 連続してエラーになった回数。 */
  errorStreak: number;
  /** 再生中のキューの元。null なら、まだ何も再生していない（表示は defaultSource）。 */
  source: QueueSource | null;
  /** 「さがす」で選択中の年。表示と既定の候補にだけ使い、再生中のキューには影響しない。 */
  browseYear: YearQueue | null;
};

/** 描画に使う値だけを取り出したもの。 */
export type SessionView = {
  sessionActive: boolean;
  autoplayBlocked: boolean;
  skipNotice: string | null;
  oneShot: boolean;
  source: QueueSource | null;
  browseYear: YearQueue | null;
};

export type SessionStep = {
  state: AppState;
  session: Session;
  /** プレーヤーに読み込んで再生させる動画。null なら何もしない。 */
  play: string | null;
  /** true なら、プレーヤーを一時停止する（再生中の動画を外したときなど）。 */
  pause?: boolean;
};

export type AdvanceKind = "next" | "prev" | "ended";

export function initialSession(): Session {
  return {
    shuffleOrder: [],
    active: false,
    autoplayBlocked: false,
    skipNotice: null,
    oneShot: false,
    errorStreak: 0,
    source: null,
    browseYear: null,
  };
}

export function sessionView(session: Session): SessionView {
  return {
    sessionActive: session.active,
    autoplayBlocked: session.autoplayBlocked,
    skipNotice: session.skipNotice,
    oneShot: session.oneShot,
    source: session.source,
    browseYear: session.browseYear,
  };
}

export function sameView(a: SessionView, b: SessionView): boolean {
  return (
    a.sessionActive === b.sessionActive &&
    a.autoplayBlocked === b.autoplayBlocked &&
    a.skipNotice === b.skipNotice &&
    a.oneShot === b.oneShot &&
    a.source === b.source &&
    a.browseYear === b.browseYear
  );
}

function withCurrentVideo(s: AppState, videoId: string | null): AppState {
  return s.currentVideoId === videoId ? s : { ...s, currentVideoId: videoId };
}

function patch(session: Session, changes: Partial<Session>): Session {
  return { ...session, ...changes };
}

/** 再生の元の動画ID列。プレイリストが見つからなければ null。 */
export function sourceIds(s: AppState, source: QueueSource | null): string[] | null {
  if (!source) return null;
  if (source.kind === "year") return source.videoIds;
  return s.playlists.find((p) => p.id === source.playlistId)?.videoIds ?? null;
}

/** 再生の元が有効か（プレイリストなら、いまも存在するか）。 */
function validSource(s: AppState, source: QueueSource | null): source is QueueSource {
  return sourceIds(s, source) !== null;
}

export function sameSource(a: QueueSource | null, b: QueueSource | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.kind === "playlist" || b.kind === "playlist") {
    return a.kind === "playlist" && b.kind === "playlist" && a.playlistId === b.playlistId;
  }
  return a.year === b.year && a.videoIds.length === b.videoIds.length && a.videoIds.every((id, i) => b.videoIds[i] === id);
}

/**
 * いまのキュー。再生の元の動画から、ライブラリにない動画と埋め込み不可と分かっている動画を除く。
 * 「さがす」で選択中の年や、編集ページの追加先（activePlaylistId）は使わない。
 */
export function queueIds(s: AppState, session: Pick<Session, "source">): string[] {
  const ids = sourceIds(s, session.source) ?? [];
  return ids.filter((id) => Boolean(s.videos[id]) && !s.unplayableIds.includes(id));
}

/** まだ何も再生していないときの既定: 選択中の年（動画があれば）、なければ追加先、なければ先頭のプレイリスト。 */
export function defaultSource(s: AppState, browseYear: YearQueue | null): QueueSource | null {
  if (browseYear && browseYear.videoIds.length > 0) {
    return { kind: "year", year: browseYear.year, videoIds: browseYear.videoIds };
  }
  const list = activePlaylist(s) ?? s.playlists[0];
  return list ? { kind: "playlist", playlistId: list.id } : null;
}

/** 表示する元: 再生の元が有効ならそれ、無効なら既定。 */
export function displaySource(s: AppState, session: Pick<Session, "source" | "browseYear">): QueueSource | null {
  return validSource(s, session.source) ? session.source : defaultSource(s, session.browseYear);
}

/** 再生の元を切り替える。1本だけの再生は解除し、元が変わったときはシャッフルの並びを作り直させる。 */
export function withSource(session: Session, source: QueueSource | null): Session {
  if (sameSource(session.source, source)) return session.oneShot ? patch(session, { oneShot: false }) : session;
  return patch(session, { source, shuffleOrder: [], oneShot: false });
}

/** 利用者が操作したときに、無効な再生の元を表示中の元に置き換える。 */
export function ensureSource(s: AppState, session: Session): Session {
  if (validSource(s, session.source)) return session;
  return withSource(session, displaySource(s, session));
}

/** 元に当たる再生ページのタブのID。 */
export function sourceTabId(source: QueueSource | null): string | null {
  if (!source) return null;
  return source.kind === "year" ? yearPlaylistId(source.year) : source.playlistId;
}

/** 元の名前（「1984年」やプレイリスト名）。見つからなければ null。 */
export function sourceName(s: AppState, source: QueueSource | null): string | null {
  if (!source) return null;
  if (source.kind === "year") return `${source.year}年`;
  return s.playlists.find((p) => p.id === source.playlistId)?.name ?? null;
}

export type WatchTabs = {
  /** [年のタブ, ...保存したプレイリスト]。年のタブは、表示中の元が年ならその年、そうでなければ選択中の年。 */
  tabs: Playlist[];
  /** 選ばれているタブ（表示中の元）。 */
  activeId: string | null;
  /** 再生中の元のタブ。再生していないとき、1本だけの再生のあいだは null。 */
  playingId: string | null;
};

/** 再生ページのタブ。 */
export function watchTabs(
  s: AppState,
  session: Pick<Session, "source" | "browseYear" | "active" | "oneShot">,
): WatchTabs {
  const display = displaySource(s, session);
  const year: YearQueue | null = display?.kind === "year" ? display : session.browseYear;
  const tabs = year
    ? [{ id: yearPlaylistId(year.year), name: `${year.year}年`, videoIds: year.videoIds }, ...s.playlists]
    : s.playlists;
  // 1本だけの再生は、どのキューの再生でもないので、タブに「再生中」の印を付けない。
  const playing = session.active && !session.oneShot && validSource(s, session.source) ? session.source : null;
  return { tabs, activeId: sourceTabId(display), playingId: sourceTabId(playing) };
}

/**
 * 再生ページのタブを押したとき。再生の元を切り替え、再生中ならいまの動画はそのまま続ける（次からそのタブのキュー）。
 * 止まっているときは、表示する動画も新しいタブのキューの先頭にする（キューが空なら、いまの動画のまま）。
 * ただし同じタブを押し直したときは、いまの動画がそのキューにあれば動かさない。
 */
export function selectWatchTabSession(s: AppState, session: Session, tabId: string): SessionStep {
  let source: QueueSource;
  if (parseYearPlaylistId(tabId) != null) {
    const tab = watchTabs(s, session).tabs.find((t) => t.id === tabId);
    if (!tab) return { state: s, session, play: null };
    source = { kind: "year", year: parseYearPlaylistId(tabId) as number, videoIds: tab.videoIds };
  } else {
    if (!s.playlists.some((p) => p.id === tabId)) return { state: s, session, play: null };
    source = { kind: "playlist", playlistId: tabId };
  }
  const previous = displaySource(s, session);
  const next = withSource(session, source);
  if (next.active) return { state: s, session: next, play: null };
  const ids = queueIds(s, next);
  const first = ids[0];
  if (!first) return { state: s, session: next, play: null };
  if (sameSource(previous, source) && s.currentVideoId && ids.includes(s.currentVideoId)) {
    return { state: s, session: next, play: null };
  }
  return { state: withCurrentVideo(s, first), session: next, play: null };
}

/** 再生の元がそのプレイリストか。 */
function playingFrom(session: Session, playlistId: string | null): boolean {
  return session.source?.kind === "playlist" && session.source.playlistId === playlistId;
}

/**
 * プレイリストから動画を外す。止めるのは、外したのが再生中の動画で、再生の元がそのプレイリストで、
 * 1本だけの再生でもないときだけ。別のキューで再生中の同じ動画は止めない。
 */
export function removeFromPlaylistSession(
  s: AppState,
  session: Session,
  playlistId: string | null,
  videoId: string,
): SessionStep {
  const state = removeFromPlaylist(s, playlistId, videoId);
  if (state === s) return { state, session, play: null };
  const stops = s.currentVideoId === videoId && playingFrom(session, playlistId) && !session.oneShot;
  if (!stops) return { state, session, play: null };
  return { state: withCurrentVideo(state, null), session: stopSession(session), play: null, pause: true };
}

/**
 * プレイリストを削除する。再生の元がそのプレイリストなら元を外し、1本だけの再生でなければ止める。
 * 再生の元が別のものなら、再生には触れない。
 */
export function deletePlaylistSession(s: AppState, session: Session, playlistId: string | null): SessionStep {
  const state = deletePlaylist(s, playlistId);
  if (state === s || !playingFrom(session, playlistId)) return { state, session, play: null };
  if (session.oneShot) return { state, session: patch(session, { source: null }), play: null };
  return {
    state: withCurrentVideo(state, null),
    session: patch(stopSession(session), { source: null, shuffleOrder: [] }),
    play: null,
    pause: true,
  };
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
  const once = Boolean(options?.once);
  const base = patch(session, { oneShot: once, autoplayBlocked: false });
  const ids = queueIds(s, base);
  // A one-shot request never goes through the queue, even when the video is in it: the queue's
  // shuffle order stays as it was.
  if (requested && s.videos[requested] && (once || !ids.includes(requested))) {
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
 * source のキュー全体を再生する。シャッフルではシャッフルした並びの先頭から、
 * それ以外ではキューの1本目から始める。キューが空なら何もしない。
 */
export function startPlaylistSession(s: AppState, session: Session, source: QueueSource): SessionStep {
  const sess = withSource(session, source);
  const first = queueIds(s, sess)[0];
  if (!first) return { state: s, session, play: null };
  return startSession(s, sess, s.playMode === "shuffle" ? null : first);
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
  const action = resolvePlaybackError({
    code,
    currentVideoId: s.currentVideoId,
    queueIds: queueIds(s, session),
    queueSource: session.source?.kind === "playlist" ? "saved" : "year",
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

/**
 * 自動再生がブロックされた後の「再開」。セッション（oneShot・source・シャッフルの並び・いまの動画）は
 * そのままで、いまの動画の再生をプレーヤーへ指示し、ブロックの印だけ外す。
 * セッション中でブロックされているとき以外は何もしない。
 */
export function resumeSession(s: AppState, session: Session): SessionStep {
  if (!session.active || !session.autoplayBlocked || !s.currentVideoId || !s.videos[s.currentVideoId]) {
    return { state: s, session, play: null };
  }
  return { state: s, session: patch(session, { autoplayBlocked: false }), play: s.currentVideoId };
}

/**
 * いまの動画がライブラリから消えていたら（別の端末での削除がサーバー同期で届いたときなど）、
 * セッションを止め、プレーヤーを一時停止し、currentVideoId を null にする。消えていなければ何もしない。
 * 同期のマージ（mergeRemote）は、消えた動画が currentVideoId なら先にそれを null にする。
 * セッション中は currentVideoId が必ずあるので、「セッション中なのに null」も、動画が消えた場合として止める。
 */
export function dropMissingCurrentSession(s: AppState, session: Session): SessionStep {
  const id = s.currentVideoId;
  const missing = id ? !s.videos[id] : session.active;
  if (!missing) return { state: s, session, play: null };
  return { state: withCurrentVideo(s, null), session: stopSession(session), play: null, pause: true };
}

/** 動画の再生が始まったとき。連続エラーの回数もここで 0 に戻す。 */
export function playingSession(session: Session): Session {
  return patch(session, { autoplayBlocked: false, skipNotice: null, errorStreak: 0 });
}
