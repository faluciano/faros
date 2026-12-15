import { useState } from "react";
import { Link } from "react-router-dom";
import {
  CheckCircleIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  GlobeAltIcon,
  MapPinIcon,
  SparklesIcon,
  TrophyIcon,
} from "@heroicons/react/24/outline";
import {
  formatPercent,
  getLighthouseMapHref,
  type CollectionStats,
  type CollectionType,
} from "./collectionUtils.ts";

interface PersonalStatsPanelProps {
  collection: CollectionType;
  stats: CollectionStats;
  selectedCountry: string;
  onSelectCountry: (country: string) => void;
}

const INITIAL_COUNTRY_LIMIT = 6;
const INITIAL_MILESTONE_LIMIT = 6;

const PersonalStatsPanel = ({
  collection,
  stats,
  selectedCountry,
  onSelectCountry,
}: PersonalStatsPanelProps) => {
  const [showDetails, setShowDetails] = useState(true);
  const [showAllCountries, setShowAllCountries] = useState(false);
  const [showAllMilestones, setShowAllMilestones] = useState(false);

  const isVisited = collection === "visited";
  const barColor = isVisited ? "bg-faros-teal" : "bg-faros-amber";
  const visibleCountries = showAllCountries
    ? stats.countryProgress
    : stats.countryProgress.slice(0, INITIAL_COUNTRY_LIMIT);

  const sortedMilestones = [
    ...stats.milestones.filter((milestone) => milestone.achieved),
    ...stats.milestones.filter((milestone) => !milestone.achieved),
  ];
  const visibleMilestones = showAllMilestones
    ? sortedMilestones
    : sortedMilestones.slice(0, INITIAL_MILESTONE_LIMIT);

  const topCountry = stats.countryProgress[0] ?? null;

  return (
    <section aria-label="Personal lighthouse statistics" className="app-card mb-6 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="app-eyebrow">{isVisited ? "Personal stats" : "Trip overview"}</p>
          <h2 className="mt-1 font-display text-xl font-semibold text-faros-navy sm:text-2xl">
            {isVisited ? "Your lighthouse progress" : "Where you want to go next"}
          </h2>
        </div>

        {(stats.countryProgress.length > 0 || isVisited) && (
          <button
            type="button"
            onClick={() => setShowDetails((current) => !current)}
            aria-expanded={showDetails}
            className="inline-flex items-center gap-1.5 rounded-lg border border-faros-line bg-white px-3 py-1.5 text-xs font-bold text-faros-ink transition hover:border-faros-teal/40 hover:bg-faros-mint/40 focus:outline-none focus:ring-2 focus:ring-faros-teal"
          >
            {showDetails ? "Hide breakdown" : "Show breakdown"}
            {showDetails ? (
              <ChevronUpIcon className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronDownIcon className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        )}
      </div>

      {/* Top KPI summary row */}
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="app-panel p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-bold uppercase tracking-[0.14em] text-faros-muted">
            <span>{isVisited ? "Logged" : "Planned"}</span>
            <MapPinIcon className="h-4 w-4 text-faros-teal" aria-hidden="true" />
          </div>
          <p className="mt-2 font-display text-3xl font-semibold text-faros-navy">
            {stats.totalSaved.toLocaleString()}
          </p>
          <p className="mt-1 text-xs font-medium text-faros-muted">
            {formatPercent(stats.globalPercent)} of {stats.catalogTotal.toLocaleString()} cataloged
          </p>
          <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-faros-line/70">
            <div
              className={`h-full rounded-full transition-all ${barColor}`}
              style={{ width: `${Math.max(stats.totalSaved > 0 ? 2 : 0, stats.globalPercent)}%` }}
            />
          </div>
        </div>

        <div className="app-panel p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-bold uppercase tracking-[0.14em] text-faros-muted">
            <span>Countries</span>
            <GlobeAltIcon className="h-4 w-4 text-faros-teal" aria-hidden="true" />
          </div>
          <p className="mt-2 font-display text-3xl font-semibold text-faros-navy">
            {stats.countryCount}
          </p>
          <p className="mt-1 text-xs font-medium text-faros-muted">
            of {stats.totalCatalogCountries} countries
            {stats.regionCount > 0
              ? ` · ${stats.regionCount} ${stats.regionCount === 1 ? "region" : "regions"}`
              : ""}
          </p>
          {stats.completedCountriesCount > 0 ? (
            <p className="mt-2 inline-flex items-center gap-1 rounded-full bg-faros-mint px-2 py-0.5 text-[11px] font-bold text-faros-teal">
              <CheckCircleIcon className="h-3.5 w-3.5" aria-hidden="true" />
              {stats.completedCountriesCount} completed
            </p>
          ) : null}
        </div>

        <div className="app-panel p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-bold uppercase tracking-[0.14em] text-faros-muted">
            <span>Highlights</span>
            <SparklesIcon className="h-4 w-4 text-faros-amber" aria-hidden="true" />
          </div>
          {stats.tallest || stats.oldest ? (
            <div className="mt-2 space-y-2 text-xs">
              {stats.tallest ? (
                <div className="min-w-0">
                  <span className="font-semibold text-faros-muted">Tallest: </span>
                  <Link
                    to={getLighthouseMapHref(stats.tallest.id)}
                    className="font-bold text-faros-navy underline decoration-faros-teal/40 underline-offset-2 transition hover:text-faros-teal"
                  >
                    {stats.tallest.name}
                  </Link>
                  <span className="text-faros-muted"> ({stats.tallest.value} m)</span>
                </div>
              ) : null}
              {stats.oldest ? (
                <div className="min-w-0">
                  <span className="font-semibold text-faros-muted">Oldest: </span>
                  <Link
                    to={getLighthouseMapHref(stats.oldest.id)}
                    className="font-bold text-faros-navy underline decoration-faros-teal/40 underline-offset-2 transition hover:text-faros-teal"
                  >
                    {stats.oldest.name}
                  </Link>
                  <span className="text-faros-muted"> ({stats.oldest.value})</span>
                </div>
              ) : null}
            </div>
          ) : (
            <p className="mt-2 text-xs leading-5 text-faros-muted">
              Height and build-year records appear here when available on your saved lighthouses.
            </p>
          )}
        </div>

        <div className="app-panel p-4">
          {isVisited ? (
            <>
              <div className="flex items-center justify-between gap-2 text-xs font-bold uppercase tracking-[0.14em] text-faros-muted">
                <span>Milestones</span>
                <TrophyIcon className="h-4 w-4 text-faros-amber" aria-hidden="true" />
              </div>
              <p className="mt-2 font-display text-3xl font-semibold text-faros-navy">
                {stats.unlockedMilestonesCount}
                <span className="text-lg font-normal text-faros-muted">
                  /{stats.milestones.length}
                </span>
              </p>
              {stats.nextMilestone ? (
                <>
                  <p className="mt-1 truncate text-xs font-medium text-faros-muted">
                    Next: <span className="font-semibold text-faros-ink">{stats.nextMilestone.title}</span>{" "}
                    ({stats.nextMilestone.current}/{stats.nextMilestone.target})
                  </p>
                  <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-faros-line/70">
                    <div
                      className="h-full rounded-full bg-faros-amber transition-all"
                      style={{ width: `${stats.nextMilestone.percent}%` }}
                    />
                  </div>
                </>
              ) : (
                <p className="mt-1 text-xs font-semibold text-faros-teal">
                  Every milestone unlocked!
                </p>
              )}
            </>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 text-xs font-bold uppercase tracking-[0.14em] text-faros-muted">
                <span>Top destination</span>
                <TrophyIcon className="h-4 w-4 text-faros-amber" aria-hidden="true" />
              </div>
              {topCountry ? (
                <>
                  <p className="mt-2 truncate font-display text-2xl font-semibold text-faros-navy">
                    {topCountry.country}
                  </p>
                  <p className="mt-1 text-xs font-medium text-faros-muted">
                    {topCountry.count} saved
                    {topCountry.catalogTotal
                      ? ` of ${topCountry.catalogTotal.toLocaleString()} (${formatPercent(topCountry.percent ?? 0)})`
                      : ""}
                  </p>
                  {topCountry.percent !== null ? (
                    <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-faros-line/70">
                      <div
                        className="h-full rounded-full bg-faros-amber transition-all"
                        style={{ width: `${Math.max(4, topCountry.percent)}%` }}
                      />
                    </div>
                  ) : null}
                </>
              ) : (
                <p className="mt-2 text-xs text-faros-muted">
                  Add lighthouses with country data to see your top destination.
                </p>
              )}
            </>
          )}
        </div>
      </div>

      {/* Expandable Country Progress + Milestones breakdown */}
      {showDetails && (stats.countryProgress.length > 0 || isVisited) ? (
        <div
          className={`mt-5 grid gap-5 border-t border-faros-line pt-5 ${
            isVisited && stats.countryProgress.length > 0 ? "lg:grid-cols-2" : ""
          }`}
        >
          {stats.countryProgress.length > 0 ? (
            <div>
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-[0.16em] text-faros-muted">
                  Country progress
                </h3>
                <span className="text-xs text-faros-muted">Click a country to filter</span>
              </div>

              <div className="space-y-2">
                {visibleCountries.map((item) => {
                  const isActive = selectedCountry === item.country;
                  return (
                    <button
                      key={item.country}
                      type="button"
                      onClick={() => onSelectCountry(isActive ? "" : item.country)}
                      aria-pressed={isActive}
                      className={`w-full rounded-xl border px-3.5 py-2.5 text-left transition focus:outline-none focus:ring-2 focus:ring-faros-teal ${
                        isActive
                          ? "border-faros-teal bg-faros-mint/55"
                          : "border-faros-line bg-white hover:border-faros-teal/40 hover:bg-faros-sand/50"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-sm">
                        <span className="truncate font-semibold text-faros-navy">
                          {item.country}
                        </span>
                        <span className="shrink-0 text-xs font-semibold text-faros-muted">
                          {item.count.toLocaleString()}
                          {item.catalogTotal !== null
                            ? ` / ${item.catalogTotal.toLocaleString()}`
                            : ""}
                          {item.percent !== null ? ` · ${formatPercent(item.percent)}` : ""}
                        </span>
                      </div>
                      {item.percent !== null ? (
                        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-faros-line/70">
                          <div
                            className={`h-full rounded-full transition-all ${
                              item.isComplete ? "bg-faros-teal" : barColor
                            }`}
                            style={{ width: `${Math.max(3, item.percent)}%` }}
                          />
                        </div>
                      ) : null}
                    </button>
                  );
                })}
              </div>

              {stats.countryProgress.length > INITIAL_COUNTRY_LIMIT ? (
                <button
                  type="button"
                  onClick={() => setShowAllCountries((current) => !current)}
                  className="mt-3 text-xs font-bold text-faros-teal transition hover:text-faros-teal-dark hover:underline"
                >
                  {showAllCountries
                    ? "Show fewer countries"
                    : `Show all ${stats.countryProgress.length} countries`}
                </button>
              ) : null}
            </div>
          ) : null}

          {isVisited ? (
            <div>
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-[0.16em] text-faros-muted">
                  Milestones
                </h3>
                <span className="text-xs font-semibold text-faros-teal">
                  {stats.unlockedMilestonesCount} of {stats.milestones.length} unlocked
                </span>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2">
                {visibleMilestones.map((milestone) => (
                  <div
                    key={milestone.id}
                    className={`rounded-xl border p-3 ${
                      milestone.achieved
                        ? "border-faros-teal/30 bg-faros-mint/40"
                        : "border-faros-line bg-white"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-bold text-faros-navy">{milestone.title}</p>
                      {milestone.achieved ? (
                        <CheckCircleIcon
                          className="h-4 w-4 shrink-0 text-faros-teal"
                          aria-label="Unlocked"
                        />
                      ) : (
                        <span className="shrink-0 text-xs font-semibold text-faros-muted">
                          {milestone.current}/{milestone.target}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-faros-muted">{milestone.description}</p>
                    {!milestone.achieved ? (
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-faros-line/70">
                        <div
                          className="h-full rounded-full bg-faros-amber transition-all"
                          style={{ width: `${milestone.percent}%` }}
                        />
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>

              {stats.milestones.length > INITIAL_MILESTONE_LIMIT ? (
                <button
                  type="button"
                  onClick={() => setShowAllMilestones((current) => !current)}
                  className="mt-3 text-xs font-bold text-faros-teal transition hover:text-faros-teal-dark hover:underline"
                >
                  {showAllMilestones
                    ? "Show fewer milestones"
                    : `Show all ${stats.milestones.length} milestones`}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
};

export default PersonalStatsPanel;
