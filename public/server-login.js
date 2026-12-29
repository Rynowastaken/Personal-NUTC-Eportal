// Standalone classic script: the login form must not depend on an ES-module
// import being available, especially when the server is partially deployed.
// Keep the return-path allowlist aligned with login-route.js.
const ALLOWED_NEXT_PATHS = new Set(["/go/ais", "/ais", "/tronclass", "/library"]);

function loginRequestOptions(search = "") {
  const params = new URLSearchParams(search);
  const nextParam = params.get("next");
  return {
    force: params.get("force") === "1",
    next: ALLOWED_NEXT_PATHS.has(nextParam) ? nextParam : "/",
  };
}

window.__nutcLoginBridgeBooted = true;

const motion = window.NutcMotion;
const statusDot = document.querySelector("#statusDot");
const statusTitle = document.querySelector("#statusTitle");
const pageCard = document.querySelector("#pageCard");
const pageTitle = document.querySelector("#pageTitle");
const messageList = document.querySelector("#messageList");
const imageList = document.querySelector("#imageList");
const fieldList = document.querySelector("#fieldList");
const actionList = document.querySelector("#actionList");
const bridgeForm = document.querySelector("#bridgeForm");
const busyCard = document.querySelector("#busyCard");
const busyMessage = document.querySelector("#busyMessage");
const busyCountdown = document.querySelector("#busyCountdown");
const busyLongWaitNote = document.querySelector("#busyLongWaitNote");
const busyRetryButton = document.querySelector("#busyRetryButton");
const errorCard = document.querySelector("#errorCard");
const errorMessage = document.querySelector("#errorMessage");
const errorTitle = document.querySelector("#errorTitle");
const errorCode = document.querySelector("#errorCode");
const closeButton = document.querySelector("#closeButton");
const retryButton = document.querySelector("#retryButton");

const TOKEN_STORAGE_KEY = "nutc-login-bridge-token";
const DEFAULT_BUSY_MESSAGE = "目前有其他背景作業正在使用瀏覽器設定檔，系統會自動重試。";
const START_TIMEOUT_MS = 20_000;
const PHASE_TIMEOUT_MS = 60_000;
const BUSY_LONG_WAIT_MS = 60_000;

let token = "";
let lastState = null;
let busy = false;
let starting = false;
let startupPollTimer = null;
let completionPollTimer = null;
let completionPollUntil = 0;
let busyWaitTimer = null;
let busyCountdownInterval = null;
let busyWaitStartedAt = 0;
let busyAttempts = 0;
let unauthorizedRecoveryAttempts = 0;
const objectUrls = new Set();
let lastStatusKind = "";
let lastStatusTitle = "";
let pageCardShown = false;
let startupStartedAt = Date.now();
let editedSinceRender = false;

