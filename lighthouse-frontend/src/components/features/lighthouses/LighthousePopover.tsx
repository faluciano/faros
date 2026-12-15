import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowsPointingOutIcon,
  CheckCircleIcon,
  CheckIcon,
  ExclamationCircleIcon,
  LinkIcon,
  MapPinIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";
import type { Lighthouse } from "../../../types";
import { getLighthouseImageCandidates } from "../../../utils/images";
import PhotoCredit from "./PhotoCredit";
import LighthousePhotoViewer from "./LighthousePhotoViewer";
import { buildLighthouseShareUrl } from "../../../utils/mapPosition";
import { copyTextToClipboard } from "./lighthouseMedia";
import { useLighthouseActions } from "./useLighthouseActions";

export interface PopoverContentProps {
  lighthouse: Lighthouse;
  onVisitChange?: (lighthouseId: string, isVisited: boolean) => void;
  onWishlistChange?: (lighthouseId: string, isInWishlist: boolean) => void;
  isAuthenticated: boolean;
  isInWishlist?: boolean;
  actionsDisabled?: boolean;
  onOpenPhotoViewer?: () => void;
  inBottomSheet?: boolean;
}

type ShareStatus =
  | { lighthouseId: string; state: "copied" | "error" }
  | null;

const SHARE_FEEDBACK_MS = 2500;

const Spinner = () => (
  <span
    aria-hidden="true"
    className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent"
  />
);

