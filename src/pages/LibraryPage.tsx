import { AddPanel } from "../components/AddPanel";
import { LibraryPanel } from "../components/LibraryPanel";
import { PlaylistPanel } from "../components/PlaylistPanel";
import type { AppState, Video } from "../storage/types";

export type SearchView = {
  results: Video[];
  searched: boolean;
  error: string | null;
  busy: boolean;
};

/** Values derived from the library, computed once by the owner. */
export type LibraryDerived = {
  libraryIds: Set<string>;
  libraryVideos: Video[];
  playlistIds: Set<string>;
};

export type LibraryActions = {
  // playlist editing
  onSelectPlaylist: (id: string) => void;
  onCreatePlaylist: () => void;
  onMovePlaylist: (direction: -1 | 1) => void;
  onRenamePlaylist: (name: string) => void;
  onDeletePlaylist: () => void;
  onMoveInPlaylist: (index: number, direction: -1 | 1) => void;
  onRemoveFromPlaylist: (videoId: string) => void;
  onPlayFromPlaylist: (videoId: string) => void;
  // adding videos
  onSearch: (query: string) => Promise<void>;
  onAddByInput: (input: string) => Promise<void>;
  onAddChannel: (input: string) => Promise<string>;
  onAddToLibrary: (video: Video) => void;
  // library list
  onPlay: (video: Video) => void;
  onAddToPlaylist: (videoId: string) => void;
  onRemoveFromLibrary: (videoId: string) => void;
  onAddSongTag: (videoId: string, songId: string) => void;
  onRemoveSongTag: (videoId: string, songId: string) => void;
};

type Props = {
  active: boolean;
  library: AppState;
  derived: LibraryDerived;
  search: SearchView;
  actions: LibraryActions;
};

export function LibraryPage({ active, library, derived, search, actions }: Props) {
  return (
    <div className="library-page" hidden={!active}>
      <PlaylistPanel
        variant="edit"
        playlists={library.playlists}
        activePlaylistId={library.activePlaylistId}
        videos={library.videos}
        watchCounts={library.watchCounts}
        currentVideoId={library.currentVideoId}
        onSelectPlaylist={actions.onSelectPlaylist}
        onCreatePlaylist={actions.onCreatePlaylist}
        onMovePlaylist={actions.onMovePlaylist}
        onRenamePlaylist={actions.onRenamePlaylist}
        onDeletePlaylist={actions.onDeletePlaylist}
        onMove={actions.onMoveInPlaylist}
        onRemove={actions.onRemoveFromPlaylist}
        onPlay={actions.onPlayFromPlaylist}
      />
      <AddPanel
        libraryIds={derived.libraryIds}
        results={search.results}
        searched={search.searched}
        searchError={search.error}
        searchBusy={search.busy}
        onSearch={actions.onSearch}
        onAddByInput={actions.onAddByInput}
        onAddChannel={actions.onAddChannel}
        onAddToLibrary={actions.onAddToLibrary}
        onPlay={actions.onPlay}
      />
      <LibraryPanel
        videos={derived.libraryVideos}
        playlistIds={derived.playlistIds}
        unplayableIds={library.unplayableIds}
        watchCounts={library.watchCounts}
        videoTags={library.videoTags}
        onPlay={actions.onPlay}
        onAddToPlaylist={actions.onAddToPlaylist}
        onRemoveFromLibrary={actions.onRemoveFromLibrary}
        onAddSongTag={actions.onAddSongTag}
        onRemoveSongTag={actions.onRemoveSongTag}
      />
    </div>
  );
}
