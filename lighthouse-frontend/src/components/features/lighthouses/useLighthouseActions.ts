import { useCallback, useEffect, useRef, useState } from "react";
import {
  addToWishlist,
  addVisitedLighthouse,
  removeFromWishlist,
  removeVisitedLighthouse,
} from "../../../utils/api";
import { formatLighthouseActionError } from "./lighthouseMedia";

export type LighthouseActionType =
  | "visit"
  | "unvisit"
  | "wishlist-add"
  | "wishlist-remove";

export interface ActionFeedback {
  tone: "success" | "warning" | "error";
  message: string;
}

interface UseLighthouseActionsParams {
  lighthouseId: string;
  isAuthenticated: boolean;
  isVisited: boolean;
  isInWishlist: boolean;
  actionsDisabled?: boolean;
  onVisitChange?: (lighthouseId: string, isVisited: boolean) => void;
  onWishlistChange?: (lighthouseId: string, isInWishlist: boolean) => void;
}

interface ConfirmedOverride {
  lighthouseId: string;
  isVisited?: boolean;
  isInWishlist?: boolean;
  baseVisited: boolean;
  baseWishlist: boolean;
}

interface ScopedFeedback extends ActionFeedback {
  lighthouseId: string;
}

const SUCCESS_FEEDBACK_MS = 3500;

