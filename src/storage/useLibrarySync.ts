import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { hydrateState } from "./hydrate";
import { isStarterShaped } from "./parse";
import { pullLibrary, pushLibrary } from "./remoteStore";
import { mergeRemote } from "./syncMerge";
import { emptyState, type AppState } from "./types";

export type SyncStatus = "loading" | "ready" | "error";

export const SAVE_DELAY_MS = 400;
export const REFRESH_COOLDOWN_MS = 3000;

// ---- Pure decisions (tested in scripts/test-library-sync.ts) ----

/** True when `current` differs from the state known to match the server and may be uploaded. */
export function hasUnsavedChanges(current: AppState, synced: AppState | null): boolean {
  return current !== synced && !isStarterShaped(current);
}

/** A refetch starts only when none is running and the last one began at least the cooldown ago. */
export function shouldRefresh(input: { inFlight: boolean; lastStartedAt: number | null; now: number }): boolean {
  if (input.inFlight) return false;
  return input.lastStartedAt === null || input.now - input.lastStartedAt >= REFRESH_COOLDOWN_MS;
}

/**
 * Folds a refetched library into the latest local state.
 * `next` is null when nothing changes. `synced` is the reference to remember as
 * matching the server: the merged result when there were no unsaved local changes,
 * so a refetch alone never triggers a save; otherwise the previous one, so local
 * changes still get saved.
 */
export function foldRemote(
  current: AppState,
  remote: AppState,
  synced: AppState | null,
): { next: AppState | null; synced: AppState | null } {
  const clean = current === synced;
  const merged = mergeRemote(current, remote);
  if (merged === current) return { next: null, synced };
  return { next: merged, synced: clean ? merged : synced };
}

// ---- Hook ----

type Options = {
  stateRef: RefObject<AppState>;
  state: AppState;
  replace: (next: AppState) => void;
};

export function useLibrarySync({ stateRef, state, replace }: Options): {
  status: SyncStatus;
  retry: () => void;
} {
  const [status, setStatus] = useState<SyncStatus>("loading");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [saveTick, setSaveTick] = useState(0);

  const statusRef = useRef<SyncStatus>("loading");
  const replaceRef = useRef(replace);
  replaceRef.current = replace;
  /** The state known to match the server (adopted from it, or successfully PUT). */
  const syncedRef = useRef<AppState | null>(null);
  const savingRef = useRef<Promise<void> | null>(null);
  const refreshingRef = useRef(false);
  const lastRefreshRef = useRef<number | null>(null);

  function adopt(next: AppState) {
    syncedRef.current = next;
    replaceRef.current(next);
  }

  /** PUTs the latest state if it has unsaved changes. Never runs two PUTs at once. */
  const save = useCallback((): Promise<void> => {
    if (savingRef.current) return savingRef.current;
    const sent = stateRef.current;
    if (!hasUnsavedChanges(sent, syncedRef.current)) return Promise.resolve();
    const run = pushLibrary(sent).then((result) => {
      savingRef.current = null;
      if (result.ok) syncedRef.current = sent;
      else if (result.kept) adopt(hydrateState(result.kept));
      // State changed while the PUT was in flight: decide again.
      if (stateRef.current !== sent) setSaveTick((t) => t + 1);
    });
    savingRef.current = run;
    return run;
  }, [stateRef]);

  // Initial load (and retry).
  useEffect(() => {
    let cancelled = false;
    statusRef.current = "loading";
    setStatus("loading");
    void pullLibrary().then((result) => {
      if (cancelled) return;
      if (result.kind === "error") {
        statusRef.current = "error";
        setStatus("error");
        return;
      }
      adopt(hydrateState(result.kind === "ok" ? result.state : emptyState()));
      statusRef.current = "ready";
      setStatus("ready");
    });
    return () => {
      cancelled = true;
    };
  }, [loadAttempt]);

  // Debounced save when the state moves away from what the server has.
  useEffect(() => {
    if (status !== "ready") return;
    if (!hasUnsavedChanges(state, syncedRef.current)) return;
    const timer = window.setTimeout(() => void save(), SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [status, state, saveTick, save]);

  // Save right away when the page is going away or hidden.
  useEffect(() => {
    if (status !== "ready") return;
    function flush() {
      void save();
    }
    function onVisibility() {
      if (document.visibilityState === "hidden") flush();
    }
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [status, save]);

  // Refetch when the tab comes back, merging into the latest local state.
  useEffect(() => {
    let cancelled = false;

    async function refresh() {
      if (statusRef.current !== "ready") return;
      if (!shouldRefresh({ inFlight: refreshingRef.current, lastStartedAt: lastRefreshRef.current, now: Date.now() })) {
        return;
      }
      refreshingRef.current = true;
      lastRefreshRef.current = Date.now();
      try {
        if (hasUnsavedChanges(stateRef.current, syncedRef.current)) await save();
        const result = await pullLibrary();
        if (cancelled || result.kind !== "ok") return;
        const folded = foldRemote(stateRef.current, result.state, syncedRef.current);
        syncedRef.current = folded.synced;
        if (folded.next) replaceRef.current(folded.next);
      } finally {
        refreshingRef.current = false;
      }
    }

    function onFocus() {
      if (document.visibilityState === "hidden") return;
      void refresh();
    }
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [stateRef, save]);

  const retry = useCallback(() => setLoadAttempt((n) => n + 1), []);

  return { status, retry };
}
