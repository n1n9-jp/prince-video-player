import type { Video } from "../storage/types";
import { QuotaExceededError, isQuotaExceeded, youtubeErrorMessage, type YoutubeErrorBody } from "./apiError";
import { keepCueable } from "./iframePlayer";
import { parseChannelRef, type ChannelRef } from "./parse";
import { getCachedSearch, putCachedSearch } from "./searchCache";

export { parseVideoId } from "./parse";

const YOUTUBE_API_BASE = "/api/youtube";

const localApiKey = import.meta.env?.DEV ? (import.meta.env.VITE_YOUTUBE_API_KEY?.trim() ?? "") : "";

function hasLocalApiKey(): boolean {
  return localApiKey.length > 0;
}

let configuredCache: boolean | null = hasLocalApiKey() ? true : null;
let configuredInflight: Promise<boolean> | null = null;

export async function youtubeConfigured(): Promise<boolean> {
  if (hasLocalApiKey()) return true;
  if (configuredCache !== null) return configuredCache;
  if (!configuredInflight) {
    configuredInflight = fetch(`${YOUTUBE_API_BASE}/status`)
      .then(async (res) => {
        if (!res.ok) return false;
        const body = (await res.json()) as { configured?: boolean };
        return Boolean(body.configured);
      })
      .catch(() => false)
      .then((value) => {
        configuredCache = value;
        return value;
      });
  }
  return configuredInflight;
}

async function fetchYoutube(resource: string, params: Record<string, string>): Promise<unknown> {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) search.set(key, value);
  }

  if (hasLocalApiKey()) {
    search.set("key", localApiKey);
    return fetchJson(`https://www.googleapis.com/youtube/v3/${resource}?${search.toString()}`);
  }
  return fetchJson(`${YOUTUBE_API_BASE}/${resource}?${search.toString()}`);
}

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url);
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok) {
    const parsed = (body && typeof body === "object" ? body : {}) as YoutubeErrorBody;
    if (isQuotaExceeded(res.status, parsed)) throw new QuotaExceededError();
    throw new Error(youtubeErrorMessage(parsed, res.status, "YouTube API の呼び出しに失敗しました"));
  }
  return body;
}

function thumbnailUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;
}

function cacheKey(query: string): string {
  return query.trim().replace(/\s+/g, " ").toLowerCase();
}

type SearchItem = {
  id?: { videoId?: string };
  snippet?: {
    title?: string;
    channelTitle?: string;
    thumbnails?: { medium?: { url?: string }; default?: { url?: string } };
  };
};

function videoFromSearchItem(item: SearchItem): Video | null {
  const id = item.id?.videoId;
  if (!id) return null;
  return {
    id,
    title: item.snippet?.title ?? id,
    channelTitle: item.snippet?.channelTitle ?? "",
    thumbnailUrl: item.snippet?.thumbnails?.medium?.url ?? item.snippet?.thumbnails?.default?.url ?? thumbnailUrl(id),
  };
}

function looksUnembeddable(video: Video): boolean {
  const title = video.title;
  const channel = video.channelTitle.trim().toLowerCase();
  if (/\bOfficial\s+(Music\s+)?Video\b/i.test(title)) return true;
  if (/\bVEVO\b/i.test(title) || channel.endsWith("vevo")) return true;
  if (channel === "prince" || channel.endsWith(" - topic")) return true;
  return false;
}

function mergeVideos(lists: Video[][]): Video[] {
  const seen = new Set<string>();
  const merged: Video[] = [];
  for (const list of lists) {
    for (const video of list) {
      if (seen.has(video.id)) continue;
      seen.add(video.id);
      merged.push(video);
    }
  }
  return merged;
}

type SearchPage = {
  videos: Video[];
  nextPageToken?: string;
};

async function searchPage(query: string, pageToken?: string): Promise<SearchPage> {
  const params: Record<string, string> = {
    part: "snippet",
    type: "video",
    videoEmbeddable: "true",
    videoSyndicated: "true",
    maxResults: "50",
    q: query,
  };
  if (pageToken) params.pageToken = pageToken;
  const body = (await fetchYoutube("search", params)) as {
    items?: SearchItem[];
    nextPageToken?: string;
  };
  return {
    videos: (body.items ?? []).map(videoFromSearchItem).filter((v): v is Video => v !== null),
    nextPageToken: body.nextPageToken,
  };
}

