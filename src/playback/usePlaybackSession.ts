import { useCallback, useRef, useState, type RefObject } from "react";
import type { PlayerHandle } from "../components/PlayerStage";
import * as ops from "../library/ops";
import type { Page } from "../page";
import type { AppState, PlayMode, Video } from "../storage/types";
import {
  advanceSession,
  changeModeSession,
  deletePlaylistSession,
  dropMissingCurrentSession,
  ensureSource,
  initialSession,
  playerErrorSession,
  playingSession,
  removeFromPlaylistSession,
  resumeSession,
  sameView,
  selectWatchTabSession,
  sessionView,
  startPlaylistSession,
  startSession,
  stopSession,
  withSource,
  type QueueSource,
  type Session,
  type SessionStep,
  type SessionView,
  type YearQueue,
} from "./session";

type Options = {
  stateRef: RefObject<AppState>;
  /** App の state を同期で更新し、更新後の state を返す。 */
  update: (fn: (s: AppState) => AppState) => AppState;
  playerRef: RefObject<PlayerHandle | null>;
  /**
   * ページを移る。ハッシュと App の page の state を同じ呼び出しの中で変える
   * （hashchange を待つと、再生ページへ移る直前に一瞬ミニプレーヤーが出る）。
   */
  navigate: (page: Page) => void;
};

/**
 * 再生セッション（キュー・シャッフルの並び・ワンショット再生・連続エラー回数など）を持つ。
 * 値は sessionRef の1か所に持ち、描画に必要な値だけを view へ写す。
 * 判断は ./session の純粋関数が行い、ここではその結果を実行する。
 */
