import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { auth } from "./auth.ts";
import { friends } from "./friends.ts";
import { ApiError, errorBody, type AppEnv } from "./http.ts";
import { isJournalPhotoUpload, journal, MAX_PHOTO_BYTES } from "./journal.ts";
import { users } from "./users.ts";

// Passkey responses are the largest JSON bodies the API accepts, at a few KB.
// Personal visit photo uploads use a dedicated larger limit on their own path.
const MAX_BODY_BYTES = 64 * 1024;
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

const defaultBodyLimit = bodyLimit({
	maxSize: MAX_BODY_BYTES,
	onError: (c) => c.json(errorBody(413, "request body too large"), 413),
});
const photoBodyLimit = bodyLimit({
	maxSize: MAX_PHOTO_BYTES,
	onError: (c) => c.json(errorBody(413, "photo is too large"), 413),
});

// The frontend is served from the same origin as static assets; the Worker
// only runs for /api.
const app = new Hono<AppEnv>().basePath("/api");

app.use(async (c, next) => {
	// The session cookie is SameSite=Strict, so other sites cannot use it.
	// Refusing writes that name a different origin is a second line of
	// defence. Requests without an Origin header are not from a browser page.
	const origin = c.req.header("Origin");
	if (!SAFE_METHODS.has(c.req.method) && origin && origin !== c.env.APP_ORIGIN) {
		throw new ApiError(403, "cross-origin request refused");
	}
	await next();
	// Every response is specific to the signed-in user.
	c.header("Cache-Control", "no-store");
});
app.use((c, next) =>
	(isJournalPhotoUpload(c.req.method, c.req.path) ? photoBodyLimit : defaultBodyLimit)(c, next));

app.route("/", auth);
app.route("/", users);
app.route("/", friends);
app.route("/", journal);

app.notFound((c) => c.json(errorBody(404, "not found"), 404));
app.onError((error, c) => {
	if (error instanceof ApiError) {
		return c.json(errorBody(error.status, error.message), error.status);
	}
	console.error(error);
	return c.json(errorBody(500, "internal error"), 500);
});

export default app;
