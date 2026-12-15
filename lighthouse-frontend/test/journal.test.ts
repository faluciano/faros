import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import index from "../public/data/lighthouses/index.json" with { type: "json" };
import app from "../worker/index.ts";
import {
	MAX_NOTES_LENGTH,
	MAX_PHOTO_BYTES,
	MAX_PHOTO_BYTES_PER_USER,
	MAX_PHOTOS_PER_USER,
	MAX_VISITS_PER_LIGHTHOUSE,
	MAX_VISITS_PER_USER,
	bytesToBase64,
} from "../worker/journal.ts";
import { TestPasskey } from "./authenticator.ts";
import { TestD1 } from "./d1.ts";

const ORIGIN = "https://faros.example";
const site = { rpID: "faros.example", origin: ORIGIN };
const LIGHTHOUSE_A = index.points[0]![0];
const LIGHTHOUSE_B = index.points[1]![0];

let env: {
	DB: TestD1;
	JWT_SECRET: string;
	PASSKEY_RP_ID: string;
	APP_ORIGIN: string;
};

beforeEach(() => {
	env = {
		DB: new TestD1(),
		JWT_SECRET: "test-secret-that-is-at-least-32-characters",
		PASSKEY_RP_ID: site.rpID,
		APP_ORIGIN: ORIGIN,
	};
});

interface CallOptions {
	token?: string;
	body?: unknown;
	rawBody?: Uint8Array;
	headers?: Record<string, string>;
}

const callRaw = async (method: string, path: string, { token, body, rawBody, headers = {} }: CallOptions = {}) => {
	const requestHeaders: Record<string, string> = {
		...(body === undefined ? {} : { "Content-Type": "application/json" }),
		...(token ? { Cookie: token } : {}),
		...headers,
	};
	const payload = rawBody !== undefined
		? (rawBody.buffer.slice(rawBody.byteOffset, rawBody.byteOffset + rawBody.byteLength) as ArrayBuffer)
		: (body === undefined ? undefined : JSON.stringify(body));

	return app.request(`/api${path}`, {
		method,
		headers: requestHeaders,
		body: payload,
	}, env);
};

const callJson = async (method: string, path: string, options: CallOptions = {}) => {
	const response = await callRaw(method, path, options);
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	return { status: response.status, body: await response.json() as any, headers: response.headers };
};

const sessionCookie = (headers: Headers): string => (headers.get("Set-Cookie") ?? "").split(";")[0]!;

const register = async (email: string, first = "Ada", last = "Lovelace") => {
	const passkey = new TestPasskey(site);
	const options = await callJson("POST", "/auth/passkey/register/options", {
		body: { email, first_name: first, last_name: last },
	});
	assert.equal(options.status, 200);
	const finished = await callJson("POST", "/auth/passkey/register", {
		body: await passkey.register(options.body.public_key),
		headers: { "X-WebAuthn-Session": options.body.flow_id },
	});
	assert.equal(finished.status, 201);
	return { token: sessionCookie(finished.headers), user: finished.body.user as { id: string } };
};

// Creates a minimal structurally valid JPEG payload of the requested byte length.
const makeJpeg = (size = 64, fill = 0x2a): Uint8Array => {
	assert.ok(size >= 6);
	const bytes = new Uint8Array(size);
	bytes[0] = 0xff;
	bytes[1] = 0xd8;
	bytes[2] = 0xff;
	bytes[3] = 0xe0;
	bytes.fill(fill, 4, size - 2);
	bytes[size - 2] = 0xff;
	bytes[size - 1] = 0xd9;
	return bytes;
};

