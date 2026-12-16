import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import app from "../worker/index.ts";
import { TestPasskey } from "./authenticator.ts";
import { TestD1 } from "./d1.ts";

const ORIGIN = "https://faros.example";
const site = { rpID: "faros.example", origin: ORIGIN };

let env: Record<string, unknown>;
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
	headers?: Record<string, string>;
}

const call = async (method: string, path: string, { token, body, headers = {} }: CallOptions = {}) => {
	const response = await app.request(`/api${path}`, {
		method,
		headers: {
			...(body === undefined ? {} : { "Content-Type": "application/json" }),
			...(token ? { Cookie: token } : {}),
			...headers,
		},
		body: body === undefined ? undefined : JSON.stringify(body),
	}, env);
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	return { status: response.status, body: await response.json() as any, headers: response.headers };
};

// The "name=value" pair from a response's Set-Cookie header. Tests pass it
// back as `token`, standing in for the browser's cookie jar.
const sessionCookie = (headers: Headers): string => (headers.get("Set-Cookie") ?? "").split(";")[0]!;

const startRegistration = (email: string, first = "Ada", last = "Lovelace") =>
	call("POST", "/auth/passkey/register/options", { body: { email, first_name: first, last_name: last } });

const register = async (email: string, first = "Ada", last = "Lovelace", passkey = new TestPasskey(site)) => {
	const options = await startRegistration(email, first, last);
	assert.equal(options.status, 200);
	const finished = await call("POST", "/auth/passkey/register", {
		body: await passkey.register(options.body.public_key),
		headers: { "X-WebAuthn-Session": options.body.flow_id },
	});
	assert.equal(finished.status, 201);
	return { passkey, token: sessionCookie(finished.headers), user: finished.body.user as { id: string } };
};

const signIn = async (passkey: TestPasskey) => {
	const options = await call("POST", "/auth/passkey/login/options");
	return call("POST", "/auth/passkey/login", {
		body: await passkey.signIn(options.body.public_key),
		headers: { "X-WebAuthn-Session": options.body.flow_id },
	});
};

describe("passkeys", () => {
	it("requests a discoverable, verified passkey on this device", async () => {
		const registration = await startRegistration("local@example.com");
		const options = registration.body.public_key;
		assert.deepEqual(options.hints, ["client-device"]);
		assert.equal(options.authenticatorSelection.authenticatorAttachment, "platform");
		assert.equal(options.authenticatorSelection.residentKey, "required");
		assert.equal(options.authenticatorSelection.userVerification, "required");
		const login = await call("POST", "/auth/passkey/login/options");
		assert.equal(login.body.public_key.userVerification, "required");
		assert.deepEqual(login.body.public_key.allowCredentials ?? [], []);
	});

	it("registers a user and signs them in with the same passkey", async () => {
		const { passkey, token, user } = await register("Ada@Example.com");
		const me = await call("GET", "/auth/me", { token });
		assert.deepEqual(me.body, { id: user.id, first_name: "Ada", last_name: "Lovelace", email: "ada@example.com" });

		const first = await signIn(passkey);
		assert.equal(first.status, 200);
		assert.equal(first.body.user.id, user.id);
		assert.equal((await call("GET", "/user", { token: sessionCookie(first.headers) })).status, 200);
		// The signature counter moves forward, so a second sign-in still works.
		assert.equal((await signIn(passkey)).status, 200);
	});

	it("rejects a second account for the same email", async () => {
		await register("ada@example.com");
		assert.equal((await startRegistration("ADA@example.com")).status, 409);
	});

	it("validates the registration profile", async () => {
		assert.equal((await startRegistration("not-an-email")).status, 400);
		assert.equal((await startRegistration("ada@example.com", "")).status, 400);
		assert.equal((await startRegistration("ada@example.com", "A".repeat(101))).status, 400);
	});

	it("uses each ceremony only once", async () => {
		const passkey = new TestPasskey(site);
		const options = await startRegistration("ada@example.com");
		const body = await passkey.register(options.body.public_key);
		const send = () => call("POST", "/auth/passkey/register", { body, headers: { "X-WebAuthn-Session": options.body.flow_id } });
		assert.equal((await send()).status, 201);
		assert.equal((await send()).status, 400);
	});

	it("rejects an expired ceremony", async () => {
		const passkey = new TestPasskey(site);
		const options = await startRegistration("ada@example.com");
		(env.DB as TestD1).exec("UPDATE passkey_sessions SET expires_at = 1");
		const finished = await call("POST", "/auth/passkey/register", {
			body: await passkey.register(options.body.public_key),
			headers: { "X-WebAuthn-Session": options.body.flow_id },
		});
		assert.equal(finished.status, 400);
	});

	it("rejects a passkey response made for another site", async () => {
		const elsewhere = new TestPasskey({ rpID: site.rpID, origin: "https://evil.example" });
		const options = await startRegistration("ada@example.com");
		const finished = await call("POST", "/auth/passkey/register", {
			body: await elsewhere.register(options.body.public_key),
			headers: { "X-WebAuthn-Session": options.body.flow_id },
		});
		assert.equal(finished.status, 400);
	});

	it("rejects sign-in with an unknown passkey or a replayed counter", async () => {
		const { passkey } = await register("ada@example.com");
		const stranger = new TestPasskey(site);
		await stranger.register({ challenge: "unused", user: { id: "unused" } });
		assert.equal((await signIn(stranger)).status, 401);

		assert.equal((await signIn(passkey)).status, 200);
		// Winding the stored counter forward makes the next response look cloned.
		(env.DB as TestD1).exec("UPDATE credentials SET counter = 100");
		assert.equal((await signIn(passkey)).status, 401);
	});
});