export const useLighthouseActions = ({
  lighthouseId,
  isAuthenticated,
  isVisited: propIsVisited,
  isInWishlist: propIsInWishlist,
  actionsDisabled = false,
  onVisitChange,
  onWishlistChange,
}: UseLighthouseActionsParams) => {
  const [pendingAction, setPendingAction] = useState<{
    lighthouseId: string;
    type: LighthouseActionType;
  } | null>(null);
  const [override, setOverride] = useState<ConfirmedOverride | null>(null);
  const [scopedFeedback, setScopedFeedback] = useState<ScopedFeedback | null>(null);

  const mountedRef = useRef(true);
  const activeIdRef = useRef(lighthouseId);
  activeIdRef.current = lighthouseId;
  // Synchronous per-lighthouse lock prevents double-clicks and concurrent
  // visit + wishlist mutations before React flushes disabled button state.
  const inFlightIdsRef = useRef<Set<string>>(new Set());
  const feedbackTimerRef = useRef<number | null>(null);

  const clearFeedbackTimer = useCallback(() => {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearFeedbackTimer();
    };
  }, [clearFeedbackTimer]);

  useEffect(() => {
    clearFeedbackTimer();
    setOverride(null);
    setScopedFeedback(null);
  }, [lighthouseId, clearFeedbackTimer]);

  const showFeedback = useCallback(
    (targetId: string, tone: ActionFeedback["tone"], message: string) => {
      if (!mountedRef.current || activeIdRef.current !== targetId) {
        return;
      }
      clearFeedbackTimer();
      setScopedFeedback({ lighthouseId: targetId, tone, message });
      if (tone === "success") {
        feedbackTimerRef.current = window.setTimeout(() => {
          feedbackTimerRef.current = null;
          if (mountedRef.current && activeIdRef.current === targetId) {
            setScopedFeedback((current) =>
              current?.lighthouseId === targetId && current.tone === "success"
                ? null
                : current,
            );
          }
        }, SUCCESS_FEEDBACK_MS);
      }
    },
    [clearFeedbackTimer],
  );

  const dismissFeedback = useCallback(() => {
    clearFeedbackTimer();
    setScopedFeedback(null);
  }, [clearFeedbackTimer]);

  // Always follow incoming props as soon as they update; the local override
  // only bridges callers that do not pass state back via onVisitChange /
  // onWishlistChange, and is invalidated automatically on any prop change.
  const effectiveVisited =
    override &&
    override.lighthouseId === lighthouseId &&
    override.isVisited !== undefined &&
    override.baseVisited === propIsVisited
      ? override.isVisited
      : propIsVisited;

  const rawWishlist =
    override &&
    override.lighthouseId === lighthouseId &&
    override.isInWishlist !== undefined &&
    override.baseWishlist === propIsInWishlist
      ? override.isInWishlist
      : propIsInWishlist;

  // Server invariant: a visited lighthouse is never on the wishlist.
  const effectiveWishlist = effectiveVisited ? false : rawWishlist;

  const activePendingAction =
    pendingAction?.lighthouseId === lighthouseId ? pendingAction.type : null;
  const isBusy = activePendingAction !== null;
  const isDisabled = isBusy || actionsDisabled;
  const feedback: ActionFeedback | null =
    scopedFeedback && scopedFeedback.lighthouseId === lighthouseId
      ? { tone: scopedFeedback.tone, message: scopedFeedback.message }
      : null;

  const toggleVisit = useCallback(async () => {
    const targetId = lighthouseId;
    if (!isAuthenticated || actionsDisabled || inFlightIdsRef.current.has(targetId)) {
      return;
    }

    const nextVisited = !effectiveVisited;
    const wasInWishlist = effectiveWishlist;
    const actionType: LighthouseActionType = nextVisited ? "visit" : "unvisit";

    inFlightIdsRef.current.add(targetId);
    clearFeedbackTimer();
    setScopedFeedback(null);
    setPendingAction({ lighthouseId: targetId, type: actionType });

    try {
      if (nextVisited) {
        await addVisitedLighthouse(targetId);
      } else {
        await removeVisitedLighthouse(targetId);
      }

      onVisitChange?.(targetId, nextVisited);

      if (mountedRef.current && activeIdRef.current === targetId) {
        setOverride({
          lighthouseId: targetId,
          isVisited: nextVisited,
          isInWishlist: nextVisited ? false : effectiveWishlist,
          baseVisited: propIsVisited,
          baseWishlist: propIsInWishlist,
        });
        showFeedback(
          targetId,
          "success",
          nextVisited
            ? wasInWishlist
              ? "Marked as visited and removed from wishlist."
              : "Marked as visited."
            : "Removed from visited.",
        );
      }
    } catch (error) {
      console.error("Error updating visit status:", error);
      const { message } = formatLighthouseActionError(
        error,
        nextVisited
          ? "Couldn't mark this lighthouse as visited. Please try again."
          : "Couldn't remove this lighthouse from visited. Please try again.",
      );
      showFeedback(targetId, "error", message);
    } finally {
      inFlightIdsRef.current.delete(targetId);
      if (mountedRef.current) {
        setPendingAction((current) =>
          current?.lighthouseId === targetId ? null : current,
        );
      }
    }
  }, [
    lighthouseId,
    isAuthenticated,
    actionsDisabled,
    effectiveVisited,
    effectiveWishlist,
    propIsVisited,
    propIsInWishlist,
    onVisitChange,
    clearFeedbackTimer,
    showFeedback,
  ]);

  const toggleWishlist = useCallback(async () => {
    const targetId = lighthouseId;
    if (
      !isAuthenticated ||
      actionsDisabled ||
      effectiveVisited ||
      inFlightIdsRef.current.has(targetId)
    ) {
      return;
    }

    const nextWishlist = !effectiveWishlist;
    const actionType: LighthouseActionType = nextWishlist
      ? "wishlist-add"
      : "wishlist-remove";

    inFlightIdsRef.current.add(targetId);
    clearFeedbackTimer();
    setScopedFeedback(null);
    setPendingAction({ lighthouseId: targetId, type: actionType });

    try {
      if (nextWishlist) {
        await addToWishlist(targetId);
      } else {
        await removeFromWishlist(targetId);
      }

      onWishlistChange?.(targetId, nextWishlist);

      if (mountedRef.current && activeIdRef.current === targetId) {
        setOverride({
          lighthouseId: targetId,
          isVisited: effectiveVisited,
          isInWishlist: nextWishlist,
          baseVisited: propIsVisited,
          baseWishlist: propIsInWishlist,
        });
        showFeedback(
          targetId,
          "success",
          nextWishlist ? "Added to wishlist." : "Removed from wishlist.",
        );
      }
    } catch (error) {
      console.error("Error updating wishlist status:", error);
      const { message, isAlreadyVisitedConflict } = formatLighthouseActionError(
        error,
        nextWishlist
          ? "Couldn't add this lighthouse to your wishlist. Please try again."
          : "Couldn't remove this lighthouse from your wishlist. Please try again.",
      );

      if (isAlreadyVisitedConflict) {
        onVisitChange?.(targetId, true);
        if (mountedRef.current && activeIdRef.current === targetId) {
          setOverride({
            lighthouseId: targetId,
            isVisited: true,
            isInWishlist: false,
            baseVisited: propIsVisited,
            baseWishlist: propIsInWishlist,
          });
        }
        showFeedback(targetId, "warning", message);
      } else {
        showFeedback(targetId, "error", message);
      }
    } finally {
      inFlightIdsRef.current.delete(targetId);
      if (mountedRef.current) {
        setPendingAction((current) =>
          current?.lighthouseId === targetId ? null : current,
        );
      }
    }
  }, [
    lighthouseId,
    isAuthenticated,
    actionsDisabled,
    effectiveVisited,
    effectiveWishlist,
    propIsVisited,
    propIsInWishlist,
    onVisitChange,
    onWishlistChange,
    clearFeedbackTimer,
    showFeedback,
  ]);

  return {
    isVisited: effectiveVisited,
    isInWishlist: effectiveWishlist,
    pendingAction: activePendingAction,
    isBusy,
    isDisabled,
    feedback,
    dismissFeedback,
    toggleVisit,
    toggleWishlist,
  };
};