function readStoredToken() {
  try {
    return window.sessionStorage.getItem(TOKEN_STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

function writeStoredToken(value) {
  try {
    if (value) window.sessionStorage.setItem(TOKEN_STORAGE_KEY, value);
    else window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Private browsing or storage restrictions.
  }
}

function renderIcons() {
  if (window.lucide) {
    window.lucide.createIcons();
  }
}

function setStatus(kind, title) {
  const colors = {
    checking: "var(--accent)",
    valid: "#7fd5ad",
    invalid: "#f07178",
  };

  const changed =
    kind !== lastStatusKind ||
    title !== lastStatusTitle;

  statusDot.style.backgroundColor = colors[kind] || "var(--accent)";
  statusTitle.textContent = title;

  if (changed) {
    lastStatusKind = kind;
    lastStatusTitle = title;
    void motion?.pop?.(statusDot, { duration: 180 });
    void motion?.enter?.(statusTitle, {
      duration: 190,
      y: 4,
      scale: 0.995,
    });
  }
}

function clearStartupPolling() {
  if (startupPollTimer) {
    clearTimeout(startupPollTimer);
    startupPollTimer = null;
  }
}

function clearCompletionPolling() {
  if (completionPollTimer) {
    clearTimeout(completionPollTimer);
    completionPollTimer = null;
  }
  completionPollUntil = 0;
}

function clearBusyWaitTimers() {
  if (busyWaitTimer) {
    clearTimeout(busyWaitTimer);
    busyWaitTimer = null;
  }
  if (busyCountdownInterval) {
    clearInterval(busyCountdownInterval);
    busyCountdownInterval = null;
  }
}

function clearAllTimers() {
  clearStartupPolling();
  clearCompletionPolling();
  clearBusyWaitTimers();
}

function resetBusyWaitState() {
  clearBusyWaitTimers();
  busyWaitStartedAt = 0;
  busyAttempts = 0;
  busyCard?.classList.add("hidden");
  busyLongWaitNote?.classList.add("hidden");
}

function isProfileBusyError(error) {
  return (
    error?.code === "EPORTAL_PROFILE_BUSY" ||
    error?.status === 409 ||
    /currently in use/i.test(String(error?.message || ""))
  );
}

function isUnauthorizedBridgeError(error) {
  return (
    error?.status === 401 ||
    error?.code === "EPORTAL_LOGIN_BRIDGE_UNAUTHORIZED"
  );
}

function enterBusyWait(retryAfterMs, message = "") {
  clearStartupPolling();
  clearCompletionPolling();
  clearBusyWaitTimers();

  if (!busyWaitStartedAt) {
    busyWaitStartedAt = Date.now();
  }
  busyAttempts += 1;

  const requestedMs = Number(retryAfterMs);
  const baseMs = Number.isFinite(requestedMs) && requestedMs > 0 ? requestedMs : 3_000;
  const backoffMs = 3_000 + Math.min(busyAttempts - 1, 2) * 1_000;
  const delayMs = Math.min(5_000, Math.max(baseMs, backoffMs));

  pageCard.classList.add("hidden");
  errorCard.classList.add("hidden");

  const wasHidden = busyCard?.classList.contains("hidden");
  busyCard?.classList.remove("hidden");

  if (busyMessage) {
    const safeCustomMessage =
      message &&
      !/currently in use|profile/i.test(message) &&
      /[\u4e00-\u9fff]/.test(message);
    busyMessage.textContent = safeCustomMessage ? message : DEFAULT_BUSY_MESSAGE;
  }

  const updateLongWaitNote = () => {
    const longWait = Date.now() - busyWaitStartedAt >= BUSY_LONG_WAIT_MS;
    busyLongWaitNote?.classList.toggle("hidden", !longWait);
  };
  updateLongWaitNote();

  let remainingSec = Math.max(1, Math.ceil(delayMs / 1000));
  if (busyCountdown) {
    busyCountdown.textContent = `將於 ${remainingSec} 秒後自動重試…`;
  }

  setStatus("checking", "等待 Server ePortal 釋放…");
  renderIcons();

  if (wasHidden && busyCard) {
    void motion?.enter?.(busyCard, {
      duration: 240,
      y: 8,
      scale: 0.985,
    });
  }

  busyCountdownInterval = window.setInterval(() => {
    remainingSec -= 1;
    if (busyCountdown) {
      busyCountdown.textContent =
        remainingSec > 0
          ? `將於 ${remainingSec} 秒後自動重試…`
          : "正在重試…";
    }
    updateLongWaitNote();
  }, 1000);

  busyWaitTimer = window.setTimeout(() => {
    clearBusyWaitTimers();
    if (busyCountdown) {
      busyCountdown.textContent = "正在重試…";
    }
    void startOrAttachLogin({ preserveBusyClock: true });
  }, delayMs);
}

function isLoginSubmitAction(activate, pressEnter) {
  if (pressEnter) return true;
  if (!activate) return false;

  const control = lastState?.page?.controls?.find(
    (item) => item.key === activate,
  );

  if (!control) return false;

  const text = [control.text, control.label, control.name]
    .filter(Boolean)
    .join(" ");

  return (
    control.type === "submit" ||
    /登入|login|sign\s*in/i.test(text)
  );
}

function startCompletionPolling() {
  clearCompletionPolling();
  completionPollUntil = Date.now() + 8_000;

  const poll = async () => {
    if (Date.now() >= completionPollUntil) {
      clearCompletionPolling();
      // Redrawing the form would wipe whatever is being retyped.
      if (!editedSinceRender) await refresh();
      return;
    }

    try {
      const state = await bridgeApi("/api/login-bridge/state");

      if (state.complete || !state.active) {
        clearCompletionPolling();
        render(state);
        return;
      }

      completionPollTimer = setTimeout(poll, 500);
    } catch (error) {
      clearCompletionPolling();
      if (isUnauthorizedBridgeError(error) && unauthorizedRecoveryAttempts < 2) {
        unauthorizedRecoveryAttempts += 1;
        token = "";
        writeStoredToken("");
        void startOrAttachLogin();
        return;
      }
      if (isProfileBusyError(error)) {
        token = "";
        writeStoredToken("");
        enterBusyWait(error?.retryAfterMs, error?.message);
        return;
      }
      showError(error.message, error?.code);
    }
  };

  completionPollTimer = setTimeout(poll, 350);
}

function authHeaders(extra = {}) {
  return {
    Accept: "application/json",
    Authorization: `Bearer ${token}`,
    ...extra,
  };
}

async function bridgeApi(path, options = {}) {
  const response = await fetch(path, {
    credentials: "same-origin",
    cache: "no-store",
    ...options,
    headers: authHeaders(options.headers || {}),
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const error = new Error(
      data.error || `Bridge request failed (${response.status}).`,
    );
    error.code = data.code || "";
    error.status = response.status;
    error.retryAfterMs = data.retryAfterMs;
    error.busyReason = data.busyReason || "";
    error.loginBridge = data.loginBridge || null;
    throw error;
  }

  return data;
}

let imageLoadToken = 0;

function disposeImages() {
  imageLoadToken += 1;
  for (const url of objectUrls) URL.revokeObjectURL(url);
  objectUrls.clear();
  imageList.replaceChildren();
}

async function loadImages(images, inline = false) {
  disposeImages();
  const token = imageLoadToken;
  const items = images || [];
  if (!items.length) return;

  const settled = await Promise.allSettled(
    items.map(async (item) => {
      const response = await fetch(
        `/api/login-bridge/image/${encodeURIComponent(item.key)}`,
        {
          credentials: "same-origin",
          cache: "no-store",
          headers: authHeaders(),
        },
      );
      if (!response.ok) return null;
      const blob = await response.blob();
      if (token !== imageLoadToken) return null;
      const url = URL.createObjectURL(blob);
      return { item, url };
    }),
  );

  if (token !== imageLoadToken) {
    for (const entry of settled) {
      if (entry.status === "fulfilled" && entry.value?.url) {
        URL.revokeObjectURL(entry.value.url);
      }
    }
    return;
  }

  for (const entry of settled) {
    if (entry.status !== "fulfilled" || !entry.value) continue;
    const { item, url } = entry.value;
    objectUrls.add(url);

    const image = document.createElement("img");
    image.className = inline
      ? "h-10 w-auto max-w-[104px] rounded-[4px] border border-white/[.12] bg-white p-1 object-contain shadow-sm"
      : "max-h-40 max-w-full rounded-[5px] border border-white/[.12] bg-white p-1 object-contain shadow-sm";
    image.src = url;
    image.alt = item.alt || "ePortal verification image";
    image.width = item.width || 0;
    image.height = item.height || 0;
    imageList.append(image);
    void motion?.enter?.(image, {
      duration: 240,
      y: 6,
      scale: 0.985,
    });
  }
}

function inputType(control) {
  const supported = new Set([
    "text",
    "password",
    "email",
    "tel",
    "number",
    "search",
    "url",
    "date",
    "time",
    "datetime-local",
  ]);

  return supported.has(control.type) ? control.type : "text";
}

function makeField(control) {
  const row = document.createElement("div");
  row.className = "grid gap-1.5";

  if (control.type === "checkbox" || control.type === "radio") {
    const label = document.createElement("label");
    label.className =
      "flex min-h-[48px] cursor-pointer items-center gap-3 rounded-[5px] border border-white/[.12] bg-white/[.06] px-3 py-2.5 text-sm font-semibold transition hover:border-white/[.18] hover:bg-white/[.09]";

    const input = document.createElement("input");
    input.type = control.type;
    input.checked = Boolean(control.checked);
    input.disabled = Boolean(control.disabled);
    input.dataset.bridgeKey = control.key;
    input.className =
      "h-5 w-5 shrink-0 accent-[var(--primary)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--primary-ring)]";

    const text = document.createElement("span");
    text.textContent = control.label || control.name || control.type;

    label.append(input, text);
    row.append(label);
    return row;
  }

  const label = document.createElement("label");
  label.htmlFor = `bridge-${control.key}`;
  label.className = "text-sm font-semibold text-[var(--muted)]";
  label.textContent = control.label || control.name || "欄位";

  let input;

  if (control.tag === "select") {
    input = document.createElement("select");

    for (const option of control.options || []) {
      const node = document.createElement("option");
      node.value = option.value;
      node.textContent = option.label || option.value;
      node.selected = Boolean(option.selected);
      input.append(node);
    }
  } else if (control.tag === "textarea") {
    input = document.createElement("textarea");
    input.value = control.value || "";
    input.classList.add("min-h-28", "resize-y");
  } else {
    input = document.createElement("input");
    input.type = inputType(control);
    input.value = control.value || "";
    input.placeholder = control.placeholder || "";

    if (control.inputMode) input.inputMode = control.inputMode;

    if (control.autocomplete) {
      input.autocomplete = control.autocomplete;
    } else if (control.type === "password") {
      input.autocomplete = "current-password";
    }
  }

  input.className +=
    " min-h-12 w-full rounded-[5px] border border-white/[.12] bg-black/20 px-3 py-2.5 text-base font-semibold text-[var(--foreground)] outline-none transition placeholder:text-white/35 focus:border-[var(--primary)] focus:ring-4 focus:ring-[var(--primary-soft)] disabled:cursor-not-allowed disabled:opacity-50";
  input.id = `bridge-${control.key}`;
  input.dataset.bridgeKey = control.key;
  input.disabled = Boolean(control.disabled);
  input.required = Boolean(control.required);

  if (control.name) input.name = control.name;

  row.append(label, input);
  return row;
}

// The upstream ePortal form is dynamic, so locate the verification input by
// its label/metadata instead of assuming it is always the last input.
function isVerificationField(control) {
  if (control.type === "checkbox" || control.type === "radio") return false;

  const hint = [
    control.label,
    control.name,
    control.placeholder,
    control.autocomplete,
  ]
    .filter(Boolean)
    .join(" ");

  return /captcha|verification|verify|security[\s_-]*code|驗證碼|驗証碼|圖形碼|校驗碼/i.test(hint);
}

// The school checks the code before it looks at the password, so this error
// says nothing about the password. A message naming the account or password,
// or a mix of them, does not count.
function onlyVerificationFailed(messages = []) {
  return messages.some((message) =>
    /驗證碼|驗証碼|圖形碼|校驗碼|captcha|verification code/i.test(message) &&
    /錯誤|過期|不正確|失效|invalid|incorrect|wrong|expired/i.test(message) &&
    !/密碼|帳號|password|account/i.test(message));
}

function isPasswordControl(control) {
  return control.tag === "input" && control.type === "password";
}

// Put back only the password just submitted. It is never stored anywhere.
function restorePasswords(sentPasswords) {
  for (const control of (lastState?.page?.controls || []).filter(isPasswordControl)) {
    const sent = sentPasswords.find((item) => item.name === control.name);
    const input = document.getElementById(`bridge-${control.key}`);
    if (sent?.value && input && !input.value) input.value = sent.value;
  }

  const verification = (lastState?.page?.controls || []).find(isVerificationField);
  if (verification) {
    document.getElementById(`bridge-${verification.key}`)?.focus({ preventScroll: true });
  }
}

function makeAction(control, index) {
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.activateKey = control.key;
  button.textContent =
    control.text || control.label || (index === 0 ? "繼續" : "操作");
  button.disabled = Boolean(control.disabled);

  button.className =
    "portal-button min-h-[46px] rounded-[5px] px-4 text-sm font-semibold disabled:cursor-wait disabled:opacity-50";

  button.addEventListener("click", () => submitAction(control.key));
  return button;
}

function collectFields() {
  const fields = {};

  for (const element of bridgeForm.querySelectorAll("[data-bridge-key]")) {
    const key = element.dataset.bridgeKey;
    if (!key) continue;

    if (element.type === "checkbox" || element.type === "radio") {
      fields[key] = element.checked;
    } else {
      fields[key] = element.value;
    }
  }

  return fields;
}

function leaveLoginPage() {
  setTimeout(() => {
    // Only allow known internal portal return paths after fresh login.
    // Never use an arbitrary return URL from the query string.
    const next = loginRequestOptions(location.search).next;
    if (next !== "/") {
      location.replace(next);
      return;
    }
    if (window.opener && !window.opener.closed) {
      window.close();

      setTimeout(() => {
        if (!window.closed) location.replace("/");
      }, 120);
      return;
    }

    location.replace("/");
  }, 250);
}

function render(state) {
  lastState = state;
  editedSinceRender = false;
  unauthorizedRecoveryAttempts = 0;

  clearStartupPolling();
  if (state.complete || state.phase !== "waiting-profile") {
    resetBusyWaitState();
  } else {
    clearBusyWaitTimers();
    busyCard?.classList.add("hidden");
  }

  if (state.complete) {
    clearAllTimers();
    token = "";
    writeStoredToken("");
    errorCard.classList.add("hidden");
    setStatus("valid", "登入完成");
    disposeImages();

    if (!pageCard.classList.contains("hidden")) {
      void motion?.exit?.(pageCard, {
        duration: 180,
        y: 8,
        scale: 0.985,
      });
    }

    leaveLoginPage();
    return;
  }

  if (state.active && !state.page) {
    if (Date.now() - startupStartedAt > PHASE_TIMEOUT_MS) {
      showError("Login Bridge 啟動逾時。請按「重試登入」，或確認 Server ePortal 是否有其他操作正在使用。");
      return;
    }
    pageCard.classList.add("hidden");
    errorCard.classList.add("hidden");

    const phaseText = {
      starting: "準備登入…",
      "waiting-profile": "等待 Server ePortal 瀏覽器…",
      "checking-session": "檢查登入狀態…",
      "opening-login": "載入登入頁…",
    };

    setStatus(
      "checking",
      phaseText[state.phase] || "準備登入…",
    );

    startupPollTimer = setTimeout(() => {
      void refresh();
    }, 650);
    return;
  }

  if (!state.active || !state.page) {
    throw new Error("Login bridge 已結束或過期。");
  }

  errorCard.classList.add("hidden");
  const firstReveal = !pageCardShown;
  pageCard.classList.remove("hidden");
  pageCardShown = true;
  pageTitle.textContent = state.page.title || "ePortal";

  if (firstReveal) {
    void motion?.enter?.(pageCard, {
      duration: 320,
      y: 12,
      scale: 0.98,
    });
  }

  messageList.replaceChildren();

  for (const message of state.page.messages || []) {
    const important =
      message.length <= 180 ||
      /錯誤|失敗|驗證|密碼|error|invalid|warning/i.test(message);

    if (!important) continue;

    const item = document.createElement("div");
    item.className =
      "rounded-[5px] border border-white/[.10] bg-white/[.06] px-3 py-2.5 text-sm font-medium leading-6 text-[var(--muted)]";
    item.textContent = message;
    messageList.append(item);
  }

  fieldList.replaceChildren();
  actionList.replaceChildren();

  const fields = [];
  const actions = [];

  for (const control of state.page.controls || []) {
    const isAction =
      control.tag === "button" ||
      control.tag === "a" ||
      control.type === "submit" ||
      control.type === "button";

    if (isAction) actions.push(control);
    else fields.push(control);
  }

  // Single-image challenges can fit inside the right end of their input.
  // Keep multi-image challenges below the fields so none are clipped.
  const verificationField = (state.page.images || []).length === 1
    ? fields.find(isVerificationField)
    : null;

  for (const control of fields) {
    const row = makeField(control);
    fieldList.append(row);

    if (control === verificationField) {
      const input = row.lastElementChild;
      const inputWrapper = document.createElement("div");
      inputWrapper.className = "relative min-w-0";
      input.classList.add("pr-32");
      imageList.className =
        "pointer-events-none absolute inset-y-0 right-2 flex items-center empty:hidden";
      inputWrapper.append(input, imageList);
      row.append(inputWrapper);
    }
  }

  if (!verificationField) {
    // Keep unmatched or multi-image challenges visible below the fields.
    imageList.className = "mt-4 flex flex-wrap gap-3 empty:hidden";
    bridgeForm.insertBefore(imageList, actionList);
  }

  actions.forEach((control, index) => {
    actionList.append(makeAction(control, index));
  });

  if (!actions.length && fields.length) {
    const enter = document.createElement("button");
    enter.type = "submit";
    enter.className =
      "portal-button min-h-[46px] rounded-[5px] px-4 text-sm font-semibold";
    enter.textContent = "繼續";
    actionList.append(enter);
  }

  if (firstReveal) {
    void motion?.stagger?.(
      [...fieldList.children, ...actionList.children],
      {
        step: 42,
        duration: 300,
        y: 8,
        scale: 0.99,
        maxDelay: 210,
      },
    );
  }

  void loadImages(state.page.images || [], Boolean(verificationField));
  setStatus("valid", "請完成登入");

  const firstEditable = fieldList.querySelector(
    'input:not([type="checkbox"]):not([type="radio"]), select, textarea',
  );
  firstEditable?.focus({ preventScroll: true });
}

async function refresh() {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 15_000);
  try {
    render(await bridgeApi("/api/login-bridge/state", {
      signal: controller.signal,
    }));
  } catch (error) {
    if (isUnauthorizedBridgeError(error) && unauthorizedRecoveryAttempts < 2) {
      unauthorizedRecoveryAttempts += 1;
      token = "";
      writeStoredToken("");
      void startOrAttachLogin();
      return;
    }
    if (isProfileBusyError(error)) {
      token = "";
      writeStoredToken("");
      enterBusyWait(error?.retryAfterMs, error?.message);
      return;
    }
    showError(error?.name === "AbortError"
      ? "登入狀態查詢逾時，請重試或稍後再試。"
      : error.message, error?.code);
  } finally {
    window.clearTimeout(timer);
  }
}

async function startOrAttachLogin({ preserveBusyClock = false } = {}) {
  if (starting) return;
  starting = true;

  if (!preserveBusyClock) {
    resetBusyWaitState();
  }
  clearStartupPolling();
  clearCompletionPolling();
  errorCard.classList.add("hidden");
  startupStartedAt = Date.now();

  const { force: forceLogin } = loginRequestOptions(location.search);

  try {
    setStatus("checking", "正在啟動登入工作階段…");
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), START_TIMEOUT_MS);
    let response;
    try {
      response = await fetch("/api/login-bridge/start", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ force: forceLogin }),
        signal: controller.signal,
      });
    } finally {
      window.clearTimeout(timeout);
    }

    const state = await response.json().catch(() => ({}));

    if (!response.ok) {
      const error = new Error(
        state.error ||
          `Unable to start Login Bridge (${response.status}).`,
      );
      error.code = state.code || "";
      error.status = response.status;
      error.retryAfterMs = state.retryAfterMs;
      error.busyReason = state.busyReason || "";
      error.loginBridge = state.loginBridge || null;
      throw error;
    }

    if (state.complete) {
      render(state);
      return;
    }

    if (!state.launchPath) {
      throw new Error("Login Bridge did not return a launch path.");
    }

    const launchUrl = new URL(state.launchPath, location.origin);
    const launchFragment = new URLSearchParams(
      launchUrl.hash.replace(/^#/, ""),
    );
    token = launchFragment.get("token") || "";

    if (!token) {
      throw new Error("Login Bridge did not return a usable token.");
    }

    writeStoredToken(token);
    history.replaceState(null, "", location.pathname + location.search);

    if (state.attached) {
      resetBusyWaitState();
      setStatus("checking", "已接續進行中的登入工作階段");
    }

    starting = false;
    await refresh();
  } catch (error) {
    if (isProfileBusyError(error)) {
      enterBusyWait(error?.retryAfterMs, error?.message);
      return;
    }
    showError(error?.name === "AbortError"
      ? "啟動登入服務逾時。請按「重試登入」，或稍後再試。"
      : error?.message || "無法啟動登入服務。", error?.code);
  } finally {
    starting = false;
  }
}

