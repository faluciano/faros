// Pure helpers for persisting map viewport state and building/reading
// shareable /lighthouse?id= links.

export const MAP_VIEW_STORAGE_KEY = "faros:map-view-state:v1";
export const LIGHTHOUSE_ID_PARAM = "id";
export const LIGHTHOUSE_FOCUS_ZOOM = 12;
export const NEARBY_FOCUS_ZOOM = 9;

export interface MapViewState {
  latitude: number;
  longitude: number;
  zoom: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export const DEFAULT_MAP_VIEW_STATE: MapViewState = {
  latitude: 39.8283,
  longitude: -98.5795,
  zoom: 4,
};

const MIN_ZOOM = 0;
const MAX_ZOOM = 22;

const roundTo = (value: number, decimals: number): number => Number(value.toFixed(decimals));

export const isValidMapViewState = (value: unknown): value is MapViewState => {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Partial<Record<keyof MapViewState, unknown>>;
  return (
    typeof candidate.latitude === "number" &&
    typeof candidate.longitude === "number" &&
    typeof candidate.zoom === "number" &&
    Number.isFinite(candidate.latitude) &&
    Number.isFinite(candidate.longitude) &&
    Number.isFinite(candidate.zoom) &&
    Math.abs(candidate.latitude) <= 90 &&
    Math.abs(candidate.longitude) <= 180 &&
    candidate.zoom >= MIN_ZOOM &&
    candidate.zoom <= MAX_ZOOM
  );
};

export const normalizeMapViewState = (viewState: MapViewState): MapViewState => ({
  latitude: roundTo(viewState.latitude, 5),
  longitude: roundTo(viewState.longitude, 5),
  zoom: roundTo(viewState.zoom, 2),
});

export const parseMapViewState = (raw: string | null): MapViewState | null => {
  if (!raw) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return isValidMapViewState(parsed) ? normalizeMapViewState(parsed) : null;
  } catch {
    return null;
  }
};

export const serializeMapViewState = (viewState: MapViewState): string =>
  JSON.stringify(normalizeMapViewState(viewState));

export const readPersistedMapViewState = (
  storage: StorageLike | null | undefined,
  fallback: MapViewState = DEFAULT_MAP_VIEW_STATE,
): MapViewState => {
  if (!storage) {
    return fallback;
  }
  try {
    const parsed = parseMapViewState(storage.getItem(MAP_VIEW_STORAGE_KEY));
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
};

export const writePersistedMapViewState = (
  viewState: MapViewState,
  storage: StorageLike | null | undefined,
): boolean => {
  if (!storage || !isValidMapViewState(viewState)) {
    return false;
  }
  try {
    storage.setItem(MAP_VIEW_STORAGE_KEY, serializeMapViewState(viewState));
    return true;
  } catch {
    return false;
  }
};

export const getLighthouseIdFromSearch = (search: string): string | null => {
  const params = new URLSearchParams(search);
  const raw = params.get(LIGHTHOUSE_ID_PARAM);
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
};

export const buildLighthouseSharePath = (id: string): string =>
  `/lighthouse?${LIGHTHOUSE_ID_PARAM}=${encodeURIComponent(id.trim())}`;

export const buildLighthouseShareUrl = (id: string, origin?: string): string => {
  const path = buildLighthouseSharePath(id);
  const normalizedOrigin = origin?.replace(/\/+$/, "");
  return normalizedOrigin ? `${normalizedOrigin}${path}` : path;
};