const LighthousePopoverContent = ({
  lighthouse,
  onVisitChange,
  onWishlistChange,
  isAuthenticated,
  isInWishlist: propIsInWishlist = false,
  actionsDisabled = false,
  onOpenPhotoViewer,
  inBottomSheet = false,
}: PopoverContentProps) => {
  const {
    isVisited,
    isInWishlist,
    pendingAction,
    isDisabled,
    feedback,
    dismissFeedback,
    toggleVisit,
    toggleWishlist,
  } = useLighthouseActions({
    lighthouseId: lighthouse.id,
    isAuthenticated,
    isVisited: Boolean(lighthouse.isVisited),
    isInWishlist: Boolean(propIsInWishlist),
    actionsDisabled,
    onVisitChange,
    onWishlistChange,
  });

  const imageCandidates = useMemo(
    () => getLighthouseImageCandidates(lighthouse.image),
    [lighthouse.image],
  );
  const [failedPhoto, setFailedPhoto] = useState({ image: lighthouse.image, count: 0 });
  const failedPhotoCount =
    failedPhoto.image === lighthouse.image ? failedPhoto.count : 0;
  const photoSource = imageCandidates[failedPhotoCount];

  const [localPhotoViewerId, setLocalPhotoViewerId] = useState<string | null>(null);
  const isLocalPhotoViewerOpen =
    !onOpenPhotoViewer && localPhotoViewerId === lighthouse.id;

  const [shareStatus, setShareStatus] = useState<ShareStatus>(null);
  const shareTimerRef = useRef<number | null>(null);
  const activeIdRef = useRef(lighthouse.id);
  activeIdRef.current = lighthouse.id;
  const mountedRef = useRef(true);

  const clearShareTimer = useCallback(() => {
    if (shareTimerRef.current !== null) {
      window.clearTimeout(shareTimerRef.current);
      shareTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearShareTimer();
    };
  }, [clearShareTimer]);

  useEffect(() => {
    clearShareTimer();
  }, [lighthouse.id, clearShareTimer]);

  const handleOpenPhoto = () => {
    if (!photoSource) {
      return;
    }
    if (onOpenPhotoViewer) {
      onOpenPhotoViewer();
    } else {
      setLocalPhotoViewerId(lighthouse.id);
    }
  };

  const handleCopyShareLink = async () => {
    const targetId = lighthouse.id;
    const shareUrl = buildLighthouseShareUrl(targetId, window.location.origin);
    const copied = await copyTextToClipboard(shareUrl);

    if (!mountedRef.current || activeIdRef.current !== targetId) {
      return;
    }

    clearShareTimer();
    if (copied) {
      setShareStatus({ lighthouseId: targetId, state: "copied" });
      shareTimerRef.current = window.setTimeout(() => {
        shareTimerRef.current = null;
        if (mountedRef.current && activeIdRef.current === targetId) {
          setShareStatus((current) =>
            current?.lighthouseId === targetId && current.state === "copied"
              ? null
              : current,
          );
        }
      }, SHARE_FEEDBACK_MS);
    } else {
      setShareStatus({ lighthouseId: targetId, state: "error" });
    }
  };

  const activeShareState =
    shareStatus?.lighthouseId === lighthouse.id ? shareStatus.state : null;
  const location = [lighthouse.state, lighthouse.country].filter(Boolean).join(", ");

  const isVisitPending = pendingAction === "visit" || pendingAction === "unvisit";
  const isWishlistPending =
    pendingAction === "wishlist-add" || pendingAction === "wishlist-remove";

  return (
    <div className="flex flex-col gap-3">
      {/* Header */}
      <div className={inBottomSheet ? "" : "pr-6"}>
        <h3 className="font-display text-xl font-semibold leading-snug text-faros-navy sm:text-2xl">
          {lighthouse.name}
        </h3>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          {location ? (
            <p className="text-sm text-faros-muted">{location}</p>
          ) : null}
          {isAuthenticated && !actionsDisabled && isVisited ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-faros-mint px-2.5 py-0.5 text-xs font-semibold text-faros-teal-dark">
              <CheckIcon className="h-3.5 w-3.5" aria-hidden="true" />
              Visited
            </span>
          ) : null}
          {isAuthenticated && !actionsDisabled && !isVisited && isInWishlist ? (
            <span className="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
              On Wishlist
            </span>
          ) : null}
        </div>
      </div>

      {/* Photo thumbnail (opens full-screen viewer when a real photo is available) */}
      {photoSource ? (
        <button
          type="button"
          onClick={handleOpenPhoto}
          aria-label={`View full-size photo of ${lighthouse.name}`}
          className="group relative block h-40 w-full overflow-hidden rounded-xl bg-faros-mint text-left focus:outline-none focus:ring-2 focus:ring-faros-teal focus:ring-offset-2 sm:h-36"
        >
          <img
            src={photoSource}
            alt={lighthouse.name}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() =>
              setFailedPhoto({
                image: lighthouse.image,
                count: failedPhotoCount + 1,
              })
            }
            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-lg bg-faros-navy/80 px-2 py-1 text-xs font-semibold text-white shadow-sm backdrop-blur-sm transition group-hover:bg-faros-navy"
          >
            <ArrowsPointingOutIcon className="h-3.5 w-3.5" />
            View
          </span>
        </button>
      ) : (
        <div
          role="img"
          aria-label={`No photo of ${lighthouse.name} yet`}
          className="grid h-32 w-full place-items-center rounded-xl bg-faros-mint text-faros-teal"
        >
          <MapPinIcon className="h-8 w-8" aria-hidden="true" />
        </div>
      )}

      {/* Details */}
      <div className="text-sm text-faros-muted">
        {(lighthouse.height > 0 || lighthouse.year_built > 0) && (
          <div className="grid grid-cols-2 gap-x-4 border-t border-faros-line pt-2">
            {lighthouse.height > 0 && (
              <p>
                <span className="font-semibold text-faros-ink">Height:</span>{" "}
                {lighthouse.height}m
              </p>
            )}
            {lighthouse.year_built > 0 && (
              <p>
                <span className="font-semibold text-faros-ink">Built:</span>{" "}
                {lighthouse.year_built}
              </p>
            )}
          </div>
        )}
        {lighthouse.light_characteristics && (
          <p className="mt-1.5">
            <span className="font-semibold text-faros-ink">Light:</span>{" "}
            {lighthouse.light_characteristics}
          </p>
        )}
        {lighthouse.description && (
          <p className="mt-2 italic text-faros-ink">{lighthouse.description}</p>
        )}

        <div className="mt-3 border-t border-faros-line pt-2 text-xs text-faros-muted/85">
          <p>Data Source: {lighthouse.source}</p>
          <PhotoCredit lighthouse={lighthouse} />
        </div>
      </div>

      {/* Action feedback */}
      {feedback ? (
        <div
          role={feedback.tone === "error" ? "alert" : "status"}
          aria-live={feedback.tone === "error" ? "assertive" : "polite"}
          className={`flex items-start justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs font-medium ${
            feedback.tone === "error"
              ? "border-red-200 bg-red-50 text-red-800"
              : feedback.tone === "warning"
                ? "border-amber-300/60 bg-amber-50 text-amber-900"
                : "border-faros-teal/25 bg-faros-mint/70 text-faros-navy"
          }`}
        >
          <span className="flex items-start gap-2">
            {feedback.tone === "success" ? (
              <CheckCircleIcon
                className="mt-0.5 h-4 w-4 shrink-0 text-faros-teal"
                aria-hidden="true"
              />
            ) : (
              <ExclamationCircleIcon
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
            )}
            <span>{feedback.message}</span>
          </span>
          <button
            type="button"
            onClick={dismissFeedback}
            aria-label="Dismiss message"
            className="shrink-0 rounded p-0.5 opacity-70 transition hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-faros-teal"
          >
            <XMarkIcon className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {activeShareState === "error" ? (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800"
        >
          Couldn&apos;t copy the share link automatically.
        </div>
      ) : null}

      {/* Actions */}
      <div className="flex flex-col gap-2">
        {isAuthenticated ? (
          <>
            {actionsDisabled ? (
              <p className="text-xs text-faros-muted" role="status">
                Saved actions are unavailable until your places finish syncing.
              </p>
            ) : null}
            <button
              type="button"
              onClick={toggleVisit}
              disabled={isDisabled}
              aria-busy={isVisitPending}
              className={`app-button min-h-[44px] w-full ${
                isVisited
                  ? "bg-faros-coral text-white hover:bg-red-700 focus:ring-faros-coral"
                  : "bg-faros-teal text-white hover:bg-faros-teal-dark focus:ring-faros-teal"
              }`}
            >
              {isVisitPending ? (
                <>
                  <Spinner />
                  {pendingAction === "visit" ? "Saving..." : "Removing..."}
                </>
              ) : isVisited ? (
                "Remove from Visited"
              ) : (
                "Mark as Visited"
              )}
            </button>

            {!isVisited ? (
              <button
                type="button"
                onClick={toggleWishlist}
                disabled={isDisabled}
                aria-busy={isWishlistPending}
                className={`app-button min-h-[44px] w-full ${
                  isInWishlist
                    ? "bg-faros-coral text-white hover:bg-red-700 focus:ring-faros-coral"
                    : "bg-faros-amber text-faros-navy hover:bg-amber-300 focus:ring-faros-amber"
                }`}
              >
                {isWishlistPending ? (
                  <>
                    <Spinner />
                    {pendingAction === "wishlist-add" ? "Saving..." : "Removing..."}
                  </>
                ) : isInWishlist ? (
                  "Remove from Wishlist"
                ) : (
                  "Add to Wishlist"
                )}
              </button>
            ) : null}
          </>
        ) : null}

        <button
          type="button"
          onClick={handleCopyShareLink}
          aria-label={`Copy share link for ${lighthouse.name}`}
          className="app-button-secondary min-h-[44px] w-full"
        >
          {activeShareState === "copied" ? (
            <>
              <CheckIcon className="h-4 w-4 text-faros-teal" aria-hidden="true" />
              Link copied
            </>
          ) : (
            <>
              <LinkIcon className="h-4 w-4" aria-hidden="true" />
              Copy share link
            </>
          )}
        </button>
        <span className="sr-only" aria-live="polite">
          {activeShareState === "copied" ? "Share link copied to clipboard." : ""}
        </span>
      </div>

      {isLocalPhotoViewerOpen ? (
        <LighthousePhotoViewer
          lighthouse={lighthouse}
          isOpen={isLocalPhotoViewerOpen}
          onClose={() => setLocalPhotoViewerId(null)}
        />
      ) : null}
    </div>
  );
};

export default LighthousePopoverContent;