async function submitAction(activate = null, pressEnter = false) {
  if (busy) return;

  busy = true;
  const watchForCompletion = isLoginSubmitAction(activate, pressEnter);

  for (const button of actionList.querySelectorAll("button")) {
    button.disabled = true;
  }

  setStatus("checking", "正在提交…");

  const fields = collectFields();
  const sentPasswords = (lastState?.page?.controls || [])
    .filter(isPasswordControl)
    .map((control) => ({ name: control.name, value: fields[control.key] }));

  try {
    const state = await bridgeApi("/api/login-bridge/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fields,
        activate,
        pressEnter,
      }),
    });

    render(state);

    if (!state.complete && onlyVerificationFailed(state.page?.messages)) {
      restorePasswords(sentPasswords);
    } else if (watchForCompletion && !state.complete) {
      startCompletionPolling();
    }
  } catch (error) {
    if (isUnauthorizedBridgeError(error) && unauthorizedRecoveryAttempts < 2) {
      unauthorizedRecoveryAttempts += 1;
      token = "";
      writeStoredToken("");
      void startOrAttachLogin();
      return;
    }
    if (isProfileBusyError(error)) {
      token = "";
      writeStoredToken("");
      enterBusyWait(error?.retryAfterMs, error?.message);
      return;
    }
    showError(error.message, error?.code);
  } finally {
    busy = false;
  }
}

