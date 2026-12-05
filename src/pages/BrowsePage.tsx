import { YearExplore } from "../components/YearExplore";
import type { AppState, Video } from "../storage/types";

export type BrowseActions = {
  /** 年パネルのカード。その年（playableIds）を再生の元にして、video から始める。 */
  onPlay: (year: number, playableIds: string[], video: Video) => void;
  onPlaySearchResult: (video: Video) => void;
  onOpenYearPlaylist: (year: number, videoIds: string[]) => void;
  onOpenSavedPlaylist: (id: string) => void;
  /** 選択中の年を知らせる。再生中のキューは変えない。 */
  onYearQueue: (queue: { year: number; videoIds: string[] } | null) => void;
};

type Props = {
  active: boolean;
  library: AppState;
  /** 再生中のキューの元（保存したリストの ID か、年なら `year-<年>`）。再生していなければ null。 */
  playingPlaylistId: string | null;
  actions: BrowseActions;
};

export function BrowsePage({ active, library, playingPlaylistId, actions }: Props) {
  return (
    <div className="browse-page" hidden={!active}>
      <YearExplore
        videos={library.videos}
        videoTags={library.videoTags}
        unplayableIds={library.unplayableIds}
        watchCounts={library.watchCounts}
        savedPlaylists={library.playlists}
        playingPlaylistId={playingPlaylistId}
        onPlay={actions.onPlay}
        onPlaySearchResult={actions.onPlaySearchResult}
        onOpenYearPlaylist={actions.onOpenYearPlaylist}
        onOpenSavedPlaylist={actions.onOpenSavedPlaylist}
        onYearQueue={actions.onYearQueue}
      />
    </div>
  );
}