describe("visit journal authentication and privacy", () => {
	it("requires authentication for all visit and photo endpoints", async () => {
		assert.equal((await callJson("GET", "/user/visits")).status, 401);
		assert.equal((await callJson("POST", "/user/visits", {
			body: { lighthouseId: LIGHTHOUSE_A, visitedOn: "2025-07-04", notes: "Clear skies" },
		})).status, 401);
		assert.equal((await callJson("PATCH", "/user/visits/v1", { body: { notes: "Edited" } })).status, 401);
		assert.equal((await callJson("DELETE", "/user/visits/v1")).status, 401);
		assert.equal((await callJson("GET", "/user/visits/v1/photo")).status, 401);
		assert.equal((await callJson("PUT", "/user/visits/v1/photo", {
			rawBody: makeJpeg(),
			headers: { "Content-Type": "image/jpeg" },
		})).status, 401);
		assert.equal((await callJson("DELETE", "/user/visits/v1/photo")).status, 401);
	});

	it("refuses cross-origin writes on journal and photo routes", async () => {
		const ada = await register("ada@example.com");
		const created = await callJson("POST", "/user/visits", {
			token: ada.token,
			body: { lighthouseId: LIGHTHOUSE_A, visitedOn: "2025-07-04", notes: "Initial" },
			headers: { Origin: ORIGIN },
		});
		assert.equal(created.status, 201);

		const crossOriginCreate = await callJson("POST", "/user/visits", {
			token: ada.token,
			body: { lighthouseId: LIGHTHOUSE_A, visitedOn: "2025-07-05" },
			headers: { Origin: "https://evil.example" },
		});
		assert.equal(crossOriginCreate.status, 403);

		const crossOriginPhoto = await callJson("PUT", `/user/visits/${created.body.id}/photo`, {
			token: ada.token,
			rawBody: makeJpeg(),
			headers: { "Content-Type": "image/jpeg", Origin: "https://evil.example" },
		});
		assert.equal(crossOriginPhoto.status, 403);
	});
});