type Ingested = {
  videos: Video[];
  /** 埋め込み可否を確認できなかった動画があった。 */
  unverified: boolean;
};

async function ingest(raw: Video[], seen: Set<string>): Promise<Ingested> {
  const fresh = raw.filter((video) => !looksUnembeddable(video) && !seen.has(video.id));
  for (const video of fresh) seen.add(video.id);
  const checked = await keepEmbeddable(fresh);
  return { videos: await keepCueable(checked.videos), unverified: checked.unverified };
}

type Collected = {
  videos: Video[];
  /** 確認できなかった動画を含むため、検索キャッシュに保存してはならない。 */
  unverified: boolean;
};

async function collectPlayable(query: string): Promise<Collected> {
  const seen = new Set<string>();
  const first = await searchPage(query);
  const firstIngested = await ingest(first.videos, seen);
  let videos = firstIngested.videos;
  let unverified = firstIngested.unverified;
  if (videos.length < 12 && first.nextPageToken) {
    const second = await searchPage(query, first.nextPageToken);
    const ingested = await ingest(second.videos, seen);
    videos = mergeVideos([videos, ingested.videos]);
    unverified = unverified || ingested.unverified;
  }
  const liveQuery = `${query} live`;
  if (videos.length < 12 && cacheKey(liveQuery) !== cacheKey(query)) {
    const live = await searchPage(liveQuery);
    const ingested = await ingest(live.videos, seen);
    videos = mergeVideos([videos, ingested.videos]);
    unverified = unverified || ingested.unverified;
  }
  return { videos, unverified };
}

export async function searchVideos(query: string, unplayableIds: string[] = []): Promise<Video[]> {
  const key = cacheKey(query);
  if (!key) return [];
  const cached = getCachedSearch(key);
  const blocked = new Set(unplayableIds);
  if (cached) return cached.filter((video) => !blocked.has(video.id));

  const { videos, unverified } = await collectPlayable(query.trim());
  // 0 件は一時的な失敗や確認漏れの可能性があるため保存せず、次回また問い合わせる。
  // 確認できなかった動画を含む結果も、一時的な失敗を有効期間のあいだ使い続けないよう保存しない。
  if (videos.length > 0 && !unverified) putCachedSearch(key, videos);
  return videos.filter((video) => !blocked.has(video.id));
}

type StatusItem = {
  id?: string;
  status?: { embeddable?: boolean };
};

type EmbeddableCheck = {
  videos: Video[];
  /** 確認の呼び出しが失敗し、確認しないまま残した動画があった。 */
  unverified: boolean;
};

async function keepEmbeddable(videos: Video[]): Promise<EmbeddableCheck> {
  if (videos.length === 0) return { videos, unverified: false };
  const kept: Video[] = [];
  let unverified = false;
  for (let i = 0; i < videos.length; i += 50) {
    const group = videos.slice(i, i + 50);
    try {
      const body = (await fetchYoutube("videos", {
        part: "status",
        id: group.map((video) => video.id).join(","),
      })) as { items?: StatusItem[] };
      const allowed = new Set(
        (body.items ?? []).filter((item) => item.id && item.status?.embeddable).map((item) => item.id as string),
      );
      kept.push(...group.filter((video) => allowed.has(video.id)));
    } catch (err) {
      // 割り当て超過は握りつぶさない。確認していない動画が検索結果としてキャッシュされるのを防ぐ。
      if (err instanceof QuotaExceededError) throw err;
      // 確認できなかった動画は残す（再生時のエラー処理が埋め込み不可を検出する）が、呼び出し元へ知らせる。
      unverified = true;
      kept.push(...group);
    }
  }
  return { videos: kept, unverified };
}

type VideosListItem = {
  id?: string;
  snippet?: {
    title?: string;
    channelTitle?: string;
    thumbnails?: { medium?: { url?: string }; default?: { url?: string } };
  };
};

