import type { RefObject } from "react";
import { PlayerStage, type PlayerHandle } from "../components/PlayerStage";
import { PlaylistPanel } from "../components/PlaylistPanel";
import type { AppState, PlayMode, Playlist, Video } from "../storage/types";

export type PlayerView = {
  video: Video | null;
  sessionActive: boolean;
  autoplayBlocked: boolean;
  skipNotice: string | null;
};

export type WatchActions = {
  onStart: () => void;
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
};

type Props = {
  active: boolean;
  library: AppState;
  /** Saved playlists, preceded by the year queue while one is loaded. */
  playlists: Playlist[];
  activePlaylistId: string | null;
  playerRef: RefObject<PlayerHandle | null>;
  player: PlayerView;
  actions: WatchActions;
};

export function WatchPage({ active, library, playlists, activePlaylistId, playerRef, player, actions }: Props) {
  return (
    <div className="watch-page" hidden={!active}>
      {active ? (
        <PlayerStage
          ref={playerRef}
          video={player.video}
          tagging={library.currentVideoId ? library.videoTags[library.currentVideoId] : undefined}
          sessionActive={player.sessionActive}
          autoplayBlocked={player.autoplayBlocked}
          skipNotice={player.skipNotice}
          emptyHint="一覧で動画を選ぶと、ここで再生できます。"
          onStart={actions.onStart}
          onEnded={actions.onEnded}
          onError={actions.onError}
          onPlaying={actions.onPlaying}
          onAutoplayBlocked={actions.onAutoplayBlocked}
        />
      ) : null}
      <PlaylistPanel
        variant="watch"
        playlists={playlists}
        activePlaylistId={activePlaylistId}
        videos={library.videos}
        watchCounts={library.watchCounts}
        currentVideoId={library.currentVideoId}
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
