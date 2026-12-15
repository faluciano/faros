import type { Lighthouse } from "../../../types.ts";
import {
  CATALOG_TOTAL_FALLBACK,
  COUNTRY_LIGHTHOUSE_COUNTS,
} from "./countryCatalog.ts";

export type CollectionType = "visited" | "wishlist";

export type SortOption =
  | "default"
  | "name-asc"
  | "name-desc"
  | "country-asc"
  | "height-desc"
  | "oldest";

export type ViewMode = "grid" | "compact";

export interface CollectionFeedback {
  id: number;
  kind: "undo" | "success" | "error";
  message: string;
  actionLabel?: string;
  actionBusyLabel?: string;
  isActionPending?: boolean;
  onAction?: () => void | Promise<void>;
  link?: {
    to: string;
    label: string;
  };
}

export const UNKNOWN_COUNTRY = "Unknown country";

export interface CountryOption {
  country: string;
  count: number;
}

export interface CountryGroup {
  country: string;
  lighthouses: Lighthouse[];
  catalogTotal: number | null;
}

export interface CountryProgressItem {
  country: string;
  count: number;
  catalogTotal: number | null;
  percent: number | null;
  isComplete: boolean;
}

export interface LighthouseHighlight {
  id: string;
  name: string;
  country: string;
  value: number;
}

export interface Milestone {
  id: string;
  title: string;
  description: string;
  category: "count" | "geography" | "discovery";
  current: number;
  target: number;
  achieved: boolean;
  percent: number;
}

export interface CollectionStats {
  totalSaved: number;
  catalogTotal: number;
  globalPercent: number;
  countryCount: number;
  totalCatalogCountries: number;
  regionCount: number;
  tallest: LighthouseHighlight | null;
  oldest: LighthouseHighlight | null;
  countryProgress: CountryProgressItem[];
  completedCountriesCount: number;
  milestones: Milestone[];
  unlockedMilestonesCount: number;
  nextMilestone: Milestone | null;
}

const compareText = (a: string, b: string): number =>
  a.localeCompare(b, undefined, { sensitivity: "base" });

const compareCountryNames = (a: string, b: string): number => {
  if (a === UNKNOWN_COUNTRY && b !== UNKNOWN_COUNTRY) return 1;
  if (b === UNKNOWN_COUNTRY && a !== UNKNOWN_COUNTRY) return -1;
  return compareText(a, b);
};

export { buildLighthouseSharePath as getLighthouseMapHref } from "../../../utils/mapPosition.ts";

export const normalizeCountry = (country: string | null | undefined): string => {
  const trimmed = (country ?? "").trim();
  return trimmed || UNKNOWN_COUNTRY;
};

export const formatLocation = (
  lighthouse: Pick<Lighthouse, "state" | "country">,
): string =>
  [lighthouse.state?.trim(), lighthouse.country?.trim()].filter(Boolean).join(", ");

export const formatPercent = (percent: number): string => {
  if (!Number.isFinite(percent) || percent <= 0) return "0%";
  if (percent < 0.1) return "<0.1%";
  if (percent < 10) return `${Number(percent.toFixed(1))}%`;
  return `${Math.round(Math.min(100, percent))}%`;
};

// Re-inserts a lighthouse at its original index when undoing an action,
// without duplicating it if it is already present.
export const insertLighthouseAt = (
  list: Lighthouse[],
  lighthouse: Lighthouse,
  index: number,
): Lighthouse[] => {
  const withoutExisting = list.filter((item) => item.id !== lighthouse.id);
  const clampedIndex = Math.max(0, Math.min(index, withoutExisting.length));
  return [
    ...withoutExisting.slice(0, clampedIndex),
    lighthouse,
    ...withoutExisting.slice(clampedIndex),
  ];
};

