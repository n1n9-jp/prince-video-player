import { isStarterShaped, parseState } from "./parse";
import type { AppState } from "./types";

const LIBRARY_API = "https://prince-tube.tokyo-air.workers.dev/api/library";

// On success `saved` is the library the server stored, read from the response body
// (null when nothing was sent or the body is unreadable). The server may store its own
// catalog instead of the one sent (when the sent dataRev is older), so callers must
// fold `saved` back in rather than assume the sent state is what the server has.
// On a refusal (409) `kept` is the server's library; it is null for other failures.
// `retryable` says whether sending the same state again can succeed (see isRetryableStatus).
// `status` is the HTTP status of the refusal, null when no response arrived (network).
export type PushResult =
  | { ok: true; saved: AppState | null }
  | { ok: false; kept: AppState | null; reason: string; retryable: boolean; status: number | null };

/**
 * Whether a failed save is worth sending again. Timeouts (408), rate limits (429) and
 * server errors (5xx) may pass later; any other 4xx (400 unreadable, 413 too large, ...)
 * is about the request itself and fails again the same way.
 */
export function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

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
  if (isStarterShaped(state) && !options?.force) return { ok: true, saved: null };
  try {
    const url = options?.force ? `${LIBRARY_API}?force=1` : LIBRARY_API;
    const res = await fetch(url, {
      method: "PUT",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(state),
    });
    if (res.ok) {
      let saved: AppState | null = null;
      try {
        saved = parseState(await res.json());
      } catch {
        saved = null;
      }
      return { ok: true, saved };
    }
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
    return { ok: false, kept: parseBody(payload), reason, retryable: isRetryableStatus(res.status), status: res.status };
  } catch {
    return { ok: false, kept: null, reason: "network", retryable: true, status: null };
  }
}
