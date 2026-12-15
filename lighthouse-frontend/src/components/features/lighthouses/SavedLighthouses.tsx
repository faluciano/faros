import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../../../hooks/useAuth";
import type { Lighthouse } from "../../../types";
import {
  addToWishlist,
  restoreWishlist,
  addVisitedLighthouse,
  getLighthouseMapData,
  getVisitedLighthouses,
  getWishlist,
  removeFromWishlist,
  removeVisitedLighthouse,
} from "../../../utils/api";
import PageState from "../../layout/PageState";
import LighthouseList from "./LighthouseList";
import {
  insertLighthouseAt,
  type CollectionFeedback,
  type CollectionType,
} from "./collectionUtils.ts";
import { CATALOG_TOTAL_FALLBACK } from "./countryCatalog.ts";

const COLLECTIONS = {
  visited: {
    load: getVisitedLighthouses,
    add: addVisitedLighthouse,
    remove: removeVisitedLighthouse,
    eyebrow: "Your log",
    title: "Your Visited Lighthouses",
    collectionLabel: "your visited log",
    signedOutTitle: "Sign in to view your lighthouse log",
    loadingTitle: "Loading your lighthouse log...",
    errorTitle: "Couldn't load your lighthouse log",
    emptyTitle: "No lighthouses logged yet",
    emptyMessage:
      "You haven't visited any lighthouses yet. Explore the map to mark your first beacon as visited and start tracking country progress and milestones.",
    otherCollectionLink: { to: "/wishlist", label: "View your wishlist" },
  },
  wishlist: {
    load: getWishlist,
    add: addToWishlist,
    remove: removeFromWishlist,
    eyebrow: "Trip planner",
    title: "Your Wishlist",
    collectionLabel: "your wishlist",
    signedOutTitle: "Sign in to view your wishlist",
    loadingTitle: "Loading your wishlist...",
    errorTitle: "Couldn't load your wishlist",
    emptyTitle: "Your wishlist is empty",
    emptyMessage:
      "Save lighthouses you hope to visit next. When you make the trip, you can mark them visited right from this list.",
    otherCollectionLink: { to: "/visited", label: "View your visited log" },
  },
} as const;

const getErrorMessage = (error: unknown, fallback: string): string =>
  error instanceof Error && error.message.trim() ? error.message : fallback;

