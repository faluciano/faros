// Compact static search index format and pure client-side search/nearby
// helpers. Shared between scripts/export_static.ts, scripts/generate_search_index.ts,
// and the frontend so the reader and writer cannot drift apart.

export const SEARCH_INDEX_FILE = "search.json";
export const SEARCH_INDEX_VERSION = 1;

const COORDINATE_DECIMALS = 5;
const EARTH_RADIUS_KM = 6371.0088;

export interface LighthouseSearchSourceRecord {
  id: string;
  name: string;
  state: string;
  country: string;
  longitude: number;
  latitude: number;
}

export type LighthouseSearchTuple = [
  id: string,
  name: string,
  stateIndex: number,
  countryIndex: number,
  longitude: number,
  latitude: number,
];

export interface LighthouseSearchIndex {
  version: typeof SEARCH_INDEX_VERSION;
  states: string[];
  countries: string[];
  items: LighthouseSearchTuple[];
}

export interface LighthouseSearchRecord {
  id: string;
  name: string;
  state: string;
  country: string;
  location: string;
  longitude: number;
  latitude: number;
  normalizedName: string;
  normalizedState: string;
  normalizedCountry: string;
  normalizedText: string;
}

export interface HydratedSearchData {
  records: LighthouseSearchRecord[];
  states: string[];
  countries: string[];
}

export interface GeoPoint {
  latitude: number;
  longitude: number;
}

export interface LighthouseSearchResult {
  record: LighthouseSearchRecord;
  score: number;
  distanceKm?: number;
}

export interface SearchOptions {
  country?: string;
  limit?: number;
  allowedIds?: ReadonlySet<string>;
}

export interface NearbyOptions {
  country?: string;
  limit?: number;
  maxDistanceKm?: number;
  allowedIds?: ReadonlySet<string>;
}

export interface SearchQueryResponse {
  results: LighthouseSearchResult[];
  totalMatches: number;
}

const DIACRITICS_REGEX = /[\u0300-\u036f]/g;
const NON_ALPHANUMERIC_REGEX = /[^\p{L}\p{N}]+/gu;
const SPECIAL_FOLD_MAP: Readonly<Record<string, string>> = {
  æ: "ae",
  œ: "oe",
  ø: "o",
  ß: "ss",
  ł: "l",
  đ: "d",
  ð: "d",
  þ: "th",
};
const SPECIAL_FOLD_REGEX = /[æœøßłđðþ]/g;

const compareCodeUnits = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const roundCoordinate = (value: number): number => Number(value.toFixed(COORDINATE_DECIMALS));

const isValidCoordinates = (latitude: number, longitude: number): boolean =>
  Number.isFinite(latitude) &&
  Number.isFinite(longitude) &&
  Math.abs(latitude) <= 90 &&
  Math.abs(longitude) <= 180;

export const formatLocation = (state: string, country: string): string =>
  [state, country].filter(Boolean).join(", ");

export const normalizeSearchText = (value: string): string =>
  value
    .toLowerCase()
    .normalize("NFD")
    .replace(DIACRITICS_REGEX, "")
    .replace(SPECIAL_FOLD_REGEX, (character) => SPECIAL_FOLD_MAP[character] ?? character)
    .replace(NON_ALPHANUMERIC_REGEX, " ")
    .trim();

