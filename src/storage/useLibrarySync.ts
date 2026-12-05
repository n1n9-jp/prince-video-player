import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { hydrateState } from "./hydrate";
import { isStarterShaped } from "./parse";
import { pullLibrary, pushLibrary, type PushResult } from "./remoteStore";
import { mergeRemote, type MergeOptions } from "./syncMerge";
import { emptyState, type AppState } from "./types";

export type SyncStatus = "loading" | "ready" | "error";

export const SAVE_DELAY_MS = 400;
export const REFRESH_COOLDOWN_MS = 3000;
export const RETRY_BASE_MS = 5000;
export const RETRY_MAX_MS = 60_000;
export const NOTICE_MS = 8000;

/** A save outcome the user should hear about: the server kept its catalog instead of ours. */
export type SaveNotice = "overridden" | "rejected";
export type SaveState = "saved" | "saving" | "retrying" | "failed" | SaveNotice;
export type SaveStatus = { state: SaveState; message: string | null };

const SAVE_MESSAGES: Record<SaveState, string | null> = {
  saved: null,
  saving: null,
  retrying: "保存できていません。再試行します。",
  failed: "保存できません。ページを再読み込みしてください。",
  overridden: "別の端末の変更を読み込みました。直前の編集は反映されていません。",
  rejected: "サーバーが変更を受け付けなかったため、元に戻しました。",
};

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
  options?: MergeOptions,
): { next: AppState | null; synced: AppState | null } {
  const clean = current === synced;
  const merged = mergeRemote(current, remote, options);
  if (merged === current) return { next: null, synced };
  return { next: merged, synced: clean ? merged : synced };
}

/**
 * Folds the answer to a PUT of `sent` into the latest local state `current`.
 * - 200 with a body: the body is what the server stored. It is folded in like a
 *   refetch, with `sent` as the synced reference, so edits made while the PUT was in
 *   flight stay unsaved and nothing else triggers another save. If the stored dataRev
 *   is above the sent one, the server kept its own catalog: that catalog is taken
 *   whatever the local dataRev says (catalog edits made while the PUT was in flight are
 *   dropped, as the notice "overridden" says) so the next save cannot overwrite it.
 * - 200 without a readable body: `sent` is taken as saved (the old behaviour).
 * - refusal with the server's library (409): the server's catalog is taken whatever
 *   the dataRev says; watch counts take the larger value and local-only fields stay.
 *   Notice "rejected".
 * - anything else (network, 5xx, other 4xx): nothing changes and `failed` is set.
 *   `retryable` says whether sending the same state again may work.
 */
export function foldSaveResult(
  current: AppState,
  sent: AppState,
  synced: AppState | null,
  result: PushResult,
): {
  next: AppState | null;
  synced: AppState | null;
  notice: SaveNotice | null;
  failed: boolean;
  retryable: boolean;
} {
  if (result.ok) {
    if (!result.saved) return { next: null, synced: sent, notice: null, failed: false, retryable: false };
    const overridden = result.saved.dataRev > sent.dataRev;
    const folded = foldRemote(current, result.saved, sent, overridden ? { catalog: "remote" } : undefined);
    return { ...folded, notice: overridden ? "overridden" : null, failed: false, retryable: false };
  }
  if (result.kept) {
    const folded = foldRemote(current, result.kept, sent, { catalog: "remote" });
    return { ...folded, notice: "rejected", failed: false, retryable: false };
  }
  return { next: null, synced, notice: null, failed: true, retryable: result.retryable };
}

/** Wait before the n-th consecutive retry (n >= 1): 5 s, doubling, at most 60 s. */
export function retryDelay(failures: number): number {
  const n = Math.max(1, failures);
  return Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** (n - 1));
}

/**
 * What to show about saving. A save that is being retried outranks one that cannot be
 * saved (`rejectedSave`, kept until a save succeeds), which outranks a notice, which
 * outranks an ordinary save.
 */
