import { lazy, type ComponentType, type LazyExoticComponent } from "react";
import { isChunkLoadError, tryRecoverStaleChunk, type ReloadStorage } from "./chunkRecovery";

const getSessionStorage = (): ReloadStorage | null => {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
};

const recoverInBrowser = (): boolean =>
  typeof window !== "undefined" &&
  tryRecoverStaleChunk(getSessionStorage(), () => window.location.reload());

export const installPreloadErrorRecovery = () => {
  if (typeof window === "undefined") {
    return;
  }
  window.addEventListener("vite:preloadError", (event) => {
    if (recoverInBrowser()) {
      event.preventDefault();
    }
  });
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const lazyWithRetry = <T extends ComponentType<any>>(
  importer: () => Promise<{ default: T }>,
): LazyExoticComponent<T> =>
  lazy(async () => {
    try {
      return await importer();
    } catch (error) {
      if (isChunkLoadError(error) && recoverInBrowser()) {
        // Keep Suspense visible while the browser navigates to the fresh bundle.
        return new Promise<never>(() => undefined);
      }
      throw error;
    }
  });
