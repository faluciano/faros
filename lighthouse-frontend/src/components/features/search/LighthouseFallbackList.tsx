import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  ArrowPathIcon,
  ExclamationTriangleIcon,
  GlobeAltIcon,
  MagnifyingGlassIcon,
  MapPinIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";
import type { Lighthouse } from "../../../types";
import { useLighthouseSearch } from "../../../hooks/useLighthouseSearch";
import { getCachedLighthouse, getLighthouseByID } from "../../../utils/api";
import { formatDistance } from "../../../utils/lighthouseSearch";
import { LIGHTHOUSE_ID_PARAM } from "../../../utils/mapPosition";
import LighthousePopoverContent from "../lighthouses/LighthousePopover";

export interface LighthouseFallbackListProps {
  isAuthenticated?: boolean;
  actionsDisabled?: boolean;
  visitedIDs?: ReadonlySet<string>;
  wishlistIDs?: ReadonlySet<string>;
  onVisitChange?: (lighthouseId: string, isVisited: boolean) => void;
  onWishlistChange?: (lighthouseId: string, isInWishlist: boolean) => void;
}

type MemberFilter = "all" | "visited" | "wishlist" | "unvisited";

const PAGE_SIZE = 24;

interface DetailState {
  id: string;
  lighthouse: Lighthouse | null;
  isLoading: boolean;
  error: string | null;
}

