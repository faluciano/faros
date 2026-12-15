-- Private visit journal entries and optional locally resized JPEG photos.
-- Intentionally references users(id) instead of visited(user_id, lighthouse_id)
-- so unmarking a lighthouse as visited (or undoing a toggle) never deletes the
-- user's visit history or personal photos.

CREATE TABLE visit_entries (
	id TEXT PRIMARY KEY,
	user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	lighthouse_id TEXT NOT NULL,
	-- Calendar date of the visit in YYYY-MM-DD format.
	visited_on TEXT NOT NULL,
	notes TEXT NOT NULL DEFAULT '',
	created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
	updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_visit_entries_user_lighthouse_date
	ON visit_entries(user_id, lighthouse_id, visited_on DESC, created_at DESC);
CREATE INDEX idx_visit_entries_user_date
	ON visit_entries(user_id, visited_on DESC, created_at DESC);

-- Stored in its own table so listing visit history never reads photo payloads.
CREATE TABLE visit_photos (
	visit_id TEXT PRIMARY KEY REFERENCES visit_entries(id) ON DELETE CASCADE,
	user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	mime_type TEXT NOT NULL CHECK (mime_type = 'image/jpeg'),
	-- Base64-encoded JPEG bytes kept small by local client resize and server limits.
	data_base64 TEXT NOT NULL,
	byte_size INTEGER NOT NULL CHECK (byte_size > 0),
	created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
	updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_visit_photos_user_id ON visit_photos(user_id);
