import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import {
  ArrowPathIcon,
  ExclamationTriangleIcon,
  MagnifyingGlassIcon,
  MapPinIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";
import { useLighthouseSearch } from "../../../hooks/useLighthouseSearch";
import {
  formatDistance,
  type GeoPoint,
  type LighthouseSearchResult,
} from "../../../utils/lighthouseSearch";
import LighthouseImage from "../lighthouses/LighthouseImage";
import PhotoCredit from "../lighthouses/PhotoCredit";
import { getCachedLighthouse, getLighthouseByID } from "../../../utils/api";
import type { Lighthouse } from "../../../types";

// Fetch only the highlighted result after input settles, leaving the search
// index small and keeping the photo credit outside the listbox options.
const SearchPreview = ({ id }: { id: string }) => {
  const [light, setLight] = useState<Lighthouse | undefined>(() => getCachedLighthouse(id));
  useEffect(() => {
    if (light) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      getLighthouseByID(id).then(result => {
        if (!cancelled) setLight(result);
      }).catch(() => undefined);
    }, 250);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [id, light]);
  if (!light) return null;
  return (
    <div className="flex items-center gap-3 border-t border-faros-line px-3 py-2 text-xs text-faros-muted">
      <LighthouseImage name={light.name} image={light.image} className="h-12 w-16 shrink-0 rounded-lg" />
      <div className="min-w-0"><p className="truncate font-bold">{light.name}</p><PhotoCredit lighthouse={light} /></div>
    </div>
  );
};

export interface LighthouseSearchProps {
  onSelectLighthouse: (target: {
    id: string;
    longitude: number;
    latitude: number;
  }) => void;
  onLocateUser?: (location: GeoPoint) => void;
  visitedIDs?: ReadonlySet<string>;
  wishlistIDs?: ReadonlySet<string>;
  selectedId?: string | null;
  notFoundId?: string | null;
  onDismissNotFound?: () => void;
  // "top" centers on larger screens (guest map); "top-left" sits top-left on md+
  // to stay clear of UserMap's top-right Filters panel (and above its mobile top-20 toggle).
  placement?: "top" | "top-left";
}

const AUTOCOMPLETE_LIMIT = 20;

