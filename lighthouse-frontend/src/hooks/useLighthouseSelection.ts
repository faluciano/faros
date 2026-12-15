import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { useSearchParams } from "react-router-dom";
import type { MapLayerMouseEvent, MapRef, ViewStateChangeEvent } from "react-map-gl/maplibre";
import type { Point } from "geojson";
import type { GeoJSONSource } from "maplibre-gl";
import type { Lighthouse, LighthouseMapData } from "../types";
import { getCachedLighthouse, getLighthouseByID } from "../utils/api";
import { MAP_DEFAULTS } from "../utils/map";
import {
  LIGHTHOUSE_FOCUS_ZOOM,
  LIGHTHOUSE_ID_PARAM,
  NEARBY_FOCUS_ZOOM,
  readPersistedMapViewState,
  writePersistedMapViewState,
  type MapViewState,
  type StorageLike,
} from "../utils/mapPosition";

// How far below the map's centre a selected marker is placed, as a fraction
// of the map's height. The popup's max-height in index.css assumes this.
const SELECTED_MARKER_OFFSET = 0.3;

export interface LighthouseSelection {
  id: string;
  longitude: number;
  latitude: number;
  // null while the details request is in flight.
  details: Lighthouse | null;
  hasError: boolean;
}

export interface LighthouseTarget {
  id: string;
  longitude: number;
  latitude: number;
  details?: Lighthouse | null;
}

export interface SelectLighthouseOptions {
  camera?: "fly" | "ease" | "none";
  zoom?: number;
  syncUrl?: boolean;
}

export interface FlyToLocationTarget {
  latitude: number;
  longitude: number;
  zoom?: number;
}

interface SelectionLayers {
  // Layer ID of each clickable point layer.
  pointLayerIDs: readonly string[];
  // Cluster layer ID -> the source that owns it.
  clusterSources: Readonly<Record<string, string>>;
  // Optional GeoJSON map data used to resolve /lighthouse?id= coordinates immediately.
  mapData?: LighthouseMapData | null;
  // Minimum zoom used when flying to a lighthouse from search or a shared link.
  focusZoom?: number;
}

interface PendingCameraMove {
  longitude: number;
  latitude: number;
  zoom?: number;
  camera: "fly" | "ease";
  withPopupOffset: boolean;
}