export const buildSearchIndex = (
  records: Iterable<LighthouseSearchSourceRecord>,
): LighthouseSearchIndex => {
  const deduped = new Map<string, LighthouseSearchSourceRecord>();
  const stateSet = new Set<string>();
  const countrySet = new Set<string>();

  for (const record of records) {
    const id = record.id.trim();
    if (!id || !isValidCoordinates(record.latitude, record.longitude)) {
      continue;
    }
    const name = record.name.trim();
    const state = record.state.trim();
    const country = record.country.trim();
    if (state) {
      stateSet.add(state);
    }
    if (country) {
      countrySet.add(country);
    }
    deduped.set(id, {
      id,
      name,
      state,
      country,
      longitude: roundCoordinate(record.longitude),
      latitude: roundCoordinate(record.latitude),
    });
  }

  const states = [...stateSet].sort(compareCodeUnits);
  const countries = [...countrySet].sort(compareCodeUnits);
  const stateIndices = new Map(states.map((value, index) => [value, index]));
  const countryIndices = new Map(countries.map((value, index) => [value, index]));

  const sortedRecords = [...deduped.values()].sort((a, b) => compareCodeUnits(a.id, b.id));
  const items: LighthouseSearchTuple[] = sortedRecords.map((record) => [
    record.id,
    record.name,
    record.state ? (stateIndices.get(record.state) ?? -1) : -1,
    record.country ? (countryIndices.get(record.country) ?? -1) : -1,
    record.longitude,
    record.latitude,
  ]);

  return {
    version: SEARCH_INDEX_VERSION,
    states,
    countries,
    items,
  };
};

export const hydrateSearchIndex = (index: LighthouseSearchIndex): HydratedSearchData => {
  const states = index.states ?? [];
  const countries = index.countries ?? [];
  const records: LighthouseSearchRecord[] = [];

  for (const tuple of index.items ?? []) {
    const [id, name, stateIndex, countryIndex, longitude, latitude] = tuple;
    if (!id || !isValidCoordinates(latitude, longitude)) {
      continue;
    }
    const state = stateIndex >= 0 ? (states[stateIndex] ?? "") : "";
    const country = countryIndex >= 0 ? (countries[countryIndex] ?? "") : "";
    const normalizedName = normalizeSearchText(name);
    const normalizedState = normalizeSearchText(state);
    const normalizedCountry = normalizeSearchText(country);
    const normalizedText = [normalizedName, normalizedState, normalizedCountry]
      .filter(Boolean)
      .join(" ");

    records.push({
      id,
      name,
      state,
      country,
      location: formatLocation(state, country),
      longitude,
      latitude,
      normalizedName,
      normalizedState,
      normalizedCountry,
      normalizedText,
    });
  }

  return { records, states, countries };
};

const matchesWordPrefix = (field: string, token: string): boolean =>
  field.startsWith(token) || field.includes(` ${token}`);

const scoreRecord = (
  record: LighthouseSearchRecord,
  normalizedQuery: string,
  tokens: readonly string[],
): number => {
  for (const token of tokens) {
    if (!record.normalizedText.includes(token)) {
      return 0;
    }
  }

  let score = 0;

  if (record.normalizedName === normalizedQuery) {
    score += 1000;
  } else if (record.normalizedName.startsWith(normalizedQuery)) {
    score += 800;
  } else if (record.normalizedName.includes(` ${normalizedQuery}`)) {
    score += 650;
  } else if (record.normalizedName.includes(normalizedQuery)) {
    score += 500;
  }

  if (record.normalizedState === normalizedQuery) {
    score += 420;
  } else if (record.normalizedState.startsWith(normalizedQuery)) {
    score += 320;
  }

  if (record.normalizedCountry === normalizedQuery) {
    score += 380;
  } else if (record.normalizedCountry.startsWith(normalizedQuery)) {
    score += 280;
  }

  for (const token of tokens) {
    if (matchesWordPrefix(record.normalizedName, token)) {
      score += 120;
    } else if (record.normalizedName.includes(token)) {
      score += 80;
    } else if (matchesWordPrefix(record.normalizedState, token)) {
      score += 60;
    } else if (record.normalizedState.includes(token)) {
      score += 40;
    } else if (matchesWordPrefix(record.normalizedCountry, token)) {
      score += 50;
    } else if (record.normalizedCountry.includes(token)) {
      score += 30;
    }
  }

  return score;
};

const compareAlphabetically = (a: LighthouseSearchRecord, b: LighthouseSearchRecord): number => {
  const nameOrder = a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
  return nameOrder !== 0 ? nameOrder : compareCodeUnits(a.id, b.id);
};

