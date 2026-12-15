export const MAX_JOURNAL_NOTES_LENGTH = 2000;
export const MAX_VISITS_PER_LIGHTHOUSE = 25;

export interface VisitEntry {
  id: string;
  lighthouse_id: string;
  visited_on: string;
  notes: string;
  has_photo: boolean;
  photo_updated_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreateVisitInput {
  lighthouseId: string;
  visitedOn: string;
  notes: string;
}

export interface UpdateVisitInput {
  visitedOn?: string;
  notes?: string;
}

const API_BASE = "/api";

const parseErrorMessage = (responseText: string, status: number): string => {
  if (responseText) {
    try {
      const payload = JSON.parse(responseText) as { message?: string };
      if (payload.message) {
        return payload.message;
      }
    } catch {
      // Plain text error body.
    }
    return responseText;
  }
  return `Request failed with status ${status}`;
};

const journalFetch = async <T>(endpoint: string, options: RequestInit = {}): Promise<T> => {
  const response = await fetch(`${API_BASE}${endpoint}`, options);
  const responseText = await response.text();
  if (!response.ok) {
    throw new Error(parseErrorMessage(responseText, response.status));
  }
  return (responseText ? JSON.parse(responseText) : undefined) as T;
};

const compareVisits = (a: VisitEntry, b: VisitEntry): number => {
  if (a.visited_on !== b.visited_on) {
    return b.visited_on.localeCompare(a.visited_on);
  }
  if (a.created_at !== b.created_at) {
    return b.created_at.localeCompare(a.created_at);
  }
  return b.id.localeCompare(a.id);
};

// Shared per-user cache so embedding VisitJournal on every card in a grid
// triggers a single GET /api/user/visits request instead of N requests.
interface JournalCache {
  userId: string;
  visits: VisitEntry[] | null;
  pending: Promise<VisitEntry[]> | null;
}

let cache: JournalCache | null = null;
const listeners = new Set<() => void>();

const emitChange = () => {
  for (const listener of listeners) {
    listener();
  }
};

export const subscribeToJournal = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const clearJournalCache = () => {
  cache = null;
  emitChange();
};

const ensureUserCache = (userId: string): JournalCache => {
  if (!cache || cache.userId !== userId) {
    cache = { userId, visits: null, pending: null };
  }
  return cache;
};

export const getCachedLighthouseVisits = (userId: string, lighthouseId: string): VisitEntry[] | null => {
  if (!cache || cache.userId !== userId || cache.visits === null) {
    return null;
  }
  return cache.visits.filter((entry) => entry.lighthouse_id === lighthouseId);
};

export const loadUserVisits = (userId: string, forceRefresh = false): Promise<VisitEntry[]> => {
  const current = ensureUserCache(userId);
  if (!forceRefresh && current.visits !== null) {
    return Promise.resolve(current.visits);
  }
  if (!forceRefresh && current.pending) {
    return current.pending;
  }

  const request = journalFetch<{ visits: VisitEntry[] }>("/user/visits")
    .then(({ visits }) => {
      const sorted = [...visits].sort(compareVisits);
      if (cache && cache.userId === userId) {
        cache.visits = sorted;
        cache.pending = null;
        emitChange();
      }
      return sorted;
    })
    .catch((error: unknown) => {
      if (cache && cache.userId === userId && cache.pending === request) {
        cache.pending = null;
      }
      throw error;
    });

  current.pending = request;
  return request;
};

const upsertCachedVisit = (userId: string, visit: VisitEntry) => {
  const current = ensureUserCache(userId);
  const existing = current.visits ?? [];
  const next = existing.filter((entry) => entry.id !== visit.id);
  next.push(visit);
  next.sort(compareVisits);
  current.visits = next;
  emitChange();
};

const removeCachedVisit = (userId: string, visitId: string) => {
  const current = ensureUserCache(userId);
  if (!current.visits) {
    return;
  }
  current.visits = current.visits.filter((entry) => entry.id !== visitId);
  emitChange();
};

export const createVisitEntry = async (userId: string, input: CreateVisitInput): Promise<VisitEntry> => {
  const created = await journalFetch<VisitEntry>("/user/visits", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  upsertCachedVisit(userId, created);
  return created;
};

export const updateVisitEntry = async (
  userId: string,
  visitId: string,
  input: UpdateVisitInput,
): Promise<VisitEntry> => {
  const updated = await journalFetch<VisitEntry>(`/user/visits/${encodeURIComponent(visitId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  upsertCachedVisit(userId, updated);
  return updated;
};

export const deleteVisitEntry = async (userId: string, visitId: string): Promise<void> => {
  await journalFetch<{ success: boolean }>(`/user/visits/${encodeURIComponent(visitId)}`, {
    method: "DELETE",
  });
  removeCachedVisit(userId, visitId);
};

export const uploadVisitPhoto = async (userId: string, visitId: string, jpegBlob: Blob): Promise<VisitEntry> => {
  const updated = await journalFetch<VisitEntry>(`/user/visits/${encodeURIComponent(visitId)}/photo`, {
    method: "PUT",
    headers: { "Content-Type": "image/jpeg" },
    body: jpegBlob,
  });
  upsertCachedVisit(userId, updated);
  return updated;
};

export const deleteVisitPhoto = async (userId: string, visitId: string): Promise<VisitEntry> => {
  const updated = await journalFetch<VisitEntry>(`/user/visits/${encodeURIComponent(visitId)}/photo`, {
    method: "DELETE",
  });
  upsertCachedVisit(userId, updated);
  return updated;
};

export const getVisitPhotoUrl = (visit: Pick<VisitEntry, "id" | "photo_updated_at">): string => {
  const version = visit.photo_updated_at ? `?v=${encodeURIComponent(visit.photo_updated_at)}` : "";
  return `${API_BASE}/user/visits/${encodeURIComponent(visit.id)}/photo${version}`;
};

export const getTodayDateString = (): string => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

export const formatVisitDate = (isoDate: string): string => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) {
    return isoDate;
  }
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  return new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month, day)));
};
