import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { classifyEportalLoginFailure } from "../src/eportal-login-page.js";
import { describeLoginBridgeError } from "../src/login-bridge-error.js";
import {
  acquireProfileAccess,
  acquireProfileFileLock,
  checkServerPortalStatus,
  cleanupStaleChromiumSingletonLocks,
  getPortalKeepaliveState,
  getProfileLockState,
  isLockOwnerAlive,
  shutdownPortalSessions,
  startPortalKeepalive,
  stopPortalKeepalive,
} from "../src/portal-session.js";

const bridgeSource = await fs.readFile(
  new URL("../src/login-bridge.js", import.meta.url),
  "utf8",
);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withTempDir(prefix, fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  try {
    return await fn(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

function makeLoginBridge(
  openLoginBridgeSession,
  {
    savePortalSessionCookies = async () => 0,
    clearSavedPortalSessionCookies = async () => {},
  } = {},
) {
  const source = bridgeSource
    .replace(/^import[\s\S]*?;\s*$/gm, "")
    .replace(/\bexport (?=async function|function|const)/g, "");
  return new Function(
    "crypto",
    "openLoginBridgeSession",
    "EPORTAL_DASHBOARD",
    "EPORTAL_HOME",
    "EPORTAL_LOGIN",
    "STUDENT_BUTTON_SELECTOR",
    "classifyEportalLoginFailure",
    "savePortalSessionCookies",
    "clearSavedPortalSessionCookies",
    source +
      "return { startLoginBridge, getLoginBridgeState, stopLoginBridge, shutdownLoginBridge, getLoginBridgeSummary };",
  )(
    crypto,
    openLoginBridgeSession,
    "https://eportal.nutc.edu.tw/nutc_dashboard/",
    "https://eportal.nutc.edu.tw/",
    "https://eportal.nutc.edu.tw/login.php",
    'button[onclick*="NUTC_6401"]',
    classifyEportalLoginFailure,
    savePortalSessionCookies,
    clearSavedPortalSessionCookies,
  );
}

function tokenFromLaunchPath(launchPath) {
  const marker = "#token=";
  const index = launchPath.indexOf(marker);
  assert.ok(index >= 0, `expected #token= in launchPath: ${launchPath}`);
  return decodeURIComponent(launchPath.slice(index + marker.length));
}

function makeFakeLoginBrowser({
  authenticated = false,
  onClose = async () => {},
  onGoto = async () => {},
} = {}) {
  let currentUrl = authenticated
    ? "https://eportal.nutc.edu.tw/nutc_dashboard/"
    : "https://eportal.nutc.edu.tw/login.php";

  const page = {
    url: () => currentUrl,
    goto: async (url) => {
      await onGoto(url);
      currentUrl = authenticated
        ? "https://eportal.nutc.edu.tw/nutc_dashboard/"
        : url;
      return { status: () => 200 };
    },
    waitForLoadState: async () => {},
    waitForTimeout: async () => {},
    locator: (selector = "") => ({
      count: async () => {
        if (authenticated && selector.includes("NUTC_6401")) return 1;
        if (!authenticated && /password|密碼/i.test(selector)) return 1;
        return 0;
      },
      first: () => ({ waitFor: async () => {} }),
    }),
    evaluate: async (fn) => {
      const src = String(fn);
      if (src.includes("innerText") && !src.includes("data-nutc-login-bridge-key")) {
        return "NUTC ePortal Login";
      }
      return {
        title: "NUTC ePortal",
        controls: [
          { key: "control-0", tag: "input", type: "password", label: "密碼" },
        ],
        images: [],
        messages: [],
      };
    },
  };

  let closeCount = 0;
  return {
    page,
    context: {
      clearCookies: async () => {},
    },
    get closeCount() {
      return closeCount;
    },
    close: async () => {
      closeCount += 1;
      await onClose();
    },
  };
}

async function flushUntil(check, maxTicks = 40) {
  for (let i = 0; i < maxTicks; i += 1) {
    if (await check()) return;
    await sleep(10);
  }
}

// ============================================================================
// 1. In-process FIFO queue timeout safety
// ============================================================================

test("FIFO profile queue preserves mutual exclusion when a queued waiter times out", async () => {
  await withTempDir("nutc-fifo-lock-", async (dir) => {
    const lockFile = path.join(dir, "eportal-profile.lock");
    const releaseA = await acquireProfileAccess({
      owner: "caller-a",
      lockFile,
      timeoutMs: 2_000,
    });

    assert.equal(getProfileLockState().locked, true);
    assert.equal(getProfileLockState().owner, "caller-a");

    let cAcquired = false;
    let releaseC = null;

    const callerB = acquireProfileAccess({
      owner: "caller-b",
      lockFile,
      timeoutMs: 40,
    });

    const callerC = acquireProfileAccess({
      owner: "caller-c",
      lockFile,
      timeoutMs: 2_000,
    }).then((release) => {
      cAcquired = true;
      releaseC = release;
      return release;
    });

    // Caller B must time out cleanly with EPORTAL_PROFILE_BUSY.
    await assert.rejects(callerB, (error) => {
      assert.equal(error.code, "EPORTAL_PROFILE_BUSY");
      assert.equal(error.owner, "caller-a");
      return true;
    });

    // Give microtasks and timers a chance to run; C MUST NOT enter while A holds the lock.
    await sleep(80);
    assert.equal(
      cAcquired,
      false,
      "Caller C must never enter while Caller A still holds the profile lock",
    );
    assert.equal(getProfileLockState().owner, "caller-a");

    // Once A releases, C acquires cleanly.
    await releaseA();
    await callerC;
    assert.equal(cAcquired, true);
    assert.equal(getProfileLockState().locked, true);
    assert.equal(getProfileLockState().owner, "caller-c");

    await releaseC();
    assert.equal(getProfileLockState().locked, false);
    assert.equal(getProfileLockState().owner, null);
  });
});

// ============================================================================
// 2. On-disk lock ownership & safe stale-lock detection
// ============================================================================

test("isLockOwnerAlive distinguishes stale locks from live or unverifiable locks", async () => {
  const baseDeps = {
    platform: "linux",
    hostname: "nutc-vm",
    kill: () => {},
    readBootId: async () => "boot-uuid-2",
    readProcStat: async () => ({ state: "S", startTime: "55555" }),
    readProcCmdline: async () => "/usr/bin/node server.js",
  };

  // Stale after VM reset (different bootId) -> dead/stale.
  assert.equal(
    await isLockOwnerAlive(
      {
        pid: 4242,
        hostname: "nutc-vm",
        bootId: "boot-uuid-1",
        procStartTime: "55555",
      },
      baseDeps,
    ),
    false,
  );

  // Dead PID (ESRCH) -> dead/stale.
  assert.equal(
    await isLockOwnerAlive(
      {
        pid: 4242,
        hostname: "nutc-vm",
        bootId: "boot-uuid-2",
        procStartTime: "55555",
      },
      {
        ...baseDeps,
        kill: () => {
          const err = new Error("No such process");
          err.code = "ESRCH";
          throw err;
        },
      },
    ),
    false,
  );

  // EPERM (live process under another UID) -> alive (NEVER delete!).
  assert.equal(
    await isLockOwnerAlive(
      {
        pid: 4242,
        hostname: "nutc-vm",
        bootId: "boot-uuid-2",
        procStartTime: "55555",
      },
      {
        ...baseDeps,
        kill: () => {
          const err = new Error("Operation not permitted");
          err.code = "EPERM";
          throw err;
        },
      },
    ),
    true,
  );

  // Different hostname -> alive/unknown (NEVER delete!).
  assert.equal(
    await isLockOwnerAlive(
      {
        pid: 4242,
        hostname: "other-host",
        bootId: "boot-uuid-1",
        procStartTime: "11111",
      },
      baseDeps,
    ),
    true,
  );

  // Zombie state Z -> dead/stale.
  assert.equal(
    await isLockOwnerAlive(
      {
        pid: 4242,
        hostname: "nutc-vm",
        bootId: "boot-uuid-2",
        procStartTime: "55555",
      },
      {
        ...baseDeps,
        readProcStat: async () => ({ state: "Z", startTime: "55555" }),
      },
    ),
    false,
  );

  // Mismatched procStartTime (PID reuse) -> dead/stale.
  assert.equal(
    await isLockOwnerAlive(
      {
        pid: 4242,
        hostname: "nutc-vm",
        bootId: "boot-uuid-2",
        procStartTime: "55555",
      },
      {
        ...baseDeps,
        readProcStat: async () => ({ state: "S", startTime: "99999" }),
      },
    ),
    false,
  );

  // Non-node cmdline (PID reuse) -> dead/stale.
  assert.equal(
    await isLockOwnerAlive(
      {
        pid: 4242,
        hostname: "nutc-vm",
        bootId: "boot-uuid-2",
        procStartTime: "55555",
      },
      {
        ...baseDeps,
        readProcCmdline: async () => "/usr/bin/python3 worker.py",
      },
    ),
    false,
  );

  // Live node process with matching hostname, bootId, procStartTime -> alive (NEVER delete!).
  assert.equal(
    await isLockOwnerAlive(
      {
        pid: 4242,
        hostname: "nutc-vm",
        bootId: "boot-uuid-2",
        procStartTime: "55555",
      },
      baseDeps,
    ),
    true,
  );
});

test("acquireProfileFileLock recovers stale locks and never deletes live or EPERM/foreign-host locks", async () => {
  await withTempDir("nutc-disk-lock-", async (dir) => {
    const lockFile = path.join(dir, "eportal-profile.lock");

    // 1. Stale lock from a previous VM boot is safely replaced.
    await fs.writeFile(
      lockFile,
      JSON.stringify({
        token: "stale-boot-token",
        pid: 999999,
        hostname: "nutc-vm",
        bootId: "old-boot-id",
        procStartTime: "100",
        owner: "crashed-process",
        acquiredAt: new Date(Date.now() - 60_000).toISOString(),
      }),
      "utf8",
    );

    const releaseRecovered = await acquireProfileFileLock({
      lockFile,
      owner: "new-owner",
      token: "fresh-token",
      timeoutMs: 500,
      deps: {
        platform: "linux",
        hostname: "nutc-vm",
        readBootId: async () => "current-boot-id",
        readProcStat: async () => ({ state: "S", startTime: "200" }),
        readProcCmdline: async () => "/usr/bin/node server.js",
        kill: () => {},
      },
    });

    const onDisk = JSON.parse(await fs.readFile(lockFile, "utf8"));
    assert.equal(onDisk.token, "fresh-token");
    assert.equal(onDisk.owner, "new-owner");
    await releaseRecovered();
    await assert.rejects(fs.stat(lockFile), { code: "ENOENT" });

    // 2. Live EPERM lock must NEVER be deleted.
    const epermPayload = JSON.stringify({
      token: "eperm-owner-token",
      pid: 1234,
      hostname: "nutc-vm",
      bootId: "current-boot-id",
      procStartTime: "300",
      owner: "other-uid-process",
      acquiredAt: new Date().toISOString(),
    });
    await fs.writeFile(lockFile, epermPayload, "utf8");

    await assert.rejects(
      acquireProfileFileLock({
        lockFile,
        owner: "contender",
        timeoutMs: 60,
        deps: {
          platform: "linux",
          hostname: "nutc-vm",
          readBootId: async () => "current-boot-id",
          kill: () => {
            const err = new Error("Operation not permitted");
            err.code = "EPERM";
            throw err;
          },
        },
      }),
      (error) => {
        assert.equal(error.code, "EPORTAL_PROFILE_BUSY");
        assert.equal(error.owner, "other-uid-process");
        return true;
      },
    );
    assert.equal(await fs.readFile(lockFile, "utf8"), epermPayload);

    // 3. Foreign hostname lock must NEVER be deleted.
    const foreignPayload = JSON.stringify({
      token: "foreign-host-token",
      pid: 5678,
      hostname: "remote-node",
      bootId: "remote-boot",
      procStartTime: "400",
      owner: "remote-owner",
      acquiredAt: new Date().toISOString(),
    });
    await fs.writeFile(lockFile, foreignPayload, "utf8");

    await assert.rejects(
      acquireProfileFileLock({
        lockFile,
        owner: "contender",
        timeoutMs: 60,
        deps: {
          platform: "linux",
          hostname: "nutc-vm",
          readBootId: async () => "current-boot-id",
        },
      }),
      (error) => {
        assert.equal(error.code, "EPORTAL_PROFILE_BUSY");
        assert.equal(error.owner, "remote-owner");
        return true;
      },
    );
    assert.equal(await fs.readFile(lockFile, "utf8"), foreignPayload);
  });
});

// ============================================================================
// 3. Chromium SingletonLock stale-lock recovery & error mapping
// ============================================================================

async function seedChromiumSingletonFiles(profileDir, linkTarget) {
  await fs.symlink(linkTarget, path.join(profileDir, "SingletonLock"));
  await fs.writeFile(path.join(profileDir, "SingletonCookie"), "cookie");
  await fs.writeFile(path.join(profileDir, "SingletonSocket"), "socket");
}

async function singletonFilesExist(profileDir) {
  const names = ["SingletonLock", "SingletonCookie", "SingletonSocket"];
  const results = {};
  for (const name of names) {
    try {
      await fs.lstat(path.join(profileDir, name));
      results[name] = true;
    } catch {
      results[name] = false;
    }
  }
  return results;
}

test("cleanupStaleChromiumSingletonLocks removes dead-PID and non-Chromium PID-reuse locks", async () => {
  // Dead PID (ESRCH)
  await withTempDir("nutc-singleton-dead-", async (profileDir) => {
    await seedChromiumSingletonFiles(profileDir, "nutc-vm-77777");
    const result = await cleanupStaleChromiumSingletonLocks(profileDir, {
      platform: "linux",
      hostname: "nutc-vm",
      kill: () => {
        const err = new Error("ESRCH");
        err.code = "ESRCH";
        throw err;
      },
    });
    assert.deepEqual(result, {
      cleaned: true,
      reason: "process-not-found",
      pid: 77777,
    });
    assert.deepEqual(await singletonFilesExist(profileDir), {
      SingletonLock: false,
      SingletonCookie: false,
      SingletonSocket: false,
    });
  });

  // Non-Chromium PID reuse on same host
  await withTempDir("nutc-singleton-reused-", async (profileDir) => {
    await seedChromiumSingletonFiles(profileDir, "nutc-vm-88888");
    const result = await cleanupStaleChromiumSingletonLocks(profileDir, {
      platform: "linux",
      hostname: "nutc-vm",
      kill: () => {},
      readProcStat: async () => ({ state: "S", startTime: "1234" }),
      readProcCmdline: async () => "/usr/bin/python3 unrelated-service.py",
    });
    assert.deepEqual(result, {
      cleaned: true,
      reason: "pid-reused-non-chromium",
      pid: 88888,
    });
    assert.deepEqual(await singletonFilesExist(profileDir), {
      SingletonLock: false,
      SingletonCookie: false,
      SingletonSocket: false,
    });
  });
});

test("cleanupStaleChromiumSingletonLocks NEVER deletes live Chromium, headless_shell, EPERM, or foreign-host locks", async () => {
  const cases = [
    {
      name: "live chromium",
      target: "nutc-vm-10001",
      expectedReason: "alive",
      deps: {
        platform: "linux",
        hostname: "nutc-vm",
        kill: () => {},
        readProcStat: async () => ({ state: "S", startTime: "10" }),
        readProcCmdline: async () => "/opt/pw/chromium --user-data-dir=/tmp/p",
      },
    },
    {
      name: "live headless_shell",
      target: "nutc-vm-10002",
      expectedReason: "alive",
      deps: {
        platform: "linux",
        hostname: "nutc-vm",
        kill: () => {},
        readProcStat: async () => ({ state: "S", startTime: "11" }),
        readProcCmdline: async () => "/opt/pw/chrome-headless-shell/headless_shell --headless",
      },
    },
    {
      name: "EPERM live process",
      target: "nutc-vm-10003",
      expectedReason: "eperm",
      deps: {
        platform: "linux",
        hostname: "nutc-vm",
        kill: () => {
          const err = new Error("EPERM");
          err.code = "EPERM";
          throw err;
        },
      },
    },
    {
      name: "different hostname",
      target: "other-host-10004",
      expectedReason: "different-hostname",
      deps: {
        platform: "linux",
        hostname: "nutc-vm",
        kill: () => {
          throw new Error("should not probe remote PID");
        },
      },
    },
  ];

  for (const item of cases) {
    await withTempDir("nutc-singleton-live-", async (profileDir) => {
      await seedChromiumSingletonFiles(profileDir, item.target);
      const result = await cleanupStaleChromiumSingletonLocks(
        profileDir,
        item.deps,
      );
      assert.equal(result.cleaned, false, `${item.name} must not be cleaned`);
      assert.equal(result.reason, item.expectedReason);
      assert.deepEqual(
        await singletonFilesExist(profileDir),
        {
          SingletonLock: true,
          SingletonCookie: true,
          SingletonSocket: true,
        },
        `${item.name} must preserve all Singleton* files`,
      );
    });
  }
});

test("describeLoginBridgeError maps Chromium ProcessSingleton / SingletonLock errors to HTTP 409 EPORTAL_PROFILE_BUSY", () => {
  const messages = [
    "browserType.launchPersistentContext: Failed to create a ProcessSingleton for your profile directory (/home/secret/.eportal-profile).",
    "SingletonLock already exists for /home/secret/.eportal-profile",
    "The profile appears to be in use by another Chromium process (12345)",
  ];

  for (const message of messages) {
    const result = describeLoginBridgeError({
      code: "EPORTAL_LOGIN_BRIDGE_START_FAILED",
      message,
    });
    assert.equal(result.status, 409);
    assert.equal(result.code, "EPORTAL_PROFILE_BUSY");
    assert.doesNotMatch(result.message, /\/home\/secret|12345/);
  }
});

// ============================================================================
// 4. Login-bridge concurrency, attach-by-default, teardown serialization & idle cleanup
// ============================================================================

test("concurrent and duplicate startLoginBridge (even with force: true) attaches and launches Chromium only once", async () => {
  let launchCount = 0;
  let resolveBrowser;
  const browserPromise = new Promise((resolve) => {
    resolveBrowser = resolve;
  });

  const bridge = makeLoginBridge(async () => {
    launchCount += 1;
    return browserPromise;
  });

  // Two concurrent start calls while startInFlight is active (default attach: true)
  const [first, second] = await Promise.all([
    bridge.startLoginBridge({ force: true }),
    bridge.startLoginBridge({ force: true }),
  ]);

  assert.equal(first.launchPath, second.launchPath);
  assert.equal(launchCount, 1);

  // Third call simulating a second tab / reload after startInFlight settled
  const third = await bridge.startLoginBridge({ force: true });
  assert.equal(third.attached, true);
  assert.equal(third.launchPath, first.launchPath);
  assert.equal(launchCount, 1);

  const fakeBrowser = makeFakeLoginBrowser();
  resolveBrowser(fakeBrowser);
  await flushUntil(() => bridge.getLoginBridgeSummary().phase === "ready");

  // Fourth call while ready still attaches without launching a second Chromium
  const fourth = await bridge.startLoginBridge({ force: true });
  assert.equal(fourth.attached, true);
  assert.equal(fourth.launchPath, first.launchPath);
  assert.equal(launchCount, 1);

  await bridge.shutdownLoginBridge();
  assert.equal(fakeBrowser.closeCount, 1);
});

test("explicit reset (attach: false) waits for in-flight teardown before launching a second bridge", async () => {
  const events = [];
  let activeBrowsers = 0;
  let maxConcurrentBrowsers = 0;
  let launchIndex = 0;

  let releaseGoto1;
  const goto1Blocked = new Promise((resolve) => {
    releaseGoto1 = resolve;
  });

  const bridge = makeLoginBridge(async () => {
    launchIndex += 1;
    const id = launchIndex;
    events.push(`launch-${id}`);
    activeBrowsers += 1;
    maxConcurrentBrowsers = Math.max(maxConcurrentBrowsers, activeBrowsers);

    return makeFakeLoginBrowser({
      onGoto:
        id === 1
          ? async () => {
              events.push("goto-1-start");
              await goto1Blocked;
              events.push("goto-1-end");
            }
          : async () => {},
      onClose: async () => {
        events.push(`close-${id}-start`);
        await sleep(40);
        activeBrowsers -= 1;
        events.push(`close-${id}-end`);
        if (id === 1) releaseGoto1();
      },
    });
  });

  const first = await bridge.startLoginBridge({ force: true, idleTimeoutMs: 0 });
  await flushUntil(() => events.includes("goto-1-start"));

  // Explicit reset must close browser 1 AND wait for preparePromise before launching browser 2.
  const second = await bridge.startLoginBridge({
    force: true,
    attach: false,
    idleTimeoutMs: 0,
  });

  assert.equal(second.attached, false);
  assert.notEqual(second.launchPath, first.launchPath);

  await flushUntil(() => events.includes("launch-2"));
  await flushUntil(() => bridge.getLoginBridgeSummary().phase === "ready");

  assert.equal(
    maxConcurrentBrowsers,
    1,
    "Second browser must never overlap with the first browser",
  );
  assert.ok(
    events.indexOf("close-1-end") < events.indexOf("launch-2"),
    `Expected close-1-end before launch-2, got: ${events.join(" -> ")}`,
  );
  assert.ok(
    events.indexOf("goto-1-end") < events.indexOf("launch-2"),
    `Expected preparePromise (goto-1-end) to settle before launch-2, got: ${events.join(" -> ")}`,
  );

  await bridge.shutdownLoginBridge();
});

test("poll-inactivity idleTimeoutMs closes an abandoned bridge and releases the profile lock cleanly", async () => {
  await withTempDir("nutc-idle-bridge-", async (dir) => {
    const lockFile = path.join(dir, "eportal-profile.lock");
    let fakeBrowser = null;

    const bridge = makeLoginBridge(async () => {
      const release = await acquireProfileAccess({
        owner: "login-bridge",
        lockFile,
        timeoutMs: 2_000,
      });
      fakeBrowser = makeFakeLoginBrowser({
        onClose: async () => {
          await release();
        },
      });
      return fakeBrowser;
    });

    const started = await bridge.startLoginBridge({
      force: true,
      idleTimeoutMs: 70,
    });
    const token = tokenFromLaunchPath(started.launchPath);

    await flushUntil(() => bridge.getLoginBridgeSummary().phase === "ready");
    assert.equal(getProfileLockState().locked, true);
    assert.equal(getProfileLockState().owner, "login-bridge");

    // Polling once resets the idle timer; session should still be alive shortly after.
    await sleep(35);
    const polled = await bridge.getLoginBridgeState(token);
    assert.equal(polled.phase, "ready");
    await sleep(45);
    assert.equal(bridge.getLoginBridgeSummary().active, true);

    // Stop polling and let idleTimeoutMs expire.
    await flushUntil(() => !getProfileLockState().locked && !bridge.getLoginBridgeSummary().active, 30);

    assert.equal(bridge.getLoginBridgeSummary().active, false);
    assert.equal(fakeBrowser.closeCount, 1);
    assert.equal(getProfileLockState().locked, false);
    await assert.rejects(bridge.getLoginBridgeState(token), (error) => {
      assert.equal(error.code, "EPORTAL_LOGIN_BRIDGE_UNAUTHORIZED");
      return true;
    });
  });
});

test("completion, error, and stop paths clear timers cleanly without closing a subsequent session", async () => {
  // 1. Completion path
  {
    let call = 0;
    const browsers = [];
    const bridge = makeLoginBridge(async () => {
      call += 1;
      const b = makeFakeLoginBrowser({ authenticated: call === 1 });
      browsers.push(b);
      return b;
    });

    const s1 = await bridge.startLoginBridge({ force: false, idleTimeoutMs: 50 });
    const t1 = tokenFromLaunchPath(s1.launchPath);
    await flushUntil(() => browsers[0]?.closeCount === 1);
    const state1 = await bridge.getLoginBridgeState(t1);
    assert.equal(state1.complete, true);

    // Start Session 2 with a long idle timeout and verify Session 1's timer does not close it.
    const s2 = await bridge.startLoginBridge({ force: true, idleTimeoutMs: 5_000 });
    const t2 = tokenFromLaunchPath(s2.launchPath);
    await flushUntil(() => bridge.getLoginBridgeSummary().phase === "ready");
    await sleep(100);
    assert.equal(bridge.getLoginBridgeSummary().active, true);
    assert.equal(browsers[1].closeCount, 0);
    const state2 = await bridge.getLoginBridgeState(t2);
    assert.equal(state2.phase, "ready");
    await bridge.shutdownLoginBridge();
  }

  // 2. Error path
  {
    let call = 0;
    const browsers = [];
    const bridge = makeLoginBridge(async () => {
      call += 1;
      if (call === 1) {
        const err = new Error("Simulated launch failure");
        err.code = "EPORTAL_LOGIN_BRIDGE_START_FAILED";
        throw err;
      }
      const b = makeFakeLoginBrowser();
      browsers.push(b);
      return b;
    });

    const s1 = await bridge.startLoginBridge({ force: true, idleTimeoutMs: 50 });
    const t1 = tokenFromLaunchPath(s1.launchPath);
    await flushUntil(() => bridge.getLoginBridgeSummary().phase === "error");
    await assert.rejects(bridge.getLoginBridgeState(t1), /Simulated launch failure/);

    const s2 = await bridge.startLoginBridge({ force: true, idleTimeoutMs: 5_000 });
    const t2 = tokenFromLaunchPath(s2.launchPath);
    await flushUntil(() => bridge.getLoginBridgeSummary().phase === "ready");
    await sleep(100);
    assert.equal(bridge.getLoginBridgeSummary().active, true);
    assert.equal(browsers[0].closeCount, 0);
    assert.equal((await bridge.getLoginBridgeState(t2)).phase, "ready");
    await bridge.shutdownLoginBridge();
  }

  // 3. Explicit stop path
  {
    const browsers = [];
    const bridge = makeLoginBridge(async () => {
      const b = makeFakeLoginBrowser();
      browsers.push(b);
      return b;
    });

    const s1 = await bridge.startLoginBridge({ force: true, idleTimeoutMs: 50 });
    const t1 = tokenFromLaunchPath(s1.launchPath);
    await flushUntil(() => bridge.getLoginBridgeSummary().phase === "ready");
    await bridge.stopLoginBridge(t1);
    assert.equal(browsers[0].closeCount, 1);

    const s2 = await bridge.startLoginBridge({ force: true, idleTimeoutMs: 5_000 });
    const t2 = tokenFromLaunchPath(s2.launchPath);
    await flushUntil(() => bridge.getLoginBridgeSummary().phase === "ready");
    await sleep(100);
    assert.equal(bridge.getLoginBridgeSummary().active, true);
    assert.equal(browsers[1].closeCount, 0);
    assert.equal((await bridge.getLoginBridgeState(t2)).phase, "ready");
    await bridge.shutdownLoginBridge();
  }
});

// ============================================================================
// 5. Keepalive & checkServerPortalStatus non-contention during login-bridge
// ============================================================================

test("checkServerPortalStatus returns immediately without blocking while login-bridge holds the lock", async () => {
  await withTempDir("nutc-status-noncontend-", async (dir) => {
    const lockFile = path.join(dir, "eportal-profile.lock");
    const release = await acquireProfileAccess({
      owner: "login-bridge",
      lockFile,
      timeoutMs: 2_000,
    });

    try {
      const started = Date.now();
      const status = await checkServerPortalStatus();
      const elapsedMs = Date.now() - started;

      assert.ok(
        elapsedMs < 300,
        `checkServerPortalStatus should return immediately, took ${elapsedMs}ms`,
      );
      assert.equal(status.status, "busy");
      assert.equal(status.reason, "login-in-progress");
      assert.equal(status.busyOwner, "login-bridge");
      assert.equal(status.valid, false);
      assert.equal(status.needsLogin, false);
    } finally {
      await release();
    }
  });
});

test("startPortalKeepalive skips ticks during login-bridge without overwriting lastStatus or calling onTick", async () => {
  await withTempDir("nutc-keepalive-skip-", async (dir) => {
    const lockFile = path.join(dir, "eportal-profile.lock");
    let checkCalls = 0;
    let onTickCalls = 0;
    let releaseLock = null;

    try {
      // 15:50: Initial tick sees needs-login; onTick fires once and lastStatus becomes "needs-login".
      startPortalKeepalive({
        intervalMinutes: 0.001, // 60ms cadence for deterministic test
        initialDelayMs: 5,
        retryDelayMs: 30,
        checkStatus: async () => {
          checkCalls += 1;
          return {
            status: "needs-login",
            valid: false,
            needsLogin: true,
            checkedAt: new Date().toISOString(),
          };
        },
        onTick: () => {
          onTickCalls += 1;
        },
      });

      await flushUntil(() => getPortalKeepaliveState().lastStatus === "needs-login");
      assert.equal(getPortalKeepaliveState().lastStatus, "needs-login");
      assert.equal(onTickCalls, 1);
      const callsBeforeLogin = checkCalls;

      // 15:51 -> 15:55: User opens login-bridge, which holds the profile lock.
      releaseLock = await acquireProfileAccess({
        owner: "login-bridge",
        lockFile,
        timeoutMs: 2_000,
      });

      // Wait across multiple keepalive intervals (~180ms = ~3 ticks).
      await sleep(180);

      const stateDuringLogin = getPortalKeepaliveState();
      assert.equal(
        stateDuringLogin.lastStatus,
        "needs-login",
        "keepalive must preserve needs-login instead of flipping to busy",
      );
      assert.equal(stateDuringLogin.lastSkippedReason, "login-in-progress");
      assert.equal(
        onTickCalls,
        1,
        "onTick must not be invoked when a tick is skipped due to login-in-progress",
      );
      assert.equal(
        checkCalls,
        callsBeforeLogin,
        "keepalive fast-path should skip invoking checkStatus while login-bridge owns lock",
      );
    } finally {
      stopPortalKeepalive();
      if (releaseLock) await releaseLock();
    }
  });
});

test("startPortalKeepalive also skips overwriting lastStatus when checkStatus reports busy/login-in-progress", async () => {
  let tick = 0;
  let onTickCalls = 0;

  try {
    startPortalKeepalive({
      intervalMinutes: 0.001,
      initialDelayMs: 5,
      retryDelayMs: 30,
      checkStatus: async () => {
        tick += 1;
        if (tick === 1) {
          return {
            status: "needs-login",
            valid: false,
            needsLogin: true,
            checkedAt: new Date().toISOString(),
          };
        }
        return {
          status: "busy",
          reason: "login-in-progress",
          busyOwner: "login-bridge",
          valid: false,
          needsLogin: false,
          checkedAt: new Date().toISOString(),
        };
      },
      onTick: () => {
        onTickCalls += 1;
      },
    });

    await flushUntil(() => tick >= 2 && getPortalKeepaliveState().lastSkippedReason === "login-in-progress");
    const state = getPortalKeepaliveState();
    assert.equal(state.lastStatus, "needs-login");
    assert.equal(state.lastSkippedReason, "login-in-progress");
    assert.equal(onTickCalls, 1);
  } finally {
    stopPortalKeepalive();
  }
});

// ============================================================================
// 6. UI attach / wait / auto-retry contracts
// ============================================================================

test("server-login UI exposes busy wait card and handles attached: true and EPORTAL_PROFILE_BUSY / HTTP 409", async () => {
  const html = await fs.readFile(
    new URL("../public/server-login.html", import.meta.url),
    "utf8",
  );
  const js = await fs.readFile(
    new URL("../public/server-login.js", import.meta.url),
    "utf8",
  );

  assert.match(html, /id="busyCard"/);
  assert.match(html, /id="busyCountdown"/);
  assert.match(html, /id="busyRetryButton"/);

  assert.match(js, /if \(state\.attached\)/);
  assert.match(js, /error\?\.code === "EPORTAL_PROFILE_BUSY"/);
  assert.match(js, /error\?\.status === 409/);
  assert.match(js, /if \(isProfileBusyError\(error\)\) \{[\s\S]*?enterBusyWait\(/);
  assert.doesNotMatch(
    js,
    /The persistent ePortal browser profile is currently in use\./,
  );
});

test("portal UI scripts handle EPORTAL_PROFILE_BUSY with attach-to-login or auto-retry instead of raw English dead-ends", async () => {
  const [launchJs, appJs, aisJs, tronclassJs, libraryJs] = await Promise.all([
    fs.readFile(new URL("../public/launch.js", import.meta.url), "utf8"),
    fs.readFile(new URL("../public/app.js", import.meta.url), "utf8"),
    fs.readFile(new URL("../public/ais.js", import.meta.url), "utf8"),
    fs.readFile(new URL("../public/tronclass.js", import.meta.url), "utf8"),
    fs.readFile(new URL("../public/library.js", import.meta.url), "utf8"),
  ]);

  const rawEnglish = /The persistent ePortal browser profile is currently in use\./;

  // launch.js: distinguishes active login-bridge (attachLogin) vs other busy ops (autoRetry)
  assert.match(launchJs, /code === "EPORTAL_PROFILE_BUSY"/);
  assert.match(launchJs, /attachLogin:\s*true/);
  assert.match(launchJs, /autoRetry:\s*true/);
  assert.match(launchJs, /hideRaw:\s*true/);
  assert.doesNotMatch(launchJs, rawEnglish);

  // app.js: attaches to active login bridge without force=1, auto-rechecks busy status, handles 409 cleanly
  assert.match(appJs, /serverLoginBridgeActive/);
  assert.match(appJs, /if \(serverLoginBridgeActive\) \{[\s\S]*?window\.location\.assign\("\/server-login\/"\)/);
  assert.match(appJs, /busyStatusRecheckTimer/);
  assert.match(appJs, /error\?\.status === 409/);
  assert.doesNotMatch(appJs, rawEnglish);

  // ais.js: handles EPORTAL_PROFILE_BUSY with attach-to-login or bounded auto-retry
  assert.match(aisJs, /error\?\.code === "EPORTAL_PROFILE_BUSY"/);
  assert.match(aisJs, /busyReason === "login-bridge"/);
  assert.match(aisJs, /MAX_BUSY_AUTO_RETRIES/);
  assert.doesNotMatch(aisJs, rawEnglish);

  // tronclass.js: handles EPORTAL_PROFILE_BUSY with attach-to-login or bounded auto-retry
  assert.match(tronclassJs, /EPORTAL_PROFILE_BUSY/);
  assert.match(tronclassJs, /busyReason === "login-bridge"/);
  assert.match(tronclassJs, /MAX_BUSY_AUTO_RETRIES/);
  assert.doesNotMatch(tronclassJs, rawEnglish);

  // library.js: handles EPORTAL_PROFILE_BUSY with attach-to-login or bounded auto-retry
  assert.match(libraryJs, /error\?\.code === "EPORTAL_PROFILE_BUSY"/);
  assert.match(libraryJs, /busyReason === "login-bridge"/);
  assert.match(libraryJs, /MAX_BUSY_AUTO_RETRIES/);
  assert.doesNotMatch(libraryJs, rawEnglish);
});

// ============================================================================
// 7. Adversarial review regression tests (TOCTOU, force re-login, error summary, shutdown lock cleanup)
// ============================================================================

test("cleanupStaleChromiumSingletonLocks aborts unlink if SingletonLock target changed mid-check (TOCTOU)", async () => {
  await withTempDir("nutc-singleton-toctou-", async (profileDir) => {
    await seedChromiumSingletonFiles(profileDir, "nutc-vm-77777");

    const result = await cleanupStaleChromiumSingletonLocks(profileDir, {
      platform: "linux",
      hostname: "nutc-vm",
      kill: () => {},
      readProcStat: async () => {
        // Simulate a new live Chromium replacing SingletonLock while /proc is being inspected.
        await fs.unlink(path.join(profileDir, "SingletonLock"));
        await fs.symlink("nutc-vm-99999", path.join(profileDir, "SingletonLock"));
        return { state: "Z", startTime: "100" };
      },
    });

    assert.deepEqual(result, { cleaned: false, reason: "changed" });
    assert.deepEqual(await singletonFilesExist(profileDir), {
      SingletonLock: true,
      SingletonCookie: true,
      SingletonSocket: true,
    });
    assert.equal(
      await fs.readlink(path.join(profileDir, "SingletonLock")),
      "nutc-vm-99999",
    );
  });
});

test("shutdownPortalSessions releases active profile lock file cleanly on shutdown", async () => {
  await withTempDir("nutc-shutdown-lock-", async (dir) => {
    const lockFile = path.join(dir, "eportal-profile.lock");
    const release = await acquireProfileAccess({
      owner: "ais",
      lockFile,
      timeoutMs: 2_000,
    });

    assert.equal(getProfileLockState().locked, true);
    await fs.stat(lockFile);

    await shutdownPortalSessions();

    assert.equal(getProfileLockState().locked, false);
    await assert.rejects(fs.stat(lockFile), { code: "ENOENT" });
    // Calling the original release afterward must be an idempotent no-op.
    await release();
  });
});

test("force: true does not attach to a non-forced checking-session bridge, and errored bridge summary is not active", async () => {
  let launchCount = 0;
  let releaseCheckGoto;
  const checkGotoBlocked = new Promise((resolve) => {
    releaseCheckGoto = resolve;
  });

  const bridge = makeLoginBridge(async () => {
    launchCount += 1;
    const id = launchCount;
    return makeFakeLoginBrowser({
      authenticated: id === 1,
      onGoto:
        id === 1
          ? async () => {
              await checkGotoBlocked;
            }
          : async () => {},
      onClose: async () => {
        if (id === 1) releaseCheckGoto();
      },
    });
  });

  // Start a non-forced bridge that enters checking-session (would auto-complete if reused).
  const nonForced = await bridge.startLoginBridge({ force: false, idleTimeoutMs: 0 });
  await flushUntil(() => bridge.getLoginBridgeSummary().phase === "checking-session");

  // Explicit Re-login (force: true) must NOT attach to the checking-session non-forced bridge.
  const forced = await bridge.startLoginBridge({ force: true, idleTimeoutMs: 0 });
  assert.equal(forced.attached, false);
  assert.notEqual(forced.launchPath, nonForced.launchPath);
  await flushUntil(() => bridge.getLoginBridgeSummary().phase === "ready");
  assert.equal(launchCount, 2);

  await bridge.shutdownLoginBridge();

  // Verify getLoginBridgeSummary().active is false when startup fails with an error.
  const failingBridge = makeLoginBridge(async () => {
    const err = new Error("Simulated startup failure");
    err.code = "EPORTAL_LOGIN_BRIDGE_START_FAILED";
    throw err;
  });
  await failingBridge.startLoginBridge({ force: true, idleTimeoutMs: 0 });
  await flushUntil(() => failingBridge.getLoginBridgeSummary().phase === "error");
  assert.equal(failingBridge.getLoginBridgeSummary().active, false);
  await failingBridge.shutdownLoginBridge();
});

test("server-login UI clears starting guard before refresh and preserves busy clock across waiting-profile retries", async () => {
  const js = await fs.readFile(
    new URL("../public/server-login.js", import.meta.url),
    "utf8",
  );
  assert.match(js, /starting = false;\s*await refresh\(\);/);
  assert.match(
    js,
    /if \(state\.complete \|\| state\.phase !== "waiting-profile"\) \{\s*resetBusyWaitState\(\);/,
  );
});