export const searchLighthouses = (
  records: readonly LighthouseSearchRecord[],
  query: string,
  options: SearchOptions = {},
): SearchQueryResponse => {
  const normalizedQuery = normalizeSearchText(query);
  const countryFilter = options.country?.trim() || "";
  const allowedIds = options.allowedIds;
  const limit = options.limit ?? 25;

  const matched: LighthouseSearchResult[] = [];

  if (!normalizedQuery) {
    for (const record of records) {
      if (countryFilter && record.country !== countryFilter) {
        continue;
      }
      if (allowedIds && !allowedIds.has(record.id)) {
        continue;
      }
      matched.push({ record, score: 0 });
    }
    matched.sort((a, b) => compareAlphabetically(a.record, b.record));
    return {
      results: limit > 0 ? matched.slice(0, limit) : matched,
      totalMatches: matched.length,
    };
  }

  const tokens = [...new Set(normalizedQuery.split(" ").filter(Boolean))];
  for (const record of records) {
    if (countryFilter && record.country !== countryFilter) {
      continue;
    }
    if (allowedIds && !allowedIds.has(record.id)) {
      continue;
    }
    const score = scoreRecord(record, normalizedQuery, tokens);
    if (score > 0) {
      matched.push({ record, score });
    }
  }

  matched.sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    return compareAlphabetically(a.record, b.record);
  });

  return {
    results: limit > 0 ? matched.slice(0, limit) : matched,
    totalMatches: matched.length,
  };
};

const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;

export const haversineDistanceKm = (from: GeoPoint, to: GeoPoint): number => {
  const deltaLat = toRadians(to.latitude - from.latitude);
  const deltaLon = toRadians(to.longitude - from.longitude);
  const lat1 = toRadians(from.latitude);
  const lat2 = toRadians(to.latitude);

  const sinHalfLat = Math.sin(deltaLat / 2);
  const sinHalfLon = Math.sin(deltaLon / 2);
  const a =
    sinHalfLat * sinHalfLat +
    Math.cos(lat1) * Math.cos(lat2) * sinHalfLon * sinHalfLon;
  const clamped = Math.min(1, Math.max(0, a));
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(clamped));
};

export const findNearbyLighthouses = (
  records: readonly LighthouseSearchRecord[],
  origin: GeoPoint,
  options: NearbyOptions = {},
): SearchQueryResponse => {
  if (!isValidCoordinates(origin.latitude, origin.longitude)) {
    return { results: [], totalMatches: 0 };
  }

  const countryFilter = options.country?.trim() || "";
  const allowedIds = options.allowedIds;
  const maxDistanceKm = options.maxDistanceKm;
  const limit = options.limit ?? 25;

  const matched: LighthouseSearchResult[] = [];
  for (const record of records) {
    if (countryFilter && record.country !== countryFilter) {
      continue;
    }
    if (allowedIds && !allowedIds.has(record.id)) {
      continue;
    }
    const distanceKm = haversineDistanceKm(origin, record);
    if (maxDistanceKm !== undefined && distanceKm > maxDistanceKm) {
      continue;
    }
    matched.push({ record, score: 0, distanceKm });
  }

  matched.sort((a, b) => {
    const distanceDiff = (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity);
    if (distanceDiff !== 0) {
      return distanceDiff;
    }
    return compareAlphabetically(a.record, b.record);
  });

  return {
    results: limit > 0 ? matched.slice(0, limit) : matched,
    totalMatches: matched.length,
  };
};

export const formatDistance = (distanceKm: number): string => {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) {
    return "";
  }
  if (distanceKm < 1) {
    const meters = Math.max(10, Math.round((distanceKm * 1000) / 10) * 10);
    return `${meters} m`;
  }
  if (distanceKm < 10) {
    return `${distanceKm.toFixed(1)} km`;
  }
  return `${Math.round(distanceKm).toLocaleString("en-US")} km`;
};
