import { type ChangeEvent, type FormEvent, useEffect, useId, useRef, useState } from "react";
import {
  BookOpenIcon,
  CalendarDaysIcon,
  CameraIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  LockClosedIcon,
  PencilSquareIcon,
  PhotoIcon,
  PlusIcon,
  TrashIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";
import { useAuth } from "../../../hooks/useAuth";
import {
  clearJournalCache,
  createVisitEntry,
  deleteVisitEntry,
  deleteVisitPhoto,
  formatVisitDate,
  getCachedLighthouseVisits,
  getTodayDateString,
  getVisitPhotoUrl,
  loadUserVisits,
  MAX_JOURNAL_NOTES_LENGTH,
  MAX_VISITS_PER_LIGHTHOUSE,
  subscribeToJournal,
  updateVisitEntry,
  uploadVisitPhoto,
  type VisitEntry,
} from "../../../utils/journalApi";
import { formatByteSize, resizePhotoToJpeg, type ResizedJournalPhoto } from "../../../utils/journalPhoto";

export interface VisitJournalProps {
  lighthouseId: string;
}

type EditorMode =
  | { kind: "closed" }
  | { kind: "create" }
  | { kind: "edit"; visitId: string; hadPhoto: boolean; photoUpdatedAt: string | null };

interface StagedPhoto extends ResizedJournalPhoto {
  previewUrl: string;
}

const VisitJournal = ({ lighthouseId }: VisitJournalProps) => {
  const { isSignedIn, user } = useAuth();
  const userId = isSignedIn ? user?.id ?? null : null;
  const panelId = useId();
  const dateInputId = useId();
  const notesInputId = useId();
  const photoInputId = useId();

  const [isExpanded, setIsExpanded] = useState(false);
  const [visits, setVisits] = useState<VisitEntry[]>(() =>
    userId ? (getCachedLighthouseVisits(userId, lighthouseId) ?? []) : [],
  );
  const [isLoading, setIsLoading] = useState<boolean>(() =>
    Boolean(userId && getCachedLighthouseVisits(userId, lighthouseId) === null),
  );
  const [loadError, setLoadError] = useState<string | null>(null);

  const [editor, setEditor] = useState<EditorMode>({ kind: "closed" });
  const [visitedOn, setVisitedOn] = useState<string>(getTodayDateString);
  const [notes, setNotes] = useState<string>("");
  const [stagedPhoto, setStagedPhoto] = useState<StagedPhoto | null>(null);
  const [removeExistingPhoto, setRemoveExistingPhoto] = useState(false);
  const [isResizingPhoto, setIsResizingPhoto] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [expandedPhotoIds, setExpandedPhotoIds] = useState<Record<string, boolean>>({});
  const [failedPhotoKeys, setFailedPhotoKeys] = useState<Record<string, boolean>>({});

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const stagedPreviewRef = useRef<string | null>(null);

  const clearStagedPhoto = () => {
    if (stagedPreviewRef.current) {
      URL.revokeObjectURL(stagedPreviewRef.current);
      stagedPreviewRef.current = null;
    }
    setStagedPhoto(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  useEffect(() => () => {
    if (stagedPreviewRef.current) {
      URL.revokeObjectURL(stagedPreviewRef.current);
      stagedPreviewRef.current = null;
    }
  }, []);

  // Reset transient editor/confirmation state if the card's lighthouse or user changes.
  useEffect(() => {
    if (stagedPreviewRef.current) {
      URL.revokeObjectURL(stagedPreviewRef.current);
      stagedPreviewRef.current = null;
    }
    setStagedPhoto(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
    setEditor({ kind: "closed" });
    setRemoveExistingPhoto(false);
    setFormError(null);
    setConfirmDeleteId(null);
    setActionError(null);
    setIsExpanded(false);
    setExpandedPhotoIds({});
    setFailedPhotoKeys({});
  }, [lighthouseId, userId]);

  useEffect(() => {
    if (!userId) {
      clearJournalCache();
      setVisits([]);
      setIsLoading(false);
      setLoadError(null);
      return;
    }

    let cancelled = false;
    const syncFromCache = () => {
      const cached = getCachedLighthouseVisits(userId, lighthouseId);
      if (cached !== null) {
        setVisits(cached);
        setIsLoading(false);
      }
    };

    syncFromCache();
    const unsubscribe = subscribeToJournal(syncFromCache);

    if (getCachedLighthouseVisits(userId, lighthouseId) === null) {
      setIsLoading(true);
      setLoadError(null);
      loadUserVisits(userId)
        .then(() => {
          if (!cancelled) {
            syncFromCache();
          }
        })
        .catch((error: unknown) => {
          if (!cancelled) {
            setIsLoading(false);
            setLoadError(error instanceof Error ? error.message : "Could not load visit history.");
          }
        });
    }

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [userId, lighthouseId]);

  if (!userId) {
    return null;
  }

  const closeEditor = () => {
    clearStagedPhoto();
    setEditor({ kind: "closed" });
    setRemoveExistingPhoto(false);
    setFormError(null);
    setIsResizingPhoto(false);
  };

  const openCreateForm = () => {
    clearStagedPhoto();
    setIsExpanded(true);
    setConfirmDeleteId(null);
    setActionError(null);
    setFormError(null);
    setRemoveExistingPhoto(false);
    setVisitedOn(getTodayDateString());
    setNotes("");
    setEditor({ kind: "create" });
  };

  const openEditForm = (entry: VisitEntry) => {
    clearStagedPhoto();
    setIsExpanded(true);
    setConfirmDeleteId(null);
    setActionError(null);
    setFormError(null);
    setRemoveExistingPhoto(false);
    setVisitedOn(entry.visited_on);
    setNotes(entry.notes);
    setEditor({
      kind: "edit",
      visitId: entry.id,
      hadPhoto: entry.has_photo,
      photoUpdatedAt: entry.photo_updated_at,
    });
  };

  const handleRetryLoad = () => {
    setIsLoading(true);
    setLoadError(null);
    loadUserVisits(userId, true)
      .then(() => {
        const cached = getCachedLighthouseVisits(userId, lighthouseId);
        setVisits(cached ?? []);
        setIsLoading(false);
      })
      .catch((error: unknown) => {
        setIsLoading(false);
        setLoadError(error instanceof Error ? error.message : "Could not load visit history.");
      });
  };

  const handlePhotoChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    setFormError(null);
    setIsResizingPhoto(true);
    try {
      const resized = await resizePhotoToJpeg(file);
      const previewUrl = URL.createObjectURL(resized.blob);
      if (stagedPreviewRef.current) {
        URL.revokeObjectURL(stagedPreviewRef.current);
      }
      stagedPreviewRef.current = previewUrl;
      setStagedPhoto({ ...resized, previewUrl });
      setRemoveExistingPhoto(false);
    } catch (error: unknown) {
      setFormError(error instanceof Error ? error.message : "Could not prepare photo.");
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    } finally {
      setIsResizingPhoto(false);
    }
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    if (editor.kind === "closed" || isSaving || isResizingPhoto) {
      return;
    }

    setFormError(null);
    setIsSaving(true);
    try {
      if (editor.kind === "create") {
        const created = await createVisitEntry(userId, {
          lighthouseId,
          visitedOn,
          notes,
        });
        if (stagedPhoto) {
          try {
            await uploadVisitPhoto(userId, created.id, stagedPhoto.blob);
          } catch (photoError: unknown) {
            // Switch to edit mode on the created entry so retrying uploads the
            // photo without duplicating the visit entry.
            setEditor({
              kind: "edit",
              visitId: created.id,
              hadPhoto: false,
              photoUpdatedAt: null,
            });
            const reason = photoError instanceof Error ? photoError.message : "photo upload failed";
            setFormError(`Visit saved, but the photo could not be uploaded: ${reason}`);
            return;
          }
        }
        closeEditor();
        return;
      }

      const updated = await updateVisitEntry(userId, editor.visitId, {
        visitedOn,
        notes,
      });

      if (stagedPhoto) {
        await uploadVisitPhoto(userId, updated.id, stagedPhoto.blob);
      } else if (removeExistingPhoto && editor.hadPhoto) {
        await deleteVisitPhoto(userId, updated.id);
      }
      closeEditor();
    } catch (error: unknown) {
      setFormError(error instanceof Error ? error.message : "Could not save visit entry.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (visitId: string) => {
    setActionError(null);
    setDeletingId(visitId);
    try {
      await deleteVisitEntry(userId, visitId);
      setConfirmDeleteId(null);
      if (editor.kind === "edit" && editor.visitId === visitId) {
        closeEditor();
      }
    } catch (error: unknown) {
      setActionError(error instanceof Error ? error.message : "Could not delete visit entry.");
    } finally {
      setDeletingId(null);
    }
  };

  const latestVisit = visits[0] ?? null;
  const photoCount = visits.filter((entry) => entry.has_photo).length;
  const atLighthouseLimit = visits.length >= MAX_VISITS_PER_LIGHTHOUSE;
  const today = getTodayDateString();

  return (
    <section
      aria-label="Private visit journal"
      className="mt-4 border-t border-faros-line pt-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setIsExpanded((open) => !open)}
          aria-expanded={isExpanded}
          aria-controls={panelId}
          className="group flex min-w-0 flex-1 basis-56 items-center gap-2 text-left focus-visible:outline-faros-teal"
        >
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-faros-mint text-faros-teal">
            <BookOpenIcon className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5 text-sm font-semibold text-faros-navy group-hover:text-faros-teal">
              <span>Visit journal</span>
              <span className="inline-flex items-center gap-0.5 rounded-full bg-faros-canvas px-2 py-0.5 text-[11px] font-medium text-faros-muted">
                <LockClosedIcon className="h-3 w-3" aria-hidden="true" />
                Private
              </span>
            </span>
            <span className="mt-0.5 block text-xs text-faros-muted">
              {isLoading
                ? "Loading history..."
                : latestVisit
                  ? `${visits.length} ${visits.length === 1 ? "visit" : "visits"} · Latest ${formatVisitDate(latestVisit.visited_on)}${photoCount > 0 ? ` · ${photoCount} ${photoCount === 1 ? "photo" : "photos"}` : ""}`
                  : "Add visit dates, notes, or personal photos"}
            </span>
          </span>
          {isExpanded ? (
            <ChevronUpIcon className="h-4 w-4 shrink-0 text-faros-muted" aria-hidden="true" />
          ) : (
            <ChevronDownIcon className="h-4 w-4 shrink-0 text-faros-muted" aria-hidden="true" />
          )}
        </button>

        {!isExpanded && editor.kind === "closed" && !atLighthouseLimit && (
          <button
            type="button"
            onClick={openCreateForm}
            className="shrink-0 rounded-lg border border-faros-line bg-white px-2.5 py-1.5 text-xs font-semibold text-faros-teal transition hover:border-faros-teal/40 hover:bg-faros-mint/45"
          >
            Log visit
          </button>
        )}
      </div>

      {isExpanded && (
        <div
          id={panelId}
          className="mt-3 rounded-xl border border-faros-line bg-faros-sand/60 p-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-faros-muted">
              Only visible to you. Kept even if you unmark this visit.
            </p>
            {editor.kind === "closed" && (
              <button
                type="button"
                onClick={openCreateForm}
                disabled={atLighthouseLimit}
                title={
                  atLighthouseLimit
                    ? `Limit of ${MAX_VISITS_PER_LIGHTHOUSE} visits per lighthouse reached`
                    : "Add a visit entry"
                }
                className="inline-flex items-center gap-1 rounded-lg bg-faros-teal px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-faros-teal-dark disabled:cursor-not-allowed disabled:opacity-50"
              >
                <PlusIcon className="h-3.5 w-3.5" aria-hidden="true" />
                Add visit
              </button>
            )}
          </div>

          {loadError && (
            <div role="alert" className="app-alert-error mt-3 flex items-center justify-between gap-2 text-xs">
              <span>{loadError}</span>
              <button
                type="button"
                onClick={handleRetryLoad}
                className="shrink-0 font-bold underline"
              >
                Retry
              </button>
            </div>
          )}

          {actionError && (
            <div role="alert" className="app-alert-error mt-3 text-xs">
              {actionError}
            </div>
          )}

          {editor.kind !== "closed" && (
            <form
              onSubmit={handleSave}
              className="mt-3 space-y-3 rounded-xl border border-faros-line bg-white p-3.5 shadow-sm"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-[0.14em] text-faros-teal">
                  {editor.kind === "create" ? "Log a visit" : "Edit visit"}
                </h3>
                <button
                  type="button"
                  onClick={closeEditor}
                  disabled={isSaving}
                  aria-label="Close visit form"
                  className="rounded-md p-1 text-faros-muted transition hover:bg-faros-canvas hover:text-faros-navy"
                >
                  <XMarkIcon className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div>
                <label htmlFor={dateInputId} className="mb-1 block text-xs font-semibold text-faros-ink">
                  Visit date
                </label>
                <input
                  id={dateInputId}
                  type="date"
                  required
                  min="1900-01-01"
                  max={today}
                  value={visitedOn}
                  onChange={(event) => setVisitedOn(event.target.value)}
                  disabled={isSaving}
                  className="app-input py-2 text-sm"
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label htmlFor={notesInputId} className="text-xs font-semibold text-faros-ink">
                    Notes <span className="font-normal text-faros-muted">(optional)</span>
                  </label>
                  <span className="text-[11px] text-faros-muted">
                    {notes.length}/{MAX_JOURNAL_NOTES_LENGTH}
                  </span>
                </div>
                <textarea
                  id={notesInputId}
                  rows={3}
                  maxLength={MAX_JOURNAL_NOTES_LENGTH}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  disabled={isSaving}
                  placeholder="Weather, trail conditions, who came along, or a favorite detail..."
                  className="app-input resize-y py-2 text-sm"
                />
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor={photoInputId} className="text-xs font-semibold text-faros-ink">
                    Personal photo <span className="font-normal text-faros-muted">(optional)</span>
                  </label>
                  <span className="text-[11px] text-faros-muted">Resized locally · max 150 KB JPEG</span>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    id={photoInputId}
                    type="file"
                    accept="image/*"
                    onChange={handlePhotoChange}
                    disabled={isSaving || isResizingPhoto}
                    className="peer sr-only"
                  />
                  <label
                    htmlFor={photoInputId}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-faros-line bg-white px-3 py-1.5 text-xs font-semibold text-faros-ink transition hover:border-faros-teal/40 hover:bg-faros-mint/45 peer-focus-visible:ring-2 peer-focus-visible:ring-faros-teal peer-focus-visible:ring-offset-2 ${
                      isSaving || isResizingPhoto ? "pointer-events-none opacity-50" : ""
                    }`}
                  >
                    <CameraIcon className="h-4 w-4 text-faros-teal" aria-hidden="true" />
                    {isResizingPhoto
                      ? "Resizing photo..."
                      : stagedPhoto || (editor.kind === "edit" && editor.hadPhoto && !removeExistingPhoto)
                        ? "Replace photo"
                        : "Choose photo"}
                  </label>

                  {stagedPhoto && (
                    <button
                      type="button"
                      onClick={clearStagedPhoto}
                      disabled={isSaving}
                      className="text-xs font-semibold text-faros-coral hover:underline"
                    >
                      Clear selection
                    </button>
                  )}

                  {!stagedPhoto && editor.kind === "edit" && editor.hadPhoto && !removeExistingPhoto && (
                    <button
                      type="button"
                      onClick={() => setRemoveExistingPhoto(true)}
                      disabled={isSaving}
                      className="text-xs font-semibold text-faros-coral hover:underline"
                    >
                      Remove photo
                    </button>
                  )}

                  {!stagedPhoto && editor.kind === "edit" && editor.hadPhoto && removeExistingPhoto && (
                    <button
                      type="button"
                      onClick={() => setRemoveExistingPhoto(false)}
                      disabled={isSaving}
                      className="text-xs font-semibold text-faros-teal hover:underline"
                    >
                      Keep existing photo
                    </button>
                  )}
                </div>

                {stagedPhoto && (
                  <div className="mt-2.5 overflow-hidden rounded-lg border border-faros-line bg-faros-canvas/60">
                    <img
                      src={stagedPhoto.previewUrl}
                      alt="Selected visit photo preview"
                      className="max-h-40 w-full object-cover"
                    />
                    <p className="px-2.5 py-1.5 text-[11px] text-faros-muted">
                      Ready to upload: {stagedPhoto.width}×{stagedPhoto.height} JPEG ({formatByteSize(stagedPhoto.size)})
                    </p>
                  </div>
                )}

                {!stagedPhoto && editor.kind === "edit" && editor.hadPhoto && !removeExistingPhoto && (
                  <div className="mt-2.5 overflow-hidden rounded-lg border border-faros-line bg-faros-canvas/60">
                    <img
                      src={getVisitPhotoUrl({ id: editor.visitId, photo_updated_at: editor.photoUpdatedAt })}
                      alt="Current saved visit photo"
                      className="max-h-40 w-full object-cover"
                    />
                  </div>
                )}

                {!stagedPhoto && editor.kind === "edit" && editor.hadPhoto && removeExistingPhoto && (
                  <p className="mt-2 text-xs text-faros-muted">
                    Photo will be removed when you save.
                  </p>
                )}
              </div>

              {formError && (
                <div role="alert" className="app-alert-error text-xs">
                  {formError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={closeEditor}
                  disabled={isSaving}
                  className="app-button-secondary px-3 py-2 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving || isResizingPhoto}
                  className="app-button-primary px-3.5 py-2 text-xs"
                >
                  {isSaving ? "Saving..." : editor.kind === "create" ? "Save visit" : "Save changes"}
                </button>
              </div>
            </form>
          )}

          {visits.length > 0 ? (
            <ul className="mt-3 space-y-2.5">
              {visits.map((entry) => {
                const isConfirmingDelete = confirmDeleteId === entry.id;
                const isDeleting = deletingId === entry.id;
                const isPhotoExpanded = Boolean(expandedPhotoIds[entry.id]);

                return (
                  <li
                    key={entry.id}
                    className="rounded-xl border border-faros-line bg-white p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-faros-navy">
                        <CalendarDaysIcon className="h-4 w-4 text-faros-teal" aria-hidden="true" />
                        <time dateTime={entry.visited_on}>{formatVisitDate(entry.visited_on)}</time>
                        {entry.has_photo && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-faros-mint px-1.5 py-0.5 text-[10px] font-semibold text-faros-teal">
                            <PhotoIcon className="h-3 w-3" aria-hidden="true" />
                            Photo
                          </span>
                        )}
                      </div>

                      {!isConfirmingDelete && (
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditForm(entry)}
                            disabled={isDeleting}
                            aria-label={`Edit visit from ${formatVisitDate(entry.visited_on)}`}
                            className="rounded-md p-1 text-faros-muted transition hover:bg-faros-mint/60 hover:text-faros-teal"
                          >
                            <PencilSquareIcon className="h-4 w-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setActionError(null);
                              setConfirmDeleteId(entry.id);
                            }}
                            disabled={isDeleting}
                            aria-label={`Delete visit from ${formatVisitDate(entry.visited_on)}`}
                            className="rounded-md p-1 text-faros-muted transition hover:bg-red-50 hover:text-faros-coral"
                          >
                            <TrashIcon className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                      )}
                    </div>

                    {isConfirmingDelete && (
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-2.5 py-2 text-xs text-red-900">
                        <span>Delete this visit entry{entry.has_photo ? " and photo" : ""}?</span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            disabled={isDeleting}
                            className="rounded-md border border-faros-line bg-white px-2 py-1 font-semibold text-faros-ink hover:bg-faros-canvas"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(entry.id)}
                            disabled={isDeleting}
                            className="rounded-md bg-faros-coral px-2 py-1 font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                          >
                            {isDeleting ? "Deleting..." : "Delete"}
                          </button>
                        </div>
                      </div>
                    )}

                    {entry.notes ? (
                      <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-faros-ink">
                        {entry.notes}
                      </p>
                    ) : (
                      <p className="mt-1.5 text-xs italic text-faros-muted">No notes added.</p>
                    )}

                    {entry.has_photo && (() => {
                      const photoKey = `${entry.id}:${entry.photo_updated_at ?? ""}`;
                      const photoFailed = Boolean(failedPhotoKeys[photoKey]);
                      if (photoFailed) {
                        return (
                          <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-faros-line bg-faros-canvas/70 px-3 py-2 text-xs text-faros-muted">
                            <span>Personal photo could not load.</span>
                            <button
                              type="button"
                              onClick={() =>
                                setFailedPhotoKeys((current) => {
                                  const next = { ...current };
                                  delete next[photoKey];
                                  return next;
                                })
                              }
                              className="font-semibold text-faros-teal hover:underline"
                            >
                              Retry
                            </button>
                          </div>
                        );
                      }
                      return (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedPhotoIds((current) => ({
                              ...current,
                              [entry.id]: !current[entry.id],
                            }))
                          }
                          aria-label={isPhotoExpanded ? "Collapse visit photo" : "Expand visit photo"}
                          className="mt-2.5 block w-full overflow-hidden rounded-lg border border-faros-line bg-faros-mint/30 text-left focus:outline-none focus:ring-2 focus:ring-faros-teal"
                        >
                          <img
                            src={getVisitPhotoUrl(entry)}
                            alt={`Personal visit photo from ${formatVisitDate(entry.visited_on)}`}
                            loading="lazy"
                            decoding="async"
                            onError={() =>
                              setFailedPhotoKeys((current) => ({ ...current, [photoKey]: true }))
                            }
                            className={`w-full transition ${
                              isPhotoExpanded ? "max-h-96 object-contain bg-faros-canvas" : "max-h-44 object-cover"
                            }`}
                          />
                        </button>
                      );
                    })()}
                  </li>
                );
              })}
            </ul>
          ) : (
            !isLoading && editor.kind === "closed" && (
              <p className="mt-3 text-center text-xs text-faros-muted">
                No visits logged here yet. Add a date, notes, or a small personal photo.
              </p>
            )
          )}
        </div>
      )}
    </section>
  );
};

export default VisitJournal;