export function saveStatus(input: {
  saving: boolean;
  failures: number;
  notice: SaveNotice | null;
  rejectedSave?: boolean;
}): SaveStatus {
  const state: SaveState =
    input.failures > 0
      ? "retrying"
      : input.rejectedSave
        ? "failed"
        : input.notice
          ? input.notice
          : input.saving
            ? "saving"
            : "saved";
  return { state, message: SAVE_MESSAGES[state] };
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
  save: SaveStatus;
} {
  const [status, setStatus] = useState<SyncStatus>("loading");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [saveTick, setSaveTick] = useState(0);
  const [saveView, setSaveView] = useState<{
    saving: boolean;
    failures: number;
    notice: SaveNotice | null;
    rejectedSave: boolean;
  }>({
    saving: false,
    failures: 0,
    notice: null,
    rejectedSave: false,
  });

  const statusRef = useRef<SyncStatus>("loading");
  const replaceRef = useRef(replace);
  replaceRef.current = replace;
  /** The state known to match the server (adopted from it, or successfully PUT). */
  const syncedRef = useRef<AppState | null>(null);
  const savingRef = useRef<Promise<void> | null>(null);
  const refreshingRef = useRef(false);
  const lastRefreshRef = useRef<number | null>(null);
  const failuresRef = useRef(0);
  const retryTimerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const saveRef = useRef<() => Promise<void>>(() => Promise.resolve());

  function adopt(next: AppState) {
    syncedRef.current = next;
    replaceRef.current(next);
  }

  function clearTimer(ref: { current: number | null }) {
    if (ref.current !== null) window.clearTimeout(ref.current);
    ref.current = null;
  }

  function stopRetrying() {
    clearTimer(retryTimerRef);
    if (failuresRef.current === 0) return;
    failuresRef.current = 0;
    setSaveView((v) => ({ ...v, failures: 0 }));
  }

  function showNotice(notice: SaveNotice | null) {
    clearTimer(noticeTimerRef);
    setSaveView((v) => (v.notice === notice ? v : { ...v, notice }));
    if (!notice) return;
    noticeTimerRef.current = window.setTimeout(() => {
      noticeTimerRef.current = null;
      setSaveView((v) => ({ ...v, notice: null }));
    }, NOTICE_MS);
  }

  /** PUTs the latest state if it has unsaved changes. Never runs two PUTs at once. */
  const save = useCallback((): Promise<void> => {
    if (savingRef.current) return savingRef.current;
    const sent = stateRef.current;
    if (!hasUnsavedChanges(sent, syncedRef.current)) {
      // Nothing left to save (e.g. a pending retry whose changes were saved meanwhile).
      stopRetrying();
      return Promise.resolve();
    }
    setSaveView((v) => (v.saving ? v : { ...v, saving: true }));
    const run = pushLibrary(sent).then((result) => {
      savingRef.current = null;
      const outcome = foldSaveResult(stateRef.current, sent, syncedRef.current, result);
      syncedRef.current = outcome.synced;
      if (outcome.next) replaceRef.current(outcome.next);
      setSaveView((v) => ({ ...v, saving: false }));
      if (outcome.failed && !outcome.retryable) {
        // Sending the same state again cannot work: no retry timer. The message stays
        // until a save succeeds; a new edit is still saved as usual.
        stopRetrying();
        setSaveView((v) => (v.rejectedSave ? v : { ...v, rejectedSave: true }));
      } else if (outcome.failed) {
        failuresRef.current += 1;
        const failures = failuresRef.current;
        setSaveView((v) => ({ ...v, failures }));
        clearTimer(retryTimerRef);
        retryTimerRef.current = window.setTimeout(() => {
          retryTimerRef.current = null;
          void saveRef.current();
        }, retryDelay(failures));
      } else {
        stopRetrying();
        setSaveView((v) => (v.rejectedSave ? { ...v, rejectedSave: false } : v));
        showNotice(outcome.notice);
      }
      // State changed while the PUT was in flight: decide again.
      if (stateRef.current !== sent) setSaveTick((t) => t + 1);
    });
    savingRef.current = run;
    return run;
  }, [stateRef]);
  saveRef.current = save;

  // Drop pending timers on unmount.
  useEffect(
    () => () => {
      clearTimer(retryTimerRef);
      clearTimer(noticeTimerRef);
    },
    [],
  );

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

  return { status, retry, save: saveStatus(saveView) };
}
