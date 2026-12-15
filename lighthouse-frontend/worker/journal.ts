import index from "../public/data/lighthouses/index.json" with { type: "json" };
import { Hono } from "hono";
import { ApiError, MAX_ID_LENGTH, readObject, requireString, type AppContext, type AppEnv } from "./http.ts";
import { requireAuth } from "./session.ts";

export const MAX_NOTES_LENGTH = 2000;
export const MAX_VISITS_PER_LIGHTHOUSE = 25;
export const MAX_VISITS_PER_USER = 500;
export const MAX_PHOTO_BYTES = 150 * 1024;
export const MAX_PHOTOS_PER_USER = 100;
export const MAX_PHOTO_BYTES_PER_USER = 10 * 1024 * 1024;

const MIN_VISIT_YEAR = 1900;
const MAX_FUTURE_DAYS = 2;
const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const PHOTO_UPLOAD_PATH_PATTERN = /^\/api\/user\/visits\/[^/]+\/photo$/;

const knownLighthouseIds = new Set(index.points.map(([id]) => id));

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

interface VisitEntryRow {
	id: string;
	lighthouse_id: string;
	visited_on: string;
	notes: string;
	has_photo: number;
	photo_updated_at: string | null;
	created_at: string;
	updated_at: string;
}

const VISIT_SELECT = `
	SELECT
		v.id,
		v.lighthouse_id,
		v.visited_on,
		v.notes,
		CASE WHEN p.visit_id IS NOT NULL THEN 1 ELSE 0 END AS has_photo,
		p.updated_at AS photo_updated_at,
		v.created_at,
		v.updated_at
	FROM visit_entries v
	LEFT JOIN visit_photos p ON p.visit_id = v.id AND p.user_id = v.user_id
`;

const toVisitEntry = (row: VisitEntryRow): VisitEntry => ({
	id: row.id,
	lighthouse_id: row.lighthouse_id,
	visited_on: row.visited_on,
	notes: row.notes,
	has_photo: Boolean(row.has_photo),
	photo_updated_at: row.photo_updated_at,
	created_at: row.created_at,
	updated_at: row.updated_at,
});

export const isJournalPhotoUpload = (method: string, path: string): boolean =>
	method === "PUT" && PHOTO_UPLOAD_PATH_PATTERN.test(path);

const requireVisitId = (c: AppContext): string => {
	const id = (c.req.param("id") ?? "").trim();
	if (!id || id.length > MAX_ID_LENGTH) {
		throw new ApiError(400, "invalid visit id");
	}
	return id;
};

const parseVisitDate = (value: unknown): string => {
	if (typeof value !== "string") {
		throw new ApiError(400, "visitedOn must be a YYYY-MM-DD date");
	}
	const trimmed = value.trim();
	const match = ISO_DATE_PATTERN.exec(trimmed);
	if (!match) {
		throw new ApiError(400, "visitedOn must be a YYYY-MM-DD date");
	}
	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	if (year < MIN_VISIT_YEAR) {
		throw new ApiError(400, `visitedOn must be ${MIN_VISIT_YEAR}-01-01 or later`);
	}
	const parsed = new Date(Date.UTC(year, month - 1, day));
	if (
		parsed.getUTCFullYear() !== year
		|| parsed.getUTCMonth() !== month - 1
		|| parsed.getUTCDate() !== day
	) {
		throw new ApiError(400, "visitedOn is not a valid calendar date");
	}
	const maxAllowedMs = Date.now() + MAX_FUTURE_DAYS * 24 * 60 * 60 * 1000;
	if (parsed.getTime() > maxAllowedMs) {
		throw new ApiError(400, "visitedOn cannot be in the future");
	}
	return trimmed;
};

const parseNotes = (value: unknown): string => {
	if (value === undefined || value === null) {
		return "";
	}
	if (typeof value !== "string") {
		throw new ApiError(400, "notes must be text");
	}
	const normalized = value.replace(/\r\n?/g, "\n").trim();
	if (normalized.length > MAX_NOTES_LENGTH) {
		throw new ApiError(400, `notes must be ${MAX_NOTES_LENGTH} characters or fewer`);
	}
	return normalized;
};

