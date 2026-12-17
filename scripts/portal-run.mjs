#!/usr/bin/env node

import process from "node:process";
import {
  openAisWithServerSession,
  shutdownPortalSessions,
} from "../src/portal-session.js";

let session;
let exiting = false;

function handleSignal(signal, exitCode) {
  if (exiting) return;
  exiting = true;
  const closeTask = session?.context
    ? session.context.close().catch(() => {})
    : Promise.resolve();
  void Promise.allSettled([closeTask, shutdownPortalSessions()]).finally(() => {
    process.exit(exitCode);
  });
}

process.on("SIGINT", () => handleSignal("SIGINT", 130));
process.on("SIGTERM", () => handleSignal("SIGTERM", 143));

try {
  session = await openAisWithServerSession({ headless: true });
  console.log("[+] Server ePortal session is valid.");
  console.log("[+] AIS SSO completed in headless Chromium.");
} catch (error) {
  console.error("[-]", error?.message || error);
  process.exitCode = error?.code === "EPORTAL_LOGIN_REQUIRED" ? 3 : 1;
} finally {
  if (session?.context) {
    await session.context.close().catch(() => {});
  }
}