const LighthouseSearch = ({
  onSelectLighthouse,
  onLocateUser,
  visitedIDs,
  wishlistIDs,
  selectedId = null,
  notFoundId = null,
  onDismissNotFound,
  placement = "top",
}: LighthouseSearchProps) => {
  const inputId = useId();
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLLIElement | null>>([]);

  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const {
    query,
    setQuery,
    mode,
    results,
    totalMatches,
    isLoading,
    loadError,
    ensureLoaded,
    isLocating,
    locationError,
    requestNearby,
    clearNearby,
    clearSearch,
  } = useLighthouseSearch({
    limit: AUTOCOMPLETE_LIMIT,
    onLocate: (point) => {
      setIsOpen(true);
      setActiveIndex(0);
      onLocateUser?.(point);
    },
  });

  const hasActiveQuery = query.trim().length > 0;
  const shouldShowDropdown =
    isOpen && (hasActiveQuery || mode === "nearby" || isLoading || Boolean(loadError));

  // Keep active index bounded whenever results change.
  useEffect(() => {
    if (!shouldShowDropdown || results.length === 0) {
      setActiveIndex(-1);
      return;
    }
    setActiveIndex((current) =>
      current >= 0 && current < results.length ? current : 0,
    );
  }, [shouldShowDropdown, results]);

  // Ensure keyboard-focused option stays scrolled into view.
  useEffect(() => {
    if (activeIndex >= 0) {
      optionRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" });
    }
  }, [activeIndex]);

  // Close dropdown on outside click/tap.
  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      if (
        containerRef.current &&
        event.target instanceof Node &&
        !containerRef.current.contains(event.target)
      ) {
        setIsOpen(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, []);

  const handleSelectResult = useCallback(
    (result: LighthouseSearchResult) => {
      onSelectLighthouse({
        id: result.record.id,
        longitude: result.record.longitude,
        latitude: result.record.latitude,
      });
      if (mode !== "nearby") {
        setQuery(result.record.name);
      }
      setIsOpen(false);
      setActiveIndex(-1);
    },
    [mode, onSelectLighthouse, setQuery],
  );

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!isOpen && (hasActiveQuery || mode === "nearby")) {
        setIsOpen(true);
      }
      if (results.length > 0) {
        setActiveIndex((current) =>
          current < 0 || current >= results.length - 1 ? 0 : current + 1,
        );
      }
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!isOpen && (hasActiveQuery || mode === "nearby")) {
        setIsOpen(true);
      }
      if (results.length > 0) {
        setActiveIndex((current) =>
          current <= 0 ? results.length - 1 : current - 1,
        );
      }
      return;
    }

    if (event.key === "Enter") {
      if (shouldShowDropdown && results.length > 0) {
        event.preventDefault();
        const chosen = results[activeIndex >= 0 ? activeIndex : 0];
        if (chosen) {
          handleSelectResult(chosen);
        }
      }
      return;
    }

    if (event.key === "Escape") {
      if (shouldShowDropdown) {
        event.preventDefault();
        setIsOpen(false);
        setActiveIndex(-1);
      } else if (hasActiveQuery || mode === "nearby") {
        event.preventDefault();
        clearSearch();
      }
    }
  };

  const activeOptionId =
    shouldShowDropdown && activeIndex >= 0 && results[activeIndex]
      ? `${listboxId}-option-${activeIndex}`
      : undefined;

  const containerPositionClass =
    placement === "top-left"
      ? "absolute left-3 right-3 top-3 z-20 md:left-4 md:right-auto md:top-4 md:w-96 lg:w-[28rem]"
      : "absolute left-3 right-3 top-3 z-20 sm:left-1/2 sm:right-auto sm:top-4 sm:w-full sm:max-w-md sm:-translate-x-1/2";

  const dropdownPositionClass = "top-full mt-2";

  const liveAnnouncement = (() => {
    if (isLocating) {
      return "Finding your location to show nearby lighthouses.";
    }
    if (locationError) {
      return locationError;
    }
    if (isLoading) {
      return "Loading lighthouse search index.";
    }
    if (loadError) {
      return loadError;
    }
    if (!shouldShowDropdown) {
      return "";
    }
    if (mode === "nearby") {
      return results.length > 0
        ? `Showing ${results.length} nearest lighthouses.`
        : "No nearby lighthouses found.";
    }
    if (hasActiveQuery) {
      return totalMatches === 0
        ? `No lighthouses match ${query}.`
        : `${totalMatches} ${totalMatches === 1 ? "lighthouse" : "lighthouses"} found. Showing top ${results.length}.`;
    }
    return "";
  })();

  return (
    <div ref={containerRef} className={containerPositionClass}>
      <div className="relative">
        <div className="app-map-panel !p-2">
          <div className="flex items-center gap-1.5">
            <label htmlFor={inputId} className="sr-only">
              Search lighthouses by name, region, or country
            </label>
            <div className="relative flex flex-1 items-center">
              <MagnifyingGlassIcon
                className="pointer-events-none absolute left-3 h-4 w-4 text-faros-muted"
                aria-hidden="true"
              />
              <input
                ref={inputRef}
                id={inputId}
                type="search"
                role="combobox"
                aria-autocomplete="list"
                aria-expanded={shouldShowDropdown}
                aria-controls={listboxId}
                aria-activedescendant={activeOptionId}
                aria-label="Search lighthouses by name, region, or country"
                autoComplete="off"
                spellCheck={false}
                value={query}
                placeholder="Search name, region, or country..."
                onFocus={() => {
                  void ensureLoaded();
                  if (hasActiveQuery || mode === "nearby") {
                    setIsOpen(true);
                  }
                }}
                onChange={(event) => {
                  void ensureLoaded();
                  setQuery(event.target.value);
                  setIsOpen(true);
                }}
                onKeyDown={handleKeyDown}
                className="w-full rounded-xl border border-faros-line bg-white py-2 pl-9 pr-8 text-sm text-faros-navy outline-none transition placeholder:text-faros-muted/75 focus:border-faros-teal focus:ring-2 focus:ring-faros-teal/15"
              />
              {(hasActiveQuery || mode === "nearby") && (
                <button
                  type="button"
                  onClick={() => {
                    clearSearch();
                    setIsOpen(false);
                    inputRef.current?.focus();
                  }}
                  aria-label="Clear search"
                  className="absolute right-1.5 grid h-7 w-7 place-items-center rounded-lg text-faros-muted transition hover:bg-faros-canvas hover:text-faros-navy focus:outline-none focus:ring-2 focus:ring-faros-teal"
                >
                  <XMarkIcon className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={requestNearby}
              disabled={isLocating}
              aria-label="Find lighthouses near my location"
              aria-pressed={mode === "nearby"}
              title="Find lighthouses near me"
              className={`inline-flex min-h-[36px] shrink-0 items-center justify-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-bold transition focus:outline-none focus:ring-2 focus:ring-faros-teal disabled:cursor-not-allowed disabled:opacity-60 ${
                mode === "nearby"
                  ? "border-faros-teal bg-faros-teal text-white hover:bg-faros-teal-dark"
                  : "border-faros-line bg-white text-faros-ink hover:border-faros-teal/40 hover:bg-faros-mint/45"
              }`}
            >
              {isLocating ? (
                <ArrowPathIcon className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <MapPinIcon className="h-4 w-4" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">
                {isLocating ? "Locating..." : "Near me"}
              </span>
            </button>

          </div>
        </div>

        {shouldShowDropdown ? (
          <div
            className={`absolute left-0 right-0 z-30 overflow-hidden rounded-2xl border border-faros-line bg-white/95 shadow-faros backdrop-blur ${dropdownPositionClass}`}
          >
            {isLoading ? (
              <div className="flex items-center gap-2 px-4 py-3 text-sm text-faros-muted">
                <ArrowPathIcon className="h-4 w-4 animate-spin text-faros-teal" aria-hidden="true" />
                Loading lighthouse directory...
              </div>
            ) : loadError ? (
              <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm text-red-800">
                <span>Couldn&apos;t load search data.</span>
                <button
                  type="button"
                  onClick={() => {
                    void ensureLoaded();
                  }}
                  className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-bold text-red-800 hover:bg-red-100 focus:outline-none focus:ring-2 focus:ring-red-400"
                >
                  Retry
                </button>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between border-b border-faros-line/80 bg-faros-canvas/60 px-3.5 py-2 text-xs font-semibold text-faros-muted">
                  <span>
                    {mode === "nearby"
                      ? `Nearest lighthouses (${results.length})`
                      : totalMatches > results.length
                      ? `Showing ${results.length} of ${totalMatches.toLocaleString("en-US")} matches`
                      : `${totalMatches} ${totalMatches === 1 ? "match" : "matches"}`}
                  </span>
                  {mode === "nearby" ? (
                    <button
                      type="button"
                      onClick={() => {
                        clearNearby();
                        setIsOpen(false);
                      }}
                      className="font-bold text-faros-teal hover:text-faros-teal-dark focus:outline-none focus:underline"
                    >
                      Clear nearby
                    </button>
                  ) : null}
                </div>

                {results.length > 0 ? (
                  <ul
                    id={listboxId}
                    role="listbox"
                    aria-label="Lighthouse search results"
                    className="max-h-72 overflow-y-auto py-1"
                  >
                    {results.map((result, index) => {
                      const isActive = index === activeIndex;
                      const isCurrentSelection = selectedId === result.record.id;
                      const isVisited = visitedIDs?.has(result.record.id) ?? false;
                      const isWishlist = !isVisited && (wishlistIDs?.has(result.record.id) ?? false);

                      return (
                        <li
                          key={result.record.id}
                          id={`${listboxId}-option-${index}`}
                          ref={(node) => {
                            optionRefs.current[index] = node;
                          }}
                          role="option"
                          aria-selected={isActive}
                          onMouseEnter={() => setActiveIndex(index)}
                          onMouseDown={(event) => {
                            // Keep input focus stable until click runs.
                            event.preventDefault();
                          }}
                          onClick={() => handleSelectResult(result)}
                          className={`flex min-h-[44px] cursor-pointer items-center justify-between gap-3 px-3.5 py-2 text-left transition ${
                            isActive
                              ? "bg-faros-mint/70 text-faros-navy"
                              : "hover:bg-faros-canvas/80"
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold text-faros-navy">
                              {result.record.name}
                            </p>
                            {result.record.location ? (
                              <p className="truncate text-xs text-faros-muted">
                                {result.record.location}
                              </p>
                            ) : null}
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            {isVisited ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-faros-mint px-2 py-0.5 text-[11px] font-bold text-faros-teal">
                                <span className="h-1.5 w-1.5 rounded-full bg-faros-teal" aria-hidden="true" />
                                Visited
                              </span>
                            ) : isWishlist ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                                <span className="h-1.5 w-1.5 rounded-full bg-faros-amber" aria-hidden="true" />
                                Wishlist
                              </span>
                            ) : null}
                            {result.distanceKm !== undefined ? (
                              <span className="rounded-full bg-faros-canvas px-2 py-0.5 text-xs font-bold text-faros-ink">
                                {formatDistance(result.distanceKm)}
                              </span>
                            ) : isCurrentSelection ? (
                              <span className="text-xs font-bold text-faros-teal">Selected</span>
                            ) : null}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <>
                    <ul
                      id={listboxId}
                      role="listbox"
                      aria-label="Lighthouse search results"
                      className="sr-only"
                    />
                    <p role="status" className="px-4 py-4 text-sm text-faros-muted">
                      No lighthouses match &ldquo;{query.trim()}&rdquo;. Try a lighthouse name,
                      region, or country.
                    </p>
                  </>
                )}
              </>
            )}
            {results[activeIndex] && !loadError && !isLoading && (
              <SearchPreview key={results[activeIndex].record.id} id={results[activeIndex].record.id} />
            )}
          </div>
        ) : null}

        {locationError ? (
          <div
            role="alert"
            className="app-alert-warning mt-2 flex items-start justify-between gap-2 shadow-faros-sm"
          >
            <div className="flex items-start gap-2">
              <ExclamationTriangleIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{locationError}</span>
            </div>
            <button
              type="button"
              onClick={clearNearby}
              aria-label="Dismiss location notice"
              className="rounded p-0.5 hover:bg-amber-200/60 focus:outline-none focus:ring-2 focus:ring-amber-500"
            >
              <XMarkIcon className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ) : null}

        {notFoundId ? (
          <div
            role="alert"
            className="app-alert-warning mt-2 flex items-start justify-between gap-2 shadow-faros-sm"
          >
            <div className="flex items-start gap-2">
              <ExclamationTriangleIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>We couldn&apos;t find a lighthouse matching that link.</span>
            </div>
            {onDismissNotFound ? (
              <button
                type="button"
                onClick={onDismissNotFound}
                aria-label="Dismiss missing lighthouse notice"
                className="rounded p-0.5 hover:bg-amber-200/60 focus:outline-none focus:ring-2 focus:ring-amber-500"
              >
                <XMarkIcon className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      <span className="sr-only" aria-live="polite">
        {liveAnnouncement}
      </span>
    </div>
  );
};

export default LighthouseSearch;