export const filterLighthouses = (
  lighthouses: Lighthouse[],
  { query = "", country = "" }: { query?: string; country?: string },
): Lighthouse[] => {
  const terms = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  const selectedCountry = country.trim();

  if (terms.length === 0 && !selectedCountry) {
    return lighthouses;
  }

  return lighthouses.filter((lighthouse) => {
    if (selectedCountry && normalizeCountry(lighthouse.country) !== selectedCountry) {
      return false;
    }

    if (terms.length === 0) {
      return true;
    }

    const haystack = [
      lighthouse.name,
      lighthouse.state,
      lighthouse.country,
      lighthouse.light_characteristics,
      lighthouse.description,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();

    return terms.every((term) => haystack.includes(term));
  });
};

export const sortLighthouses = (
  lighthouses: Lighthouse[],
  sortBy: SortOption,
): Lighthouse[] => {
  const copy = [...lighthouses];
  if (sortBy === "default") {
    return copy;
  }

  copy.sort((a, b) => {
    switch (sortBy) {
      case "name-asc":
        return compareText(a.name, b.name) || compareText(a.id, b.id);
      case "name-desc":
        return compareText(b.name, a.name) || compareText(a.id, b.id);
      case "country-asc": {
        const countryDiff = compareCountryNames(
          normalizeCountry(a.country),
          normalizeCountry(b.country),
        );
        if (countryDiff !== 0) return countryDiff;
        const stateDiff = compareText(a.state ?? "", b.state ?? "");
        if (stateDiff !== 0) return stateDiff;
        return compareText(a.name, b.name);
      }
      case "height-desc": {
        const aHeight = a.height > 0 ? a.height : -1;
        const bHeight = b.height > 0 ? b.height : -1;
        if (bHeight !== aHeight) return bHeight - aHeight;
        return compareText(a.name, b.name);
      }
      case "oldest": {
        const aYear = a.year_built > 0 ? a.year_built : Number.POSITIVE_INFINITY;
        const bYear = b.year_built > 0 ? b.year_built : Number.POSITIVE_INFINITY;
        if (aYear !== bYear) return aYear - bYear;
        return compareText(a.name, b.name);
      }
      default:
        return 0;
    }
  });

  return copy;
};

export const getAvailableCountries = (lighthouses: Lighthouse[]): CountryOption[] => {
  const counts = new Map<string, number>();
  for (const lighthouse of lighthouses) {
    const country = normalizeCountry(lighthouse.country);
    counts.set(country, (counts.get(country) ?? 0) + 1);
  }

  return Array.from(counts.entries())
    .map(([country, count]) => ({ country, count }))
    .sort((a, b) => compareCountryNames(a.country, b.country));
};

export const groupLighthousesByCountry = (
  lighthouses: Lighthouse[],
  countryTotals: Readonly<Record<string, number>> = COUNTRY_LIGHTHOUSE_COUNTS,
): CountryGroup[] => {
  const groups = new Map<string, Lighthouse[]>();
  for (const lighthouse of lighthouses) {
    const country = normalizeCountry(lighthouse.country);
    const list = groups.get(country);
    if (list) {
      list.push(lighthouse);
    } else {
      groups.set(country, [lighthouse]);
    }
  }

  return Array.from(groups.entries())
    .sort(([countryA], [countryB]) => compareCountryNames(countryA, countryB))
    .map(([country, items]) => {
      const catalogCount = countryTotals[country];
      return {
        country,
        lighthouses: items,
        catalogTotal:
          typeof catalogCount === "number" && catalogCount > 0 ? catalogCount : null,
      };
    });
};

const makeMilestone = (
  id: string,
  title: string,
  description: string,
  category: Milestone["category"],
  current: number,
  target: number,
): Milestone => {
  const clampedCurrent = Math.max(0, current);
  const achieved = clampedCurrent >= target;
  return {
    id,
    title,
    description,
    category,
    current: Math.min(clampedCurrent, target),
    target,
    achieved,
    percent: target > 0 ? Math.min(100, (clampedCurrent / target) * 100) : 100,
  };
};

export const computeCollectionStats = (
  lighthouses: Lighthouse[],
  {
    catalogTotal: rawCatalogTotal,
    countryTotals = COUNTRY_LIGHTHOUSE_COUNTS,
  }: {
    catalogTotal?: number;
    countryTotals?: Readonly<Record<string, number>>;
  } = {},
): CollectionStats => {
  const uniqueById = new Map<string, Lighthouse>();
  for (const lighthouse of lighthouses) {
    if (!uniqueById.has(lighthouse.id)) {
      uniqueById.set(lighthouse.id, lighthouse);
    }
  }
  const unique = Array.from(uniqueById.values());

  const totalSaved = unique.length;
  const baseCatalogTotal =
    rawCatalogTotal && rawCatalogTotal > 0 ? rawCatalogTotal : CATALOG_TOTAL_FALLBACK;
  const catalogTotal = Math.max(totalSaved, baseCatalogTotal);
  const globalPercent =
    catalogTotal > 0 ? Math.min(100, (totalSaved / catalogTotal) * 100) : 0;

  const countryCounts = new Map<string, number>();
  const regions = new Set<string>();
  let tallest: LighthouseHighlight | null = null;
  let oldest: LighthouseHighlight | null = null;
  let pre1900Count = 0;
  let tall40mCount = 0;

  for (const lighthouse of unique) {
    const country = (lighthouse.country ?? "").trim();
    const state = (lighthouse.state ?? "").trim();

    if (country) {
      countryCounts.set(country, (countryCounts.get(country) ?? 0) + 1);
    }
    if (state) {
      regions.add(`${country.toLowerCase()}::${state.toLowerCase()}`);
    }

    if (lighthouse.height > 0) {
      if (lighthouse.height >= 40) {
        tall40mCount += 1;
      }
      if (
        !tallest ||
        lighthouse.height > tallest.value ||
        (lighthouse.height === tallest.value && compareText(lighthouse.name, tallest.name) < 0)
      ) {
        tallest = {
          id: lighthouse.id,
          name: lighthouse.name,
          country,
          value: lighthouse.height,
        };
      }
    }

    if (lighthouse.year_built > 0) {
      if (lighthouse.year_built < 1900) {
        pre1900Count += 1;
      }
      if (
        !oldest ||
        lighthouse.year_built < oldest.value ||
        (lighthouse.year_built === oldest.value && compareText(lighthouse.name, oldest.name) < 0)
      ) {
        oldest = {
          id: lighthouse.id,
          name: lighthouse.name,
          country,
          value: lighthouse.year_built,
        };
      }
    }
  }

  const countryProgress: CountryProgressItem[] = Array.from(countryCounts.entries())
    .map(([country, count]) => {
      const rawTotal = countryTotals[country];
      const effectiveTotal =
        typeof rawTotal === "number" && rawTotal > 0 ? Math.max(count, rawTotal) : null;
      const percent =
        effectiveTotal !== null ? Math.min(100, (count / effectiveTotal) * 100) : null;
      return {
        country,
        count,
        catalogTotal: effectiveTotal,
        percent,
        isComplete: effectiveTotal !== null && count >= effectiveTotal,
      };
    })
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      const aPercent = a.percent ?? -1;
      const bPercent = b.percent ?? -1;
      if (bPercent !== aPercent) return bPercent - aPercent;
      return compareText(a.country, b.country);
    });

  const completedCountriesCount = countryProgress.filter((item) => item.isComplete).length;
  const countryCount = countryCounts.size;

  const milestones: Milestone[] = [
    makeMilestone("first-light", "First Light", "Log your first lighthouse", "count", totalSaved, 1),
    makeMilestone("harbor-watch", "Harbor Watch", "Visit 5 lighthouses", "count", totalSaved, 5),
    makeMilestone("coastal-keeper", "Coastal Keeper", "Visit 10 lighthouses", "count", totalSaved, 10),
    makeMilestone("navigator", "Navigator", "Visit 25 lighthouses", "count", totalSaved, 25),
    makeMilestone("voyager", "Voyager", "Visit 50 lighthouses", "count", totalSaved, 50),
    makeMilestone("master-keeper", "Master Keeper", "Visit 100 lighthouses", "count", totalSaved, 100),
    makeMilestone("crossing-borders", "Crossing Borders", "Visit lighthouses in 2 countries", "geography", countryCount, 2),
    makeMilestone("globe-trotter", "Globe Trotter", "Visit lighthouses in 5 countries", "geography", countryCount, 5),
    makeMilestone("world-mariner", "World Mariner", "Visit lighthouses in 10 countries", "geography", countryCount, 10),
    makeMilestone("full-coastline", "Full Coastline", "Complete every cataloged lighthouse in a country", "geography", completedCountriesCount, 1),
    makeMilestone("century-beacon", "Century Beacon", "Visit a lighthouse built before 1900", "discovery", pre1900Count, 1),
    makeMilestone("skyward-tower", "Skyward Tower", "Visit a lighthouse 40 m or taller", "discovery", tall40mCount, 1),
  ];

  const unlockedMilestonesCount = milestones.filter((milestone) => milestone.achieved).length;
  const nextMilestone =
    milestones.find((milestone) => milestone.category === "count" && !milestone.achieved) ??
    milestones.find((milestone) => !milestone.achieved) ??
    null;

  return {
    totalSaved,
    catalogTotal,
    globalPercent,
    countryCount,
    totalCatalogCountries: Object.keys(countryTotals).length,
    regionCount: regions.size,
    tallest,
    oldest,
    countryProgress,
    completedCountriesCount,
    milestones,
    unlockedMilestonesCount,
    nextMilestone,
  };
};