const isJpegContentType = (header: string | undefined): boolean => {
	if (!header) {
		return false;
	}
	const mediaType = header.split(";")[0]?.trim().toLowerCase();
	return mediaType === "image/jpeg";
};

// Verifies SOI (FF D8), a following marker prefix (FF), and EOI (FF D9) so
// non-JPEG or truncated payloads cannot be stored or served as image/jpeg.
export const isValidJpegBytes = (bytes: Uint8Array): boolean => {
	if (bytes.byteLength < 4) {
		return false;
	}
	return (
		bytes[0] === 0xff
		&& bytes[1] === 0xd8
		&& bytes[2] === 0xff
		&& bytes[bytes.byteLength - 2] === 0xff
		&& bytes[bytes.byteLength - 1] === 0xd9
	);
};

export const bytesToBase64 = (bytes: Uint8Array): string => {
	const chunks: string[] = [];
	const chunkSize = 0x8000;
	for (let offset = 0; offset < bytes.length; offset += chunkSize) {
		chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + chunkSize)));
	}
	return btoa(chunks.join(""));
};

export const base64ToBytes = (base64: string): Uint8Array => {
	const binary = atob(base64);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) {
		bytes[i] = binary.charCodeAt(i);
	}
	return bytes;
};

const getOwnedVisit = async (c: AppContext, visitId: string): Promise<VisitEntry | null> => {
	const row = await c.env.DB
		.prepare(`${VISIT_SELECT} WHERE v.id = ?1 AND v.user_id = ?2`)
		.bind(visitId, c.get("userId"))
		.first<VisitEntryRow>();
	return row ? toVisitEntry(row) : null;
};

export const journal = new Hono<AppEnv>();
journal.use("/user/visits", requireAuth);
journal.use("/user/visits/*", requireAuth);

// Lists private visit entries for the signed-in user, optionally filtered to one lighthouse.
journal.get("/user/visits", async (c) => {
	const userId = c.get("userId");
	const rawLighthouseId = c.req.query("lighthouseId");
	if (rawLighthouseId !== undefined) {
		const lighthouseId = rawLighthouseId.trim();
		if (!lighthouseId || lighthouseId.length > MAX_ID_LENGTH) {
			throw new ApiError(400, "lighthouseId is invalid");
		}
		const result = await c.env.DB
			.prepare(`${VISIT_SELECT} WHERE v.user_id = ?1 AND v.lighthouse_id = ?2 ORDER BY v.visited_on DESC, v.created_at DESC, v.id DESC`)
			.bind(userId, lighthouseId)
			.all<VisitEntryRow>();
		return c.json({ visits: result.results.map(toVisitEntry) });
	}

	const result = await c.env.DB
		.prepare(`${VISIT_SELECT} WHERE v.user_id = ?1 ORDER BY v.visited_on DESC, v.created_at DESC, v.id DESC LIMIT ?2`)
		.bind(userId, MAX_VISITS_PER_USER)
		.all<VisitEntryRow>();
	return c.json({ visits: result.results.map(toVisitEntry) });
});

// Creates a new private visit entry with editable date and optional notes.
journal.post("/user/visits", async (c) => {
	const userId = c.get("userId");
	const body = await readObject(c);
	const lighthouseId = requireString(body, "lighthouseId", MAX_ID_LENGTH);
	if (!knownLighthouseIds.has(lighthouseId)) {
		throw new ApiError(400, "unknown lighthouse");
	}
	const visitedOn = parseVisitDate(body.visitedOn);
	const notes = parseNotes(body.notes);
	const id = crypto.randomUUID();
	const nowIso = new Date().toISOString();

	const insert = await c.env.DB
		.prepare(`
			INSERT INTO visit_entries (id, user_id, lighthouse_id, visited_on, notes, created_at, updated_at)
			SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?6
			WHERE (SELECT COUNT(*) FROM visit_entries WHERE user_id = ?2 AND lighthouse_id = ?3) < ?7
				AND (SELECT COUNT(*) FROM visit_entries WHERE user_id = ?2) < ?8
		`)
		.bind(id, userId, lighthouseId, visitedOn, notes, nowIso, MAX_VISITS_PER_LIGHTHOUSE, MAX_VISITS_PER_USER)
		.run();

	if (insert.meta.changes !== 1) {
		const counts = await c.env.DB
			.prepare(`
				SELECT
					(SELECT COUNT(*) FROM visit_entries WHERE user_id = ?1 AND lighthouse_id = ?2) AS per_lighthouse,
					(SELECT COUNT(*) FROM visit_entries WHERE user_id = ?1) AS total
			`)
			.bind(userId, lighthouseId)
			.first<{ per_lighthouse: number; total: number }>();
		if ((counts?.per_lighthouse ?? 0) >= MAX_VISITS_PER_LIGHTHOUSE) {
			throw new ApiError(409, `maximum of ${MAX_VISITS_PER_LIGHTHOUSE} visits per lighthouse reached`);
		}
		throw new ApiError(409, `maximum of ${MAX_VISITS_PER_USER} total visit entries reached`);
	}

	const created = await getOwnedVisit(c, id);
	if (!created) {
		throw new ApiError(500, "failed to load created visit entry");
	}
	return c.json(created, 201);
});