export function usePlaybackSession({ stateRef, update, playerRef, navigate }: Options) {
  const sessionRef = useRef<Session>(initialSession());
  const [view, setView] = useState<SessionView>(() => sessionView(sessionRef.current));

  function commit(next: Session) {
    sessionRef.current = next;
    const nextView = sessionView(next);
    setView((prev) => (sameView(prev, nextView) ? prev : nextView));
  }

  function change(changes: Partial<Session>) {
    commit({ ...sessionRef.current, ...changes });
  }

  function run(step: SessionStep) {
    if (step.state !== stateRef.current) update(() => step.state);
    if (step.pause) playerRef.current?.pause();
    commit(step.session);
    if (step.play) playerRef.current?.loadAndPlay(step.play);
  }

  /** 利用者の操作で再生を始める。再生の元が無効なら、表示中の元を採用する。 */
  function start(videoId?: string, options?: { once?: boolean }) {
    const s = stateRef.current;
    run(startSession(s, ensureSource(s, sessionRef.current), videoId ?? s.currentVideoId, options));
  }

  /** 自動再生がブロックされた後の「再開」。いまのセッションをそのまま続ける（start は通さない）。 */
  function resume() {
    run(resumeSession(stateRef.current, sessionRef.current));
  }

  /** 次へ・前へは利用者の操作なので ensureSource を通す。「最後まで見た」は通さない。 */
  function advance(kind: "next" | "prev" | "ended") {
    const s = stateRef.current;
    const sess = kind === "ended" ? sessionRef.current : ensureSource(s, sessionRef.current);
    run(advanceSession(s, sess, kind));
  }

  function handlePlayerError(code: number) {
    run(playerErrorSession(stateRef.current, sessionRef.current, code));
  }

  function onPlaying() {
    commit(playingSession(sessionRef.current));
  }

  function onAutoplayBlocked() {
    change({ autoplayBlocked: true });
  }

  /**
   * 再生セッションを終える。プレーヤーも一時停止する（セッションだけを無効にすると、
   * プレーヤーは再生を続け、見えないまま音が鳴ったり、終了で次へ進んだりする）。
   */
  function stop() {
    playerRef.current?.pause();
    commit(stopSession(sessionRef.current));
  }

  /** videoId を再生中なら止める（ライブラリから外すとき。どのキューで再生中でも止める）。 */
  function stopIfCurrent(videoId: string) {
    if (stateRef.current.currentVideoId === videoId) stop();
  }

  /** 再生中の動画がライブラリから消えていたら（同期で届いた削除など）、セッションを止める。 */
  function stopIfCurrentMissing() {
    run(dropMissingCurrentSession(stateRef.current, sessionRef.current));
  }

  function changeMode(mode: PlayMode) {
    run(changeModeSession(stateRef.current, sessionRef.current, mode));
  }

  /** 「さがす」で選択中の年。再生中のキューには影響しない。 */
  const setBrowseYear = useCallback((queue: YearQueue | null) => {
    const next = { ...sessionRef.current, browseYear: queue };
    sessionRef.current = next;
    setView((prev) => (prev.browseYear === queue ? prev : sessionView(next)));
  }, []);

  /** source から videoId を再生する（キューの行やカード）。 */
  function playFrom(source: QueueSource, videoId: string) {
    navigate("watch");
    const s = stateRef.current;
    run(startSession(s, withSource(sessionRef.current, source), videoId));
  }

  /** source のキュー全体を再生する。キューが空なら何もしない（ページも移らない）。 */
  function playWhole(source: QueueSource) {
    const step = startPlaylistSession(stateRef.current, sessionRef.current, source);
    if (!step.play) return;
    navigate("watch");
    run(step);
  }

  /** 「さがす」の年パネルのカード。その年を再生の元にして、その動画から始める。 */
  function playFromYearCard(year: number, videoIds: string[], video: Video) {
    playFrom({ kind: "year", year, videoIds }, video.id);
  }

  /** 「この年を連続再生」。 */
  function playYearPlaylist(year: number, videoIds: string[]) {
    playWhole({ kind: "year", year, videoIds });
  }

  /** 保存したプレイリストを再生する。追加先（activePlaylistId）は変えない。 */
  function playSavedPlaylist(id: string) {
    playWhole({ kind: "playlist", playlistId: id });
  }

  /** プレイリストの行から再生する（編集ページ）。 */
  function playFromPlaylist(playlistId: string, videoId: string) {
    playFrom({ kind: "playlist", playlistId }, videoId);
  }

  /** キューもプレイリストも変えずに、その1本だけを再生する（検索結果、ライブラリ一覧）。 */
  function playOnce(video: Video) {
    navigate("watch");
    start(video.id, { once: true });
  }

  /** YouTube の検索結果。ライブラリへ入れて（プレイリストへは入れない）、その1本だけを再生する。 */
  function ingestAndPlayOnce(video: Video) {
    // ライブラリにない動画を startSession に渡すと、キューの先頭を再生してしまう。
    update((s) => ops.addVideo(s, video));
    playOnce(video);
  }

  /** 再生ページのタブ。再生の元だけを切り替え、いまの動画は続ける。止まっていれば、表示する動画も新しいキューの先頭になる。 */
  function selectWatchTab(id: string) {
    run(selectWatchTabSession(stateRef.current, sessionRef.current, id));
  }

  function removeFromPlaylist(playlistId: string | null, videoId: string) {
    run(removeFromPlaylistSession(stateRef.current, sessionRef.current, playlistId, videoId));
  }

  function deletePlaylist(playlistId: string | null) {
    run(deletePlaylistSession(stateRef.current, sessionRef.current, playlistId));
  }

  return {
    view,
    start,
    resume,
    advance,
    handlePlayerError,
    onPlaying,
    onAutoplayBlocked,
    stop,
    stopIfCurrent,
    stopIfCurrentMissing,
    changeMode,
    setBrowseYear,
    playFromYearCard,
    playYearPlaylist,
    playSavedPlaylist,
    playFromPlaylist,
    playOnce,
    ingestAndPlayOnce,
    selectWatchTab,
    removeFromPlaylist,
    deletePlaylist,
  };
}
