import type { RefObject } from "react";
import { PlayerStage, type PlayerDisplay, type PlayerHandle } from "../components/PlayerStage";
import { WatchPlaylistPanel } from "../components/WatchPlaylistPanel";
import { goToPage } from "../page";
import type { AppState, PlayMode, Playlist, Video } from "../storage/types";

export type PlayerView = {
  video: Video | null;
  /** 再生中のキューの名前（ミニ表示の操作バー用）。1本だけの再生では null。 */
  sourceLabel?: string | null;
  sessionActive: boolean;
  /** 前へ・次へで進める先があるか（ミニ表示の操作バーと、再生ページのパネル）。 */
  canStep: boolean;
  autoplayBlocked: boolean;
  skipNotice: string | null;
};

export type WatchActions = {
  onStart: () => void;
  /** 自動再生がブロックされた後の「再開」。 */
  onResume: () => void;
  onEnded: () => void;
  onError: (code: number) => void;
  onPlaying: () => void;
  onAutoplayBlocked: () => void;
  onSelectPlaylist: (id: string) => void;
  onPlay: (videoId: string) => void;
  onPrev: () => void;
  onNext: () => void;
  onAutoplayNextChange: (value: boolean) => void;
  onPlayModeChange: (mode: PlayMode) => void;
  /** ミニ表示の「閉じる」。プレーヤーを一時停止してから再生セッションを終える。 */
  onClose: () => void;
};

type Props = {
  active: boolean;
  library: AppState;
  /** 再生ページのタブ: 年のタブ（あれば）と保存したプレイリスト。 */
  playlists: Playlist[];
  /** 表示中の元のタブ。 */
  activePlaylistId: string | null;
  /** 再生中の元のタブ（「再生中」の印を付ける）。 */
  playingPlaylistId?: string | null;
  playerRef: RefObject<PlayerHandle | null>;
  player: PlayerView;
  actions: WatchActions;
};

export function WatchPage({
  active,
  library,
  playlists,
  activePlaylistId,
  playingPlaylistId = null,
  playerRef,
  player,
  actions,
}: Props) {
  // PlayerStage は常に描画し、ページを移っても再生を続ける。表示の切り替えは CSS だけで行う。
  const display: PlayerDisplay = active ? "full" : player.sessionActive ? "mini" : "idle";
  return (
    <div className={active ? "watch-page" : "watch-page is-away"}>
      <PlayerStage
        ref={playerRef}
        display={display}
        video={player.video}
        sourceLabel={player.sourceLabel ?? null}
        tagging={library.currentVideoId ? library.videoTags[library.currentVideoId] : undefined}
        sessionActive={player.sessionActive}
        canStep={player.canStep}
        autoplayBlocked={player.autoplayBlocked}
        skipNotice={player.skipNotice}
        emptyHint="「さがす」で動画を選ぶと、ここで再生できます。"
        onStart={actions.onStart}
        onResume={actions.onResume}
        onEnded={actions.onEnded}
        onError={actions.onError}
        onPlaying={actions.onPlaying}
        onAutoplayBlocked={actions.onAutoplayBlocked}
        onOpenWatch={() => goToPage("watch")}
        onPrev={actions.onPrev}
        onNext={actions.onNext}
        onClose={actions.onClose}
      />
      <WatchPlaylistPanel
        playlists={playlists}
        activePlaylistId={activePlaylistId}
        playingPlaylistId={playingPlaylistId}
        videos={library.videos}
        watchCounts={library.watchCounts}
        currentVideoId={library.currentVideoId}
        canStep={player.canStep}
        autoplayNext={library.autoplayNext}
        playMode={library.playMode}
        onSelectPlaylist={actions.onSelectPlaylist}
        onPlay={actions.onPlay}
        onPrev={actions.onPrev}
        onNext={actions.onNext}
        onAutoplayNextChange={actions.onAutoplayNextChange}
        onPlayModeChange={actions.onPlayModeChange}
      />
    </div>
  );
}