function showError(message, code = "") {
  const upstreamUnavailable = code === "EPORTAL_UPSTREAM_UNAVAILABLE";
  if (errorTitle) {
    errorTitle.textContent = upstreamUnavailable ? "校方 ePortal 服務異常" : "無法登入";
  }
  clearAllTimers();
  busyCard?.classList.add("hidden");
  busyLongWaitNote?.classList.add("hidden");

  pageCard.classList.add("hidden");
  errorCard.classList.remove("hidden");
  errorMessage.textContent = message;
  if (errorCode) {
    errorCode.textContent = code ? `錯誤代碼：${code}` : "";
    errorCode.classList.toggle("hidden", !code);
  }
  void motion?.enter?.(errorCard, {
    duration: 260,
    y: 10,
    scale: 0.985,
  });
  setStatus("invalid", upstreamUnavailable ? "校方服務暫時不可用" : "登入失敗");
  disposeImages();
  renderIcons();
}

bridgeForm.addEventListener("input", () => {
  editedSinceRender = true;
});

bridgeForm.addEventListener("submit", (event) => {
  event.preventDefault();

  const primary = lastState?.page?.controls?.find(
    (control) =>
      control.type === "submit" ||
      control.tag === "button",
  );

  if (primary) void submitAction(primary.key);
  else void submitAction(null, true);
});

