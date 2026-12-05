import { useState } from "react";
import { AddPanel } from "../components/AddPanel";
import { EditTabs, panelId, tabId, type EditTab } from "../components/EditTabs";
import { LibraryPanel } from "../components/LibraryPanel";
import { EditPlaylistPanel } from "../components/EditPlaylistPanel";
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
  onPlayFromPlaylist: (playlistId: string, videoId: string) => void;
  // adding videos
  onSearch: (query: string) => Promise<void>;
  onAddByInput: (input: string) => Promise<void>;
  onAddChannel: (input: string) => Promise<string>;
  onAddToLibrary: (video: Video) => void;
  // library list: plays that one video only, without adding it to a playlist
  onPlayLibraryVideo: (video: Video) => void;
  // YouTube search results: adds the video to the library (not to a playlist) and plays it once
  onPlaySearchResult: (video: Video) => void;
  onAddToPlaylist: (videoId: string) => void;
  onRemoveFromLibrary: (videoId: string) => void;
  onClearUnplayable: (videoId: string) => void;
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

type EditTabId = "library" | "playlist" | "add";

const TABS: EditTab<EditTabId>[] = [
  { id: "library", label: "ライブラリ" },
  { id: "playlist", label: "プレイリスト" },
  { id: "add", label: "追加" },
];

const ID_PREFIX = "edit";

export function LibraryPage({ active, library, derived, search, actions }: Props) {
  const [tab, setTab] = useState<EditTabId>("library");

  // Every panel stays mounted (only hidden) so typed text, filters and search results survive a tab switch.
  function panelProps(id: EditTabId) {
    return {
      id: panelId(ID_PREFIX, id),
      role: "tabpanel" as const,
      "aria-labelledby": tabId(ID_PREFIX, id),
      hidden: tab !== id,
      // Each panel opens with a heading or hint, not a control, so make the panel itself reachable by Tab.
      tabIndex: 0,
    };
  }

  // The button that triggers this sits in a panel that is about to be hidden; hand focus to the tab so it is not lost.
  function openTab(id: EditTabId) {
    setTab(id);
    document.getElementById(tabId(ID_PREFIX, id))?.focus();
  }

  return (
    <div className="library-page" hidden={!active}>
      <EditTabs tabs={TABS} value={tab} onChange={setTab} idPrefix={ID_PREFIX} label="編集の区画" />
      <div {...panelProps("library")}>
        <LibraryPanel
          videos={derived.libraryVideos}
          playlists={library.playlists}
          activePlaylistId={library.activePlaylistId}
          playlistIds={derived.playlistIds}
          unplayableIds={library.unplayableIds}
          watchCounts={library.watchCounts}
          videoTags={library.videoTags}
          onSelectPlaylist={actions.onSelectPlaylist}
          onOpenPlaylistTab={() => openTab("playlist")}
          onPlay={actions.onPlayLibraryVideo}
          onAddToPlaylist={actions.onAddToPlaylist}
          onRemoveFromLibrary={actions.onRemoveFromLibrary}
          onClearUnplayable={actions.onClearUnplayable}
          onAddSongTag={actions.onAddSongTag}
          onRemoveSongTag={actions.onRemoveSongTag}
        />
      </div>
      <div {...panelProps("playlist")}>
        <EditPlaylistPanel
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
      </div>
      <div {...panelProps("add")}>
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
          onPlay={actions.onPlaySearchResult}
        />
      </div>
    </div>
  );
}