describe("visit journal history CRUD and validation", () => {
	it("creates, lists, edits dates and notes, re-sorts newest-first, and deletes entries", async () => {
		const ada = await register("ada@example.com");

		const first = await callJson("POST", "/user/visits", {
			token: ada.token,
			body: {
				lighthouseId: LIGHTHOUSE_A,
				visitedOn: "2024-06-10",
				notes: "  Foggy morning\r\nGreat coffee nearby  ",
			},
		});
		assert.equal(first.status, 201);
		assert.equal(first.headers.get("Cache-Control"), "no-store");
		assert.equal(first.body.lighthouse_id, LIGHTHOUSE_A);
		assert.equal(first.body.visited_on, "2024-06-10");
		assert.equal(first.body.notes, "Foggy morning\nGreat coffee nearby");
		assert.equal(first.body.has_photo, false);
		assert.equal(first.body.photo_updated_at, null);

		const second = await callJson("POST", "/user/visits", {
			token: ada.token,
			body: { lighthouseId: LIGHTHOUSE_A, visitedOn: "2025-09-01" },
		});
		assert.equal(second.status, 201);
		assert.equal(second.body.notes, "");

		const otherLighthouse = await callJson("POST", "/user/visits", {
			token: ada.token,
			body: { lighthouseId: LIGHTHOUSE_B, visitedOn: "2025-08-15", notes: "Windy headland" },
		});
		assert.equal(otherLighthouse.status, 201);

		// Filtered list for LIGHTHOUSE_A is newest-first.
		const filtered = await callJson("GET", `/user/visits?lighthouseId=${encodeURIComponent(LIGHTHOUSE_A)}`, {
			token: ada.token,
		});
		assert.equal(filtered.status, 200);
		assert.deepEqual(filtered.body.visits.map((v: { id: string }) => v.id), [second.body.id, first.body.id]);

		// Unfiltered list returns all entries newest-first.
		const all = await callJson("GET", "/user/visits", { token: ada.token });
		assert.equal(all.status, 200);
		assert.deepEqual(
			all.body.visits.map((v: { id: string }) => v.id),
			[second.body.id, otherLighthouse.body.id, first.body.id],
		);

		// Edit first entry to a newer date and clear notes on second entry.
		const edited = await callJson("PATCH", `/user/visits/${first.body.id}`, {
			token: ada.token,
			body: { visitedOn: "2026-01-20", notes: "Returned in winter" },
		});
		assert.equal(edited.status, 200);
		assert.equal(edited.body.visited_on, "2026-01-20");
		assert.equal(edited.body.notes, "Returned in winter");

		const clearedNotes = await callJson("PATCH", `/user/visits/${first.body.id}`, {
			token: ada.token,
			body: { notes: "   " },
		});
		assert.equal(clearedNotes.status, 200);
		assert.equal(clearedNotes.body.notes, "");

		const reordered = await callJson("GET", `/user/visits?lighthouseId=${encodeURIComponent(LIGHTHOUSE_A)}`, {
			token: ada.token,
		});
		assert.deepEqual(reordered.body.visits.map((v: { id: string }) => v.id), [first.body.id, second.body.id]);

		// Delete one entry.
		const removed = await callJson("DELETE", `/user/visits/${second.body.id}`, { token: ada.token });
		assert.equal(removed.status, 200);
		assert.deepEqual(removed.body, { success: true });

		// Deleting again returns 404.
		assert.equal((await callJson("DELETE", `/user/visits/${second.body.id}`, { token: ada.token })).status, 404);
	});

	it("validates lighthouse IDs, dates, notes, and JSON body size", async () => {
		const ada = await register("ada@example.com");

		// Unknown lighthouse ID rejected.
		assert.equal((await callJson("POST", "/user/visits", {
			token: ada.token,
			body: { lighthouseId: "nonexistent-lighthouse", visitedOn: "2025-07-04" },
		})).status, 400);

		// Invalid dates rejected.
		for (const badDate of ["", "2025-2-4", "2025-02-30", "2025-13-01", "1899-12-31", "2099-01-01", 20250704]) {
			const res = await callJson("POST", "/user/visits", {
				token: ada.token,
				body: { lighthouseId: LIGHTHOUSE_A, visitedOn: badDate },
			});
			assert.equal(res.status, 400, `expected 400 for date ${String(badDate)}`);
		}

		// Oversized notes rejected.
		assert.equal((await callJson("POST", "/user/visits", {
			token: ada.token,
			body: { lighthouseId: LIGHTHOUSE_A, visitedOn: "2025-07-04", notes: "a".repeat(MAX_NOTES_LENGTH + 1) },
		})).status, 400);

		// Oversized JSON body still hits the 64 KB limit on non-photo routes.
		assert.equal((await callJson("POST", "/user/visits", {
			token: ada.token,
			body: { lighthouseId: LIGHTHOUSE_A, visitedOn: "2025-07-04", notes: "x".repeat(70_000) },
		})).status, 413);

		// Empty PATCH rejected.
		const created = await callJson("POST", "/user/visits", {
			token: ada.token,
			body: { lighthouseId: LIGHTHOUSE_A, visitedOn: "2025-07-04" },
		});
		assert.equal((await callJson("PATCH", `/user/visits/${created.body.id}`, {
			token: ada.token,
			body: {},
		})).status, 400);
	});
});