export async function fetchVideoById(videoId: string): Promise<Video> {
  const fallback: Video = {
    id: videoId,
    title: videoId,
    channelTitle: "",
    thumbnailUrl: thumbnailUrl(videoId),
  };
  let body: { items?: (VideosListItem & { status?: { embeddable?: boolean } })[] };
  try {
    body = (await fetchYoutube("videos", {
      part: "snippet,status",
      id: videoId,
    })) as { items?: (VideosListItem & { status?: { embeddable?: boolean } })[] };
  } catch {
    return fallback;
  }
  const item = body.items?.[0];
  if (!item?.id) return fallback;
  if (item.status && item.status.embeddable === false) {
    throw new Error("この動画は YouTube 側で埋め込み再生が禁止されています。");
  }
  return {
    id: item.id,
    title: item.snippet?.title ?? item.id,
    channelTitle: item.snippet?.channelTitle ?? "",
    thumbnailUrl:
      item.snippet?.thumbnails?.medium?.url ?? item.snippet?.thumbnails?.default?.url ?? thumbnailUrl(item.id),
  };
}

type ChannelListItem = {
  snippet?: { title?: string };
  contentDetails?: { relatedPlaylists?: { uploads?: string } };
};

async function resolveUploads(ref: ChannelRef): Promise<{ title: string; uploadsId: string }> {
  const params: Record<string, string> = { part: "snippet,contentDetails" };
  if (ref.type === "id") params.id = ref.value;
  if (ref.type === "handle") params.forHandle = ref.value;
  if (ref.type === "username") params.forUsername = ref.value;

  const body = (await fetchYoutube("channels", params)) as { items?: ChannelListItem[] };
  const channel = body.items?.[0];
  const uploadsId = channel?.contentDetails?.relatedPlaylists?.uploads;
  if (!uploadsId) {
    throw new Error("チャンネルが見つかりません。URL・@handle・チャンネルIDを確認してください。");
  }
  return { title: channel?.snippet?.title ?? "チャンネル", uploadsId };
}

type PlaylistItem = {
  snippet?: {
    title?: string;
    channelTitle?: string;
    thumbnails?: { medium?: { url?: string }; default?: { url?: string } };
    resourceId?: { kind?: string; videoId?: string };
  };
};

function videoFromPlaylistItem(item: PlaylistItem): Video | null {
  const id = item.snippet?.resourceId?.videoId;
  const title = item.snippet?.title ?? "";
  if (!id) return null;
  if (/^(Private|Deleted) video$/i.test(title)) return null;
  return {
    id,
    title: title || id,
    channelTitle: item.snippet?.channelTitle ?? "",
    thumbnailUrl: item.snippet?.thumbnails?.medium?.url ?? item.snippet?.thumbnails?.default?.url ?? thumbnailUrl(id),
  };
}

async function listUploads(uploadsId: string): Promise<Video[]> {
  const videos: Video[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < 100; page += 1) {
    const params: Record<string, string> = {
      part: "snippet",
      playlistId: uploadsId,
      maxResults: "50",
    };
    if (pageToken) params.pageToken = pageToken;
    const body = (await fetchYoutube("playlistItems", params)) as {
      items?: PlaylistItem[];
      nextPageToken?: string;
    };
    for (const item of body.items ?? []) {
      const video = videoFromPlaylistItem(item);
      if (video) videos.push(video);
    }
    if (!body.nextPageToken) break;
    pageToken = body.nextPageToken;
  }
  return videos;
}

export async function fetchChannelUploads(
  input: string,
  unplayableIds: string[] = [],
): Promise<{ title: string; videos: Video[] }> {
  const ref = parseChannelRef(input);
  if (!ref) {
    throw new Error("チャンネルの URL、@handle、またはチャンネルIDを入力してください。");
  }
  const { title, uploadsId } = await resolveUploads(ref);
  const blocked = new Set(unplayableIds);
  const { videos: embeddable } = await keepEmbeddable(await listUploads(uploadsId));
  const videos = embeddable.filter((video) => !blocked.has(video.id));
  return { title, videos };
}
