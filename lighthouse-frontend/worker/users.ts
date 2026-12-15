import index from "../public/data/lighthouses/index.json" with { type: "json" };
import { Hono } from "hono";
import { ApiError, MAX_ID_LENGTH, readObject, requireString, type AppContext, type AppEnv } from "./http.ts";
import { requireAuth } from "./session.ts";

export interface User {
	id: string;
	first_name: string;
	last_name: string;
	// Left out where the caller has no established relationship with the user.
	email?: string;
}

export const USER_COLUMNS = "u.id, u.first_name, u.last_name, u.email";

const currentUser = async (c: AppContext) => {
	const user = await c.env.DB
		.prepare(`SELECT ${USER_COLUMNS} FROM users u WHERE u.id = ?`)
		.bind(c.get("userId"))
		.first<User>();
	if (!user) {
		throw new ApiError(404, "user not found");
	}
	return c.json(user);
};

const lighthouseId = async (c: AppContext): Promise<string> =>
	requireString(await readObject(c), "lighthouseId", MAX_ID_LENGTH);

const knownIds = new Set(index.points.map(([id]) => id));

// Keep deletes available for records retired from the catalogue.
const checkLighthouse = async (c: AppContext) => {
	const id = await lighthouseId(c);
	if (!knownIds.has(id)) throw new ApiError(400, "unknown lighthouse");
	return id;
};

const saved = (c: AppContext, table: "visited" | "wishlist") => ({
	add: (id: string) =>
		c.env.DB.prepare(`INSERT OR IGNORE INTO ${table} (user_id, lighthouse_id) VALUES (?, ?)`).bind(c.get("userId"), id),
	remove: (id: string) =>
		c.env.DB.prepare(`DELETE FROM ${table} WHERE user_id = ? AND lighthouse_id = ?`).bind(c.get("userId"), id),
	list: () =>
		c.env.DB.prepare(`SELECT lighthouse_id FROM ${table} WHERE user_id = ? ORDER BY ${table === "visited" ? "visited_at" : "added_at"} DESC, rowid DESC`).bind(c.get("userId")),
});

const ids = (result: D1Result<{ lighthouse_id: string }>): string[] =>
	result.results.map((row) => row.lighthouse_id);

export const users = new Hono<AppEnv>();
users.use("/auth/me", requireAuth);
users.use("/user", requireAuth);
users.use("/user/*", requireAuth);

users.get("/auth/me", currentUser);
users.get("/user", currentUser);

// The IDs the map needs to colour markers; details come from static files.
users.get("/user/map-state", async (c) => {
	const [visited, wishlist] = await c.env.DB.batch<{ lighthouse_id: string }>([
		saved(c, "visited").list(),
		saved(c, "wishlist").list(),
	]);
	// Older accounts may have the same ID in both tables.
	const visitedIds = new Set(ids(visited));
	return c.json({ visited_ids: [...visitedIds], wishlist_ids: ids(wishlist).filter(id => !visitedIds.has(id)) });
});

users.post("/user/lighthouses", async (c) => {
	const id = await checkLighthouse(c);
	// A visited lighthouse no longer belongs on the wishlist.
	await c.env.DB.batch([saved(c, "visited").add(id), saved(c, "wishlist").remove(id)]);
	return c.json({ success: true });
});

users.delete("/user/lighthouses", async (c) => {
	const id = await lighthouseId(c);
	await c.env.DB.batch([
		c.env.DB.prepare(`DELETE FROM wishlist WHERE user_id = ?1 AND lighthouse_id = ?2
			AND EXISTS (SELECT 1 FROM visited WHERE user_id = ?1 AND lighthouse_id = ?2)`).bind(c.get("userId"), id),
		saved(c, "visited").remove(id),
	]);
	return c.json({ success: true });
});

users.post("/user/wishlist", async (c) => {
	const id = await checkLighthouse(c);
	// Serialize the check with the insert so racing visits always win.
	const [, visited] = await c.env.DB.batch([
		c.env.DB.prepare(`INSERT OR IGNORE INTO wishlist (user_id, lighthouse_id)
			SELECT ?1, ?2 WHERE NOT EXISTS (
				SELECT 1 FROM visited WHERE user_id = ?1 AND lighthouse_id = ?2
			)`).bind(c.get("userId"), id),
		c.env.DB.prepare("SELECT 1 FROM visited WHERE user_id = ? AND lighthouse_id = ?").bind(c.get("userId"), id),
	]);
	if (visited.results.length) throw new ApiError(409, "This lighthouse is already visited.");
	return c.json({ success: true });
});

users.post("/user/wishlist/restore", async (c) => {
	const id = await checkLighthouse(c);
	await c.env.DB.batch([saved(c, "visited").remove(id), saved(c, "wishlist").add(id)]);
	return c.json({ success: true });
});

users.delete("/user/wishlist", async (c) => {
	await saved(c, "wishlist").remove(await lighthouseId(c)).run();
	return c.json({ success: true });
});

// IDs a friend has visited. Returns nothing unless the friendship is accepted.
users.get("/user/friends/lighthouses", async (c) => {
	const friendId = (c.req.query("friendId") ?? "").trim();
	if (!friendId || friendId.length > MAX_ID_LENGTH) {
		throw new ApiError(400, "friendId is required");
	}
	const result = await c.env.DB
		.prepare(`
			SELECT v.lighthouse_id FROM visited v
			WHERE v.user_id = ?1 AND EXISTS (
				SELECT 1 FROM friendships f
				WHERE f.status = 'accepted' AND (
					(f.user_id = ?2 AND f.friend_id = ?1) OR
					(f.user_id = ?1 AND f.friend_id = ?2)
				)
			)
		`)
		.bind(friendId, c.get("userId"))
		.all<{ lighthouse_id: string }>();
	return c.json(ids(result));
});
