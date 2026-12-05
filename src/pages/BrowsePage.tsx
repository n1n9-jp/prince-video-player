import { YearExplore } from "../components/YearExplore";
import type { AppState, Video } from "../storage/types";

export type BrowseActions = {
  onPlay: (video: Video) => void;
  onPlaySearchResult: (video: Video) => void;
  onOpenYearPlaylist: (year: number, videoIds: string[]) => void;
  onOpenSavedPlaylist: (id: string) => void;
  onYearQueue: (queue: { year: number; videoIds: string[] } | null) => void;
  onSelectYear: () => void;
};

type Props = {
  active: boolean;
  library: AppState;
  /** Highlighted playlist: the year queue while it is in use, otherwise the saved active one. */
  activePlaylistId: string | null;
  actions: BrowseActions;
};

export function BrowsePage({ active, library, activePlaylistId, actions }: Props) {
  return (
    <div className="browse-page" hidden={!active}>
      <YearExplore
        videos={library.videos}
        videoTags={library.videoTags}
        unplayableIds={library.unplayableIds}
        watchCounts={library.watchCounts}
        savedPlaylists={library.playlists}
        activePlaylistId={activePlaylistId}
        onPlay={actions.onPlay}
        onPlaySearchResult={actions.onPlaySearchResult}
        onOpenYearPlaylist={actions.onOpenYearPlaylist}
        onOpenSavedPlaylist={actions.onOpenSavedPlaylist}
        onYearQueue={actions.onYearQueue}
        onSelectYear={actions.onSelectYear}
      />
    </div>
  );
}