// Edits a visit entry's date and/or notes. Ownership is enforced via user_id.
journal.patch("/user/visits/:id", async (c) => {
	const userId = c.get("userId");
	const visitId = requireVisitId(c);
	const body = await readObject(c);

	const hasVisitedOn = Object.prototype.hasOwnProperty.call(body, "visitedOn");
	const hasNotes = Object.prototype.hasOwnProperty.call(body, "notes");
	if (!hasVisitedOn && !hasNotes) {
		throw new ApiError(400, "at least one of visitedOn or notes is required");
	}

	const updates: string[] = [];
	const values: unknown[] = [];
	if (hasVisitedOn) {
		updates.push(`visited_on = ?${values.length + 1}`);
		values.push(parseVisitDate(body.visitedOn));
	}
	if (hasNotes) {
		updates.push(`notes = ?${values.length + 1}`);
		values.push(parseNotes(body.notes));
	}
	const updatedAtIndex = values.length + 1;
	const idIndex = values.length + 2;
	const userIdIndex = values.length + 3;
	updates.push(`updated_at = ?${updatedAtIndex}`);
	values.push(new Date().toISOString(), visitId, userId);

	const result = await c.env.DB
		.prepare(`UPDATE visit_entries SET ${updates.join(", ")} WHERE id = ?${idIndex} AND user_id = ?${userIdIndex}`)
		.bind(...values)
		.run();
	if (result.meta.changes !== 1) {
		throw new ApiError(404, "visit entry not found");
	}

	const updated = await getOwnedVisit(c, visitId);
	if (!updated) {
		throw new ApiError(404, "visit entry not found");
	}
	return c.json(updated);
});

// Deletes a single visit entry and cascades to its optional photo.
journal.delete("/user/visits/:id", async (c) => {
	const visitId = requireVisitId(c);
	const result = await c.env.DB
		.prepare("DELETE FROM visit_entries WHERE id = ?1 AND user_id = ?2")
		.bind(visitId, c.get("userId"))
		.run();
	if (result.meta.changes !== 1) {
		throw new ApiError(404, "visit entry not found");
	}
	return c.json({ success: true });
});

