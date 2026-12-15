import VisitJournal from "./VisitJournal";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowPathIcon,
  ArrowUturnLeftIcon,
  BookmarkIcon,
  CheckCircleIcon,
  ExclamationTriangleIcon,
  GlobeAltIcon,
  ListBulletIcon,
  MagnifyingGlassIcon,
  MapIcon,
  MapPinIcon,
  Squares2X2Icon,
  TrashIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";
import type { Lighthouse } from "../../../types";
import LighthouseImage from "./LighthouseImage";
import PhotoCredit from "./PhotoCredit";
import PersonalStatsPanel from "./PersonalStatsPanel";
import {
  computeCollectionStats,
  filterLighthouses,
  formatLocation,
  getAvailableCountries,
  getLighthouseMapHref,
  groupLighthousesByCountry,
  sortLighthouses,
  type CollectionFeedback,
  type CollectionType,
  type SortOption,
  type ViewMode,
} from "./collectionUtils.ts";
import { CATALOG_TOTAL_FALLBACK } from "./countryCatalog.ts";

interface LighthouseListProps {
  collection: CollectionType;
  lighthouses: Lighthouse[];
  catalogTotal?: number;
  onRemove: (lighthouse: Lighthouse) => void | Promise<void>;
  onMarkVisited?: (lighthouse: Lighthouse) => void | Promise<void>;
  pendingIds?: ReadonlySet<string>;
  feedback?: CollectionFeedback | null;
  onDismissFeedback?: () => void;
  title: string;
  eyebrow?: string;
  emptyTitle?: string;
  emptyMessage: string;
  otherCollectionLink?: {
    to: string;
    label: string;
  };
}

const VIEW_MODE_STORAGE_KEY = "faros.collection.viewMode";

const readStoredViewMode = (): ViewMode => {
  try {
    const stored = window.localStorage.getItem(VIEW_MODE_STORAGE_KEY);
    return stored === "compact" ? "compact" : "grid";
  } catch {
    return "grid";
  }
};

const writeStoredViewMode = (mode: ViewMode) => {
  try {
    window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage quota / privacy mode errors.
  }
};

const SORT_OPTIONS: ReadonlyArray<{ value: SortOption; label: string }> = [
  { value: "default", label: "Saved order" },
  { value: "name-asc", label: "Name (A–Z)" },
  { value: "name-desc", label: "Name (Z–A)" },
  { value: "country-asc", label: "Country (A–Z)" },
  { value: "height-desc", label: "Tallest first" },
  { value: "oldest", label: "Oldest built" },
];