describe("sessions", () => {
	it("requires a valid token", async () => {
		assert.equal((await call("GET", "/user/map-state")).status, 401);
		assert.equal((await call("GET", "/user/map-state", { token: "nonsense" })).status, 401);

		const { token } = await register("ada@example.com");
		env.JWT_SECRET = "a-different-secret-of-sufficient-length-here";
		assert.equal((await call("GET", "/user/map-state", { token })).status, 401);
	});

	it("refuses to run without a real secret", async () => {
		const { token } = await register("ada@example.com");
		env.JWT_SECRET = "";
		assert.equal((await call("GET", "/user", { token })).status, 500);
	});
});

const firstLight = "01abdd0f2106dc689425ae945ddd41ad";
const secondLight = "02a093eb04b3b21ab1290ca3fe01195a";

describe("visited and wishlist", () => {
	it("tracks saved lighthouses and moves visited ones off the wishlist", async () => {
		const { token } = await register("ada@example.com");
		await call("POST", "/user/wishlist", { token, body: { lighthouseId: firstLight } });
		await call("POST", "/user/wishlist", { token, body: { lighthouseId: secondLight } });
		await call("POST", "/user/lighthouses", { token, body: { lighthouseId: firstLight } });
		await call("POST", "/user/lighthouses", { token, body: { lighthouseId: firstLight } });
		assert.deepEqual((await call("GET", "/user/map-state", { token })).body, { visited_ids: [firstLight], wishlist_ids: [secondLight] });

		await call("DELETE", "/user/lighthouses", { token, body: { lighthouseId: firstLight } });
		await call("DELETE", "/user/wishlist", { token, body: { lighthouseId: secondLight } });
		assert.deepEqual((await call("GET", "/user/map-state", { token })).body, { visited_ids: [], wishlist_ids: [] });
	});

	it("rejects unknown saves and keeps visited lights off the wishlist", async () => {
		const { token } = await register("ada@example.com");
		for (const path of ["/user/lighthouses", "/user/wishlist"]) {
			assert.equal((await call("POST", path, { token, body: { lighthouseId: "unknown" } })).status, 400);
		}
		const body = { lighthouseId: firstLight };
		await call("POST", "/user/lighthouses", { token, body });
		assert.equal((await call("POST", "/user/wishlist", { token, body })).status, 409);
		assert.deepEqual((await call("GET", "/user/map-state", { token })).body, { visited_ids: [firstLight], wishlist_ids: [] });
	});

	it("moves visits back to the wishlist atomically and accepts retries", async () => {
		const { token } = await register("ada@example.com");
		const body = { lighthouseId: firstLight };
		await call("POST", "/user/lighthouses", { token, body });
		for (let attempt = 0; attempt < 2; attempt++) {
			assert.equal((await call("POST", "/user/wishlist/restore", { token, body })).status, 200);
			assert.deepEqual((await call("GET", "/user/map-state", { token })).body, { visited_ids: [], wishlist_ids: [firstLight] });
		}
	});

	it("resolves legacy overlaps without deleting wishlist-only saves", async () => {
		const { token, user } = await register("ada@example.com");
		const body = { lighthouseId: firstLight };
		await call("POST", "/user/lighthouses", { token, body });
		await (env.DB as TestD1).prepare("INSERT INTO wishlist (user_id, lighthouse_id) VALUES (?, ?)").bind(user.id, firstLight).run();
		await call("POST", "/user/wishlist", { token, body: { lighthouseId: secondLight } });
		assert.deepEqual((await call("GET", "/user/map-state", { token })).body, { visited_ids: [firstLight], wishlist_ids: [secondLight] });
		await call("DELETE", "/user/lighthouses", { token, body });
		await call("DELETE", "/user/lighthouses", { token, body: { lighthouseId: secondLight } });
		assert.deepEqual((await call("GET", "/user/map-state", { token })).body, { visited_ids: [], wishlist_ids: [secondLight] });
	});

	it("rejects missing, oversized and malformed bodies", async () => {
		const { token } = await register("ada@example.com");
		assert.equal((await call("POST", "/user/lighthouses", { token, body: {} })).status, 400);
		assert.equal((await call("POST", "/user/lighthouses", { token, body: { lighthouseId: "x".repeat(129) } })).status, 400);
		assert.equal((await call("POST", "/user/lighthouses", { token, body: ["a"] })).status, 400);
		assert.equal((await call("POST", "/user/lighthouses", { token, body: { lighthouseId: "x".repeat(70_000) } })).status, 413);
	});
});