retryButton?.addEventListener("click", () => {
  // Retry in-place cleanly without forcing a full page reload.
  clearAllTimers();
  resetBusyWaitState();
  unauthorizedRecoveryAttempts = 0;
  token = "";
  writeStoredToken("");
  void startOrAttachLogin();
});

busyRetryButton?.addEventListener("click", () => {
  clearBusyWaitTimers();
  busyAttempts = 0;
  if (busyCountdown) {
    busyCountdown.textContent = "正在重試…";
  }
  void startOrAttachLogin({ preserveBusyClock: true });
});

closeButton.addEventListener("click", async () => {
  clearAllTimers();
  const activeToken = token;
  token = "";
  writeStoredToken("");

  try {
    if (activeToken) {
      await fetch("/api/login-bridge/stop", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${activeToken}`,
        },
      });
    }
  } catch {
    // The bridge may already have completed.
  }

  location.assign("/");
});

window.addEventListener("pagehide", () => {
  clearAllTimers();
});

(async () => {
  // Hide watchdog errors once the login script actually starts.
  errorCard.classList.add("hidden");
  busyCard?.classList.add("hidden");
  // Theme initialization can wait on remote preferences/image palette extraction.
  // Never let visual customization block access to the login form.
  setStatus("checking", "正在連接登入服務…");
  void Promise.resolve()
    .then(() => window.NutcTheme?.init?.())
    .catch((error) => console.warn("Theme initialization failed:", error));
  renderIcons();

  void motion?.stagger?.(
    document.querySelectorAll("main > header, main > section:not(.hidden)"),
    {
      step: 55,
      duration: 320,
      y: 8,
      scale: 0.99,
      maxDelay: 165,
    },
  );

  const { force: forceLogin } = loginRequestOptions(location.search);
  const fragment = new URLSearchParams(location.hash.replace(/^#/, ""));
  const hashToken = fragment.get("token") || "";
  if (hashToken) {
    token = hashToken;
    writeStoredToken(token);
  } else if (!forceLogin) {
    token = readStoredToken();
  }
  history.replaceState(null, "", location.pathname + location.search);

  if (!token) {
    await startOrAttachLogin();
    return;
  }

  await refresh();
})();