const LighthouseList = ({
  collection,
  lighthouses,
  catalogTotal = CATALOG_TOTAL_FALLBACK,
  onRemove,
  onMarkVisited,
  pendingIds,
  feedback,
  onDismissFeedback,
  title,
  eyebrow = "Your collection",
  emptyTitle,
  emptyMessage,
  otherCollectionLink,
}: LighthouseListProps) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCountry, setSelectedCountry] = useState("");
  const [sortBy, setSortBy] = useState<SortOption>("default");
  const [groupByCountry, setGroupByCountry] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>(readStoredViewMode);

  const isWishlist = collection === "wishlist";

  const stats = useMemo(
    () => computeCollectionStats(lighthouses, { catalogTotal }),
    [lighthouses, catalogTotal],
  );

  const availableCountries = useMemo(
    () => getAvailableCountries(lighthouses),
    [lighthouses],
  );

  const effectiveCountry = useMemo(
    () =>
      selectedCountry &&
      availableCountries.some((option) => option.country === selectedCountry)
        ? selectedCountry
        : "",
    [availableCountries, selectedCountry],
  );

  const filteredAndSorted = useMemo(() => {
    const filtered = filterLighthouses(lighthouses, {
      query: searchQuery,
      country: effectiveCountry,
    });
    return sortLighthouses(filtered, sortBy);
  }, [lighthouses, searchQuery, effectiveCountry, sortBy]);

  const groupedLighthouses = useMemo(
    () => (groupByCountry ? groupLighthousesByCountry(filteredAndSorted) : []),
    [groupByCountry, filteredAndSorted],
  );

  const hasActiveFilters = Boolean(searchQuery.trim() || effectiveCountry);

  const handleViewModeChange = (nextMode: ViewMode) => {
    setViewMode(nextMode);
    writeStoredViewMode(nextMode);
  };

  const handleClearFilters = () => {
    setSearchQuery("");
    setSelectedCountry("");
  };

  const renderGridItem = (lighthouse: Lighthouse) => {
    const mapHref = getLighthouseMapHref(lighthouse.id);
    const location = formatLocation(lighthouse);
    const isPending = pendingIds?.has(lighthouse.id) ?? false;

    return (
      <article
        key={lighthouse.id}
        className="app-card-interactive flex flex-col overflow-hidden"
      >
        <Link
          to={mapHref}
          aria-label={`View ${lighthouse.name} on the map`}
          className="group relative block overflow-hidden focus:outline-none focus:ring-2 focus:ring-inset focus:ring-faros-teal"
        >
          <LighthouseImage
            image={lighthouse.image}
            name={lighthouse.name}
            className="h-48 w-full transition duration-300 group-hover:scale-[1.02]"
          />
          <span className="pointer-events-none absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-faros-navy/80 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur-sm transition group-hover:bg-faros-teal">
            <MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
            Map
          </span>
        </Link>

        <div className="flex flex-1 flex-col p-5">
          <h3 className="font-display text-2xl font-semibold text-faros-navy">
            <Link
              to={mapHref}
              className="transition hover:text-faros-teal hover:underline focus:outline-none focus:text-faros-teal focus:underline"
            >
              {lighthouse.name}
            </Link>
          </h3>

          {location ? (
            <p className="mt-1.5 text-sm font-medium text-faros-muted">{location}</p>
          ) : null}

          {lighthouse.height > 0 ||
          lighthouse.year_built > 0 ||
          lighthouse.light_characteristics ? (
            <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
              {lighthouse.height > 0 ? (
                <span className="rounded-full bg-faros-canvas px-2.5 py-1 font-semibold text-faros-ink">
                  {lighthouse.height} m
                </span>
              ) : null}
              {lighthouse.year_built > 0 ? (
                <span className="rounded-full bg-faros-canvas px-2.5 py-1 font-semibold text-faros-ink">
                  Built {lighthouse.year_built}
                </span>
              ) : null}
              {lighthouse.light_characteristics ? (
                <span
                  className="max-w-full truncate rounded-full bg-faros-sand px-2.5 py-1 font-medium text-faros-muted"
                  title={lighthouse.light_characteristics}
                >
                  {lighthouse.light_characteristics}
                </span>
              ) : null}
            </div>
          ) : null}

          <div className="mt-3 text-xs text-faros-muted/80">
            <PhotoCredit lighthouse={lighthouse} />
          </div>

          {!isWishlist && <VisitJournal lighthouseId={lighthouse.id} />}
          <div className="mt-auto flex flex-col gap-2 pt-5">
            {isWishlist && onMarkVisited ? (
              <button
                type="button"
                onClick={() => onMarkVisited(lighthouse)}
                disabled={isPending}
                className="app-button-primary w-full !py-2.5"
              >
                <CheckCircleIcon className="h-4 w-4" aria-hidden="true" />
                {isPending ? "Updating..." : "Mark as visited"}
              </button>
            ) : null}

            <div className="flex gap-2">
              <Link
                to={mapHref}
                className="app-button-secondary flex-1 !py-2.5"
              >
                <MapIcon className="h-4 w-4" aria-hidden="true" />
                View on map
              </Link>
              <button
                type="button"
                onClick={() => onRemove(lighthouse)}
                disabled={isPending}
                className={
                  isWishlist
                    ? "app-button flex-1 border border-red-200 bg-white !py-2.5 text-red-700 hover:border-red-300 hover:bg-red-50 focus:ring-faros-coral"
                    : "app-button-danger flex-1 !py-2.5"
                }
              >
                <TrashIcon className="h-4 w-4" aria-hidden="true" />
                {isPending ? "Removing..." : "Remove"}
              </button>
            </div>
          </div>
        </div>
      </article>
    );
  };

  const renderCompactRow = (lighthouse: Lighthouse) => {
    const mapHref = getLighthouseMapHref(lighthouse.id);
    const location = formatLocation(lighthouse);
    const isPending = pendingIds?.has(lighthouse.id) ?? false;
    const detailParts = [
      location,
      lighthouse.height > 0 ? `${lighthouse.height} m` : "",
      lighthouse.year_built > 0 ? `Built ${lighthouse.year_built}` : "",
    ].filter(Boolean);

    return (
      <li
        key={lighthouse.id}
        className="flex flex-col gap-3 p-3.5 transition hover:bg-faros-sand/40 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:p-4"
      >
        <div className="flex min-w-0 flex-1 items-center gap-3.5">
          <Link
            to={mapHref}
            aria-label={`View ${lighthouse.name} on the map`}
            className="shrink-0 overflow-hidden rounded-xl focus:outline-none focus:ring-2 focus:ring-faros-teal"
          >
            <LighthouseImage
              image={lighthouse.image}
              name={lighthouse.name}
              className="h-14 w-14 rounded-xl"
            />
          </Link>

          <div className="min-w-0 flex-1">
            <h3 className="truncate font-display text-lg font-semibold text-faros-navy sm:text-xl">
              <Link
                to={mapHref}
                className="transition hover:text-faros-teal hover:underline focus:outline-none focus:text-faros-teal focus:underline"
              >
                {lighthouse.name}
              </Link>
            </h3>
            {detailParts.length > 0 ? (
              <p className="mt-0.5 truncate text-xs font-medium text-faros-muted sm:text-sm">
                {detailParts.join(" · ")}
              </p>
            ) : null}
            <div className="mt-0.5 text-[11px] text-faros-muted/80">
              <PhotoCredit lighthouse={lighthouse} />
            </div>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Link
            to={mapHref}
            className="app-button-secondary !px-3 !py-2 text-xs"
          >
            <MapIcon className="h-3.5 w-3.5" aria-hidden="true" />
            Map
          </Link>
          {isWishlist && onMarkVisited ? (
            <button
              type="button"
              onClick={() => onMarkVisited(lighthouse)}
              disabled={isPending}
              className="app-button-primary !px-3 !py-2 text-xs"
            >
              <CheckCircleIcon className="h-3.5 w-3.5" aria-hidden="true" />
              {isPending ? "Updating..." : "Mark visited"}
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => onRemove(lighthouse)}
            disabled={isPending}
            aria-label={`Remove ${lighthouse.name}`}
            className="app-button border border-red-200 bg-white !px-3 !py-2 text-xs text-red-700 hover:border-red-300 hover:bg-red-50 focus:ring-faros-coral"
          >
            <TrashIcon className="h-3.5 w-3.5" aria-hidden="true" />
            {isPending ? "Removing..." : "Remove"}
          </button>
        </div>
        {!isWishlist && <div className="w-full"><VisitJournal lighthouseId={lighthouse.id} /></div>}
      </li>
    );
  };

  const renderCollectionItems = (items: Lighthouse[]) => {
    if (viewMode === "compact") {
      return (
        <ul className="app-card divide-y divide-faros-line overflow-hidden">
          {items.map(renderCompactRow)}
        </ul>
      );
    }

    return (
      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {items.map(renderGridItem)}
      </div>
    );
  };

  return (
    <main className="app-page">
      <div className="app-shell">
        {/* Page Header */}
        <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="app-eyebrow">{eyebrow}</p>
            <h1 className="app-heading mt-2">{title}</h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex items-center gap-2 rounded-full bg-faros-mint px-4 py-2 text-sm font-bold text-faros-teal">
              {isWishlist ? (
                <BookmarkIcon className="h-4 w-4" aria-hidden="true" />
              ) : (
                <MapPinIcon className="h-4 w-4" aria-hidden="true" />
              )}
              {lighthouses.length.toLocaleString()}{" "}
              {isWishlist ? "on wishlist" : "visited"}
            </div>
            <Link to="/lighthouse" className="app-button-secondary !py-2 text-xs sm:text-sm">
              <MapIcon className="h-4 w-4" aria-hidden="true" />
              Explore map
            </Link>
          </div>
        </div>

        {/* Inline Action Feedback / Undo / Error Banner */}
        {feedback ? (
          <div
            role={feedback.kind === "error" ? "alert" : "status"}
            aria-live={feedback.kind === "error" ? "assertive" : "polite"}
            className={`mb-6 flex flex-col gap-3 rounded-2xl border px-4 py-3.5 text-sm shadow-faros-sm sm:flex-row sm:items-center sm:justify-between ${
              feedback.kind === "error"
                ? "border-red-200 bg-red-50 text-red-900"
                : "border-faros-teal/25 bg-white text-faros-navy"
            }`}
          >
            <div className="flex items-start gap-2.5 sm:items-center">
              {feedback.kind === "error" ? (
                <ExclamationTriangleIcon
                  className="mt-0.5 h-5 w-5 shrink-0 text-faros-coral sm:mt-0"
                  aria-hidden="true"
                />
              ) : (
                <CheckCircleIcon
                  className="mt-0.5 h-5 w-5 shrink-0 text-faros-teal sm:mt-0"
                  aria-hidden="true"
                />
              )}
              <p className="font-medium">
                {feedback.message}
                {feedback.link ? (
                  <>
                    {" "}
                    <Link
                      to={feedback.link.to}
                      className="font-bold text-faros-teal underline underline-offset-2 hover:text-faros-teal-dark"
                    >
                      {feedback.link.label}
                    </Link>
                  </>
                ) : null}
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-2 self-end sm:self-center">
              {feedback.onAction && feedback.actionLabel ? (
                <button
                  type="button"
                  onClick={() => feedback.onAction?.()}
                  disabled={feedback.isActionPending}
                  className={
                    feedback.kind === "error"
                      ? "inline-flex items-center gap-1.5 rounded-lg bg-faros-coral px-3 py-1.5 text-xs font-bold text-white transition hover:bg-red-700 focus:outline-none focus:ring-2 focus:ring-faros-coral disabled:opacity-50"
                      : "inline-flex items-center gap-1.5 rounded-lg bg-faros-teal px-3 py-1.5 text-xs font-bold text-white transition hover:bg-faros-teal-dark focus:outline-none focus:ring-2 focus:ring-faros-teal disabled:opacity-50"
                  }
                >
                  {feedback.kind === "error" ? (
                    <ArrowPathIcon className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <ArrowUturnLeftIcon className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {feedback.isActionPending
                    ? feedback.actionBusyLabel ?? "Working..."
                    : feedback.actionLabel}
                </button>
              ) : null}

              {onDismissFeedback ? (
                <button
                  type="button"
                  onClick={onDismissFeedback}
                  aria-label="Dismiss notification"
                  className="grid h-8 w-8 place-items-center rounded-lg text-faros-muted transition hover:bg-faros-canvas hover:text-faros-navy focus:outline-none focus:ring-2 focus:ring-faros-teal"
                >
                  <XMarkIcon className="h-4 w-4" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        {lighthouses.length > 0 ? (
          <>
            {/* Personal Stats, Country Progress & Milestones */}
            <PersonalStatsPanel
              collection={collection}
              stats={stats}
              selectedCountry={effectiveCountry}
              onSelectCountry={setSelectedCountry}
            />

            {/* Search, Filter, Sort, Grouping & Layout Controls */}
            <section
              aria-label="Filter and display controls"
              className="app-card mb-6 p-4 sm:p-5"
            >
              <div className="grid gap-3 md:grid-cols-12">
                {/* Search */}
                <div className="relative md:col-span-5">
                  <label htmlFor="collection-search" className="sr-only">
                    Search lighthouses
                  </label>
                  <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5">
                    <MagnifyingGlassIcon
                      className="h-5 w-5 text-faros-muted"
                      aria-hidden="true"
                    />
                  </div>
                  <input
                    id="collection-search"
                    type="text"
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    placeholder="Search by name, region, country, or light..."
                    className="app-input !py-2.5 pl-10 pr-9 text-sm"
                  />
                  {searchQuery ? (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      aria-label="Clear search"
                      className="absolute inset-y-0 right-0 flex items-center pr-3 text-faros-muted hover:text-faros-navy"
                    >
                      <XMarkIcon className="h-4 w-4" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>

                {/* Country Filter */}
                <div className="md:col-span-4">
                  <label htmlFor="collection-country-filter" className="sr-only">
                    Filter by country
                  </label>
                  <select
                    id="collection-country-filter"
                    value={effectiveCountry}
                    onChange={(event) => setSelectedCountry(event.target.value)}
                    className="app-input !py-2.5 text-sm"
                  >
                    <option value="">
                      All countries ({availableCountries.length})
                    </option>
                    {availableCountries.map((option) => (
                      <option key={option.country} value={option.country}>
                        {option.country} ({option.count})
                      </option>
                    ))}
                  </select>
                </div>

                {/* Sort */}
                <div className="md:col-span-3">
                  <label htmlFor="collection-sort" className="sr-only">
                    Sort lighthouses
                  </label>
                  <select
                    id="collection-sort"
                    value={sortBy}
                    onChange={(event) => setSortBy(event.target.value as SortOption)}
                    className="app-input !py-2.5 text-sm"
                  >
                    {SORT_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        Sort: {option.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3 border-t border-faros-line pt-3.5">
                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-faros-muted sm:text-sm">
                  <span>
                    {hasActiveFilters
                      ? `Showing ${filteredAndSorted.length} of ${lighthouses.length} lighthouses`
                      : `${lighthouses.length.toLocaleString()} ${
                          lighthouses.length === 1 ? "lighthouse" : "lighthouses"
                        }${
                          stats.countryCount > 0
                            ? ` across ${stats.countryCount} ${
                                stats.countryCount === 1 ? "country" : "countries"
                              }`
                            : ""
                        }`}
                  </span>
                  {hasActiveFilters ? (
                    <button
                      type="button"
                      onClick={handleClearFilters}
                      className="rounded-lg bg-faros-mint px-2.5 py-1 text-xs font-bold text-faros-teal transition hover:bg-faros-teal hover:text-white"
                    >
                      Clear filters
                    </button>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setGroupByCountry((current) => !current)}
                    aria-pressed={groupByCountry}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition focus:outline-none focus:ring-2 focus:ring-faros-teal ${
                      groupByCountry
                        ? "border-faros-teal bg-faros-mint text-faros-teal"
                        : "border-faros-line bg-white text-faros-ink hover:border-faros-teal/40 hover:bg-faros-mint/35"
                    }`}
                  >
                    <GlobeAltIcon className="h-4 w-4" aria-hidden="true" />
                    Group by country
                  </button>

                  <div
                    role="group"
                    aria-label="Layout view"
                    className="app-segmented grid-cols-2 gap-1"
                  >
                    <button
                      type="button"
                      onClick={() => handleViewModeChange("grid")}
                      aria-pressed={viewMode === "grid"}
                      className={`app-segment inline-flex items-center justify-center gap-1.5 !px-3 !py-1.5 text-xs ${
                        viewMode === "grid" ? "app-segment-active" : ""
                      }`}
                    >
                      <Squares2X2Icon className="h-4 w-4" aria-hidden="true" />
                      Grid
                    </button>
                    <button
                      type="button"
                      onClick={() => handleViewModeChange("compact")}
                      aria-pressed={viewMode === "compact"}
                      className={`app-segment inline-flex items-center justify-center gap-1.5 !px-3 !py-1.5 text-xs ${
                        viewMode === "compact" ? "app-segment-active" : ""
                      }`}
                    >
                      <ListBulletIcon className="h-4 w-4" aria-hidden="true" />
                      Compact
                    </button>
                  </div>
                </div>
              </div>
            </section>

            {/* Lighthouse Results or Filtered Empty State */}
            {filteredAndSorted.length > 0 ? (
              groupByCountry ? (
                <div className="space-y-8">
                  {groupedLighthouses.map((group) => (
                    <section key={group.country} aria-label={group.country}>
                      <div className="mb-3.5 flex flex-wrap items-baseline justify-between gap-2 border-b border-faros-line pb-2">
                        <h2 className="font-display text-xl font-semibold text-faros-navy sm:text-2xl">
                          {group.country}
                        </h2>
                        <span className="text-xs font-semibold text-faros-muted sm:text-sm">
                          {group.lighthouses.length.toLocaleString()}{" "}
                          {hasActiveFilters
                            ? "matching"
                            : isWishlist
                            ? "saved"
                            : "visited"}
                          {group.catalogTotal !== null
                            ? ` · ${group.catalogTotal.toLocaleString()} in catalog`
                            : ""}
                        </span>
                      </div>
                      {renderCollectionItems(group.lighthouses)}
                    </section>
                  ))}
                </div>
              ) : (
                renderCollectionItems(filteredAndSorted)
              )
            ) : (
              <div className="app-card p-8 text-center sm:p-10">
                <div className="app-icon-tile mx-auto">
                  <MagnifyingGlassIcon className="h-6 w-6" aria-hidden="true" />
                </div>
                <h2 className="app-heading mt-4 text-xl sm:text-2xl">
                  No matching lighthouses
                </h2>
                <p className="app-copy mx-auto mt-2 max-w-md text-sm">
                  Nothing in your {isWishlist ? "wishlist" : "visited log"} matches{" "}
                  {searchQuery.trim() ? `“${searchQuery.trim()}”` : "your current filter"}
                  {effectiveCountry ? ` in ${effectiveCountry}` : ""}.
                </p>
                <button
                  type="button"
                  onClick={handleClearFilters}
                  className="app-button-primary mt-5"
                >
                  Clear filters
                </button>
              </div>
            )}
          </>
        ) : (
          /* Useful Empty State when collection has zero saved lighthouses */
          <section className="app-card p-8 text-center sm:p-12">
            <div className="app-icon-tile mx-auto h-14 w-14 rounded-2xl">
              {isWishlist ? (
                <BookmarkIcon className="h-7 w-7" aria-hidden="true" />
              ) : (
                <MapPinIcon className="h-7 w-7" aria-hidden="true" />
              )}
            </div>
            <h2 className="app-heading mt-5">
              {emptyTitle ??
                (isWishlist ? "Start planning your next coast" : "Your lighthouse log is empty")}
            </h2>
            <p className="app-copy mx-auto mt-3 max-w-xl">{emptyMessage}</p>

            <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
              <Link to="/lighthouse" className="app-button-primary">
                <MapIcon className="h-5 w-5" aria-hidden="true" />
                Explore {catalogTotal.toLocaleString()} lighthouses on the map
              </Link>
              {otherCollectionLink ? (
                <Link to={otherCollectionLink.to} className="app-button-secondary">
                  {otherCollectionLink.label}
                </Link>
              ) : null}
            </div>

            <div className="mx-auto mt-8 grid max-w-3xl gap-3 text-left sm:grid-cols-3">
              <div className="app-panel p-4">
                <p className="text-xs font-bold uppercase tracking-[0.14em] text-faros-teal">
                  1. Browse the map
                </p>
                <p className="mt-1 text-xs leading-5 text-faros-muted">
                  Zoom into any coastline and select a beacon to inspect its height, light, and history.
                </p>
              </div>
              <div className="app-panel p-4">
                <p className="text-xs font-bold uppercase tracking-[0.14em] text-faros-teal">
                  {isWishlist ? "2. Save future stops" : "2. Log each visit"}
                </p>
                <p className="mt-1 text-xs leading-5 text-faros-muted">
                  {isWishlist
                    ? "Add lighthouses you want to visit later, then check them off here when you arrive."
                    : "Mark lighthouses as visited to track country coverage and unlock explorer milestones."}
                </p>
              </div>
              <div className="app-panel p-4">
                <p className="text-xs font-bold uppercase tracking-[0.14em] text-faros-teal">
                  3. Jump right back
                </p>
                <p className="mt-1 text-xs leading-5 text-faros-muted">
                  Every saved lighthouse links straight back to its marker on the map for quick trip planning.
                </p>
              </div>
            </div>
          </section>
        )}
      </div>
    </main>
  );
};

export default LighthouseList;
