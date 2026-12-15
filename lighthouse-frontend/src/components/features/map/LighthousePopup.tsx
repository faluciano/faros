import { useState } from "react";
import { ArrowPathIcon } from "@heroicons/react/24/outline";
import { Popup } from "react-map-gl/maplibre";
import type { LighthouseSelection } from "../../../hooks/useLighthouseSelection";
import LighthousePopoverContent from "../lighthouses/LighthousePopover";
import LighthousePhotoViewer from "../lighthouses/LighthousePhotoViewer";
import LighthouseBottomSheet from "./LighthouseBottomSheet";
import { useIsMobile } from "./useIsMobile";

export interface LighthousePopupProps {
  selection: LighthouseSelection;
  onClose: () => void;
  isAuthenticated: boolean;
  isVisited?: boolean;
  isInWishlist?: boolean;
  onVisitChange?: (lighthouseId: string, isVisited: boolean) => void;
  onWishlistChange?: (lighthouseId: string, isInWishlist: boolean) => void;
  onRetry?: () => void;
  actionsDisabled?: boolean;
}

// Opens as soon as a marker is selected and shows a placeholder until the
// lighthouse details arrive. Renders a MapLibre popup on wider screens and a
// draggable bottom sheet on mobile viewports.
const LighthousePopup = ({
  selection,
  onClose,
  isAuthenticated,
  isVisited = false,
  isInWishlist = false,
  onVisitChange,
  onWishlistChange,
  onRetry,
  actionsDisabled = false,
}: LighthousePopupProps) => {
  const isMobile = useIsMobile();
  const [photoViewerSelectionId, setPhotoViewerSelectionId] = useState<string | null>(
    null,
  );

  const isPhotoViewerOpen = Boolean(
    selection.details && photoViewerSelectionId === selection.id,
  );

  const content = selection.details ? (
    <LighthousePopoverContent
      key={selection.id}
      lighthouse={{ ...selection.details, isVisited }}
      onVisitChange={onVisitChange}
      onWishlistChange={onWishlistChange}
      isAuthenticated={isAuthenticated}
      isInWishlist={isInWishlist}
      actionsDisabled={actionsDisabled}
      onOpenPhotoViewer={() => setPhotoViewerSelectionId(selection.id)}
      inBottomSheet={isMobile}
    />
  ) : selection.hasError ? (
    <div
      role="alert"
      className={`flex flex-col gap-3 py-1 ${isMobile ? "w-full" : "w-[260px] pr-5"}`}
    >
      <p className="text-sm text-faros-ink">
        Couldn&apos;t load this lighthouse.
        {onRetry ? "" : " Close this and try again."}
      </p>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="app-button-secondary min-h-[44px] w-full"
        >
          <ArrowPathIcon className="h-4 w-4" aria-hidden="true" />
          Try again
        </button>
      ) : null}
    </div>
  ) : (
    <div
      className={`flex animate-pulse flex-col gap-3 ${
        isMobile ? "w-full" : "w-[260px]"
      }`}
      role="status"
      aria-label="Loading lighthouse details"
    >
      <div className="h-7 w-2/3 rounded bg-faros-line" />
      <div className="h-36 w-full rounded-xl bg-faros-mint" />
      <div className="h-4 w-1/2 rounded bg-faros-line" />
      <div className="h-11 w-full rounded-xl bg-faros-canvas" />
    </div>
  );

  return (
    <>
      {isMobile ? (
        <LighthouseBottomSheet
          selectionId={selection.id}
          title={selection.details ? selection.details.name : "Lighthouse details"}
          onClose={onClose}
          escapeDisabled={isPhotoViewerOpen}
        >
          {content}
        </LighthouseBottomSheet>
      ) : (
        <Popup
          longitude={selection.longitude}
          latitude={selection.latitude}
          // Always opens upwards; selecting a marker pans it low enough on screen
          // for the popup to fit (see useLighthouseSelection).
          anchor="bottom"
          offset={12}
          onClose={onClose}
          closeButton
          closeOnClick={false}
          maxWidth="min(320px, calc(100vw - 24px))"
        >
          {content}
        </Popup>
      )}

      {selection.details && isPhotoViewerOpen ? (
        <LighthousePhotoViewer
          lighthouse={selection.details}
          isOpen={isPhotoViewerOpen}
          onClose={() => setPhotoViewerSelectionId(null)}
        />
      ) : null}
    </>
  );
};

export default LighthousePopup;
