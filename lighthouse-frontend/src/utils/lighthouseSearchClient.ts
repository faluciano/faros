import { LIGHTHOUSE_DATA_PATH } from "./lighthouseData";
import {
  hydrateSearchIndex,
  SEARCH_INDEX_FILE,
  type HydratedSearchData,
  type LighthouseSearchIndex,
} from "./lighthouseSearch";

let cachedSearchData: HydratedSearchData | null = null;
let inFlightSearchRequest: Promise<HydratedSearchData> | null = null;

export const getCachedLighthouseSearchData = (): HydratedSearchData | null => cachedSearchData;

// Lazily fetches and hydrates the static search index once per session.
// Failures are cleared so callers can retry.
export const getLighthouseSearchData = (): Promise<HydratedSearchData> => {
  if (cachedSearchData) {
    return Promise.resolve(cachedSearchData);
  }
  if (inFlightSearchRequest) {
    return inFlightSearchRequest;
  }

  const request = fetch(`${LIGHTHOUSE_DATA_PATH}/${SEARCH_INDEX_FILE}`)
    .then((response) => {
      if (!response.ok) {
        throw new Error("Failed to load lighthouse search index");
      }
      return response.json() as Promise<LighthouseSearchIndex>;
    })
    .then((index) => {
      const hydrated = hydrateSearchIndex(index);
      cachedSearchData = hydrated;
      return hydrated;
    })
    .catch((error: unknown) => {
      inFlightSearchRequest = null;
      throw error;
    });

  inFlightSearchRequest = request;
  return request;
};
