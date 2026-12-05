import { isStarterShaped, parseState } from "./parse";
import type { AppState } from "./types";

const LIBRARY_API = "https://prince-tube.tokyo-air.workers.dev/api/library";

export type PushResult =
  | { ok: true }
  | { ok: false; kept: AppState | null; reason: string };

// "empty" is the server's 404 (nothing stored yet); "error" is anything else that
// did not yield a library, so callers never mistake a failure for an empty library.
export type PullResult =
  | { kind: "ok"; state: AppState }
  | { kind: "empty" }
  | { kind: "error"; reason: string };

function parseBody(raw: unknown): AppState | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  return parseState(record.kept ?? record);
}

export async function pullLibrary(): Promise<PullResult> {
  let res: Response;
  try {
    res = await fetch(LIBRARY_API, { headers: { accept: "application/json" } });
  } catch {
    return { kind: "error", reason: "network" };
  }
  if (res.status === 404) return { kind: "empty" };
  if (!res.ok) return { kind: "error", reason: `load failed (${res.status})` };
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return { kind: "error", reason: "unreadable body" };
  }
  const state = parseState(body);
  return state ? { kind: "ok", state } : { kind: "error", reason: "unreadable body" };
}

export async function pushLibrary(state: AppState, options?: { force?: boolean }): Promise<PushResult> {
  if (isStarterShaped(state) && !options?.force) return { ok: true };
  try {
    const url = options?.force ? `${LIBRARY_API}?force=1` : LIBRARY_API;
    const res = await fetch(url, {
      method: "PUT",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(state),
    });
    if (res.ok) return { ok: true };
    let payload: unknown = null;
    try {
      payload = await res.json();
    } catch {
      payload = null;
    }
    const reason =
      payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string"
        ? payload.error
        : `save failed (${res.status})`;
    return { ok: false, kept: parseBody(payload), reason };
  } catch {
    return { ok: false, kept: null, reason: "network" };
  }
}
