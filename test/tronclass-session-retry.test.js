import test from "node:test";
import assert from "node:assert/strict";
import { shouldRetryTronclass403 } from "../src/tronclass.js";

test("shouldRetryTronclass403 retries stale-session 403 responses on GET/HEAD only", async () => {
  const html403 = () =>
    new Response("<html><body>Forbidden</body></html>", {
      status: 403,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  assert.equal(await shouldRetryTronclass403(html403(), "GET"), true);
  assert.equal(await shouldRetryTronclass403(html403(), "HEAD"), true);
  assert.equal(await shouldRetryTronclass403(html403(), "POST"), false);
  assert.equal(await shouldRetryTronclass403(html403(), "PUT"), false);

  const authJson403 = new Response(JSON.stringify({ message: "CSRF token expired" }), {
    status: 403,
    headers: { "content-type": "application/json" },
  });
  assert.equal(await shouldRetryTronclass403(authJson403, "GET"), true);

  const empty403 = new Response("", {
    status: 403,
    headers: { "content-type": "application/json" },
  });
  assert.equal(await shouldRetryTronclass403(empty403, "GET"), true);
});

test("shouldRetryTronclass403 ignores non-403 statuses and real permission errors", async () => {
  const ok = new Response("<html></html>", {
    status: 200,
    headers: { "content-type": "text/html" },
  });
  assert.equal(await shouldRetryTronclass403(ok, "GET"), false);

  const forbiddenRule = new Response(
    JSON.stringify({ error_code: "EXAM_ACCESS_DENIED", message: "此測驗不開放檢視" }),
    {
      status: 403,
      headers: { "content-type": "application/json" },
    },
  );
  assert.equal(await shouldRetryTronclass403(forbiddenRule, "GET"), false);
});
