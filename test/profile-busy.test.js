import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { buildProfileBusyPayload } from "../src/profile-busy.js";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");
const idle = { active: false };

test("a busy profile is reported as an ordinary operation by default", () => {
  assert.deepEqual(buildProfileBusyPayload({}, "", idle), {
    error: "伺服器 ePortal 目前正在執行其他作業，請稍候再試。",
    code: "EPORTAL_PROFILE_BUSY",
    retryAfterMs: 3000,
    busyReason: "operation",
    loginBridge: idle,
  });
});

test("a running login is recognised from the bridge, the lock owner, or the error", () => {
  for (const [error, bridge] of [
    [{}, { active: true }],
    [{ owner: "login-bridge" }, idle],
    [{ busyReason: "login-bridge" }, idle],
  ]) {
    const payload = buildProfileBusyPayload(error, "", bridge);
    assert.equal(payload.busyReason, "login-bridge");
    assert.match(payload.error, /正在進行登入作業/);
  }
  assert.equal(buildProfileBusyPayload({}, "自訂訊息", idle).error, "自訂訊息");
});

test("every route family shares the one busy payload", async () => {
  for (const file of ["server.js", "src/library-portal.js", "src/tronclass.js"]) {
    const source = await read(file);
    assert.match(source, /import \{ buildProfileBusyPayload \} from "\.\/(?:src\/)?profile-busy\.js";/);
    assert.doesNotMatch(source, /retryAfterMs: 3000/);
  }
});
