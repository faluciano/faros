import { useMemo, useState } from "react";
import {
  Dialog,
  DialogBackdrop,
  DialogPanel,
  DialogTitle,
} from "@headlessui/react";
import {
  ArrowTopRightOnSquareIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";
import type { Lighthouse } from "../../../types";
import { getSafeExternalUrl } from "../../../utils/images";
import { getFullScreenImageCandidates } from "./lighthouseMedia";

interface LighthousePhotoViewerProps {
  lighthouse: Lighthouse;
  isOpen: boolean;
  onClose: () => void;
}

const LighthousePhotoViewer = ({
  lighthouse,
  isOpen,
  onClose,
}: LighthousePhotoViewerProps) => {
  const candidates = useMemo(
    () => getFullScreenImageCandidates(lighthouse.image),
    [lighthouse.image],
  );
  const [failedState, setFailedState] = useState({ image: lighthouse.image, count: 0 });
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [isZoomed, setIsZoomed] = useState(false);

  const failedCount = failedState.image === lighthouse.image ? failedState.count : 0;
  const source = candidates[failedCount];
  const isImageReady = Boolean(source && loadedSrc === source);

  const handleImageRef = (node: HTMLImageElement | null) => {
    if (node && source && node.complete && node.naturalWidth > 0 && loadedSrc !== source) {
      setLoadedSrc(source);
    }
  };

  const location = [lighthouse.state, lighthouse.country].filter(Boolean).join(", ");
  const credit = [lighthouse.image_author, lighthouse.image_license]
    .filter(Boolean)
    .join(", ");
  const pageUrl = getSafeExternalUrl(lighthouse.image_url);

  const handleClose = () => {
    setIsZoomed(false);
    onClose();
  };

  return (
    <Dialog
      open={isOpen}
      onClose={handleClose}
      className="relative z-[70]"
    >
      <DialogBackdrop
        className="fixed inset-0 bg-faros-navy/95 backdrop-blur-sm transition-opacity"
        onClick={(event) => event.stopPropagation()}
      />

      <div
        className="fixed inset-0 flex flex-col"
        style={{
          paddingTop: "env(safe-area-inset-top, 0px)",
          paddingBottom: "env(safe-area-inset-bottom, 0px)",
        }}
        onClick={(event) => event.stopPropagation()}
      >
        <DialogPanel className="flex h-full w-full flex-col">
          {/* Header */}
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-4 py-3 sm:px-6">
            <div className="min-w-0">
              <DialogTitle className="truncate font-display text-lg font-semibold text-white sm:text-xl">
                {lighthouse.name}
              </DialogTitle>
              {location ? (
                <p className="truncate text-xs text-faros-mint/80 sm:text-sm">
                  {location}
                </p>
              ) : null}
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {source ? (
                <button
                  type="button"
                  onClick={() => setIsZoomed((zoomed) => !zoomed)}
                  className="inline-flex min-h-[44px] items-center rounded-xl border border-white/20 px-3 py-2 text-xs font-semibold text-white/90 transition hover:bg-white/10 focus:outline-none focus:ring-2 focus:ring-faros-mint"
                  aria-pressed={isZoomed}
                >
                  {isZoomed ? "Fit" : "Zoom"}
                </button>
              ) : null}
              <button
                type="button"
                onClick={handleClose}
                aria-label="Close photo viewer"
                className="grid h-11 w-11 place-items-center rounded-xl border border-white/15 bg-white/10 text-white transition hover:bg-white/20 focus:outline-none focus:ring-2 focus:ring-faros-mint"
              >
                <XMarkIcon className="h-6 w-6" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Photo stage */}
          <div
            className={`relative flex flex-1 p-4 sm:p-6 ${
              isZoomed ? "overflow-auto" : "items-center justify-center overflow-hidden"
            }`}
            onClick={(event) => {
              if (event.target === event.currentTarget) {
                handleClose();
              }
            }}
          >
            {source ? (
              <>
                {!isImageReady ? (
                  <div
                    role="status"
                    aria-label="Loading full-size photo"
                    className="pointer-events-none absolute inset-0 flex items-center justify-center"
                  >
                    <div className="h-9 w-9 animate-spin rounded-full border-2 border-faros-mint/30 border-t-faros-mint" />
                  </div>
                ) : null}
                <img
                  ref={handleImageRef}
                  src={source}
                  alt={lighthouse.name}
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onLoad={() => setLoadedSrc(source)}
                  onError={() =>
                    setFailedState({ image: lighthouse.image, count: failedCount + 1 })
                  }
                  onClick={() => setIsZoomed((zoomed) => !zoomed)}
                  className={`m-auto select-none rounded-lg shadow-2xl transition-opacity duration-200 ${
                    isImageReady ? "opacity-100" : "opacity-0"
                  } ${
                    isZoomed
                      ? "max-h-none max-w-none cursor-zoom-out"
                      : "max-h-full max-w-full cursor-zoom-in object-contain"
                  }`}
                />
              </>
            ) : (
              <div className="m-auto max-w-sm rounded-2xl border border-white/15 bg-white/10 px-6 py-5 text-center text-white">
                <p className="font-semibold">Couldn&apos;t load the full-size photo.</p>
                <p className="mt-1 text-sm text-faros-mint/80">
                  The image may be temporarily unavailable from Wikimedia.
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  {candidates.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setLoadedSrc(null);
                        setFailedState({ image: lighthouse.image, count: 0 });
                      }}
                      className="inline-flex min-h-[44px] items-center rounded-xl border border-white/25 bg-white/10 px-4 py-2 text-sm font-bold text-white transition hover:bg-white/20 focus:outline-none focus:ring-2 focus:ring-faros-mint"
                    >
                      Try again
                    </button>
                  ) : null}
                  {pageUrl ? (
                    <a
                      href={pageUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-faros-teal px-4 py-2 text-sm font-bold text-white transition hover:bg-faros-teal-dark focus:outline-none focus:ring-2 focus:ring-faros-mint"
                    >
                      Open photo source
                      <ArrowTopRightOnSquareIcon className="h-4 w-4" aria-hidden="true" />
                    </a>
                  ) : null}
                </div>
              </div>
            )}
          </div>

          {/* Attribution footer */}
          {credit || pageUrl ? (
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-white/10 px-4 py-3 text-xs text-faros-mint/85 sm:px-6 sm:text-sm">
              <p className="break-words">
                {credit ? `Photo: ${credit}` : "Photo source"}
              </p>
              {pageUrl ? (
                <a
                  href={pageUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-faros-mint underline hover:text-white focus:outline-none focus:ring-2 focus:ring-faros-mint"
                >
                  View source
                  <ArrowTopRightOnSquareIcon className="h-4 w-4" aria-hidden="true" />
                </a>
              ) : null}
            </div>
          ) : null}
        </DialogPanel>
      </div>
    </Dialog>
  );
};

export default LighthousePhotoViewer;