describe("friends", () => {
	it("runs the request, accept and remove flow", async () => {
		const ada = await register("ada@example.com", "Ada", "Lovelace");
		const alan = await register("alan@example.com", "Alan", "Turing");
		const friendId = (id: string) => ({ friendId: id });

		assert.equal((await call("POST", "/user/friends/requests", { token: ada.token, body: friendId(ada.user.id) })).status, 400);
		assert.equal((await call("POST", "/user/friends/requests", { token: ada.token, body: friendId("nobody") })).status, 404);
		assert.equal((await call("POST", "/user/friends/requests", { token: ada.token, body: friendId(alan.user.id) })).status, 200);
		// Duplicate in either direction.
		assert.equal((await call("POST", "/user/friends/requests", { token: ada.token, body: friendId(alan.user.id) })).status, 409);
		assert.equal((await call("POST", "/user/friends/requests", { token: alan.token, body: friendId(ada.user.id) })).status, 409);

		// The recipient sees the sender's email; the sender does not see the recipient's.
		const incoming = await call("GET", "/user/friends/requests", { token: alan.token });
		assert.deepEqual(incoming.body, [{ id: ada.user.id, first_name: "Ada", last_name: "Lovelace", email: "ada@example.com" }]);
		const outgoing = await call("GET", "/user/friends/requests/outgoing", { token: ada.token });
		assert.deepEqual(outgoing.body, [{ id: alan.user.id, first_name: "Alan", last_name: "Turing" }]);

		// Only the recipient can accept.
		assert.equal((await call("POST", "/user/friends/requests/accept", { token: ada.token, body: friendId(alan.user.id) })).status, 404);
		assert.equal((await call("POST", "/user/friends/requests/accept", { token: alan.token, body: friendId(ada.user.id) })).status, 200);
		assert.equal((await call("POST", "/user/friends/requests/accept", { token: alan.token, body: friendId(ada.user.id) })).status, 404);

		assert.equal((await call("GET", "/user/friends", { token: ada.token })).body[0].email, "alan@example.com");
		assert.equal((await call("GET", "/user/friends", { token: alan.token })).body[0].id, ada.user.id);

		await call("DELETE", "/user/friends", { token: alan.token, body: friendId(ada.user.id) });
		assert.deepEqual((await call("GET", "/user/friends", { token: ada.token })).body, []);
	});

	it("shares visited lighthouses only between accepted friends", async () => {
		const ada = await register("ada@example.com", "Ada", "Lovelace");
		const alan = await register("alan@example.com", "Alan", "Turing");
		await call("POST", "/user/lighthouses", { token: alan.token, body: { lighthouseId: firstLight } });
		const visitedByAlan = () => call("GET", `/user/friends/lighthouses?friendId=${alan.user.id}`, { token: ada.token });

		assert.deepEqual((await visitedByAlan()).body, []);
		await call("POST", "/user/friends/requests", { token: ada.token, body: { friendId: alan.user.id } });
		assert.deepEqual((await visitedByAlan()).body, []);
		await call("POST", "/user/friends/requests/accept", { token: alan.token, body: { friendId: ada.user.id } });
		assert.deepEqual((await visitedByAlan()).body, [firstLight]);
		assert.equal((await call("GET", "/user/friends/lighthouses", { token: ada.token })).status, 400);
	});

	it("searches names by substring but emails only exactly, without revealing emails", async () => {
		const me = await register("me@example.com", "Me", "Self");
		const ada = await register("ada@example.com", "Ada", "Lovelace");
		const alan = await register("alan@example.com", "Alan", "Turing");
		const search = async (query: string) =>
			(await call("GET", `/users/search?query=${encodeURIComponent(query)}`, { token: me.token })).body;

		assert.deepEqual(await search("ada"), [{ id: ada.user.id, first_name: "Ada", last_name: "Lovelace" }]);
		assert.deepEqual((await search("ada love")).map((user: { id: string }) => user.id), [ada.user.id]);
		assert.deepEqual((await search("ALAN@example.com")).map((user: { id: string }) => user.id), [alan.user.id]);
		for (const query of ["example.com", "@example", "%%", "a_a"]) {
			assert.deepEqual(await search(query), [], query);
		}
		assert.equal((await call("GET", "/users/search?query=a", { token: me.token })).status, 400);

		// People you already have a request or friendship with drop out of search.
		await call("POST", "/user/friends/requests", { token: me.token, body: { friendId: ada.user.id } });
		assert.deepEqual(await search("ada"), []);
	});
});

