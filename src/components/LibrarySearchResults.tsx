import { useState } from "react";
import type { VideoTagging } from "../catalog/types";
import type { Video } from "../storage/types";
import { VideoCard } from "./VideoCard";

const PAGE_SIZE = 60;

type Props = {
  results: Video[];
  videoTags: Record<string, VideoTagging>;
  watchCounts: Record<string, number>;
  onPlay: (video: Video) => void;
};

/** 検索結果。親が検索語を key に渡すので、検索語が変わると表示件数は 60 に戻る。 */
export function LibrarySearchResults({ results, videoTags, watchCounts, onPlay }: Props) {
  const [limit, setLimit] = useState(PAGE_SIZE);
  const shown = results.slice(0, limit);
  const rest = results.length - shown.length;

  return (
    <div className="browse-search-results">
      <header className="shelf-head">
        <h2>検索結果</h2>
        <p>{results.length} 本</p>
      </header>
      {results.length === 0 ? (
        <p className="empty">条件に合う動画がありません。</p>
      ) : (
        <div className="video-grid">
          {shown.map((video) => {
            const count = watchCounts[video.id] ?? 0;
            return (
              <VideoCard
                key={video.id}
                video={video}
                tagging={videoTags[video.id]}
                meta={count > 0 ? `視聴 ${count} 回` : undefined}
                onOpen={() => onPlay(video)}
              />
            );
          })}
        </div>
      )}
      {rest > 0 ? (
        <div className="browse-search-more">
          <button type="button" className="btn-ghost" onClick={() => setLimit((value) => value + PAGE_SIZE)}>
            さらに表示（残り {rest} 本）
          </button>
        </div>
      ) : null}
    </div>
  );
}
