import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  findNearbyLighthouses,
  searchLighthouses,
  type GeoPoint,
  type HydratedSearchData,
  type LighthouseSearchResult,
} from "../utils/lighthouseSearch";
import {
  getCachedLighthouseSearchData,
  getLighthouseSearchData,
} from "../utils/lighthouseSearchClient";

export type SearchMode = "search" | "nearby";

export interface UseLighthouseSearchOptions {
  // Load search.json immediately on mount (used by the WebGL fallback list).
  eager?: boolean;
  // Maximum results returned per query (0 = unlimited).
  limit?: number;
  // Optional country filter (exact country name).
  country?: string;
  // Optional allow-list of lighthouse IDs (e.g. visited/wishlist filter).
  allowedIds?: ReadonlySet<string>;
  // Called whenever geolocation succeeds with the user's coordinates.
  onLocate?: (point: GeoPoint) => void;
}

const getGeolocationErrorMessage = (error: GeolocationPositionError): string => {
  switch (error.code) {
    case error.PERMISSION_DENIED:
      return "Location access was blocked. Allow location permissions in your browser to find nearby lighthouses.";
    case error.POSITION_UNAVAILABLE:
      return "Your location could not be determined right now. Try again in a moment.";
    case error.TIMEOUT:
      return "Location lookup timed out. Please try again.";
    default:
      return "Unable to determine your location right now.";
  }
};

export const useLighthouseSearch = ({
  eager = false,
  limit = 25,
  country = "",
  allowedIds,
  onLocate,
}: UseLighthouseSearchOptions = {}) => {
  const [data, setData] = useState<HydratedSearchData | null>(() =>
    getCachedLighthouseSearchData(),
  );
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [query, setQueryState] = useState("");
  const [mode, setMode] = useState<SearchMode>("search");
  const [userLocation, setUserLocation] = useState<GeoPoint | null>(null);
  const [isLocating, setIsLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);

  const isMountedRef = useRef(true);
  const onLocateRef = useRef(onLocate);
  onLocateRef.current = onLocate;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const ensureLoaded = useCallback(async (): Promise<HydratedSearchData | null> => {
    const cached = getCachedLighthouseSearchData();
    if (cached) {
      if (isMountedRef.current) {
        setData(cached);
        setLoadError(null);
      }
      return cached;
    }

    setIsLoading(true);
    setLoadError(null);
    try {
      const loaded = await getLighthouseSearchData();
      if (isMountedRef.current) {
        setData(loaded);
      }
      return loaded;
    } catch (error: unknown) {
      if (isMountedRef.current) {
        setLoadError(
          error instanceof Error ? error.message : "Failed to load lighthouse search index",
        );
      }
      return null;
    } finally {
      if (isMountedRef.current) {
        setIsLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (eager && !data) {
      void ensureLoaded();
    }
  }, [eager, data, ensureLoaded]);

  const setQuery = useCallback((value: string) => {
    setQueryState(value);
    if (value.trim().length > 0) {
      setMode("search");
      setLocationError(null);
    }
  }, []);

  const clearSearch = useCallback(() => {
    setQueryState("");
    setMode("search");
    setLocationError(null);
  }, []);

  const clearNearby = useCallback(() => {
    setMode("search");
    setLocationError(null);
  }, []);

  const requestNearby = useCallback(() => {
    setLocationError(null);
    void ensureLoaded();

    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setLocationError("Geolocation is not supported by this browser.");
      return;
    }

    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (!isMountedRef.current) {
          return;
        }
        const point: GeoPoint = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        };
        setUserLocation(point);
        setQueryState("");
        setMode("nearby");
        setIsLocating(false);
        setLocationError(null);
        onLocateRef.current?.(point);
      },
      (error) => {
        if (!isMountedRef.current) {
          return;
        }
        setIsLocating(false);
        setLocationError(getGeolocationErrorMessage(error));
      },
      {
        enableHighAccuracy: false,
        timeout: 10000,
        maximumAge: 300000,
      },
    );
  }, [ensureLoaded]);

  const { results, totalMatches } = useMemo<{
    results: LighthouseSearchResult[];
    totalMatches: number;
  }>(() => {
    if (!data) {
      return { results: [], totalMatches: 0 };
    }

    if (mode === "nearby" && userLocation) {
      return findNearbyLighthouses(data.records, userLocation, {
        country,
        allowedIds,
        limit,
      });
    }

    return searchLighthouses(data.records, query, {
      country,
      allowedIds,
      limit,
    });
  }, [data, mode, userLocation, query, country, allowedIds, limit]);

  return {
    query,
    setQuery,
    mode,
    results,
    totalMatches,
    countries: data?.countries ?? [],
    totalIndexed: data?.records.length ?? 0,
    isLoaded: data !== null,
    isLoading,
    loadError,
    ensureLoaded,
    userLocation,
    isLocating,
    locationError,
    requestNearby,
    clearNearby,
    clearSearch,
  };
};