// Uploads or replaces the optional personal JPEG photo for a visit entry.
journal.put("/user/visits/:id/photo", async (c) => {
	const userId = c.get("userId");
	const visitId = requireVisitId(c);

	if (!isJpegContentType(c.req.header("Content-Type"))) {
		throw new ApiError(415, "photo must be a JPEG image");
	}

	const bytes = new Uint8Array(await c.req.arrayBuffer());
	if (bytes.byteLength === 0) {
		throw new ApiError(400, "photo is empty");
	}
	if (bytes.byteLength > MAX_PHOTO_BYTES) {
		throw new ApiError(413, `photo must be ${Math.floor(MAX_PHOTO_BYTES / 1024)} KB or smaller`);
	}
	if (!isValidJpegBytes(bytes)) {
		throw new ApiError(400, "photo must be a valid JPEG image");
	}

	const dataBase64 = bytesToBase64(bytes);
	const nowIso = new Date().toISOString();

	// Enforces visit ownership, per-user photo count (allowing replacement), and
	// per-user total storage cap in one atomic statement.
	const upsert = await c.env.DB
		.prepare(`
			INSERT INTO visit_photos (visit_id, user_id, mime_type, data_base64, byte_size, created_at, updated_at)
			SELECT ?1, ?2, 'image/jpeg', ?3, ?4, ?5, ?5
			WHERE EXISTS (SELECT 1 FROM visit_entries WHERE id = ?1 AND user_id = ?2)
				AND (
					EXISTS (SELECT 1 FROM visit_photos WHERE visit_id = ?1 AND user_id = ?2)
					OR (SELECT COUNT(*) FROM visit_photos WHERE user_id = ?2) < ?6
				)
				AND (
					COALESCE((SELECT SUM(byte_size) FROM visit_photos WHERE user_id = ?2 AND visit_id != ?1), 0) + ?4
				) <= ?7
			ON CONFLICT(visit_id) DO UPDATE SET
				mime_type = excluded.mime_type,
				data_base64 = excluded.data_base64,
				byte_size = excluded.byte_size,
				updated_at = excluded.updated_at
			WHERE visit_photos.user_id = excluded.user_id
		`)
		.bind(
			visitId,
			userId,
			dataBase64,
			bytes.byteLength,
			nowIso,
			MAX_PHOTOS_PER_USER,
			MAX_PHOTO_BYTES_PER_USER,
		)
		.run();

	if (upsert.meta.changes !== 1) {
		const ownerCheck = await c.env.DB
			.prepare("SELECT 1 FROM visit_entries WHERE id = ?1 AND user_id = ?2")
			.bind(visitId, userId)
			.first();
		if (!ownerCheck) {
			throw new ApiError(404, "visit entry not found");
		}
		const stats = await c.env.DB
			.prepare(`
				SELECT
					EXISTS (SELECT 1 FROM visit_photos WHERE visit_id = ?1 AND user_id = ?2) AS has_existing,
					(SELECT COUNT(*) FROM visit_photos WHERE user_id = ?2) AS photo_count
			`)
			.bind(visitId, userId)
			.first<{ has_existing: number; photo_count: number }>();
		if (!stats?.has_existing && (stats?.photo_count ?? 0) >= MAX_PHOTOS_PER_USER) {
			throw new ApiError(409, `maximum of ${MAX_PHOTOS_PER_USER} personal photos reached`);
		}
		throw new ApiError(409, "personal photo storage limit reached");
	}

	const updated = await getOwnedVisit(c, visitId);
	if (!updated) {
		throw new ApiError(404, "visit entry not found");
	}
	return c.json(updated);
});

// Serves the owner's private visit photo as raw JPEG bytes.
journal.get("/user/visits/:id/photo", async (c) => {
	const visitId = requireVisitId(c);
	const row = await c.env.DB
		.prepare("SELECT mime_type, data_base64 FROM visit_photos WHERE visit_id = ?1 AND user_id = ?2")
		.bind(visitId, c.get("userId"))
		.first<{ mime_type: string; data_base64: string }>();
	if (!row) {
		throw new ApiError(404, "photo not found");
	}

	const bytes = base64ToBytes(row.data_base64);
	return new Response(bytes.buffer as ArrayBuffer, {
		status: 200,
		headers: {
			"Content-Type": row.mime_type,
			"X-Content-Type-Options": "nosniff",
			"Content-Disposition": 'inline; filename="visit-photo.jpg"',
			"Cache-Control": "no-store",
		},
	});
});

// Removes only the personal photo from an owned visit entry, keeping date and notes.
journal.delete("/user/visits/:id/photo", async (c) => {
	const userId = c.get("userId");
	const visitId = requireVisitId(c);

	const ownerCheck = await c.env.DB
		.prepare("SELECT 1 FROM visit_entries WHERE id = ?1 AND user_id = ?2")
		.bind(visitId, userId)
		.first();
	if (!ownerCheck) {
		throw new ApiError(404, "visit entry not found");
	}

	await c.env.DB
		.prepare("DELETE FROM visit_photos WHERE visit_id = ?1 AND user_id = ?2")
		.bind(visitId, userId)
		.run();

	const updated = await getOwnedVisit(c, visitId);
	if (!updated) {
		throw new ApiError(404, "visit entry not found");
	}
	return c.json(updated);
});
