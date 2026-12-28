import { getLoginBridgeSummary } from "./login-bridge.js";

// The 409 body every route sends while another task holds the ePortal browser
// profile. The pages use busyReason and retryAfterMs to wait or to attach.
export function buildProfileBusyPayload(
  error,
  customMessage = "",
  loginBridge = getLoginBridgeSummary(),
) {
  const isLoginBridge =
    loginBridge.active ||
    error?.owner === "login-bridge" ||
    error?.busyReason === "login-bridge";
  return {
    error:
      customMessage ||
      (isLoginBridge
        ? "伺服器 ePortal 正在進行登入作業，請完成或關閉登入頁後再試。"
        : "伺服器 ePortal 目前正在執行其他作業，請稍候再試。"),
    code: "EPORTAL_PROFILE_BUSY",
    retryAfterMs: 3000,
    busyReason: isLoginBridge ? "login-bridge" : "operation",
    loginBridge,
  };
}
