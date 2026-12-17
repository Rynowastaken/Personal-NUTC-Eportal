#!/usr/bin/env node

import process from "node:process";
import {
  checkServerPortalStatus,
  shutdownPortalSessions,
} from "../src/portal-session.js";

let exiting = false;
function handleSignal(signal, exitCode) {
  if (exiting) return;
  exiting = true;
  void shutdownPortalSessions()
    .catch(() => {})
    .finally(() => {
      process.exit(exitCode);
    });
}

process.on("SIGINT", () => handleSignal("SIGINT", 130));
process.on("SIGTERM", () => handleSignal("SIGTERM", 143));

const status = await checkServerPortalStatus();
console.log(JSON.stringify(status, null, 2));

if (!status.valid) {
  process.exitCode = status.status === "error" ? 2 : 1;
}