describe("visit journal personal photos in D1", () => {
	it("uploads, serves, replaces, and deletes small JPEG photos cleanly", async () => {
		const ada = await register("ada@example.com");
		const created = await callJson("POST", "/user/visits", {
			token: ada.token,
			body: { lighthouseId: LIGHTHOUSE_A, visitedOn: "2025-06-01", notes: "Golden hour" },
		});
		const visitId = created.body.id as string;

		const photo1 = makeJpeg(1024, 0x33);
		const uploaded = await callJson("PUT", `/user/visits/${visitId}/photo`, {
			token: ada.token,
			rawBody: photo1,
			headers: { "Content-Type": "image/jpeg" },
		});
		assert.equal(uploaded.status, 200);
		assert.equal(uploaded.body.has_photo, true);
		assert.ok(typeof uploaded.body.photo_updated_at === "string");

		const fetched = await callRaw("GET", `/user/visits/${visitId}/photo`, { token: ada.token });
		assert.equal(fetched.status, 200);
		assert.equal(fetched.headers.get("Content-Type"), "image/jpeg");
		assert.equal(fetched.headers.get("X-Content-Type-Options"), "nosniff");
		assert.equal(fetched.headers.get("Cache-Control"), "no-store");
		assert.deepEqual(new Uint8Array(await fetched.arrayBuffer()), photo1);

		// Replace existing photo with a different JPEG.
		const photo2 = makeJpeg(2048, 0x77);
		const replaced = await callJson("PUT", `/user/visits/${visitId}/photo`, {
			token: ada.token,
			rawBody: photo2,
			headers: { "Content-Type": "image/jpeg; charset=binary" },
		});
		assert.equal(replaced.status, 200);
		assert.equal(replaced.body.has_photo, true);

		const fetched2 = await callRaw("GET", `/user/visits/${visitId}/photo`, { token: ada.token });
		assert.equal(fetched2.status, 200);
		assert.deepEqual(new Uint8Array(await fetched2.arrayBuffer()), photo2);

		// Delete photo only; visit entry notes and date stay intact.
		const deletedPhoto = await callJson("DELETE", `/user/visits/${visitId}/photo`, { token: ada.token });
		assert.equal(deletedPhoto.status, 200);
		assert.equal(deletedPhoto.body.has_photo, false);
		assert.equal(deletedPhoto.body.photo_updated_at, null);
		assert.equal(deletedPhoto.body.notes, "Golden hour");

		assert.equal((await callJson("GET", `/user/visits/${visitId}/photo`, { token: ada.token })).status, 404);
	});

	it("rejects non-JPEG content types, invalid/truncated bytes, empty bodies, and oversized photos", async () => {
		const ada = await register("ada@example.com");
		const created = await callJson("POST", "/user/visits", {
			token: ada.token,
			body: { lighthouseId: LIGHTHOUSE_A, visitedOn: "2025-06-01" },
		});
		const visitId = created.body.id as string;

		// Wrong MIME type.
		assert.equal((await callJson("PUT", `/user/visits/${visitId}/photo`, {
			token: ada.token,
			rawBody: makeJpeg(),
			headers: { "Content-Type": "image/png" },
		})).status, 415);

		// Empty payload.
		assert.equal((await callJson("PUT", `/user/visits/${visitId}/photo`, {
			token: ada.token,
			rawBody: new Uint8Array(0),
			headers: { "Content-Type": "image/jpeg" },
		})).status, 400);

		// Disguised HTML/SVG claiming image/jpeg.
		assert.equal((await callJson("PUT", `/user/visits/${visitId}/photo`, {
			token: ada.token,
			rawBody: new TextEncoder().encode("<svg onload=alert(1)></svg>"),
			headers: { "Content-Type": "image/jpeg" },
		})).status, 400);

		// Truncated JPEG (missing EOI FF D9).
		const truncated = makeJpeg(64);
		truncated[truncated.length - 1] = 0x00;
		assert.equal((await callJson("PUT", `/user/visits/${visitId}/photo`, {
			token: ada.token,
			rawBody: truncated,
			headers: { "Content-Type": "image/jpeg" },
		})).status, 400);

		// Oversized photo (> MAX_PHOTO_BYTES).
		assert.equal((await callJson("PUT", `/user/visits/${visitId}/photo`, {
			token: ada.token,
			rawBody: makeJpeg(MAX_PHOTO_BYTES + 1),
			headers: { "Content-Type": "image/jpeg" },
		})).status, 413);

		// Exactly MAX_PHOTO_BYTES succeeds.
		assert.equal((await callJson("PUT", `/user/visits/${visitId}/photo`, {
			token: ada.token,
			rawBody: makeJpeg(MAX_PHOTO_BYTES),
			headers: { "Content-Type": "image/jpeg" },
		})).status, 200);
	});
});

