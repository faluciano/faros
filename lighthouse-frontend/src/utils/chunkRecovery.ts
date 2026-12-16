const CHUNK_RELOAD_KEY = "faros.chunk-reload-at";
const CHUNK_RELOAD_WINDOW_MS = 15_000;

const CHUNK_ERROR_PATTERNS = [
  /failed to fetch dynamically imported module/i,
  /importing a module script failed/i,
  /error loading dynamically imported module/i,
  /loading chunk [\w-]+ failed/i,
  /unable to preload css/i,
];

export interface ReloadStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const isChunkLoadError = (error: unknown): boolean => {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "";
  return CHUNK_ERROR_PATTERNS.some((pattern) => pattern.test(message));
};

// Reloads once when a lazy-loaded chunk goes stale after a new deployment,
// using a short cooldown in sessionStorage to avoid reload loops while offline.
export const tryRecoverStaleChunk = (
  storage: ReloadStorage | null,
  reload: () => void,
  now = Date.now(),
): boolean => {
  if (!storage) {
    return false;
  }

  try {
    const lastAttempt = Number(storage.getItem(CHUNK_RELOAD_KEY) ?? "0");
    if (Number.isFinite(lastAttempt) && lastAttempt > 0 && now - lastAttempt < CHUNK_RELOAD_WINDOW_MS) {
      return false;
    }
    storage.setItem(CHUNK_RELOAD_KEY, String(now));
  } catch {
    return false;
  }

  reload();
  return true;
};
