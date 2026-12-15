import LighthouseSearch from "../search/LighthouseSearch";
import LighthouseFallbackList from "../search/LighthouseFallbackList";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Layer, Map, Source, type MapRef } from "react-map-gl/maplibre";
import type { FeatureCollection, Point } from "geojson";
import "maplibre-gl/dist/maplibre-gl.css";
import type {
  LighthouseMapData,
  LighthouseMapProperties,
  User,
} from "../../../types";
import { useAuth } from "../../../hooks/useAuth";
import { useLighthouse } from "../../../hooks/useLighthouse";
import { useLighthouseSelection } from "../../../hooks/useLighthouseSelection";
import { getFriends, getFriendVisitedIDs, getUserMapState } from "../../../utils/api";
import {
  DEFAULT_FILTERS,
  markerCategory,
  type FilterState,
  MAP_STYLE_URL,
} from "../../../utils/map";
import { isWebGLSupported } from "../../../utils/webgl";
import PageState from "../../layout/PageState";
import LighthousePopup from "./LighthousePopup";
import {
  clusterCountLayer,
  clusterLayer,
  lighthouseHitLayer,
  friendClusterCountLayer,
  friendClusterLayer,
  friendHitLayer,
  friendPointLayer,
  FRIEND_SOURCE_ID,
  lighthousePointLayer,
  LIGHTHOUSE_SOURCE_ID,
} from "./layers";

interface FriendState {
  isLoading: boolean;
  error: string | null;
  // IDs of the lighthouses the selected friend has visited.
  lighthouses: string[] | null;
}

const emptyFriendState: FriendState = {
  isLoading: false,
  error: null,
  lighthouses: null,
};

const POINT_LAYER_IDS = [
  lighthousePointLayer.id,
  lighthouseHitLayer.id,
  friendPointLayer.id,
  friendHitLayer.id,
];
const CLUSTER_SOURCES = {
  [clusterLayer.id]: LIGHTHOUSE_SOURCE_ID,
  [friendClusterLayer.id]: FRIEND_SOURCE_ID,
};
const INTERACTIVE_LAYER_IDS = [clusterLayer.id, friendClusterLayer.id, ...POINT_LAYER_IDS];