describe("visit journal ownership, undo preservation, and cascade deletion", () => {
	it("enforces strict ownership even between accepted friends", async () => {
		const ada = await register("ada@example.com", "Ada", "Lovelace");
		const alan = await register("alan@example.com", "Alan", "Turing");

		// Become accepted friends and mark visited.
		assert.equal((await callJson("POST", "/user/lighthouses", {
			token: ada.token,
			body: { lighthouseId: LIGHTHOUSE_A },
		})).status, 200);
		assert.equal((await callJson("POST", "/user/friends/requests", {
			token: ada.token,
			body: { friendId: alan.user.id },
		})).status, 200);
		assert.equal((await callJson("POST", "/user/friends/requests/accept", {
			token: alan.token,
			body: { friendId: ada.user.id },
		})).status, 200);

		// Alan can see Ada visited LIGHTHOUSE_A via friends endpoint,
		// but cannot access any of Ada's private journal entries or photos.
		assert.deepEqual(
			(await callJson("GET", `/user/friends/lighthouses?friendId=${ada.user.id}`, { token: alan.token })).body,
			[LIGHTHOUSE_A],
		);

		const created = await callJson("POST", "/user/visits", {
			token: ada.token,
			body: { lighthouseId: LIGHTHOUSE_A, visitedOn: "2025-07-04", notes: "Private diary note" },
		});
		const visitId = created.body.id as string;
		assert.equal((await callJson("PUT", `/user/visits/${visitId}/photo`, {
			token: ada.token,
			rawBody: makeJpeg(128),
			headers: { "Content-Type": "image/jpeg" },
		})).status, 200);

		assert.deepEqual((await callJson("GET", "/user/visits", { token: alan.token })).body, { visits: [] });
		assert.deepEqual(
			(await callJson("GET", `/user/visits?lighthouseId=${encodeURIComponent(LIGHTHOUSE_A)}`, { token: alan.token })).body,
			{ visits: [] },
		);
		assert.equal((await callJson("PATCH", `/user/visits/${visitId}`, {
			token: alan.token,
			body: { notes: "Hacked" },
		})).status, 404);
		assert.equal((await callJson("DELETE", `/user/visits/${visitId}`, { token: alan.token })).status, 404);
		assert.equal((await callJson("GET", `/user/visits/${visitId}/photo`, { token: alan.token })).status, 404);
		assert.equal((await callJson("PUT", `/user/visits/${visitId}/photo`, {
			token: alan.token,
			rawBody: makeJpeg(128, 0x99),
			headers: { "Content-Type": "image/jpeg" },
		})).status, 404);
		assert.equal((await callJson("DELETE", `/user/visits/${visitId}/photo`, { token: alan.token })).status, 404);

		// Verify Ada's entry and photo are untouched.
		const adaVisits = await callJson("GET", `/user/visits?lighthouseId=${encodeURIComponent(LIGHTHOUSE_A)}`, {
			token: ada.token,
		});
		assert.equal(adaVisits.body.visits.length, 1);
		assert.equal(adaVisits.body.visits[0].notes, "Private diary note");
		assert.equal(adaVisits.body.visits[0].has_photo, true);
	});

	it("preserves full visit history and photos when unmarking and re-marking visited (undo)", async () => {
		const ada = await register("ada@example.com");

		assert.equal((await callJson("POST", "/user/lighthouses", {
			token: ada.token,
			body: { lighthouseId: LIGHTHOUSE_A },
		})).status, 200);

		const created = await callJson("POST", "/user/visits", {
			token: ada.token,
			body: { lighthouseId: LIGHTHOUSE_A, visitedOn: "2025-05-12", notes: "Anniversary trip" },
		});
		const visitId = created.body.id as string;
		const photo = makeJpeg(512, 0x55);
		assert.equal((await callJson("PUT", `/user/visits/${visitId}/photo`, {
			token: ada.token,
			rawBody: photo,
			headers: { "Content-Type": "image/jpeg" },
		})).status, 200);

		// Remove lighthouse from visited list (accidental click / un-visit).
		assert.equal((await callJson("DELETE", "/user/lighthouses", {
			token: ada.token,
			body: { lighthouseId: LIGHTHOUSE_A },
		})).status, 200);

		// Undo: mark lighthouse visited again.
		assert.equal((await callJson("POST", "/user/lighthouses", {
			token: ada.token,
			body: { lighthouseId: LIGHTHOUSE_A },
		})).status, 200);

		// Visit history and photo are completely preserved.
		const listed = await callJson("GET", `/user/visits?lighthouseId=${encodeURIComponent(LIGHTHOUSE_A)}`, {
			token: ada.token,
		});
		assert.equal(listed.status, 200);
		assert.equal(listed.body.visits.length, 1);
		assert.equal(listed.body.visits[0].id, visitId);
		assert.equal(listed.body.visits[0].visited_on, "2025-05-12");
		assert.equal(listed.body.visits[0].notes, "Anniversary trip");
		assert.equal(listed.body.visits[0].has_photo, true);

		const photoResponse = await callRaw("GET", `/user/visits/${visitId}/photo`, { token: ada.token });
		assert.equal(photoResponse.status, 200);
		assert.deepEqual(new Uint8Array(await photoResponse.arrayBuffer()), photo);
	});

	it("cascades photo deletion when deleting a visit entry or user", async () => {
		const ada = await register("ada@example.com");
		const created = await callJson("POST", "/user/visits", {
			token: ada.token,
			body: { lighthouseId: LIGHTHOUSE_A, visitedOn: "2025-04-01", notes: "Will delete" },
		});
		const visitId = created.body.id as string;
		assert.equal((await callJson("PUT", `/user/visits/${visitId}/photo`, {
			token: ada.token,
			rawBody: makeJpeg(256),
			headers: { "Content-Type": "image/jpeg" },
		})).status, 200);

		assert.equal((await callJson("DELETE", `/user/visits/${visitId}`, { token: ada.token })).status, 200);
		const remainingPhotos = await env.DB
			.prepare("SELECT COUNT(*) AS count FROM visit_photos WHERE visit_id = ?")
			.bind(visitId)
			.first() as { count: number };
		assert.equal(remainingPhotos.count, 0);

		// Deleting the user also cascades both visit_entries and visit_photos.
		const second = await callJson("POST", "/user/visits", {
			token: ada.token,
			body: { lighthouseId: LIGHTHOUSE_B, visitedOn: "2025-04-02", notes: "Cascade with user" },
		});
		assert.equal((await callJson("PUT", `/user/visits/${second.body.id}/photo`, {
			token: ada.token,
			rawBody: makeJpeg(128),
			headers: { "Content-Type": "image/jpeg" },
		})).status, 200);

		await env.DB.prepare("DELETE FROM users WHERE id = ?").bind(ada.user.id).run();
		const userEntries = await env.DB
			.prepare("SELECT COUNT(*) AS count FROM visit_entries WHERE user_id = ?")
			.bind(ada.user.id)
			.first() as { count: number };
		const userPhotos = await env.DB
			.prepare("SELECT COUNT(*) AS count FROM visit_photos WHERE user_id = ?")
			.bind(ada.user.id)
			.first() as { count: number };
		assert.equal(userEntries.count, 0);
		assert.equal(userPhotos.count, 0);
	});
});

