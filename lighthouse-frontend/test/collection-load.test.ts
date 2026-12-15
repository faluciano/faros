import assert from "node:assert/strict";
import { it } from "node:test";
import { getLighthousesByIDs } from "../src/utils/api.ts";

it("reports unavailable files, retries failed requests and skips retired IDs", async (t) => {
  const id = "01abdd0f2106dc689425ae945ddd41ad";
  let offline = true;
  t.mock.method(globalThis, "fetch", async () => offline
    ? new Response(null, { status: 503 })
    : Response.json({ [id]: { id } }));
  await assert.rejects(getLighthousesByIDs([id]), /Failed to load/);
  offline = false;
  assert.deepEqual(await getLighthousesByIDs([id, "retired"]), [{ id }]);
});