const UserMap = () => {
  const mapRef = useRef<MapRef>(null);
  const [syncFailed, setSyncFailed] = useState(false);
  const [friendsFailed, setFriendsFailed] = useState(false);
  const [syncAttempt, setSyncAttempt] = useState(0);
  const [friendsAttempt, setFriendsAttempt] = useState(0);
  const [friendAttempt, setFriendAttempt] = useState(0);
  const [expanded, setExpanded] = useState(() => window.matchMedia("(min-width: 768px)").matches);
  const { mapData, isLoading, error, retry } = useLighthouse();
  const { isSignedIn } = useAuth();
  const [visitedIDs, setVisitedIDs] = useState<Set<string>>(() => new Set());
  const [wishlistIDs, setWishlistIDs] = useState<Set<string>>(() => new Set());
  const [isMapStateLoading, setIsMapStateLoading] = useState(true);
  const [friends, setFriends] = useState<User[]>([]);
  const [selectedFriend, setSelectedFriend] = useState<string | null>(null);
  const [friendState, setFriendState] = useState<FriendState>(emptyFriendState);
  const [filters, setFilters] = useState<FilterState>(DEFAULT_FILTERS);
  const { selection, clearSelection, handleMapClick, handleMouseMove, cursor,
    selectLighthouse, flyToLocation, initialViewState, handleMapLoad, handleMoveEnd,
    notFoundId, dismissNotFound } =
    useLighthouseSelection(mapRef, {
      mapData,
      pointLayerIDs: POINT_LAYER_IDS,
      clusterSources: CLUSTER_SOURCES,
    });

  useEffect(() => {
    if (!isSignedIn) {
      return;
    }
    let cancelled = false;
    setSyncFailed(false);
    setIsMapStateLoading(true);

    getUserMapState()
      .then((state) => {
        if (cancelled) {
          return;
        }
        setVisitedIDs(new Set(state.visited_ids));
        setWishlistIDs(new Set(state.wishlist_ids));
      })
      .catch(() => {
        if (!cancelled) {
          setSyncFailed(true);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsMapStateLoading(false);
        }
      });

    return () => { cancelled = true; };
  }, [isSignedIn, syncAttempt]);

  useEffect(() => {
    if (!isSignedIn) return;
    let cancelled = false;
    setFriendsFailed(false);
    getFriends()
      .then((loadedFriends) => {
        if (!cancelled) {
          setFriends(loadedFriends);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFriendsFailed(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isSignedIn, friendsAttempt]);

  useEffect(() => {
    if (!selectedFriend || !isSignedIn) {
      setFriendState(emptyFriendState);
      return;
    }
    let cancelled = false;
    const loadFriendLighthouses = async () => {
      setFriendState({ isLoading: true, error: null, lighthouses: null });
      try {
        const lighthouses = await getFriendVisitedIDs(selectedFriend);
        if (!cancelled) {
          setFriendState({
            isLoading: false,
            error: lighthouses.length === 0
              ? `${friends.find((friend) => friend.id === selectedFriend)?.first_name ?? "This friend"} hasn't visited any lighthouses yet.`
              : null,
            lighthouses,
          });
        }
      } catch (friendError) {
        if (!cancelled) {
          console.error("Failed to load friend's lighthouses:", friendError);
          setFriendState({
            isLoading: false,
            error: "Failed to load this friend's lighthouses.",
            lighthouses: null,
          });
        }
      }
    };

    loadFriendLighthouses();
    return () => {
      cancelled = true;
    };
  }, [selectedFriend, friends, isSignedIn, friendAttempt]);

  const visibleMapData = useMemo<LighthouseMapData | null>(() => {
    if (!mapData) {
      return null;
    }

    const features: LighthouseMapData["features"] = [];
    for (const feature of mapData.features) {
      const id = String(feature.id ?? "");
      if (!id) {
        continue;
      }
      const isVisited = visitedIDs.has(id);
      const isWishlist = wishlistIDs.has(id);
      if (filters[markerCategory(isVisited, isWishlist)]) {
        features.push({
          ...feature,
          properties: {
            ...feature.properties,
            isVisited,
            isWishlist,
          },
        });
      }
    }

    return {
      ...mapData,
      features,
    };
  }, [mapData, visitedIDs, wishlistIDs, filters]);

  const friendMapData = useMemo<
    FeatureCollection<Point, LighthouseMapProperties>
  >(() => {
    const visited = new Set(
      filters.friends && selectedFriend ? friendState.lighthouses ?? [] : [],
    );
    return {
      type: "FeatureCollection",
      features: (visited.size > 0 ? mapData?.features ?? [] : [])
        .filter((feature) => visited.has(feature.properties.id))
        .map((feature) => ({
          ...feature,
          properties: { id: feature.properties.id, isFriend: true },
        })),
    };
  }, [filters.friends, selectedFriend, friendState.lighthouses, mapData]);

  const handleVisitChange = useCallback((lighthouseID: string, isVisited: boolean) => {
    setVisitedIDs((current) => {
      const next = new Set(current);
      if (isVisited) {
        next.add(lighthouseID);
      } else {
        next.delete(lighthouseID);
      }
      return next;
    });
    if (isVisited) {
      setWishlistIDs((current) => {
        const next = new Set(current);
        next.delete(lighthouseID);
        return next;
      });
    }
  }, []);

  const handleWishlistChange = useCallback((lighthouseID: string, isWishlist: boolean) => {
    setWishlistIDs((current) => {
      const next = new Set(current);
      if (isWishlist) {
        next.add(lighthouseID);
      } else {
        next.delete(lighthouseID);
      }
      return next;
    });
  }, []);

  if (!isWebGLSupported()) {
    return (
      <>
        {syncFailed && <button className="app-button-secondary" onClick={() => setSyncAttempt(n => n + 1)}>Retry loading saved places</button>}
        <LighthouseFallbackList
          isAuthenticated={isSignedIn}
          actionsDisabled={isMapStateLoading || syncFailed}
          visitedIDs={visitedIDs}
          wishlistIDs={wishlistIDs}
          onVisitChange={handleVisitChange}
          onWishlistChange={handleWishlistChange}
        />
      </>
    );
  }
  if (error) {
    return <PageState title="Unable to load the lighthouse map" message={error.message} tone="error" onRetry={retry} />;
  }
  if (isLoading || !visibleMapData) {
    return <PageState title="Loading lighthouse map..." />;
  }

  const selectedFriendName = friends.find((friend) => friend.id === selectedFriend)?.first_name;

  return (
    <div className="relative h-[calc(100dvh-4rem)]">
      <div className="absolute right-3 top-20 z-10 flex max-h-[calc(100%-7rem)] flex-col items-end gap-2 md:right-4 md:top-4">
        <button type="button" className="app-map-panel !py-2 text-sm font-bold" aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}>
          Filters · {Object.values(filters).filter(Boolean).length} {expanded ? "−" : "+"}
        </button>
        {syncFailed && (
          <div role="alert" className="app-map-panel w-56 text-sm">
            Couldn’t load your saved places.{" "}
            <button className="font-bold underline" onClick={() => setSyncAttempt(n => n + 1)}>Retry</button>
          </div>
        )}
        {expanded && <div className="app-map-panel w-60 overflow-y-auto">
          <div className="space-y-2">
            {([
              ["visited", "Visited", "bg-faros-teal", "accent-faros-teal"],
              ["unvisited", "Unvisited, off wishlist", "bg-faros-coral", "accent-faros-coral"],
              ["wishlist", "Wishlist", "bg-faros-amber", "accent-faros-amber"],
              ["friends", "Friend's visited", "bg-sky-700", "accent-sky-700"],
            ] as const).map(([key, label, color, accent]) => (
              <label key={key} className="flex items-center space-x-2">
                <input
                  type="checkbox"
                  checked={filters[key]}
                  onChange={(event) =>
                    setFilters((current) => ({ ...current, [key]: event.target.checked }))
                  }
                  className={`rounded ${accent}`}
                />
                <span className="flex items-center text-sm">
                  <span className={`mr-2 inline-block h-3 w-3 rounded-full ${color}`} />
                  {label}
                </span>
              </label>
            ))}
          </div>
          <div className="mt-3 flex items-center border-t border-faros-line pt-3 text-sm text-faros-muted">
            <span className="mr-2 inline-grid h-5 w-5 place-items-center rounded-full bg-[#344A53] text-[9px] font-bold text-white">
              9
            </span>
            Mixed cluster
          </div>
          <p className="mt-3 border-t border-faros-line pt-3 text-sm font-semibold text-faros-muted" role="status">
            {isMapStateLoading ? "Syncing your map..." : !syncFailed && `${visitedIDs.size} visited · ${wishlistIDs.size} wished for`}
          </p>
          {friendsFailed && <p role="alert" className="text-sm">Couldn’t load friends.{" "}
            <button className="font-bold underline" onClick={() => setFriendsAttempt(n => n + 1)}>Retry</button>
          </p>}
          {friends.length > 0 ? (
            <div className="mt-4">
              <h3 className="mb-2 font-bold text-faros-navy">View a friend&apos;s log</h3>
              <select
                aria-label="View a friend’s log"
                value={selectedFriend ?? ""}
                onChange={(event) => setSelectedFriend(event.target.value || null)}
                className="app-input !py-2"
              >
                <option value="">Select a friend</option>
                {friends.map((friend) => (
                  <option key={friend.id} value={friend.id}>
                    {friend.first_name} {friend.last_name}
                  </option>
                ))}
              </select>
              {friendState.isLoading ? (
                <p className="mt-2 text-sm text-faros-muted">Loading friend&apos;s lighthouses...</p>
              ) : null}
              {friendState.error ? (
                <p className="mt-2 text-sm text-faros-muted">{friendState.error}{" "}
                  {!friendState.lighthouses && <button className="font-bold underline" onClick={() => setFriendAttempt(n => n + 1)}>Retry</button>}
                </p>
              ) : null}
              {selectedFriend && friendState.lighthouses && !friendState.error ? (
                <p className="mt-2 text-sm text-faros-muted">
                  {selectedFriendName} visited {friendState.lighthouses.length}
                  {!syncFailed && !isMapStateLoading && ` · ${friendState.lighthouses.filter(id => visitedIDs.has(id)).length} in common`}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>}
      </div>

      <LighthouseSearch
        onSelectLighthouse={selectLighthouse}
        onLocateUser={(location) => { clearSelection(); flyToLocation(location); }}
        selectedId={selection?.id}
        notFoundId={notFoundId}
        onDismissNotFound={dismissNotFound}
        placement="top-left"
        visitedIDs={visitedIDs}
        wishlistIDs={wishlistIDs}
      />
      <Map
        ref={mapRef}
        mapStyle={MAP_STYLE_URL}
        initialViewState={initialViewState}
        onLoad={handleMapLoad}
        onMoveEnd={handleMoveEnd}
        style={{ width: "100%", height: "100%" }}
        onClick={handleMapClick}
        onMouseMove={handleMouseMove}
        cursor={cursor}
        interactiveLayerIds={INTERACTIVE_LAYER_IDS}
      >
        <Source
          id={LIGHTHOUSE_SOURCE_ID}
          type="geojson"
          data={visibleMapData}
          cluster
          clusterMaxZoom={14}
          clusterRadius={50}
          promoteId="id"
        >
          <Layer {...clusterLayer} />
          <Layer {...clusterCountLayer} />
          <Layer {...lighthousePointLayer} />
          <Layer {...lighthouseHitLayer} />
        </Source>

        <Source
          id={FRIEND_SOURCE_ID}
          type="geojson"
          data={friendMapData}
          cluster
          clusterMaxZoom={14}
          clusterRadius={45}
          promoteId="id"
        >
          <Layer {...friendClusterLayer} />
          <Layer {...friendClusterCountLayer} />
          <Layer {...friendPointLayer} />
          <Layer {...friendHitLayer} />
        </Source>

        {selection ? (
          <LighthousePopup
            selection={selection}
            onClose={clearSelection}
            onRetry={() => void selectLighthouse(selection, { camera: "none" })}
            actionsDisabled={isMapStateLoading || syncFailed}
            isAuthenticated={isSignedIn}
            isVisited={visitedIDs.has(selection.id)}
            isInWishlist={wishlistIDs.has(selection.id)}
            onVisitChange={handleVisitChange}
            onWishlistChange={handleWishlistChange}
          />
        ) : null}
      </Map>
    </div>
  );
};

export default UserMap;
