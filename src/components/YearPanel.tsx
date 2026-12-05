import type { VideoTagging } from "../catalog/types";
import { UNTITLED_LIVE_ID, type PlayableSong } from "../catalog/yearIndex";
import type { Video } from "../storage/types";
import { kindClass, kindLabel } from "./TagRow";
import { VideoCard } from "./VideoCard";

type Props = {
  year: number;
  songs: PlayableSong[];
  videoCount: number;
  playableIds: string[];
  selectedSongId: string | null;
  videos: Record<string, Video>;
  videoTags: Record<string, VideoTagging>;
  blocked: ReadonlySet<string>;
  watchCounts: Record<string, number>;
  hasPrev: boolean;
  hasNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onSelectSong: (songId: string) => void;
  onPlayYear: () => void;
  onPlay: (video: Video) => void;
};

/** 棒グラフで選んだ年のパネル（見出し、前後の年、連続再生、曲チップ、曲の動画）。 */
export function YearPanel({
  year,
  songs,
  videoCount,
  playableIds,
  selectedSongId,
  videos,
  videoTags,
  blocked,
  watchCounts,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  onSelectSong,
  onPlayYear,
  onPlay,
}: Props) {
  const selectedSong = songs.find((entry) => entry.song.id === selectedSongId);
  const selectedVideos = (selectedSong?.videoIds ?? [])
    .map((id) => videos[id])
    .filter((video): video is Video => Boolean(video));

  return (
    <div className="year-explore-year">
      <div className="year-panel-head">
        <div className="year-panel-title">
          <h2>{year}年</h2>
          <p>
            {songs.filter((entry) => entry.song.id !== UNTITLED_LIVE_ID).length}曲 · {videoCount}本
          </p>
        </div>
        <div className="year-panel-actions">
          <button type="button" className="btn-ghost" disabled={!hasPrev} onClick={onPrev}>
            前の年
          </button>
          <button type="button" className="btn-ghost" disabled={!hasNext} onClick={onNext}>
            次の年
          </button>
          <button type="button" className="btn-primary" disabled={playableIds.length === 0} onClick={onPlayYear}>
            この年を連続再生
          </button>
        </div>
      </div>
      <div className="year-explore-songs">
        {songs.map((entry) => {
          const on = entry.song.id === selectedSongId;
          return (
            <button
              key={entry.song.id}
              type="button"
              className={`tag-chip ${kindClass(entry.song.kind)}${on ? " now" : ""}`}
              title={kindLabel(entry.song.kind)}
              aria-pressed={on}
              onClick={() => onSelectSong(entry.song.id)}
            >
              {entry.song.title}
            </button>
          );
        })}
      </div>
      {selectedSong ? (
        <div className="year-explore-library">
          <header className="shelf-head">
            <h3>{selectedSong.song.title}</h3>
            <p>{selectedVideos.length} 本</p>
          </header>
          {selectedVideos.length === 0 ? (
            <p className="empty">この曲の動画はライブラリにありません。</p>
          ) : (
            <div className="video-grid">
              {selectedVideos.map((video) => {
                const unplayable = blocked.has(video.id);
                const count = watchCounts[video.id] ?? 0;
                return (
                  <VideoCard
                    key={video.id}
                    video={video}
                    tagging={videoTags[video.id]}
                    meta={unplayable ? "埋込不可" : count > 0 ? `視聴 ${count} 回` : undefined}
                    onOpen={() => {
                      if (!unplayable) onPlay(video);
                    }}
                  />
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <p className="year-explore-hint">曲を選ぶと、その曲の動画が並びます。</p>
      )}
    </div>
  );
}
