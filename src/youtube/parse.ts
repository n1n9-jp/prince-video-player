const VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
const CHANNEL_ID_RE = /^UC[a-zA-Z0-9_-]{22}$/;

export type ChannelRef = { type: "id" | "handle" | "username"; value: string };

export function parseVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (VIDEO_ID_RE.test(trimmed)) return trimmed;
  try {
    const url = new URL(trimmed);
    if (url.hostname === "youtu.be") {
      const id = url.pathname.split("/").filter(Boolean)[0];
      return id && VIDEO_ID_RE.test(id) ? id : null;
    }
    if (url.hostname.endsWith("youtube.com")) {
      const v = url.searchParams.get("v");
      if (v && VIDEO_ID_RE.test(v)) return v;
      const parts = url.pathname.split("/").filter(Boolean);
      if ((parts[0] === "embed" || parts[0] === "shorts" || parts[0] === "live") && parts[1] && VIDEO_ID_RE.test(parts[1])) {
        return parts[1];
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function parseChannelRef(input: string): ChannelRef | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (CHANNEL_ID_RE.test(trimmed)) return { type: "id", value: trimmed };
  if (trimmed.startsWith("@") && trimmed.length > 1) return { type: "handle", value: trimmed };
  try {
    const url = new URL(trimmed);
    if (!url.hostname.endsWith("youtube.com")) return null;
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] === "channel" && parts[1] && CHANNEL_ID_RE.test(parts[1])) {
      return { type: "id", value: parts[1] };
    }
    if (parts[0]?.startsWith("@") && parts[0].length > 1) {
      return { type: "handle", value: parts[0] };
    }
    if (parts[0] === "user" && parts[1]) return { type: "username", value: parts[1] };
    if ((parts[0] === "c" || parts[0] === "handle") && parts[1]) {
      return { type: "handle", value: parts[1].startsWith("@") ? parts[1] : `@${parts[1]}` };
    }
  } catch {
    return null;
  }
  return null;
}