describe("session cookie", () => {
	it("is hidden from scripts, pinned to the host and cleared on sign-out", async () => {
		const options = await startRegistration("ada@example.com");
		const finished = await call("POST", "/auth/passkey/register", {
			body: await new TestPasskey(site).register(options.body.public_key),
			headers: { "X-WebAuthn-Session": options.body.flow_id },
		});
		const cookie = finished.headers.get("Set-Cookie") ?? "";
		assert.match(cookie, /^__Host-faros_session=/);
		for (const attribute of ["HttpOnly", "Secure", "SameSite=Strict", "Path=/"]) {
			assert.ok(cookie.includes(attribute), attribute);
		}
		assert.equal(finished.body.token, undefined);

		const signedOut = await call("POST", "/auth/logout", { token: sessionCookie(finished.headers) });
		assert.match(signedOut.headers.get("Set-Cookie") ?? "", /Max-Age=0/);
	});

	it("does not accept the session as a bearer token", async () => {
		const { token } = await register("ada@example.com");
		const value = token.split("=")[1]!;
		assert.equal((await call("GET", "/user", { headers: { Authorization: `Bearer ${value}` } })).status, 401);
	});
});

describe("cross-origin requests", () => {
	it("refuses writes from another origin and sends no CORS headers", async () => {
		const { token } = await register("ada@example.com");
		const write = (origin: string) => call("POST", "/user/wishlist", {
			token,
			body: { lighthouseId: firstLight },
			headers: { Origin: origin },
		});
		assert.equal((await write("https://evil.example")).status, 403);
		const sameOrigin = await write(ORIGIN);
		assert.equal(sameOrigin.status, 200);
		assert.equal(sameOrigin.headers.get("Access-Control-Allow-Origin"), null);
		assert.equal(sameOrigin.headers.get("Cache-Control"), "no-store");
	});
});