const LighthouseFallbackList = ({
  isAuthenticated = false,
  actionsDisabled = false,
  visitedIDs,
  wishlistIDs,
  onVisitChange,
  onWishlistChange,
}: LighthouseFallbackListProps) => {
  const searchInputId = useId();
  const countrySelectId = useId();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlId = searchParams.get(LIGHTHOUSE_ID_PARAM)?.trim() || null;

  const [countryFilter, setCountryFilter] = useState("");
  const [memberFilter, setMemberFilter] = useState<MemberFilter>("all");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [detailState, setDetailState] = useState<DetailState | null>(null);
  const detailRequestRef = useRef(0);

  const allowedIds = useMemo<ReadonlySet<string> | undefined>(() => {
    if (!isAuthenticated || memberFilter === "all") {
      return undefined;
    }
    if (memberFilter === "visited") {
      return visitedIDs ?? new Set();
    }
    if (memberFilter === "wishlist") {
      return wishlistIDs ?? new Set();
    }
    return undefined;
  }, [isAuthenticated, memberFilter, visitedIDs, wishlistIDs]);

  const {
    query,
    setQuery,
    mode,
    results: rawResults,
    countries,
    totalIndexed,
    isLoading,
    loadError,
    ensureLoaded,
    isLocating,
    locationError,
    requestNearby,
    clearNearby,
    clearSearch,
  } = useLighthouseSearch({
    eager: true,
    limit: 0,
    country: countryFilter,
    allowedIds,
  });

  const filteredResults = useMemo(() => {
    if (!isAuthenticated || memberFilter !== "unvisited") {
      return rawResults;
    }
    return rawResults.filter(({ record }) => !visitedIDs?.has(record.id) && !wishlistIDs?.has(record.id));
  }, [isAuthenticated, memberFilter, rawResults, visitedIDs, wishlistIDs]);

  const visibleResults = useMemo(
    () => filteredResults.slice(0, visibleCount),
    [filteredResults, visibleCount],
  );

  // Reset pagination whenever filters or query change.
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [query, countryFilter, memberFilter, mode]);

  const loadLighthouseDetail = useCallback(async (id: string) => {
    const requestID = detailRequestRef.current + 1;
    detailRequestRef.current = requestID;

    const cached = getCachedLighthouse(id) ?? null;
    if (cached) {
      setDetailState({ id, lighthouse: cached, isLoading: false, error: null });
      return;
    }

    setDetailState({ id, lighthouse: null, isLoading: true, error: null });
    try {
      const lighthouse = await getLighthouseByID(id);
      if (detailRequestRef.current === requestID) {
        setDetailState({ id, lighthouse, isLoading: false, error: null });
      }
    } catch (detailError) {
      console.error("Failed to fetch lighthouse details:", detailError);
      if (detailRequestRef.current === requestID) {
        setDetailState({
          id,
          lighthouse: null,
          isLoading: false,
          error: "We couldn't find a lighthouse matching that link.",
        });
      }
    }
  }, []);

  // Keep detail panel synchronized with ?id= in the URL.
  useEffect(() => {
    if (!urlId) {
      detailRequestRef.current += 1;
      setDetailState(null);
      return;
    }
    void loadLighthouseDetail(urlId);
  }, [urlId, loadLighthouseDetail]);

  const selectLighthouseId = useCallback(
    (id: string | null) => {
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current);
          if (id) {
            next.set(LIGHTHOUSE_ID_PARAM, id);
          } else {
            next.delete(LIGHTHOUSE_ID_PARAM);
          }
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const detailsPanel = useRef<HTMLElement>(null);
  const selectedId = detailState?.id;
  useEffect(() => {
    if (!selectedId || !detailsPanel.current) return;
    detailsPanel.current.focus({ preventScroll: true });
    detailsPanel.current.scrollIntoView({ block: "start" });
  }, [selectedId]);

  const selectedIsVisited = detailState?.lighthouse
    ? visitedIDs?.has(detailState.lighthouse.id) ?? false
    : false;
  const selectedIsInWishlist = detailState?.lighthouse
    ? wishlistIDs?.has(detailState.lighthouse.id) ?? false
    : false;

  return (
    <main className="app-page">
      <div className="app-shell space-y-6">
        <header className="space-y-4">
          <div className="app-alert-warning flex items-start gap-3" role="status">
            <ExclamationTriangleIcon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <p>
              The interactive WebGL map isn&apos;t available in this browser. You can still search,
              find nearby lighthouses, share links, and manage your log in the directory below.
            </p>
          </div>

          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <p className="app-eyebrow">Lighthouse directory</p>
              <h1 className="app-heading mt-2">Explore lighthouses</h1>
            </div>
            {totalIndexed > 0 ? (
              <div className="inline-flex w-fit items-center gap-2 rounded-full bg-faros-mint px-4 py-2 text-sm font-bold text-faros-teal">
                <GlobeAltIcon className="h-4 w-4" aria-hidden="true" />
                {totalIndexed.toLocaleString("en-US")} lighthouses indexed
              </div>
            ) : null}
          </div>
        </header>

        <section aria-label="Search and filter lighthouses" className="app-card p-4 sm:p-5">
          <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_14rem_auto]">
            <div>
              <label htmlFor={searchInputId} className="app-label">
                Search by name, region, or country
              </label>
              <div className="relative">
                <MagnifyingGlassIcon
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-faros-muted"
                  aria-hidden="true"
                />
                <input
                  id={searchInputId}
                  type="search"
                  autoComplete="off"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="e.g. Portland Head, Maine, Spain..."
                  className="app-input !py-2.5 pl-10 pr-9"
                />
                {(query.trim().length > 0 || mode === "nearby") && (
                  <button
                    type="button"
                    onClick={clearSearch}
                    aria-label="Clear search"
                    className="absolute right-2 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-lg text-faros-muted hover:bg-faros-canvas hover:text-faros-navy focus:outline-none focus:ring-2 focus:ring-faros-teal"
                  >
                    <XMarkIcon className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            <div>
              <label htmlFor={countrySelectId} className="app-label">
                Country
              </label>
              <select
                id={countrySelectId}
                value={countryFilter}
                onChange={(event) => setCountryFilter(event.target.value)}
                className="app-input !py-2.5"
              >
                <option value="">All countries</option>
                {countries.map((country) => (
                  <option key={country} value={country}>
                    {country}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end gap-2">
              <button
                type="button"
                onClick={requestNearby}
                disabled={isLocating}
                aria-pressed={mode === "nearby"}
                className={
                  mode === "nearby"
                    ? "app-button-primary w-full !py-2.5 md:w-auto"
                    : "app-button-secondary w-full !py-2.5 md:w-auto"
                }
              >
                {isLocating ? (
                  <ArrowPathIcon className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <MapPinIcon className="h-4 w-4" aria-hidden="true" />
                )}
                {isLocating ? "Locating..." : "Near me"}
              </button>
              {mode === "nearby" ? (
                <button
                  type="button"
                  onClick={clearNearby}
                  className="app-button-secondary !px-3 !py-2.5"
                >
                  Reset
                </button>
              ) : null}
            </div>
          </div>

          {isAuthenticated ? (
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-faros-line pt-4">
              <span className="text-xs font-bold uppercase tracking-wider text-faros-muted">
                Show:
              </span>
              <div className="app-segmented w-full grid-cols-2 gap-1 sm:w-auto sm:grid-cols-4" role="group" aria-label="Filter by collection">
                {([
                  ["all", "All"],
                  ["visited", "Visited"],
                  ["wishlist", "Wishlist"],
                  ["unvisited", "Unvisited, off wishlist"],
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={memberFilter === key}
                    onClick={() => setMemberFilter(key)}
                    className={`app-segment !px-3 !py-1.5 text-xs ${
                      memberFilter === key ? "app-segment-active" : ""
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {locationError ? (
            <div role="alert" className="app-alert-warning mt-4 flex items-center justify-between gap-3">
              <span>{locationError}</span>
              <button
                type="button"
                onClick={clearNearby}
                aria-label="Dismiss location error"
                className="rounded p-1 hover:bg-amber-200/60 focus:outline-none focus:ring-2 focus:ring-amber-500"
              >
                <XMarkIcon className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          ) : null}
        </section>

        <div
          className={
            detailState
              ? "grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]"
              : "space-y-4"
          }
        >
          {detailState ? (
            <aside
              ref={detailsPanel}
              tabIndex={-1}
              aria-label="Selected lighthouse details"
              className="app-card order-first scroll-mt-20 p-5 lg:sticky lg:top-20 lg:order-last"
            >
              <div className="mb-3 flex items-center justify-between gap-2 border-b border-faros-line pb-3">
                <p className="text-xs font-bold uppercase tracking-wider text-faros-teal">
                  Lighthouse details
                </p>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => selectLighthouseId(null)}
                    aria-label="Close lighthouse details"
                    className="grid h-8 w-8 place-items-center rounded-lg text-faros-muted hover:bg-faros-canvas hover:text-faros-navy focus:outline-none focus:ring-2 focus:ring-faros-teal"
                  >
                    <XMarkIcon className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {detailState.lighthouse ? (
                <LighthousePopoverContent
                  key={detailState.lighthouse.id}
                  lighthouse={{ ...detailState.lighthouse, isVisited: selectedIsVisited }}
                  isAuthenticated={isAuthenticated}
                  actionsDisabled={actionsDisabled}
                  isInWishlist={selectedIsInWishlist}
                  onVisitChange={onVisitChange}
                  onWishlistChange={onWishlistChange}
                />
              ) : detailState.error ? (
                <div className="space-y-3 py-2 text-sm text-faros-muted">
                  <p>{detailState.error}</p>
                  <button
                    type="button"
                    onClick={() => void loadLighthouseDetail(detailState.id)}
                    className="app-button-secondary w-full !py-2"
                  >
                    Retry
                  </button>
                </div>
              ) : (
                <div
                  className="flex animate-pulse flex-col gap-3"
                  role="status"
                  aria-label="Loading lighthouse details"
                >
                  <div className="h-7 w-2/3 rounded bg-faros-line" />
                  <div className="h-32 w-full rounded-xl bg-faros-mint" />
                  <div className="h-4 w-1/2 rounded bg-faros-line" />
                </div>
              )}
            </aside>
          ) : null}

          <section aria-label="Lighthouse results" className="space-y-4">
            <div className="flex items-center justify-between text-sm text-faros-muted" aria-live="polite">
              <span>
                {isLoading
                  ? "Loading lighthouses..."
                  : mode === "nearby"
                  ? `Showing ${visibleResults.length} of ${filteredResults.length.toLocaleString("en-US")} lighthouses sorted by distance`
                  : `Showing ${visibleResults.length} of ${filteredResults.length.toLocaleString("en-US")} ${
                      filteredResults.length === 1 ? "lighthouse" : "lighthouses"
                    }`}
              </span>
            </div>

            {loadError ? (
              <div className="app-card p-8 text-center">
                <p className="text-sm font-semibold text-red-800">{loadError}</p>
                <button
                  type="button"
                  onClick={() => {
                    void ensureLoaded();
                  }}
                  className="app-button-secondary mt-4"
                >
                  Retry loading directory
                </button>
              </div>
            ) : isLoading ? (
              <div className="grid gap-3 sm:grid-cols-2" role="status" aria-label="Loading lighthouses">
                {Array.from({ length: 6 }, (_, index) => (
                  <div key={index} className="app-card h-24 animate-pulse p-4">
                    <div className="h-5 w-2/3 rounded bg-faros-line" />
                    <div className="mt-2 h-4 w-1/2 rounded bg-faros-canvas" />
                  </div>
                ))}
              </div>
            ) : visibleResults.length > 0 ? (
              <>
                <ul className="grid gap-3 sm:grid-cols-2">
                  {visibleResults.map((result) => {
                    const isSelected = detailState?.id === result.record.id;
                    const isVisited = visitedIDs?.has(result.record.id) ?? false;
                    const isWishlist = !isVisited && (wishlistIDs?.has(result.record.id) ?? false);

                    return (
                      <li key={result.record.id}>
                        <button
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => selectLighthouseId(result.record.id)}
                          className={`app-card-interactive flex h-full w-full flex-col justify-between p-4 text-left focus:outline-none focus:ring-2 focus:ring-faros-teal ${
                            isSelected ? "border-faros-teal ring-2 ring-faros-teal/20" : ""
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <h2 className="font-display text-lg font-semibold text-faros-navy">
                              {result.record.name}
                            </h2>
                            {result.distanceKm !== undefined ? (
                              <span className="shrink-0 rounded-full bg-faros-canvas px-2.5 py-0.5 text-xs font-bold text-faros-ink">
                                {formatDistance(result.distanceKm)}
                              </span>
                            ) : null}
                          </div>

                          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                            <p className="text-sm text-faros-muted">
                              {result.record.location || "Coordinates only"}
                            </p>
                            {isVisited ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-faros-mint px-2.5 py-0.5 text-xs font-bold text-faros-teal">
                                <span className="h-1.5 w-1.5 rounded-full bg-faros-teal" aria-hidden="true" />
                                Visited
                              </span>
                            ) : isWishlist ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-900">
                                <span className="h-1.5 w-1.5 rounded-full bg-faros-amber" aria-hidden="true" />
                                Wishlist
                              </span>
                            ) : null}
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>

                {filteredResults.length > visibleResults.length ? (
                  <div className="pt-2 text-center">
                    <button
                      type="button"
                      onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}
                      className="app-button-secondary"
                    >
                      Show more lighthouses ({(filteredResults.length - visibleResults.length).toLocaleString("en-US")} remaining)
                    </button>
                  </div>
                ) : null}
              </>
            ) : (
              <div className="app-card p-10 text-center">
                <div className="app-icon-tile mx-auto">
                  <MapPinIcon className="h-6 w-6" aria-hidden="true" />
                </div>
                <p className="app-copy mx-auto mt-4 max-w-md">
                  No lighthouses match your current search and filters. Try clearing a filter or
                  searching by region or country.
                </p>
              </div>
            )}
          </section>
        </div>
      </div>
    </main>
  );
};

export default LighthouseFallbackList;
