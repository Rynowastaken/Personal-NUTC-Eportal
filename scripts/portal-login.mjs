#!/usr/bin/env node

import process from "node:process";
import {
  loginServerPortal,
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

try {
  await loginServerPortal();
} catch (error) {
  console.error("[-] Server ePortal login failed:", error?.message || error);
  process.exitCode = 1;
}
