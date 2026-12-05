import { useCallback, useRef, useState, type RefObject } from "react";
import type { PlayerHandle } from "../components/PlayerStage";
import { parseYearPlaylistId } from "../catalog/yearIndex";
import * as ops from "../library/ops";
import { goToPage } from "../page";
import type { AppState, PlayMode, Video } from "../storage/types";
import {
  advanceSession,
  changeModeSession,
  initialSession,
  playerErrorSession,
  playingSession,
  sameView,
  sessionView,
  startPlaylistSession,
  startSession,
  stopSession,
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
};

/**
 * 再生セッション（キュー・シャッフルの並び・ワンショット再生・連続エラー回数など）を持つ。
 * 値は sessionRef の1か所に持ち、描画に必要な値だけを view へ写す。
 * 判断は ./session の純粋関数が行い、ここではその結果を実行する。
 */
export function usePlaybackSession({ stateRef, update, playerRef }: Options) {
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
    commit(step.session);
    if (step.play) playerRef.current?.loadAndPlay(step.play);
  }

  function start(videoId?: string, options?: { once?: boolean }) {
    const s = stateRef.current;
    run(startSession(s, sessionRef.current, videoId ?? s.currentVideoId, options));
  }

  function advance(kind: "next" | "prev" | "ended") {
    run(advanceSession(stateRef.current, sessionRef.current, kind));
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

  /** videoId を再生中なら止める（ライブラリやプレイリストから外すとき）。 */
  function stopIfCurrent(videoId: string) {
    if (stateRef.current.currentVideoId === videoId) stop();
  }

  function changeMode(mode: PlayMode) {
    run(changeModeSession(stateRef.current, sessionRef.current, mode));
  }

  function setYearMode(value: boolean) {
    change({ usingYearQueue: value });
  }

  const handleYearQueue = useCallback((queue: YearQueue | null) => {
    const next = { ...sessionRef.current, yearQueue: queue };
    sessionRef.current = next;
    setView((prev) => (prev.yearQueue === queue ? prev : sessionView(next)));
  }, []);

  function preferYearQueue() {
    setYearMode(true);
  }

  function playFromYearCard(video: Video) {
    setYearMode(true);
    start(video.id);
    goToPage("watch");
  }

  function playYearPlaylist(year: number, videoIds: string[]) {
    change({ yearQueue: { year, videoIds }, usingYearQueue: true });
    goToPage("watch");
    run(startPlaylistSession(stateRef.current, sessionRef.current, videoIds[0] ?? null));
  }

  function playSavedPlaylist(id: string) {
    setYearMode(false);
    const next = update((s) => (s.activePlaylistId === id ? s : { ...s, activePlaylistId: id }));
    const list = next.playlists.find((playlist) => playlist.id === id);
    const first = list?.videoIds.find((videoId) => next.videos[videoId] && !next.unplayableIds.includes(videoId));
    if (!first) return;
    goToPage("watch");
    run(startPlaylistSession(next, sessionRef.current, first));
  }

  function playFromPlaylist(videoId: string) {
    setYearMode(false);
    goToPage("watch");
    start(videoId);
  }

  function ingestAndPlay(video: Video) {
    update((s) => ops.addToPlaylist(ops.addVideo(s, video), s.activePlaylistId, video.id));
    setYearMode(false);
    goToPage("watch");
    start(video.id);
  }

  /** キューもプレイリストも変えずに、その1本だけを再生する（「さがす」の検索結果）。 */
  function playOnce(video: Video) {
    goToPage("watch");
    start(video.id, { once: true });
  }

  function selectWatchPlaylist(id: string) {
    if (parseYearPlaylistId(id) != null) {
      setYearMode(true);
      return;
    }
    setYearMode(false);
    update((s) => (s.activePlaylistId === id ? s : { ...s, activePlaylistId: id }));
  }

  return {
    view,
    start,
    advance,
    handlePlayerError,
    onPlaying,
    onAutoplayBlocked,
    stop,
    stopIfCurrent,
    changeMode,
    handleYearQueue,
    preferYearQueue,
    playFromYearCard,
    playYearPlaylist,
    playSavedPlaylist,
    playFromPlaylist,
    ingestAndPlay,
    playOnce,
    selectWatchPlaylist,
  };
}