const getBrowserStorage = (): StorageLike | null => {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

const prefersReducedMotion = (): boolean =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const findCoordinatesInMapData = (
  mapData: LighthouseMapData | null | undefined,
  id: string,
): [number, number] | null => {
  if (!mapData) {
    return null;
  }
  for (const feature of mapData.features) {
    const featureId = String(feature.properties?.id ?? feature.id ?? "");
    if (featureId === id) {
      const [longitude, latitude] = feature.geometry.coordinates;
      if (Number.isFinite(longitude) && Number.isFinite(latitude)) {
        return [longitude, latitude];
      }
    }
  }
  return null;
};

// Shared click, hover, deep-link (?id=), fly-to, and map position persistence
// behaviour for the lighthouse maps. A marker click opens the popup at once
// from the marker's own coordinates and fills in the details when they arrive;
// hovering a marker starts that request early.
export const useLighthouseSelection = (
  mapRef: RefObject<MapRef>,
  {
    pointLayerIDs,
    clusterSources,
    mapData = null,
    focusZoom = LIGHTHOUSE_FOCUS_ZOOM,
  }: SelectionLayers,
) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const urlId = searchParams.get(LIGHTHOUSE_ID_PARAM)?.trim() || null;

  const [selection, setSelection] = useState<LighthouseSelection | null>(null);
  const [notFoundId, setNotFoundId] = useState<string | null>(null);
  const [isHoveringFeature, setIsHoveringFeature] = useState(false);

  const requestIDRef = useRef(0);
  const mapDataRef = useRef(mapData);
  mapDataRef.current = mapData;
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const isMapLoadedRef = useRef(false);
  const pendingCameraRef = useRef<PendingCameraMove | null>(null);
  const lastHandledUrlIdRef = useRef<string | null>(null);

  const [initialViewState] = useState<MapViewState>(() => {
    const defaultViewState: MapViewState = {
      latitude: MAP_DEFAULTS.CENTER.latitude,
      longitude: MAP_DEFAULTS.CENTER.longitude,
      zoom: MAP_DEFAULTS.ZOOM,
    };
    if (urlId) {
      const cached = getCachedLighthouse(urlId);
      if (cached) {
        return {
          latitude: cached.latitude,
          longitude: cached.longitude,
          zoom: focusZoom,
        };
      }
      const coords = findCoordinatesInMapData(mapData, urlId);
      if (coords) {
        return {
          latitude: coords[1],
          longitude: coords[0],
          zoom: focusZoom,
        };
      }
    }
    return readPersistedMapViewState(getBrowserStorage(), defaultViewState);
  });

  const applyCameraMove = useCallback(
    (move: PendingCameraMove): boolean => {
      const map = mapRef.current?.getMap();
      if (!map) {
        return false;
      }
      if (!isMapLoadedRef.current && !map.loaded()) {
        return false;
      }
      isMapLoadedRef.current = true;

      const containerHeight = map.getContainer()?.clientHeight ?? 0;
      // Mobile details cover the bottom of the map. Keep the pin above the sheet.
      const offsetRatio = window.matchMedia("(max-width: 767px)").matches ? -0.24 : SELECTED_MARKER_OFFSET;
      const offset: [number, number] = move.withPopupOffset
        ? [0, Math.round(containerHeight * offsetRatio)]
        : [0, 0];

      const targetZoom =
        move.camera === "fly"
          ? Math.max(map.getZoom(), move.zoom ?? focusZoom)
          : move.zoom;

      if (prefersReducedMotion()) {
        map.easeTo({
          center: [move.longitude, move.latitude],
          offset,
          ...(targetZoom !== undefined ? { zoom: targetZoom } : {}),
          duration: 0,
        });
        return true;
      }

      if (move.camera === "fly") {
        map.flyTo({
          center: [move.longitude, move.latitude],
          offset,
          ...(targetZoom !== undefined ? { zoom: targetZoom } : {}),
          duration: 900,
          essential: true,
        });
      } else {
        map.easeTo({
          center: [move.longitude, move.latitude],
          offset,
          ...(targetZoom !== undefined ? { zoom: targetZoom } : {}),
          duration: 350,
        });
      }
      return true;
    },
    [mapRef, focusZoom],
  );

  const flushPendingCamera = useCallback(() => {
    const pending = pendingCameraRef.current;
    if (!pending) {
      return;
    }
    if (applyCameraMove(pending)) {
      pendingCameraRef.current = null;
    }
  }, [applyCameraMove]);

  const scheduleCameraMove = useCallback(
    (move: PendingCameraMove) => {
      if (applyCameraMove(move)) {
        pendingCameraRef.current = null;
        return;
      }
      pendingCameraRef.current = move;
      const map = mapRef.current?.getMap();
      if (map) {
        map.once("load", flushPendingCamera);
      }
    },
    [applyCameraMove, flushPendingCamera, mapRef],
  );

  const handleMapLoad = useCallback(() => {
    isMapLoadedRef.current = true;
    flushPendingCamera();
  }, [flushPendingCamera]);

  const handleMoveEnd = useCallback((event: ViewStateChangeEvent) => {
    writePersistedMapViewState(
      {
        latitude: event.viewState.latitude,
        longitude: event.viewState.longitude,
        zoom: event.viewState.zoom,
      },
      getBrowserStorage(),
    );
  }, []);

  const syncUrlId = useCallback(
    (id: string | null) => {
      lastHandledUrlIdRef.current = id;
      setSearchParams(
        (current) => {
          const existing = current.get(LIGHTHOUSE_ID_PARAM);
          if ((id ?? null) === (existing ?? null)) {
            return current;
          }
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

  const clearSelection = useCallback(() => {
    requestIDRef.current += 1;
    pendingCameraRef.current = null;
    setSelection(null);
    setNotFoundId(null);
    syncUrlId(null);
  }, [syncUrlId]);

  const dismissNotFound = useCallback(() => {
    setNotFoundId(null);
    syncUrlId(null);
  }, [syncUrlId]);

  const flyToLocation = useCallback(
    ({ latitude, longitude, zoom = NEARBY_FOCUS_ZOOM }: FlyToLocationTarget) => {
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
        return;
      }
      scheduleCameraMove({
        latitude,
        longitude,
        zoom,
        camera: "fly",
        withPopupOffset: false,
      });
    },
    [scheduleCameraMove],
  );

  const selectLighthouse = useCallback(
    async (
      target: string | LighthouseTarget,
      options: SelectLighthouseOptions = {},
    ) => {
      const id = (typeof target === "string" ? target : target.id).trim();
      if (!id) {
        return;
      }

      const camera = options.camera ?? "fly";
      const syncUrl = options.syncUrl ?? true;

      if (syncUrl) {
        syncUrlId(id);
      }

      const requestID = requestIDRef.current + 1;
      requestIDRef.current = requestID;
      setNotFoundId(null);

      const cached =
        (typeof target === "object" ? target.details : undefined) ??
        getCachedLighthouse(id) ??
        null;

      let longitude: number | null =
        typeof target === "object" ? target.longitude : cached?.longitude ?? null;
      let latitude: number | null =
        typeof target === "object" ? target.latitude : cached?.latitude ?? null;

      if (longitude === null || latitude === null) {
        const mapCoords = findCoordinatesInMapData(mapDataRef.current, id);
        if (mapCoords) {
          longitude = mapCoords[0];
          latitude = mapCoords[1];
        }
      }

      if (longitude !== null && latitude !== null) {
        if (camera !== "none") {
          scheduleCameraMove({
            longitude,
            latitude,
            zoom: options.zoom,
            camera,
            withPopupOffset: true,
          });
        }
        setSelection({
          id,
          longitude,
          latitude,
          details: cached,
          hasError: false,
        });
        if (cached) {
          return;
        }
      }

      try {
        const details = await getLighthouseByID(id);
        if (requestIDRef.current !== requestID) {
          return;
        }
        const resolvedLongitude = longitude ?? details.longitude;
        const resolvedLatitude = latitude ?? details.latitude;
        if ((longitude === null || latitude === null) && camera !== "none") {
          scheduleCameraMove({
            longitude: resolvedLongitude,
            latitude: resolvedLatitude,
            zoom: options.zoom,
            camera,
            withPopupOffset: true,
          });
        }
        setSelection({
          id,
          longitude: resolvedLongitude,
          latitude: resolvedLatitude,
          details,
          hasError: false,
        });
      } catch (detailError) {
        console.error("Failed to fetch lighthouse details:", detailError);
        if (requestIDRef.current !== requestID) {
          return;
        }
        if (longitude !== null && latitude !== null) {
          setSelection((current) =>
            current?.id === id ? { ...current, hasError: true } : current,
          );
        } else {
          setSelection(null);
          setNotFoundId(id);
        }
      }
    },
    [scheduleCameraMove, syncUrlId],
  );

  // Sync incoming /lighthouse?id= links (initial load, navigation, back/forward).
  useEffect(() => {
    if (urlId) {
      if (urlId === lastHandledUrlIdRef.current) {
        return;
      }
      lastHandledUrlIdRef.current = urlId;
      if (selectionRef.current?.id === urlId) {
        return;
      }
      void selectLighthouse(urlId, { camera: "fly", syncUrl: false });
      return;
    }

    if (lastHandledUrlIdRef.current !== null) {
      lastHandledUrlIdRef.current = null;
      requestIDRef.current += 1;
      pendingCameraRef.current = null;
      setSelection(null);
      setNotFoundId(null);
    }
  }, [urlId, selectLighthouse]);

  // Flush any queued camera move if mapRef mounted after selection began.
  useEffect(() => {
    if (pendingCameraRef.current) {
      flushPendingCamera();
    }
  }, [selection, mapData, flushPendingCamera]);

  const handleMapClick = useCallback(
    async (event: MapLayerMouseEvent) => {
      const feature = event.features?.[0];
      if (!feature) {
        clearSelection();
        return;
      }
      const coordinates = (feature.geometry as Point).coordinates as [number, number];

      const clusterSourceID = clusterSources[feature.layer.id];
      if (clusterSourceID) {
        clearSelection();
        const map = mapRef.current?.getMap();
        const source = map?.getSource(clusterSourceID) as GeoJSONSource | undefined;
        const clusterID = Number(feature.properties?.cluster_id);
        if (!map || !source || !Number.isFinite(clusterID)) {
          return;
        }
        try {
          const zoom = await source.getClusterExpansionZoom(clusterID);
          map.easeTo({ center: coordinates, zoom });
        } catch (clusterError) {
          console.error("Failed to expand lighthouse cluster:", clusterError);
        }
        return;
      }

      if (!pointLayerIDs.includes(feature.layer.id)) {
        return;
      }
      const id = String(feature.properties?.id ?? feature.id ?? "");
      if (!id) {
        return;
      }

      await selectLighthouse(
        { id, longitude: coordinates[0], latitude: coordinates[1] },
        { camera: "ease", syncUrl: true },
      );
    },
    [mapRef, pointLayerIDs, clusterSources, clearSelection, selectLighthouse],
  );

  const handleMouseMove = useCallback(
    (event: MapLayerMouseEvent) => {
      const feature = event.features?.[0];
      setIsHoveringFeature(Boolean(feature));
      if (!feature || !pointLayerIDs.includes(feature.layer.id)) {
        return;
      }
      const id = String(feature.properties?.id ?? feature.id ?? "");
      if (id) {
        // Deduplicated by the API layer; errors surface on click instead.
        getLighthouseByID(id).catch(() => undefined);
      }
    },
    [pointLayerIDs],
  );

  return {
    selection,
    notFoundId,
    dismissNotFound,
    clearSelection,
    selectLighthouse,
    flyToLocation,
    handleMapClick,
    handleMouseMove,
    handleMapLoad,
    handleMoveEnd,
    initialViewState,
    cursor: isHoveringFeature ? "pointer" : undefined,
  };
};
