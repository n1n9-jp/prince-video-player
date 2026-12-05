import type { ReactNode } from "react";
import type { Video } from "../storage/types";

type Props = {
  videoIds: string[];
  videos: Record<string, Video>;
  watchCounts: Record<string, number>;
  currentVideoId: string | null;
  /** Shown instead of the list while `videoIds` is empty. */
  emptyHint: string;
  onPlay: (videoId: string) => void;
  /** Controls placed at the right of each row, e.g. move and remove buttons. */
  renderRowActions?: (video: Video, videoId: string, index: number) => ReactNode;
};

export function PlaylistQueue({
  videoIds,
  videos,
  watchCounts,
  currentVideoId,
  emptyHint,
  onPlay,
  renderRowActions,
}: Props) {
  if (videoIds.length === 0) return <p className="empty">{emptyHint}</p>;

  return (
    <ol className="queue">
      {videoIds.map((id, index) => {
        const video = videos[id];
        if (!video) return null;
        const count = watchCounts[id] ?? 0;
        const current = id === currentVideoId;
        return (
          <li key={id} className={current ? "current" : undefined} aria-current={current ? "true" : undefined}>
            <button type="button" className="queue-main" onClick={() => onPlay(id)}>
              <span className="idx">{index + 1}</span>
              <img src={video.thumbnailUrl} alt="" loading="lazy" decoding="async" />
              <span className="queue-copy">
                <strong>{video.title}</strong>
                <span>
                  {video.channelTitle}
                  {count > 0 ? ` · 視聴 ${count}` : ""}
                </span>
              </span>
            </button>
            {renderRowActions?.(video, id, index)}
          </li>
        );
      })}
    </ol>
  );
}
