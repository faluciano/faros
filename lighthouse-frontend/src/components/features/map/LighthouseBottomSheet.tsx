import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  ChevronDownIcon,
  ChevronUpIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";

interface LighthouseBottomSheetProps {
  selectionId: string;
  title: string;
  onClose: () => void;
  escapeDisabled?: boolean;
  children: ReactNode;
}

interface DragSession {
  pointerId: number;
  startY: number;
  startTime: number;
  captured: boolean;
}

const DRAG_ACTIVATION_PX = 6;
const DISMISS_DISTANCE_PX = 85;
const EXPAND_DISTANCE_PX = 50;
const FAST_SWIPE_VELOCITY = 0.55; // px per ms

const LighthouseBottomSheet = ({
  selectionId,
  title,
  onClose,
  escapeDisabled = false,
  children,
}: LighthouseBottomSheetProps) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const dragSessionRef = useRef<DragSession | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // Reset scroll position and sheet state whenever a different lighthouse is selected.
  useEffect(() => {
    setIsExpanded(false);
    setDragOffsetY(0);
    setIsDragging(false);
    dragSessionRef.current = null;
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [selectionId]);

  useEffect(() => {
    if (escapeDisabled) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [escapeDisabled, onClose]);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) {
      return;
    }
    const target = event.target as HTMLElement | null;
    if (target?.closest("button")) {
      return;
    }
    dragSessionRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startTime: performance.now(),
      captured: false,
    };
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const session = dragSessionRef.current;
    if (!session || session.pointerId !== event.pointerId) {
      return;
    }
    const deltaY = event.clientY - session.startY;
    if (!session.captured) {
      if (Math.abs(deltaY) < DRAG_ACTIVATION_PX) {
        return;
      }
      session.captured = true;
      setIsDragging(true);
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable on this device.
      }
    }

    // Allow full downward drag for dismissal and damped upward feedback.
    const nextOffset = deltaY >= 0 ? deltaY : Math.max(deltaY * 0.35, -48);
    setDragOffsetY(nextOffset);
  };

  const finishDrag = (event: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const session = dragSessionRef.current;
    if (!session || session.pointerId !== event.pointerId) {
      return;
    }
    dragSessionRef.current = null;

    if (session.captured) {
      try {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
      } catch {
        // Ignore release errors if capture already ended.
      }
    }

    const deltaY = event.clientY - session.startY;
    const elapsed = Math.max(performance.now() - session.startTime, 1);
    const velocity = deltaY / elapsed;

    setIsDragging(false);
    setDragOffsetY(0);

    if (cancelled || !session.captured) {
      return;
    }

    const swipedDown = deltaY > DISMISS_DISTANCE_PX || velocity > FAST_SWIPE_VELOCITY;
    const swipedUp = deltaY < -EXPAND_DISTANCE_PX || velocity < -FAST_SWIPE_VELOCITY;

    if (swipedDown) {
      if (isExpanded && deltaY < DISMISS_DISTANCE_PX * 2.2) {
        setIsExpanded(false);
      } else {
        onClose();
      }
    } else if (swipedUp) {
      setIsExpanded(true);
    }
  };

  if (typeof document === "undefined" || !document.body) {
    return null;
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="false"
      aria-label={title}
      onClick={(event) => event.stopPropagation()}
      className={`fixed inset-x-0 bottom-0 z-40 flex flex-col rounded-t-3xl border-t border-faros-line bg-white text-faros-ink shadow-[0_-14px_40px_rgba(12,45,54,0.2)] ${
        isExpanded ? "max-h-[calc(100dvh-4.5rem)]" : "max-h-[60dvh]"
      } ${isDragging ? "" : "transition-[max-height,transform] duration-200 ease-out"}`}
      style={{
        transform: dragOffsetY !== 0 ? `translateY(${dragOffsetY}px)` : undefined,
        paddingBottom: "env(safe-area-inset-bottom, 0px)",
      }}
    >
      {/* Drag handle & sheet controls */}
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(event) => finishDrag(event, false)}
        onPointerCancel={(event) => finishDrag(event, true)}
        className="relative flex shrink-0 cursor-grab touch-none select-none items-center justify-between px-3 pb-1.5 pt-2 active:cursor-grabbing"
      >
        <button
          type="button"
          onClick={() => setIsExpanded((expanded) => !expanded)}
          aria-expanded={isExpanded}
          aria-label={isExpanded ? "Collapse lighthouse sheet" : "Expand lighthouse sheet"}
          className="grid h-10 w-10 place-items-center rounded-xl text-faros-muted transition hover:bg-faros-canvas hover:text-faros-navy focus:outline-none focus:ring-2 focus:ring-faros-teal"
        >
          {isExpanded ? (
            <ChevronDownIcon className="h-5 w-5" aria-hidden="true" />
          ) : (
            <ChevronUpIcon className="h-5 w-5" aria-hidden="true" />
          )}
        </button>

        <div
          aria-hidden="true"
          className="pointer-events-none h-1.5 w-12 rounded-full bg-faros-line"
        />

        <button
          type="button"
          onClick={onClose}
          aria-label="Close lighthouse details"
          className="grid h-10 w-10 place-items-center rounded-xl text-faros-muted transition hover:bg-faros-canvas hover:text-faros-navy focus:outline-none focus:ring-2 focus:ring-faros-teal"
        >
          <XMarkIcon className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      {/* Scrollable sheet body */}
      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-y-auto overscroll-contain px-4 pb-5 pt-1"
      >
        {children}
      </div>
    </div>,
    document.body,
  );
};

export default LighthouseBottomSheet;