// The visited log and the wishlist share the same layout over different endpoints.
const SavedLighthouses = ({ collection }: { collection: CollectionType }) => {
  const config = COLLECTIONS[collection];
  const { isSignedIn } = useAuth();

  const [lighthouses, setLighthouses] = useState<Lighthouse[]>([]);
  const [catalogTotal, setCatalogTotal] = useState<number>(CATALOG_TOTAL_FALLBACK);
  const [isLoading, setIsLoading] = useState<boolean>(isSignedIn);
  const [loadError, setLoadError] = useState<Error | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [pendingIds, setPendingIds] = useState<Set<string>>(() => new Set());
  const [feedback, setFeedback] = useState<CollectionFeedback | null>(null);

  const isMountedRef = useRef(true);
  const feedbackIdRef = useRef(0);
  const lighthousesRef = useRef<Lighthouse[]>([]);
  const pendingIdsRef = useRef<Set<string>>(new Set());

  lighthousesRef.current = lighthouses;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!isSignedIn) {
      setIsLoading(false);
      setLoadError(null);
      setLighthouses([]);
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    setLoadError(null);

    config
      .load()
      .then((loaded) => {
        if (!cancelled) {
          setLighthouses(loaded);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setLoadError(
            error instanceof Error
              ? error
              : new Error("Failed to load your saved lighthouses."),
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isSignedIn, config, loadAttempt]);

  // Pull the global count from the cached static index for progress stats;
  // fall back quietly if the index fails so saved lighthouses still load.
  useEffect(() => {
    if (!isSignedIn) return;
    let cancelled = false;
    getLighthouseMapData()
      .then((mapData) => {
        if (!cancelled && mapData.features.length > 0) {
          setCatalogTotal(mapData.features.length);
        }
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [isSignedIn]);

  const setItemPending = useCallback((id: string, pending: boolean) => {
    if (!isMountedRef.current) return;
    if (pending) {
      pendingIdsRef.current.add(id);
    } else {
      pendingIdsRef.current.delete(id);
    }
    setPendingIds(new Set(pendingIdsRef.current));
  }, []);

  const showFeedback = useCallback(
    (next: Omit<CollectionFeedback, "id">) => {
      if (!isMountedRef.current) return;
      feedbackIdRef.current += 1;
      setFeedback({ ...next, id: feedbackIdRef.current });
    },
    [],
  );

  const handleRetryLoad = useCallback(() => {
    setLoadAttempt((attempt) => attempt + 1);
  }, []);

  const handleUndoRemove = useCallback(
    async (lighthouse: Lighthouse, originalIndex: number) => {
      if (pendingIdsRef.current.has(lighthouse.id)) return;
      setItemPending(lighthouse.id, true);
      setFeedback((current) =>
        current ? { ...current, isActionPending: true } : current,
      );

      try {
        await config.add(lighthouse.id);
        if (!isMountedRef.current) return;
        setLighthouses((current) =>
          insertLighthouseAt(current, lighthouse, originalIndex),
        );
        showFeedback({
          kind: "success",
          message: `Restored ${lighthouse.name} to ${config.collectionLabel}.`,
        });
      } catch (error: unknown) {
        if (!isMountedRef.current) return;
        showFeedback({
          kind: "error",
          message: `Couldn't restore ${lighthouse.name}: ${getErrorMessage(
            error,
            "Please try again.",
          )}`,
          actionLabel: "Retry",
          actionBusyLabel: "Retrying...",
          onAction: () => handleUndoRemove(lighthouse, originalIndex),
        });
      } finally {
        setItemPending(lighthouse.id, false);
      }
    },
    [config, setItemPending, showFeedback],
  );

  const handleRemove = useCallback(
    async (lighthouse: Lighthouse) => {
      if (pendingIdsRef.current.has(lighthouse.id)) return;
      const originalIndex = lighthousesRef.current.findIndex(
        (item) => item.id === lighthouse.id,
      );
      setItemPending(lighthouse.id, true);

      try {
        await config.remove(lighthouse.id);
        if (!isMountedRef.current) return;
        setLighthouses((current) =>
          current.filter((item) => item.id !== lighthouse.id),
        );
        showFeedback({
          kind: "undo",
          message: `Removed ${lighthouse.name} from ${config.collectionLabel}.`,
          actionLabel: "Undo",
          actionBusyLabel: "Restoring...",
          onAction: () =>
            handleUndoRemove(lighthouse, originalIndex >= 0 ? originalIndex : 0),
        });
      } catch (error: unknown) {
        if (!isMountedRef.current) return;
        showFeedback({
          kind: "error",
          message: `Couldn't remove ${lighthouse.name}: ${getErrorMessage(
            error,
            "Please try again.",
          )}`,
          actionLabel: "Retry",
          actionBusyLabel: "Retrying...",
          onAction: () => handleRemove(lighthouse),
        });
      } finally {
        setItemPending(lighthouse.id, false);
      }
    },
    [config, handleUndoRemove, setItemPending, showFeedback],
  );

  const handleUndoMarkVisited = useCallback(
    async (lighthouse: Lighthouse, originalIndex: number) => {
      if (pendingIdsRef.current.has(lighthouse.id)) return;
      setItemPending(lighthouse.id, true);
      setFeedback((current) =>
        current ? { ...current, isActionPending: true } : current,
      );

      try {
        await restoreWishlist(lighthouse.id);
        if (!isMountedRef.current) return;
        setLighthouses((current) =>
          insertLighthouseAt(current, lighthouse, originalIndex),
        );
        showFeedback({
          kind: "success",
          message: `Moved ${lighthouse.name} back to your wishlist.`,
        });
      } catch (error: unknown) {
        if (!isMountedRef.current) return;
        showFeedback({
          kind: "error",
          message: `Couldn't undo visit for ${lighthouse.name}: ${getErrorMessage(
            error,
            "Please try again.",
          )}`,
          actionLabel: "Retry",
          actionBusyLabel: "Retrying...",
          onAction: () => handleUndoMarkVisited(lighthouse, originalIndex),
        });
      } finally {
        setItemPending(lighthouse.id, false);
      }
    },
    [setItemPending, showFeedback],
  );

  const handleMarkVisited = useCallback(
    async (lighthouse: Lighthouse) => {
      if (collection !== "wishlist" || pendingIdsRef.current.has(lighthouse.id)) {
        return;
      }
      const originalIndex = lighthousesRef.current.findIndex(
        (item) => item.id === lighthouse.id,
      );
      setItemPending(lighthouse.id, true);

      try {
        // POST /user/lighthouses atomically adds to visited and removes from wishlist.
        await addVisitedLighthouse(lighthouse.id);
        if (!isMountedRef.current) return;
        setLighthouses((current) =>
          current.filter((item) => item.id !== lighthouse.id),
        );
        showFeedback({
          kind: "undo",
          message: `Marked ${lighthouse.name} as visited.`,
          link: { to: "/visited", label: "View visited log" },
          actionLabel: "Undo",
          actionBusyLabel: "Undoing...",
          onAction: () =>
            handleUndoMarkVisited(
              lighthouse,
              originalIndex >= 0 ? originalIndex : 0,
            ),
        });
      } catch (error: unknown) {
        if (!isMountedRef.current) return;
        showFeedback({
          kind: "error",
          message: `Couldn't mark ${lighthouse.name} as visited: ${getErrorMessage(
            error,
            "Please try again.",
          )}`,
          actionLabel: "Retry",
          actionBusyLabel: "Retrying...",
          onAction: () => handleMarkVisited(lighthouse),
        });
      } finally {
        setItemPending(lighthouse.id, false);
      }
    },
    [collection, handleUndoMarkVisited, setItemPending, showFeedback],
  );

  const handleDismissFeedback = useCallback(() => {
    setFeedback(null);
  }, []);

  if (!isSignedIn) {
    return <PageState title={config.signedOutTitle} />;
  }
  if (isLoading) {
    return <PageState title={config.loadingTitle} />;
  }
  if (loadError) {
    return (
      <PageState
        title={config.errorTitle}
        message={loadError.message}
        tone="error"
        onRetry={handleRetryLoad}
      />
    );
  }

  return (
    <LighthouseList
      collection={collection}
      lighthouses={lighthouses}
      catalogTotal={catalogTotal}
      onRemove={handleRemove}
      onMarkVisited={collection === "wishlist" ? handleMarkVisited : undefined}
      pendingIds={pendingIds}
      feedback={feedback}
      onDismissFeedback={handleDismissFeedback}
      eyebrow={config.eyebrow}
      title={config.title}
      emptyTitle={config.emptyTitle}
      emptyMessage={config.emptyMessage}
      otherCollectionLink={config.otherCollectionLink}
    />
  );
};

export default SavedLighthouses;