describe("visit journal limits", () => {
	it("enforces the total per-user visit limit", async () => {
		const ada = await register("ada@example.com");
		for (let i = 0; i < MAX_VISITS_PER_USER; i++) {
			await env.DB
				.prepare("INSERT INTO visit_entries (id, user_id, lighthouse_id, visited_on, notes) VALUES (?, ?, ?, ?, '')")
				.bind(`bulk-${i}`, ada.user.id, LIGHTHOUSE_B, "2025-01-01")
				.run();
		}

		// Even a different lighthouse with 0 visits is rejected once total cap is hit.
		const overTotal = await callJson("POST", "/user/visits", {
			token: ada.token,
			body: { lighthouseId: LIGHTHOUSE_A, visitedOn: "2025-02-01" },
		});
		assert.equal(overTotal.status, 409);
	});
	it("enforces the per-lighthouse visit limit while allowing other lighthouses and freeing slots on delete", async () => {
		const ada = await register("ada@example.com");
		const createdIds: string[] = [];
		for (let i = 0; i < MAX_VISITS_PER_LIGHTHOUSE; i++) {
			const res = await callJson("POST", "/user/visits", {
				token: ada.token,
				body: { lighthouseId: LIGHTHOUSE_A, visitedOn: "2025-01-01", notes: `Visit ${i + 1}` },
			});
			assert.equal(res.status, 201);
			createdIds.push(res.body.id);
		}

		// 26th entry on the same lighthouse is rejected with 409.
		const overLimit = await callJson("POST", "/user/visits", {
			token: ada.token,
			body: { lighthouseId: LIGHTHOUSE_A, visitedOn: "2025-01-02" },
		});
		assert.equal(overLimit.status, 409);

		// Another lighthouse is still allowed.
		assert.equal((await callJson("POST", "/user/visits", {
			token: ada.token,
			body: { lighthouseId: LIGHTHOUSE_B, visitedOn: "2025-01-02" },
		})).status, 201);

		// Deleting one entry frees a slot on LIGHTHOUSE_A.
		assert.equal((await callJson("DELETE", `/user/visits/${createdIds[0]}`, { token: ada.token })).status, 200);
		assert.equal((await callJson("POST", "/user/visits", {
			token: ada.token,
			body: { lighthouseId: LIGHTHOUSE_A, visitedOn: "2025-01-03" },
		})).status, 201);
	});

	it("enforces per-user photo count and storage limits while still allowing in-place replacement", async () => {
		const ada = await register("ada@example.com");
		const sampleBase64 = bytesToBase64(makeJpeg(64));

		// Seed MAX_PHOTOS_PER_USER entries with photos directly for speed.
		for (let i = 0; i < MAX_PHOTOS_PER_USER; i++) {
			const id = `seeded-${i}`;
			await env.DB
				.prepare("INSERT INTO visit_entries (id, user_id, lighthouse_id, visited_on, notes) VALUES (?, ?, ?, ?, '')")
				.bind(id, ada.user.id, LIGHTHOUSE_A, "2025-01-01")
				.run();
			await env.DB
				.prepare("INSERT INTO visit_photos (visit_id, user_id, mime_type, data_base64, byte_size) VALUES (?, ?, 'image/jpeg', ?, ?)")
				.bind(id, ada.user.id, sampleBase64, 64)
				.run();
		}

		// Create one more visit entry on LIGHTHOUSE_B with no photo yet.
		const extra = await callJson("POST", "/user/visits", {
			token: ada.token,
			body: { lighthouseId: LIGHTHOUSE_B, visitedOn: "2025-02-01" },
		});
		assert.equal(extra.status, 201);

		// Adding a 101st distinct photo fails with 409.
		const overPhotoCount = await callJson("PUT", `/user/visits/${extra.body.id}/photo`, {
			token: ada.token,
			rawBody: makeJpeg(64),
			headers: { "Content-Type": "image/jpeg" },
		});
		assert.equal(overPhotoCount.status, 409);

		// Replacing an existing photo at the cap still succeeds.
		const replaceAtCap = await callJson("PUT", "/user/visits/seeded-0/photo", {
			token: ada.token,
			rawBody: makeJpeg(128, 0x88),
			headers: { "Content-Type": "image/jpeg" },
		});
		assert.equal(replaceAtCap.status, 200);

		// Verify total photo storage cap is enforced when replacing with a larger image.
		await env.DB
			.prepare("UPDATE visit_photos SET byte_size = ? WHERE visit_id = 'seeded-1'")
			.bind(MAX_PHOTO_BYTES_PER_USER - 100)
			.run();

		const overStorage = await callJson("PUT", "/user/visits/seeded-0/photo", {
			token: ada.token,
			rawBody: makeJpeg(1024),
			headers: { "Content-Type": "image/jpeg" },
		});
		assert.equal(overStorage.status, 409);
	});
});
