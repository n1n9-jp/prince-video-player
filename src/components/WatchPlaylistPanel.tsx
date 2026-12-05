import type { PlayMode, Playlist, Video } from "../storage/types";
import { ModeToggle } from "./ModeToggle";
import { PlaylistQueue } from "./PlaylistQueue";
import { PlaylistTabs } from "./PlaylistTabs";

type Props = {
  playlists: Playlist[];
  activePlaylistId: string | null;
  /** 再生中の元のタブ。 */
  playingPlaylistId?: string | null;
  videos: Record<string, Video>;
  watchCounts: Record<string, number>;
  currentVideoId: string | null;
  /** 前へ・次へで進める先があるか。 */
  canStep: boolean;
  autoplayNext: boolean;
  playMode: PlayMode;
  onSelectPlaylist: (id: string) => void;
  onPlay: (videoId: string) => void;
  onPrev: () => void;
  onNext: () => void;
  onAutoplayNextChange: (value: boolean) => void;
  onPlayModeChange: (mode: PlayMode) => void;
};

export function WatchPlaylistPanel({
  playlists,
  activePlaylistId,
  playingPlaylistId = null,
  videos,
  watchCounts,
  currentVideoId,
  canStep,
  autoplayNext,
  playMode,
  onSelectPlaylist,
  onPlay,
  onPrev,
  onNext,
  onAutoplayNextChange,
  onPlayModeChange,
}: Props) {
  const active = playlists.find((p) => p.id === activePlaylistId) ?? null;
  const videoIds = active?.videoIds ?? [];
  const total = videoIds.length;
  // 0 when nothing is playing or the playing video is not in this list.
  const position = currentVideoId ? videoIds.indexOf(currentVideoId) + 1 : 0;

  return (
    <section className="playlist-dock">
      <header className="playlist-dock-head">
        <div>
          <h2>{active?.name ?? "プレイリスト"}</h2>
          <p>{position > 0 ? `${position} / ${total} 本` : `${total} 本`}</p>
        </div>
        <div className="playlist-dock-tools">
          <button
            type="button"
            className={autoplayNext ? "switch on" : "switch"}
            role="switch"
            aria-checked={autoplayNext}
            onClick={() => onAutoplayNextChange(!autoplayNext)}
          >
            <span className="switch-track" aria-hidden="true">
              <span className="switch-knob" />
            </span>
            連続再生
          </button>
          <div className="playlist-skip">
            <button type="button" className="btn-ghost" onClick={onPrev} disabled={!canStep}>
              前へ
            </button>
            <button type="button" className="btn-ghost" onClick={onNext} disabled={!canStep}>
              次へ
            </button>
          </div>
        </div>
      </header>
      <PlaylistTabs
        playlists={playlists}
        activePlaylistId={activePlaylistId}
        playingId={playingPlaylistId}
        onSelect={onSelectPlaylist}
      />
      <ModeToggle value={playMode} onChange={onPlayModeChange} />
      <PlaylistQueue
        videoIds={videoIds}
        videos={videos}
        watchCounts={watchCounts}
        currentVideoId={currentVideoId}
        emptyHint="編集ページでリストに入れると、ここで再生できます。"
        onPlay={onPlay}
      />
    </section>
  );
}
