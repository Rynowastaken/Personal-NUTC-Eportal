const motion = window.NutcMotion;
import { isSessionExpiredError, shouldAutoOpenLogin } from "./session-auth.js";
import { moduleAccent, createDashboardModuleCard, legibleAccent } from "./dashboard-cards.js?v=3";
import { createHitokotoWidget, normalizeHitokotoSettings } from "./hitokoto.js?v=1";
import { initTodayTiles } from "./today-tiles.js?v=3";

initTodayTiles();

const moduleSection = document.querySelector("#moduleSection");
const moduleGrid = document.querySelector("#moduleGrid");
const moreModuleGrid = document.querySelector("#moreModuleGrid");
const toggleAllModules = document.querySelector("#toggleAllModules");
const toggleAllModulesLabel = document.querySelector("#toggleAllModulesLabel");
const toggleAllModulesIcon = document.querySelector("#toggleAllModulesIcon");
const sessionWarning = document.querySelector("#sessionWarning");
const customLinksGrid = document.querySelector("#customLinksGrid");
const customLinksDialog = document.querySelector("#customLinksDialog");
const customLinksClose = document.querySelector("#customLinksClose");
const customLinkForm = document.querySelector("#customLinkForm");
const customLinkTitle = document.querySelector("#customLinkTitle");
const customLinkUrl = document.querySelector("#customLinkUrl");
const customLinkPinned = document.querySelector("#customLinkPinned");
const customLinkStatus = document.querySelector("#customLinkStatus");
const customLinkSave = document.querySelector("#customLinkSave");
const customLinkCancelEdit = document.querySelector("#customLinkCancelEdit");
const customLinksManager = document.querySelector("#customLinksManager");
const moduleLoadingModules = document.querySelector("#moduleLoadingModules");
const moduleLoadingPortal = document.querySelector("#moduleLoadingPortal");
const moduleLoadingDetail = document.querySelector("#moduleLoadingDetail");
const moduleLoadingElapsed = document.querySelector("#moduleLoadingElapsed");
const classScheduleCard = document.querySelector("#classScheduleCard");
const scheduleGrid = document.querySelector("#scheduleGrid");
const scheduleMeta = document.querySelector("#scheduleMeta");
const scheduleRefreshButton = document.querySelector("#scheduleRefreshButton");
const absenceListContent = document.querySelector("#absenceListContent");
const absenceMeta = document.querySelector("#absenceMeta");
const absenceRefreshButton = document.querySelector("#absenceRefreshButton");
const portalBackdrop = document.querySelector("#portalBackdrop");
const portalHeader = document.querySelector("#portalHeader");
const portalIdentity = document.querySelector("#portalIdentity");
const portalActions = document.querySelector("#portalActions");
const serverMenu = document.querySelector("#serverMenu");
const serverStatusButton = document.querySelector("#serverStatusButton");
const serverStatusIcon = document.querySelector("#serverStatusIcon");
const serverStatusText = document.querySelector("#serverStatusText");
const serverStatusChevron = document.querySelector("#serverStatusChevron");
const serverStatusMenu = document.querySelector("#serverStatusMenu");
const serverLoginAction = document.querySelector("#serverLoginAction");
const serverLogoutAction = document.querySelector("#serverLogoutAction");
const settingsButton = document.querySelector("#settingsButton");
const accountAvatarButton = document.querySelector("#accountAvatarButton");
const accountAvatarImage = document.querySelector("#accountAvatarImage");
const accountAvatarFallback = document.querySelector("#accountAvatarFallback");
const welcomeUsername = document.querySelector("#welcomeUsername");
const welcomeGreeting = document.querySelector("#welcomeGreeting");

function dashboardGreeting() {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return "good morning";
  if (hour >= 12 && hour < 18) return "good afternoon";
  return "good evening";
}
const hitokotoEnabled = document.querySelector("#hitokotoEnabled");
const hitokotoLanguageDropdown = document.querySelector("#hitokotoLanguageDropdown");
const hitokotoLanguageSelect = document.querySelector("#hitokotoLanguageSelect");
const hitokotoLanguageOptions = document.querySelector("#hitokotoLanguageOptions");
const hitokotoLanguageValue = document.querySelector("#hitokotoLanguageValue");
const hitokotoShowSpeaker = document.querySelector("#hitokotoShowSpeaker");
const hitokotoShowSource = document.querySelector("#hitokotoShowSource");
const hitokotoWidget = createHitokotoWidget({
  subtitle: document.querySelector("#welcomeSubtitle"),
  details: document.querySelector("#hitokotoDetails"),
  speaker: document.querySelector("#hitokotoSpeaker"),
  source: document.querySelector("#hitokotoSource"),
  speakerRow: document.querySelector("#hitokotoSpeakerRow"),
  sourceRow: document.querySelector("#hitokotoSourceRow"),
  link: document.querySelector("#hitokotoLink"),
  refresh: document.querySelector("#hitokotoRefresh"),
  status: document.querySelector("#hitokotoStatus"),
});
const accountSettingsAction = document.querySelector("#accountSettingsAction");
const accountDialog = document.querySelector("#accountDialog");
const accountDialogClose = document.querySelector("#accountDialogClose");
const accountAvatarInput = document.querySelector("#accountAvatarInput");
const accountAvatarPreview = document.querySelector("#accountAvatarPreview");
const accountAvatarPreviewFallback = document.querySelector("#accountAvatarPreviewFallback");
const accountAvatarChoose = document.querySelector("#accountAvatarChoose");
const accountAvatarRemove = document.querySelector("#accountAvatarRemove");
const accountUsername = document.querySelector("#accountUsername");
const accountSettingsStatus = document.querySelector("#accountSettingsStatus");
const accountSettingsCancel = document.querySelector("#accountSettingsCancel");
const accountSettingsSave = document.querySelector("#accountSettingsSave");
const backgroundAction = document.querySelector("#backgroundAction");
const clearBackgroundAction = document.querySelector("#clearBackgroundAction");
const backgroundInput = document.querySelector("#backgroundInput");
const themeDialog = document.querySelector("#themeDialog");
const themeDialogClose = document.querySelector("#themeDialogClose");
const settingsCards = Array.from(themeDialog.querySelectorAll("details.settings-card"));
const settingsCardTheme = document.querySelector("#settingsCardTheme");
const settingsCardFeatures = document.querySelector("#settingsCardFeatures");
const settingsIconTheme = document.querySelector("#settingsIconTheme");
const settingsIconBackground = document.querySelector("#settingsIconBackground");
const settingsIconFeatures = document.querySelector("#settingsIconFeatures");
const settingsSummaryThemeDot = document.querySelector("#settingsSummaryThemeDot");
const settingsSummaryThemeName = document.querySelector("#settingsSummaryThemeName");
const settingsSummaryBackground = document.querySelector("#settingsSummaryBackground");
const settingsSummaryFeatures = document.querySelector("#settingsSummaryFeatures");
const themeSchemeOptions = document.querySelector("#themeSchemeOptions");
const themePreview = document.querySelector("#themePreview");
const themeColorfulness = document.querySelector("#themeColorfulness");
const themeColorfulnessValue = document.querySelector("#themeColorfulnessValue");
const themeBrightness = document.querySelector("#themeBrightness");
const themeBrightnessValue = document.querySelector("#themeBrightnessValue");
const backgroundBrightness = document.querySelector("#backgroundBrightness");
const backgroundBrightnessValue = document.querySelector("#backgroundBrightnessValue");
const backgroundBlur = document.querySelector("#backgroundBlur");
const backgroundBlurValue = document.querySelector("#backgroundBlurValue");
const themeReset = document.querySelector("#themeReset");
const themeApply = document.querySelector("#themeApply");
const academicProgramSelect = document.querySelector("#academicProgramSelect");
const academicProgramDropdown = document.querySelector("#academicProgramDropdown");
const academicProgramOptions = document.querySelector("#academicProgramOptions");
const academicProgramValue = document.querySelector("#academicProgramValue");
const academicProgramChevron = document.querySelector("#academicProgramChevron");
const academicProgramStatus = document.querySelector("#academicProgramStatus");
const backgroundUploadDialog = document.querySelector("#backgroundUploadDialog");
const backgroundUploadClose = document.querySelector("#backgroundUploadClose");
const backgroundDropzone = document.querySelector("#backgroundDropzone");
const backgroundChooseFile = document.querySelector("#backgroundChooseFile");
const backgroundUploadPreview = document.querySelector("#backgroundUploadPreview");
const backgroundUploadPreviewImage = document.querySelector("#backgroundUploadPreviewImage");
const backgroundUploadPreviewName = document.querySelector("#backgroundUploadPreviewName");
const backgroundUploadPreviewSource = document.querySelector("#backgroundUploadPreviewSource");
const backgroundUploadStatus = document.querySelector("#backgroundUploadStatus");
const backgroundUploadCancel = document.querySelector("#backgroundUploadCancel");
const backgroundUploadApply = document.querySelector("#backgroundUploadApply");
const debugRestartServer = document.querySelector("#debugRestartServer");
const debugRestartStatus = document.querySelector("#debugRestartStatus");
const debugRestartIcon = document.querySelector("#debugRestartIcon");
const debugUpdateServer = document.querySelector("#debugUpdateServer");
const debugUpdateStatus = document.querySelector("#debugUpdateStatus");
const debugUpdateIcon = document.querySelector("#debugUpdateIcon");

let modulesCache = [];
let pinnedModulesPref = null;
let modulesExpanded = false;
let savingPinnedModules = false;
let customLinksCache = [];
let editingCustomLinkId = null;
let customLinkBusy = false;
let stagedThemeSettings = null;
let pendingBackgroundFile = null;
let lastStatusIconKind = "";
let initialModulesAnimated = false;
let statusPointerInside = false;
let statusFocusInside = false;
let classScheduleData = null;
let currentAcademicProgram = "day";
let stagedAcademicProgram = "day";
let currentHitokotoSettings = normalizeHitokotoSettings();
let stagedHitokotoSettings = normalizeHitokotoSettings();
let absenceListData = null;
let checkingSessionExpiry = null;
let lastPortalCheckAt = 0;
let serverLoginBridgeActive = false;
let busyStatusRecheckTimer = null;

const accountNameKey = "nutc-portal-account-name-v1";
const accountAvatarKey = "nutc-portal-account-avatar-v1";
let stagedAccountAvatar = "";
let stagedAccountAvatarChanged = false;
let currentAccountProfile = {
  initialized: false,
  username: "User",
  avatarUrl: "",
};

async function api(path) {
  const response = await fetch(path, {
    credentials: "same-origin",
    cache: "no-store",
    headers: { Accept: "application/json" },
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(
      data.error || `Request failed (${response.status})`,
    );
    error.code = data.code || "";
    error.status = response.status;
    throw error;
  }

  return data;
}

function startAutomaticLogin(status) {
  const key = "nutc-portal-last-auto-login-redirect";
  let previous = 0;
  try {
    previous = Number(window.sessionStorage.getItem(key) || 0);
  } catch {
    // Private browsing may prohibit session storage.
  }
  const now = Date.now();
  if (!shouldAutoOpenLogin(status, previous, now)) return false;
  try {
    window.sessionStorage.setItem(key, String(now));
  } catch {
    // Login works even when storage is not available.
  }
  window.location.replace("/server-login/?autocheck=1");
  return true;
}

function hideSessionWarning() {
  sessionWarning?.classList.add("hidden");
  sessionWarning?.classList.remove("flex");
}

// The browser's AIS cookies cannot be inspected by our dashboard (separate
// origin). Verify the server status before asking the user to renew AIS SSO.
async function handleAisSessionExpiry() {
  if (checkingSessionExpiry) return checkingSessionExpiry;
  checkingSessionExpiry = (async () => {
    try {
      const status = await api("/api/portal-status");
      lastPortalCheckAt = Date.now();
      setServerStatus(status);
      if (startAutomaticLogin(status)) return;
    } catch {
      // A temporary status-check error isn't proof that login expired.
    }
    sessionWarning?.classList.remove("hidden");
    sessionWarning?.classList.add("flex");
    renderIcons();
  })();
  try {
    await checkingSessionExpiry;
  } finally {
    checkingSessionExpiry = null;
  }
}

function renderIcons(root = document) {
  if (window.lucide) {
    window.lucide.createIcons({ root: root || document });
  }
}

function readLocal(key, fallback = "") {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function writeLocal(key, value) {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    // Browser storage is best effort.
  }
}

async function saveServerAccountProfile({
  username,
  avatarDataUrl,
  includeAvatar = false,
}) {
  const body = { username };

  if (includeAvatar) {
    body.avatarDataUrl = avatarDataUrl;
  }

  const response = await fetch("/api/preferences/account", {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const error = new Error(
      data.error || `Unable to save account settings (${response.status}).`,
    );
    error.code = data.code || "";
    throw error;
  }

  return data.account;
}

async function loadServerAccountProfile(prefetchedPreferences) {
  try {
    const preferences =
      prefetchedPreferences === undefined
        ? await api("/api/preferences")
        : prefetchedPreferences;
    currentHitokotoSettings = normalizeHitokotoSettings(preferences.hitokoto);
    currentAcademicProgram = ["day", "evening", "weekend"].includes(
      preferences.academicProgram,
    ) ? preferences.academicProgram : "day";
    customLinksCache = Array.isArray(preferences.customLinks)
      ? preferences.customLinks
      : [];
    pinnedModulesPref = Array.isArray(preferences.pinnedModules)
      ? preferences.pinnedModules
      : null;
    let account = preferences.account || {
      initialized: false,
      username: "User",
      avatarUrl: "",
    };

    if (!account.initialized) {
      const legacyUsername = readLocal(accountNameKey, "").trim();
      const legacyAvatar = readLocal(accountAvatarKey, "");

      if (legacyUsername || legacyAvatar) {
        account = await saveServerAccountProfile({
          username: legacyUsername || "User",
          avatarDataUrl: legacyAvatar,
          includeAvatar: Boolean(legacyAvatar),
        });
      }
    }

    writeLocal(accountNameKey, "");
    writeLocal(accountAvatarKey, "");

    currentAccountProfile = {
      initialized: Boolean(account.initialized),
      username: account.username?.trim() || "User",
      avatarUrl: account.avatarUrl || "",
    };
  } catch (error) {
    console.warn(
      "Server account preferences unavailable; using local fallback:",
      error?.message || error,
    );

    currentAccountProfile = {
      initialized: false,
      username: readLocal(accountNameKey, "User").trim() || "User",
      avatarUrl: readLocal(accountAvatarKey, ""),
    };
  }

  renderCustomLinks();
  renderCustomLinksManager();
  return currentAccountProfile;
}

function applyAccountProfile(profile = currentAccountProfile) {
  const username = profile?.username?.trim() || "User";
  const avatar = profile?.avatarUrl || "";

  welcomeGreeting.textContent = dashboardGreeting();
  welcomeUsername.textContent = username;

  if (avatar) {
    accountAvatarImage.src = avatar;
    accountAvatarImage.classList.remove("hidden");
    accountAvatarFallback.classList.add("hidden");
  } else {
    accountAvatarImage.removeAttribute("src");
    accountAvatarImage.classList.add("hidden");
    accountAvatarFallback.classList.remove("hidden");
  }
}

function setAccountPreview(avatar) {
  if (avatar) {
    accountAvatarPreview.src = avatar;
    accountAvatarPreview.classList.remove("hidden");
    accountAvatarPreviewFallback.classList.add("hidden");
    accountAvatarRemove.disabled = false;
    accountAvatarRemove.classList.remove("opacity-45", "cursor-not-allowed");
  } else {
    accountAvatarPreview.removeAttribute("src");
    accountAvatarPreview.classList.add("hidden");
    accountAvatarPreviewFallback.classList.remove("hidden");
    accountAvatarRemove.disabled = true;
    accountAvatarRemove.classList.add("opacity-45", "cursor-not-allowed");
  }
}

function setAccountSettingsStatus(message = "", isError = false) {
  accountSettingsStatus.textContent = message;
  accountSettingsStatus.classList.toggle("text-[#f4a0a5]", isError);
  accountSettingsStatus.classList.toggle("text-[var(--muted)]", !isError);
}

function prepareAccountAvatar(dataUrl) {
  return new Promise((resolve, reject) => {
    const image = new Image();

    image.onload = () => {
      const size = 320;
      const sourceSize = Math.min(image.width, image.height);
      const sx = Math.max(0, (image.width - sourceSize) / 2);
      const sy = Math.max(0, (image.height - sourceSize) / 2);
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");

      ctx.drawImage(
        image,
        sx,
        sy,
        sourceSize,
        sourceSize,
        0,
        0,
        size,
        size,
      );

      resolve(canvas.toDataURL("image/jpeg", 0.86));
    };

    image.onerror = () => reject(new Error("無法讀取這張圖片。"));
    image.src = dataUrl;
  });
}

async function readAccountAvatarFile(file) {
  if (!file) return;

  if (!String(file.type || "").startsWith("image/")) {
    setAccountSettingsStatus("請選擇圖片檔案。", true);
    return;
  }

  if (file.size > 12 * 1024 * 1024) {
    setAccountSettingsStatus("圖片太大，請選擇 12 MB 以下的圖片。", true);
    return;
  }

  accountAvatarChoose.disabled = true;
  setAccountSettingsStatus("正在處理圖片…");

  try {
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("無法讀取這張圖片。"));
      reader.readAsDataURL(file);
    });

    stagedAccountAvatar = await prepareAccountAvatar(dataUrl);
    stagedAccountAvatarChanged = true;
    setAccountPreview(stagedAccountAvatar);
    setAccountSettingsStatus("圖片已準備好，按 Save 套用。");
  } catch (error) {
    setAccountSettingsStatus(
      error?.message || "無法處理這張圖片。",
      true,
    );
  } finally {
    accountAvatarChoose.disabled = false;
  }
}

async function openAccountDialog() {
  setServerMenuOpen(false);

  accountUsername.value =
    currentAccountProfile.username?.trim() || "User";
  stagedAccountAvatar = currentAccountProfile.avatarUrl || "";
  stagedAccountAvatarChanged = false;
  setAccountPreview(stagedAccountAvatar);
  setAccountSettingsStatus("");
  renderIcons();

  await motion?.openDialog?.(
    accountDialog,
    accountDialog.firstElementChild,
    {
      duration: 260,
      y: 12,
      scale: 0.97,
    },
  );

  requestAnimationFrame(() => accountUsername.focus());
}

async function closeAccountDialog() {
  if (!accountDialog.open) return;

  await motion?.closeDialog?.(
    accountDialog,
    accountDialog.firstElementChild,
    {
      duration: 170,
      y: 8,
      scale: 0.985,
    },
  );

  stagedAccountAvatar = "";
  stagedAccountAvatarChanged = false;
  accountAvatarInput.value = "";
}

function syncThemeMenu() {
  const showClearBackground = Boolean(
    window.NutcTheme?.hasBackground?.(),
  );
  clearBackgroundAction.classList.toggle("hidden", !showClearBackground);
  clearBackgroundAction.classList.toggle("flex", showClearBackground);
}

function formatThemeFactor(value) {
  return Number(value)
    .toFixed(2)
    .replace(/\.?0+$/, "");
}

function syncSettingsSlider(input) {
  if (!input) return;
  input.style.setProperty("--attr-min", input.min || "0");
  input.style.setProperty("--attr-max", input.max || "100");
  input.style.setProperty("--control-value", input.value || "0");
}

function resetSettingsCards() {
  for (const card of settingsCards) {
    card.open = card === settingsCardTheme;
  }
  setAcademicProgramMenuOpen(false);
  setHitokotoLanguageMenuOpen(false);
}

settingsCardFeatures?.addEventListener("toggle", () => {
  if (!settingsCardFeatures.open) {
    setAcademicProgramMenuOpen(false);
    setHitokotoLanguageMenuOpen(false);
  }
});

function syncSettingsSummaries(precomputedPalette = null) {
  if (stagedThemeSettings) {
    const scheme = window.NutcTheme?.schemes?.().find(
      (entry) => entry.id === stagedThemeSettings.colorScheme,
    );
    const palette =
      precomputedPalette ||
      window.NutcTheme?.previewSettings?.(stagedThemeSettings) ||
      [];
    if (settingsSummaryThemeName && scheme) {
      settingsSummaryThemeName.textContent = scheme.name;
    }
    if (settingsSummaryThemeDot && palette.length >= 2) {
      settingsSummaryThemeDot.style.background =
        `linear-gradient(180deg, ${palette[0]} 50%, ${palette[1]} 50%)`;
    }
    if (palette.length >= 3) {
      settingsIconTheme?.style.setProperty("--card-chip-accent", legibleAccent(palette[0]));
      settingsIconBackground?.style.setProperty("--card-chip-accent", legibleAccent(palette[1] || palette[0]));
      settingsIconFeatures?.style.setProperty("--card-chip-accent", legibleAccent(palette[2] || palette[0]));
    }
    if (settingsSummaryBackground) {
      settingsSummaryBackground.textContent =
        `${stagedThemeSettings.backgroundBrightness}% · 模糊 ${stagedThemeSettings.backgroundBlur}%`;
    }
  }
  if (settingsSummaryFeatures) {
    const prog = academicProgramLabels[stagedAcademicProgram] || "日間部";
    settingsSummaryFeatures.textContent =
      `${prog} · 一言${stagedHitokotoSettings?.enabled ? "開" : "關"}`;
  }
}

function syncSchemeButtonSwatches(button, precomputedPalette = null) {
  const swatch = button.querySelector("[data-scheme-swatch]");
  if (!swatch || !stagedThemeSettings) return;
  const schemePalette =
    precomputedPalette ||
    window.NutcTheme.previewSettings({
      ...stagedThemeSettings,
      colorScheme: button.dataset.themeScheme,
    });
  const primaryColor = schemePalette[0] || "";
  const secondaryColor = schemePalette[1] || schemePalette[2] || primaryColor;
  swatch.style.background = `linear-gradient(180deg, ${primaryColor} 50%, ${secondaryColor} 50%)`;
}

function renderThemePreview({ animate = false } = {}) {
  if (!stagedThemeSettings) return;

  const palette =
    window.NutcTheme.previewSettings(stagedThemeSettings);

  if (themePreview.children.length !== palette.length) {
    themePreview.replaceChildren();
    for (const color of palette) {
      const swatch = document.createElement("span");
      swatch.style.backgroundColor = color;
      themePreview.append(swatch);
    }
  } else {
    for (let i = 0; i < palette.length; i += 1) {
      themePreview.children[i].style.backgroundColor = palette[i];
    }
  }

  if (animate) {
    void motion?.stagger?.(themePreview.children, {
      step: 28,
      duration: 220,
      y: 0,
      scale: 0.82,
      maxDelay: 112,
    });
  }

  themeColorfulness.value = stagedThemeSettings.colorfulness;
  themeBrightness.value = stagedThemeSettings.brightness;
  themeColorfulnessValue.value = formatThemeFactor(
    stagedThemeSettings.colorfulness,
  );
  themeBrightnessValue.value = formatThemeFactor(
    stagedThemeSettings.brightness,
  );
  backgroundBrightness.value = stagedThemeSettings.backgroundBrightness;
  backgroundBrightnessValue.value =
    stagedThemeSettings.backgroundBrightness + "%";
  backgroundBlur.value = stagedThemeSettings.backgroundBlur;
  backgroundBlurValue.value =
    stagedThemeSettings.backgroundBlur + "%";

  for (const slider of [
    themeColorfulness,
    themeBrightness,
    backgroundBrightness,
    backgroundBlur,
  ]) {
    syncSettingsSlider(slider);
  }

  for (const button of themeSchemeOptions.querySelectorAll(
    "[data-theme-scheme]",
  )) {
    const selected =
      button.dataset.themeScheme ===
      stagedThemeSettings.colorScheme;

    button.setAttribute("aria-checked", String(selected));
    syncSchemeButtonSwatches(button, selected ? palette : null);
  }
  syncSettingsSummaries(palette);
}

function renderThemeSchemes() {
  themeSchemeOptions.replaceChildren();

  for (const scheme of window.NutcTheme.schemes()) {
    const button = document.createElement("button");
    button.type = "button";
    button.role = "radio";
    button.dataset.themeScheme = scheme.id;
    button.className = "theme-scheme-tile";

    const swatch = document.createElement("span");
    swatch.className = "theme-scheme-swatch";
    swatch.dataset.schemeSwatch = scheme.id;
    swatch.setAttribute("aria-hidden", "true");

    const label = document.createElement("span");
    label.className = "truncate";
    label.textContent = scheme.name;

    button.append(swatch, label);
    button.addEventListener("click", () => {
      stagedThemeSettings.colorScheme = scheme.id;
      renderThemePreview({ animate: true });
      void motion?.emphasize?.(button, { duration: 190 });
    });
    themeSchemeOptions.append(button);
  }
}

const academicProgramLabels = {
  day: "日間部",
  evening: "進修部夜間班",
  weekend: "進修部假日班",
};
const academicProgramChoices = Array.from(
  academicProgramOptions.querySelectorAll("[data-academic-program]"),
);

function setAcademicProgramSelection(program) {
  if (!Object.hasOwn(academicProgramLabels, program)) return;
  stagedAcademicProgram = program;
  academicProgramValue.textContent = academicProgramLabels[program];

  academicProgramChoices.forEach((choice) => {
    const selected = choice.dataset.academicProgram === program;
    choice.setAttribute("aria-selected", String(selected));
    choice.classList.toggle("bg-[var(--primary-soft)]", selected);
    choice.classList.toggle("border-[var(--primary-ring)]", selected);
    choice.classList.toggle("font-semibold", selected);
    choice.querySelector("[data-academic-check]")?.classList.toggle(
      "opacity-0", !selected,
    );
  });
  syncSettingsSummaries();
}

function setAcademicProgramMenuOpen(open, { focusSelected = false, returnFocus = false } = {}) {
  const visible = Boolean(open && !academicProgramSelect.disabled && themeDialog.open);

  // Keep the listbox mounted so opacity/transform can animate in both
  // directions. Inert and aria-hidden still exclude closed options from
  // keyboard focus and assistive technology throughout the exit transition.
  academicProgramOptions.dataset.state = visible ? "open" : "closed";
  academicProgramOptions.inert = !visible;
  academicProgramOptions.setAttribute("aria-hidden", String(!visible));
  academicProgramSelect.setAttribute("aria-expanded", String(visible));
  academicProgramChevron.classList.toggle("rotate-180", visible);

  if (visible && focusSelected) {
    const selected = academicProgramChoices.find(
      (choice) => choice.dataset.academicProgram === stagedAcademicProgram,
    );
    selected?.focus({ preventScroll: true });
  } else if (!visible && returnFocus) {
    academicProgramSelect.focus({ preventScroll: true });
  }
}

function moveAcademicProgramFocus(key, startingIndex) {
  let targetIndex = startingIndex;
  if (key === "Home") targetIndex = 0;
  if (key === "End") targetIndex = academicProgramChoices.length - 1;
  if (key === "ArrowDown") targetIndex = (startingIndex + 1) % academicProgramChoices.length;
  if (key === "ArrowUp") targetIndex =
    (startingIndex - 1 + academicProgramChoices.length) % academicProgramChoices.length;
  setAcademicProgramMenuOpen(true);
  academicProgramChoices[targetIndex]?.focus();
}

academicProgramSelect.addEventListener("click", () => {
  const wasOpen = academicProgramSelect.getAttribute("aria-expanded") === "true";
  setAcademicProgramMenuOpen(!wasOpen, { focusSelected: !wasOpen });
});

academicProgramSelect.addEventListener("keydown", (event) => {
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
  event.preventDefault();
  const selectedIndex = academicProgramChoices.findIndex(
    (choice) => choice.dataset.academicProgram === stagedAcademicProgram,
  );
  moveAcademicProgramFocus(event.key, selectedIndex);
});

academicProgramChoices.forEach((choice, index) => {
  choice.addEventListener("click", () => {
    setAcademicProgramSelection(choice.dataset.academicProgram);
    setAcademicProgramMenuOpen(false, { returnFocus: true });
  });
  choice.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setAcademicProgramMenuOpen(false, { returnFocus: true });
    } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      moveAcademicProgramFocus(event.key, index);
    } else if (event.key === "Tab") {
      setAcademicProgramMenuOpen(false);
    }
  });
});

document.addEventListener("pointerdown", (event) => {
  if (!academicProgramDropdown.contains(event.target)) {
    setAcademicProgramMenuOpen(false);
  }
});

themeDialog.addEventListener("close", () => {
  setAcademicProgramMenuOpen(false);
  setHitokotoLanguageMenuOpen(false);
  window.NutcTheme.previewBackground(window.NutcTheme.settings());
});

const hitokotoLanguageLabels = {
  original: "繁體中文（OpenCC）",
  en: "English（需瀏覽器支援翻譯）",
  ja: "日本語（需瀏覽器支援翻譯）",
};
const hitokotoLanguageChoices = Array.from(
  hitokotoLanguageOptions.querySelectorAll("[data-hitokoto-language]"),
);

function setHitokotoLanguageSelection(language) {
  if (!Object.hasOwn(hitokotoLanguageLabels, language)) return;
  stagedHitokotoSettings.language = language;
  hitokotoLanguageValue.textContent = hitokotoLanguageLabels[language];
  hitokotoLanguageChoices.forEach((choice) => {
    const selected = choice.dataset.hitokotoLanguage === language;
    choice.setAttribute("aria-selected", String(selected));
  });
}

function setHitokotoLanguageMenuOpen(open, { focusSelected = false, returnFocus = false } = {}) {
  const visible = Boolean(open && !hitokotoLanguageSelect.disabled && themeDialog.open);
  // Keep the list mounted so its scale/opacity animate on both open and close.
  hitokotoLanguageOptions.dataset.state = visible ? "open" : "closed";
  hitokotoLanguageOptions.inert = !visible;
  hitokotoLanguageOptions.setAttribute("aria-hidden", String(!visible));
  hitokotoLanguageSelect.setAttribute("aria-expanded", String(visible));
  if (visible && focusSelected) {
    const selected = hitokotoLanguageChoices.find(
      (choice) => choice.dataset.hitokotoLanguage === stagedHitokotoSettings.language,
    );
    selected?.focus({ preventScroll: true });
  } else if (!visible && returnFocus) {
    hitokotoLanguageSelect.focus({ preventScroll: true });
  }
}

function moveHitokotoLanguageFocus(key, startingIndex) {
  let targetIndex = startingIndex;
  if (key === "Home") targetIndex = 0;
  if (key === "End") targetIndex = hitokotoLanguageChoices.length - 1;
  if (key === "ArrowDown") targetIndex = (startingIndex + 1) % hitokotoLanguageChoices.length;
  if (key === "ArrowUp") targetIndex =
    (startingIndex - 1 + hitokotoLanguageChoices.length) % hitokotoLanguageChoices.length;
  setHitokotoLanguageMenuOpen(true);
  hitokotoLanguageChoices[targetIndex]?.focus();
}

hitokotoLanguageSelect.addEventListener("click", () => {
  const wasOpen = hitokotoLanguageSelect.getAttribute("aria-expanded") === "true";
  setHitokotoLanguageMenuOpen(!wasOpen, { focusSelected: !wasOpen });
});
hitokotoLanguageSelect.addEventListener("keydown", (event) => {
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
  event.preventDefault();
  const index = hitokotoLanguageChoices.findIndex(
    (choice) => choice.dataset.hitokotoLanguage === stagedHitokotoSettings.language,
  );
  moveHitokotoLanguageFocus(event.key, index);
});
hitokotoLanguageChoices.forEach((choice, index) => {
  choice.addEventListener("click", () => {
    setHitokotoLanguageSelection(choice.dataset.hitokotoLanguage);
    setHitokotoLanguageMenuOpen(false, { returnFocus: true });
  });
  choice.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setHitokotoLanguageMenuOpen(false, { returnFocus: true });
    } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      moveHitokotoLanguageFocus(event.key, index);
    } else if (event.key === "Tab") {
      setHitokotoLanguageMenuOpen(false);
    }
  });
});
document.addEventListener("pointerdown", (event) => {
  if (!hitokotoLanguageDropdown.contains(event.target)) {
    setHitokotoLanguageMenuOpen(false);
  }
});

function renderHitokotoSettings() {
  hitokotoEnabled.checked = stagedHitokotoSettings.enabled;
  setHitokotoLanguageSelection(stagedHitokotoSettings.language);
  hitokotoLanguageSelect.disabled = !stagedHitokotoSettings.enabled;
  hitokotoShowSpeaker.checked = stagedHitokotoSettings.showSpeaker;
  hitokotoShowSource.checked = stagedHitokotoSettings.showSource;
  hitokotoShowSpeaker.disabled = !stagedHitokotoSettings.enabled;
  hitokotoShowSource.disabled = !stagedHitokotoSettings.enabled;
  if (!stagedHitokotoSettings.enabled) setHitokotoLanguageMenuOpen(false);
  syncSettingsSummaries();
}

hitokotoEnabled.addEventListener("change", () => {
  stagedHitokotoSettings.enabled = hitokotoEnabled.checked;
  renderHitokotoSettings();
});
hitokotoShowSpeaker.addEventListener("change", () => {
  stagedHitokotoSettings.showSpeaker = hitokotoShowSpeaker.checked;
});
hitokotoShowSource.addEventListener("change", () => {
  stagedHitokotoSettings.showSource = hitokotoShowSource.checked;
});

async function openThemeDialog() {
  stagedThemeSettings = {
    ...window.NutcTheme.settings(),
  };
  setAcademicProgramSelection(currentAcademicProgram);
  resetSettingsCards();
  stagedHitokotoSettings = { ...currentHitokotoSettings };
  renderHitokotoSettings();
  academicProgramStatus.textContent = "";
  academicProgramStatus.classList.remove("text-[#f4a0a5]");
  academicProgramStatus.classList.add("text-[var(--muted)]");
  renderThemeSchemes();
  renderThemePreview({ animate: true });
  renderIcons();
  setServerMenuOpen(false);

  await motion?.openDialog?.(
    themeDialog,
    themeDialog.firstElementChild,
    {
      duration: 280,
      y: 14,
      scale: 0.97,
    },
  );

  requestAnimationFrame(() => themeDialogClose.focus());
}

async function closeThemeDialog() {
  // Live background previews are temporary until Apply is selected.
  window.NutcTheme.previewBackground(window.NutcTheme.settings());
  if (!themeDialog.open) {
    stagedThemeSettings = null;
    return;
  }

  await motion?.closeDialog?.(
    themeDialog,
    themeDialog.firstElementChild,
    {
      duration: 180,
      y: 10,
      scale: 0.98,
    },
  );

  stagedThemeSettings = null;
}

function resetBackgroundUploadDialog() {
  pendingBackgroundFile = null;
  backgroundInput.value = "";
  backgroundDropzone.classList.remove(
    "border-[var(--primary)]",
    "bg-[var(--primary-soft)]",
  );
  backgroundUploadPreview.classList.add("hidden");
  backgroundUploadPreviewImage.removeAttribute("src");
  backgroundUploadPreviewName.textContent = "Selected image";
  backgroundUploadPreviewSource.textContent = "Ready to use";
  backgroundUploadStatus.textContent = "";
  backgroundUploadStatus.classList.remove("text-[#f4a0a5]");
  backgroundUploadStatus.classList.add("text-[var(--muted)]");
  backgroundUploadApply.disabled = true;
}

function setBackgroundUploadStatus(message = "", isError = false) {
  backgroundUploadStatus.textContent = message;
  backgroundUploadStatus.classList.toggle("text-[#f4a0a5]", isError);
  backgroundUploadStatus.classList.toggle("text-[var(--muted)]", !isError);
}

async function openBackgroundUploadDialog() {
  await closeThemeDialog();
  resetBackgroundUploadDialog();
  renderIcons();

  await motion?.openDialog?.(
    backgroundUploadDialog,
    backgroundUploadDialog.firstElementChild,
    {
      duration: 220,
      y: 10,
      scale: 0.97,
    },
  );

  requestAnimationFrame(() => backgroundChooseFile.focus());
}

async function closeBackgroundUploadDialog({
  reopenSettings = false,
} = {}) {
  if (backgroundUploadDialog.open) {
    await motion?.closeDialog?.(
      backgroundUploadDialog,
      backgroundUploadDialog.firstElementChild,
      {
        duration: 170,
        y: 8,
        scale: 0.985,
      },
    );
  }

  resetBackgroundUploadDialog();

  if (reopenSettings) {
    await openThemeDialog();
  } else {
    settingsButton.focus();
  }
}

function readBackgroundImageFile(file, sourceLabel = "Selected from files") {
  if (!file) return;

  if (!String(file.type || "").startsWith("image/")) {
    setBackgroundUploadStatus("請選擇或貼上一張圖片。", true);
    return;
  }

  if (file.size > 25 * 1024 * 1024) {
    setBackgroundUploadStatus("圖片太大，請選擇 25 MB 以下的圖片。", true);
    return;
  }

  const reader = new FileReader();

  reader.onload = () => {
    pendingBackgroundFile = file;
    backgroundUploadPreviewImage.src = String(reader.result || "");
    backgroundUploadPreviewName.textContent =
      file.name || "Pasted image";
    backgroundUploadPreviewSource.textContent = sourceLabel;
    backgroundUploadPreview.classList.remove("hidden");
    void motion?.enter?.(backgroundUploadPreview, {
      duration: 260,
      y: 8,
      scale: 0.985,
    });
    backgroundUploadApply.disabled = false;
    setBackgroundUploadStatus("圖片已準備好，確認預覽後即可套用。");
    renderIcons();
  };

  reader.onerror = () => {
    setBackgroundUploadStatus("無法讀取這張圖片，請換一張再試。", true);
  };

  reader.readAsDataURL(file);
}

function setStatusIcon(kind) {
  const icons = {
    valid:
      '<svg viewBox="0 0 24 24" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"></circle><path d="m8.8 12.2 2.1 2.1 4.5-4.7"></path></svg>',
    busy:
      '<svg viewBox="0 0 24 24" class="h-4 w-4 animate-spin" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"></path></svg>',
    error:
      '<svg viewBox="0 0 24 24" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"></circle><path d="M12 8v5"></path><path d="M12 16.5h.01"></path></svg>',
    login:
      '<svg viewBox="0 0 24 24" class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 17l5-5-5-5"></path><path d="M15 12H4"></path><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4"></path></svg>',
  };

  serverStatusIcon.innerHTML = icons[kind] || icons.login;

  if (kind !== lastStatusIconKind) {
    lastStatusIconKind = kind;
    void motion?.pop?.(serverStatusIcon, { duration: 220 });
  }
}

function setServerStatus(status) {
  const state = status?.status || "error";
  const bridgeActive = Boolean(status?.loginBridge?.active);
  serverLoginBridgeActive = bridgeActive;

  if (busyStatusRecheckTimer && (bridgeActive || state !== "busy")) {
    clearTimeout(busyStatusRecheckTimer);
    busyStatusRecheckTimer = null;
  }

  let label = "需登入";
  let detail = "Server ePortal 尚未登入";
  let iconKind = "login";
  let canLogout = false;

  if (bridgeActive) {
    label = "登入中";
    detail = "ePortal 登入工作階段進行中，點擊可繼續登入";
    iconKind = "busy";
  } else if (state === "busy") {
    label = "使用中";
    detail = "Server ePortal 正在使用中";
    iconKind = "busy";
    if (!busyStatusRecheckTimer) {
      busyStatusRecheckTimer = window.setTimeout(async () => {
        busyStatusRecheckTimer = null;
        try {
          const refreshed = await api("/api/portal-status");
          lastPortalCheckAt = Date.now();
          setServerStatus(refreshed);
        } catch {
          // Leave current status intact if recheck fails.
        }
      }, 4_000);
    }
  } else if (state === "valid") {
    label = "已連線";
    detail = "Server ePortal 已登入";
    iconKind = "valid";
    canLogout = true;
  } else if (state === "error") {
    label = "重試";
    detail = status?.error || "無法檢查 Server ePortal";
    iconKind = "error";
  }

  setStatusIcon(iconKind);

  const rgba = window.NutcTheme?.rgba || ((color) => color);
  let statusColor = "var(--primary)";
  let statusBackground = "var(--primary-soft)";
  let statusBorder = "var(--primary-ring)";

  if (iconKind === "busy") {
    const accent =
      window.NutcTheme?.palette?.()?.[1] || "#e8b86d";
    statusColor = accent;
    statusBackground = rgba(accent, 0.12);
    statusBorder = rgba(accent, 0.34);
  } else if (iconKind === "error") {
    statusColor = "#f4a0a5";
    statusBackground = "rgba(240,113,120,.10)";
    statusBorder = "rgba(240,113,120,.26)";
  } else if (iconKind === "login") {
    statusColor = "var(--muted)";
    statusBackground = "rgba(255,255,255,.055)";
    statusBorder = "rgba(255,255,255,.12)";
  }

  serverStatusIcon.style.color = statusColor;
  serverStatusIcon.style.backgroundColor = statusBackground;
  serverStatusIcon.style.borderColor = statusBorder;

  serverStatusText.textContent = label;
  updateStatusButtonExpansion();
  serverStatusButton.title = detail;
  serverStatusButton.setAttribute("aria-label", detail);

  serverLoginAction.querySelector("span").textContent = bridgeActive
    ? "繼續登入"
    : canLogout
      ? "重新登入"
      : "登入";
  serverLogoutAction.classList.toggle("hidden", !canLogout);
  serverLogoutAction.classList.toggle("flex", canLogout);
}

const TAIPEI_NOW_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Taipei",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function taipeiNowParts() {
  const result = {};
  for (const part of TAIPEI_NOW_FORMATTER.formatToParts(new Date())) {
    if (part.type !== "literal") result[part.type] = part.value;
  }
  return result;
}

function taipeiDayIndex() {
  return {
    Mon: 0,
    Tue: 1,
    Wed: 2,
    Thu: 3,
    Fri: 4,
    Sat: 5,
    Sun: 6,
  }[taipeiNowParts().weekday] ?? 0;
}

function taipeiTodayKey() {
  const parts = taipeiNowParts();
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function taipeiMinutesNow() {
  const parts = taipeiNowParts();
  return Number(parts.hour || 0) * 60 + Number(parts.minute || 0);
}

function taipeiWeekDates() {
  const parts = taipeiNowParts();
  const today = new Date(
    Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      12,
    ),
  );
  const monday = new Date(today);
  monday.setUTCDate(today.getUTCDate() - taipeiDayIndex());

  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(monday);
    date.setUTCDate(monday.getUTCDate() + index);
    return `${String(date.getUTCMonth() + 1).padStart(2, "0")}/${String(
      date.getUTCDate(),
    ).padStart(2, "0")}`;
  });
}

function clockMinutes(value) {
  const match = String(value || "").match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function sameScheduleCourse(left, right) {
  return (
    left?.name === right?.name &&
    left?.teacher === right?.teacher &&
    left?.room === right?.room
  );
}

function scheduleCourseHash(course) {
  const value = [course?.name, course?.teacher, course?.room]
    .filter(Boolean)
    .join("|");

  let hash = 0;
  for (const char of value) {
    hash = (hash * 31 + char.charCodeAt(0)) | 0;
  }
  return Math.abs(hash);
}

function scheduleCourseTheme(course) {
  const palette = window.NutcTheme?.palette?.() || [
    "#f0a8c8",
    "#e8b86d",
    "#51314a",
    "#f07178",
    "#151018",
  ];
  const rgba = window.NutcTheme?.rgba || ((color) => color);
  const usable = [palette[0], palette[1], palette[2]].filter(Boolean);
  const hash = scheduleCourseHash(course);
  const accent = usable[hash % usable.length] || palette[0] || "#f0a8c8";

  return {
    accent,
    background: rgba(accent, 0.12),
    border: rgba(accent, 0.2),
    glow: rgba(accent, 0.1),
  };
}

function weeklyScheduleBlocks(periods) {
  const blocks = [];

  for (let dayIndex = 0; dayIndex < 7; dayIndex += 1) {
    let periodIndex = 0;

    while (periodIndex < periods.length) {
      const course = periods[periodIndex]?.days?.[dayIndex] || {};

      if (!course.name && !course.teacher && !course.room) {
        periodIndex += 1;
        continue;
      }

      let endPeriodIndex = periodIndex;

      while (
        endPeriodIndex + 1 < periods.length &&
        sameScheduleCourse(
          course,
          periods[endPeriodIndex + 1]?.days?.[dayIndex] || {},
        )
      ) {
        endPeriodIndex += 1;
      }

      const startPeriod = periods[periodIndex];
      const endPeriod = periods[endPeriodIndex];
      const [startTime = ""] = String(startPeriod.time || "").split("~");
      const [, endTime = ""] = String(endPeriod.time || "").split("~");

      blocks.push({
        ...course,
        dayIndex,
        startPeriodIndex: periodIndex,
        endPeriodIndex,
        startSlot: startPeriod.slot,
        endSlot: endPeriod.slot,
        startTime,
        endTime,
      });

      periodIndex = endPeriodIndex + 1;
    }
  }

  return blocks;
}

function hasScheduleCourse(course) {
  return Boolean(course?.name || course?.teacher || course?.room);
}

function visibleScheduleAxes(periods) {
  const dayIndices = Array.from({ length: 7 }, (_, index) => index).filter(
    (dayIndex) =>
      periods.some((period) => hasScheduleCourse(period.days?.[dayIndex])),
  );

  const periodIndices = periods
    .map((_, index) => index)
    .filter((periodIndex) =>
      dayIndices.some((dayIndex) =>
        hasScheduleCourse(periods[periodIndex]?.days?.[dayIndex]),
      ),
    );

  return { dayIndices, periodIndices };
}

function setScheduleMessage(message, { kind = "info" } = {}) {
  if (!scheduleGrid) return;

  scheduleGrid.setAttribute("aria-busy", String(kind === "loading"));
  scheduleGrid.replaceChildren();

  const card = document.createElement("div");
  card.className =
    "flex min-h-[180px] items-center justify-center gap-3 px-4 text-center text-sm font-medium text-[var(--muted)]";

  const icon = document.createElement("i");
  icon.dataset.lucide =
    kind === "loading"
      ? "loader-circle"
      : kind === "error"
        ? "circle-alert"
        : kind === "login"
          ? "log-in"
          : "calendar-days";
  icon.className =
    "h-4 w-4 shrink-0 " + (kind === "loading" ? "animate-spin" : "");

  const text = document.createElement("span");
  text.textContent = message;

  card.append(icon, text);
  scheduleGrid.append(card);
  renderIcons();
  document.dispatchEvent(new CustomEvent("nutc:schedule", {
    detail: { kind, message: kind === "loading" ? "載入課表中…" : message },
  }));
}

function renderScheduleGrid() {
  if (!scheduleGrid || !classScheduleData?.periods) return;

  const periods = classScheduleData.periods;
  const blocks = weeklyScheduleBlocks(periods);
  const { dayIndices, periodIndices } = visibleScheduleAxes(periods);

  if (!blocks.length || !dayIndices.length || !periodIndices.length) {
    setScheduleMessage("目前沒有可顯示的課表資料。");
    return;
  }

  const dayLabels = classScheduleData.dayLabels || [
    "週一",
    "週二",
    "週三",
    "週四",
    "週五",
    "週六",
    "週日",
  ];
  const calendarDays = Array.isArray(classScheduleData.calendar?.days)
    ? classScheduleData.calendar.days
    : [];
  const hasCalendarWeek = calendarDays.length === 7 &&
    calendarDays.every((day) => /^\d{4}-\d{2}-\d{2}$/.test(day?.date || ""));
  const dateKeys = hasCalendarWeek
    ? calendarDays.map((day) => day.date)
    : [];
  const currentWeekDates = taipeiWeekDates();
  const weekDates = hasCalendarWeek
    ? dateKeys.map((date) => date.slice(5).replace("-", "/"))
    : currentWeekDates;
  const calendarForDay = (dayIndex) =>
    hasCalendarWeek ? calendarDays[dayIndex] : null;
  const today = hasCalendarWeek
    ? dateKeys.indexOf(taipeiTodayKey())
    : taipeiDayIndex();
  const scheduleHeading = document.querySelector("#scheduleHeading");
  if (scheduleHeading) {
    scheduleHeading.textContent =
      weekDates[0] !== currentWeekDates[0] ? "下週課表" : "本週課表";
  }
  const nowMinutes = taipeiMinutesNow();
  const palette = window.NutcTheme?.palette?.() || ["#f0a8c8"];
  const rgba = window.NutcTheme?.rgba || ((color) => color);
  const primary = palette[0] || "#f0a8c8";
  const dayColumn = new Map(
    dayIndices.map((dayIndex, compactIndex) => [dayIndex, compactIndex + 2]),
  );
  const periodRow = new Map(
    periodIndices.map((periodIndex, compactIndex) => [
      periodIndex,
      compactIndex + 2,
    ]),
  );

  scheduleGrid.setAttribute("aria-busy", "false");
  scheduleGrid.replaceChildren();

  const grid = document.createElement("div");
  // Phones get readable day columns and scroll sideways to today instead of
  // squeezing five days into 55px slivers.
  const narrow = window.matchMedia?.("(max-width: 639px)").matches;
  const fitsWithoutScroll = dayIndices.length <= 5 && !narrow;
  const dayMin = narrow ? 104 : 72;
  // overflow-clip (not hidden) keeps the period column sticky in the scroller.
  grid.className =
    "relative grid w-full overflow-clip";
  grid.style.gridTemplateColumns = fitsWithoutScroll
    ? `clamp(56px, 15%, 76px) repeat(${dayIndices.length}, minmax(0, 1fr))`
    : `56px repeat(${dayIndices.length}, minmax(${dayMin}px, 1fr))`;
  grid.style.minWidth = fitsWithoutScroll
    ? "100%"
    : `${56 + dayIndices.length * dayMin}px`;
  const hasCalendarLabels = dayIndices.some((dayIndex) => calendarForDay(dayIndex)?.label);
  grid.style.gridTemplateRows =
    `${hasCalendarLabels ? "minmax(78px, auto)" : "56px"} repeat(${periodIndices.length}, minmax(58px, auto))`;

  const corner = document.createElement("div");
  corner.className =
    "sticky left-0 z-30 border-b border-r border-white/[.08] bg-[rgba(16,13,19,.94)] backdrop-blur-[18px]";
  corner.style.gridColumn = "1";
  corner.style.gridRow = "1";
  grid.append(corner);

  dayIndices.forEach((dayIndex) => {
    const label = dayLabels[dayIndex];
    const header = document.createElement("div");
    const isToday = dayIndex === today;
    const calendarInfo = calendarForDay(dayIndex);
    header.className =
      "z-20 flex min-w-0 flex-col items-center justify-center border-b border-r border-white/[.08] px-1 py-2 text-center sm:px-2";
    header.style.gridColumn = String(dayColumn.get(dayIndex));
    header.style.gridRow = "1";
    header.style.background = isToday
      ? rgba(primary, 0.22)
      : "rgba(255,255,255,.02)";
    if (isToday) {
      header.style.boxShadow = `inset 0 -2px 0 ${primary}`;
    }

    const day = document.createElement("strong");
    day.className =
      "text-[16px] font-light tracking-[-0.02em] text-[var(--foreground)] sm:text-[22px]";
    day.textContent = String(label).replace("週", "");

    const date = document.createElement("span");
    date.className = isToday
      ? "mt-1 text-[11px] font-semibold text-[var(--foreground)] sm:text-xs"
      : "mt-1 text-[10px] font-medium text-[var(--muted)] sm:text-xs";
    date.textContent = weekDates[dayIndex] || "";

    header.append(day, date);
    if (calendarInfo?.label) {
      const notice = document.createElement("span");
      notice.className = calendarInfo.noClass
        ? "mt-1 max-w-full truncate rounded-[3px] border border-[#f4a0a5]/25 bg-[#f07178]/[.10] px-1.5 py-0.5 text-[9px] font-semibold text-[#f4a0a5]"
        : "mt-1 max-w-full truncate rounded-[3px] border border-[var(--primary-ring)] bg-[var(--primary-soft)] px-1.5 py-0.5 text-[9px] font-semibold text-[var(--primary)]";
      notice.textContent = calendarInfo.noClass
        ? `${calendarInfo.label} · 停課`
        : calendarInfo.label;
      notice.title = `${calendarInfo.label}（${calendarInfo.source === "NUTC" ? "中科大行事曆" : "政府辦公日曆"}）`;
      header.append(notice);
    }
    grid.append(header);
  });

  periodIndices.forEach((periodIndex) => {
    const period = periods[periodIndex];
    const [startTime = "", endTime = ""] = String(period.time || "").split("~");

    const periodLabel = document.createElement("div");
    periodLabel.className =
      "sticky left-0 z-30 flex min-w-0 flex-col items-center justify-center border-b border-r border-white/[.08] bg-[rgba(16,13,19,.94)] px-0.5 text-center backdrop-blur-[18px] sm:px-1";
    periodLabel.style.gridColumn = "1";
    periodLabel.style.gridRow = String(periodRow.get(periodIndex));

    const slot = document.createElement("strong");
    slot.className =
      "text-lg font-light leading-none text-[var(--foreground)] sm:text-xl";
    slot.textContent = period.slot;

    const time = document.createElement("span");
    time.className = "schedule-time";
    time.textContent = startTime;
    periodLabel.title = `第 ${period.slot} 節 ${startTime}–${endTime}`;

    periodLabel.append(slot, time);
    grid.append(periodLabel);

    dayIndices.forEach((dayIndex) => {
      const cell = document.createElement("div");
      cell.className = "border-b border-r border-white/[.08]";
      cell.style.gridColumn = String(dayColumn.get(dayIndex));
      cell.style.gridRow = String(periodRow.get(periodIndex));
      cell.style.background = calendarForDay(dayIndex)?.noClass
        ? rgba(primary, 0.045)
        : dayIndex === today
          ? rgba(primary, 0.06)
          : "rgba(255,255,255,.012)";
      grid.append(cell);
    });
  });

  // The class the top tile points to is outlined here too.
  const nextBlock = blocks.find((block) => block.dayIndex === today &&
    !calendarForDay(block.dayIndex)?.noClass &&
    (clockMinutes(block.startTime) ?? -1) > nowMinutes);

  blocks.forEach((block) => {
    const compactColumn = dayColumn.get(block.dayIndex);
    const compactStartRow = periodRow.get(block.startPeriodIndex);
    const compactEndRow = periodRow.get(block.endPeriodIndex);

    if (!compactColumn || !compactStartRow || !compactEndRow) return;

    const theme = scheduleCourseTheme(block);
    const calendarInfo = calendarForDay(block.dayIndex);
    const startMinutes = clockMinutes(block.startTime);
    const endMinutes = clockMinutes(block.endTime);
    const isNow =
      !calendarInfo?.noClass &&
      block.dayIndex === today &&
      startMinutes !== null &&
      endMinutes !== null &&
      nowMinutes >= startMinutes &&
      nowMinutes <= endMinutes;

    const card = document.createElement("article");
    card.className =
      "z-10 m-[2px] schedule-block flex min-h-0 min-w-0 flex-col justify-start overflow-hidden rounded-[4px] border p-2.5 text-left text-[var(--foreground)] transition-colors duration-150 hover:border-white/[.28] sm:m-[3px] sm:p-3";
    card.style.gridColumn = String(compactColumn);
    card.style.gridRow = `${compactStartRow} / ${compactEndRow + 1}`;
    // The class in progress is the one flooded tile; the rest stay tinted glass.
    card.style.background = isNow ? rgba(primary, 0.82) : theme.background;
    card.style.borderColor = isNow ? primary : theme.border;
    card.style.boxShadow = "none";
    if (isNow) card.style.color = "var(--control-text)";
    const isPast = today >= 0 && (block.dayIndex < today ||
      (block.dayIndex === today && endMinutes !== null && nowMinutes > endMinutes));
    card.style.setProperty("--block-accent", theme.accent);
    if (isNow) card.dataset.state = "now";
    else if (isPast) card.dataset.state = "past";
    else if (block === nextBlock) card.dataset.state = "next";
    card.title = [
      block.name,
      block.room,
      block.teacher,
      `${block.startTime}–${block.endTime}`,
      calendarInfo?.noClass ? `${calendarInfo.label}：依行事曆停課（原課表）` : "",
    ]
      .filter(Boolean)
      .join(" · ");
    if (calendarInfo?.noClass) {
      card.style.opacity = "0.45";
      card.style.filter = "saturate(0.55)";
      card.setAttribute("aria-label", card.title);
    }

    const titleRow = document.createElement("div");
    titleRow.className =
      "flex min-w-0 items-start justify-between gap-1.5";

    const title = document.createElement("strong");
    title.className =
      "min-w-0 line-clamp-3 break-words text-[13px] font-medium leading-5 tracking-[-0.01em] text-inherit sm:text-sm";
    title.textContent = block.name || "未命名課程";

    titleRow.append(title);

    if (isNow) {
      const badge = document.createElement("span");
      badge.className =
        "shrink-0 rounded-[3px] bg-[var(--control-text)] px-1.5 py-0.5 text-[9px] font-semibold text-[var(--primary)]";
      badge.textContent = "現在";
      titleRow.append(badge);
    }

    const meta = document.createElement("span");
    meta.className = "schedule-block-meta";
    meta.textContent = block.room || block.teacher || "";
    if (isNow) meta.style.color = "inherit";

    card.append(titleRow);
    if (meta.textContent) card.append(meta);

    grid.append(card);
  });

  scheduleGrid.append(grid);
  const scroller = scheduleGrid.parentElement;
  const todayColumn = dayIndices.indexOf(today);
  if (!fitsWithoutScroll && scroller && todayColumn > 0) {
    scroller.scrollLeft = todayColumn * dayMin;
  }
  document.dispatchEvent(new CustomEvent("nutc:schedule", {
    detail: {
      blocks,
      today,
      noClassDays: dayIndices.filter((dayIndex) => calendarForDay(dayIndex)?.noClass),
    },
  }));
}

function updateScheduleMeta(data) {
  if (!scheduleMeta) return;

  const fetched = data?.fetchedAt
    ? new Intl.DateTimeFormat("zh-TW", {
        timeZone: "Asia/Taipei",
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(new Date(data.fetchedAt))
    : "";

  const parts = [];
  if (data?.termLabel) parts.push(data.termLabel);
  parts.push(data?.stale ? "顯示快取" : "NUTC AIS");
  if (fetched) parts.push(`更新 ${fetched}`);
  if (data?.calendar?.nationalStatus === "unavailable") {
    parts.push("國定假日資料暫不可用");
  } else if (data?.calendar?.nationalStatus === "stale") {
    parts.push("使用假日資料快取");
  }

  scheduleMeta.textContent = parts.join(" · ");
  scheduleMeta.title = [
    data?.refreshError,
    data?.calendar?.academicSource && "假日：行政院人事總處／中科大 115 學年度行事曆",
  ].filter(Boolean).join(" · ");
}

async function loadClassSchedule({ force = false } = {}) {
  if (!scheduleRefreshButton) return;

  const refreshIcon = scheduleRefreshButton.querySelector("svg");
  scheduleRefreshButton.disabled = true;
  refreshIcon?.classList.add("animate-spin");

  if (!classScheduleData) {
    setScheduleMessage("正在從 AIS 載入課表…", { kind: "loading" });
    scheduleMeta.textContent = "正在連線 NUTC AIS";
  } else {
    scheduleMeta.textContent = "正在更新課表…";
  }

  try {
    const data = await api(
      force ? "/api/class-schedule?refresh=1" : "/api/class-schedule",
    );

    if (!Array.isArray(data?.periods)) {
      throw new Error("AIS 課表資料格式不正確。");
    }

    classScheduleData = data;
    renderScheduleGrid();
    updateScheduleMeta(data);
    hideSessionWarning();
    return true;
  } catch (error) {
    if (isSessionExpiredError(error)) {
      scheduleMeta.textContent = "AIS 登入可能已逾期";
      setScheduleMessage("AIS 連線已逾期，請在上方重新連接 AIS 或登入 ePortal。", {
        kind: "login",
      });
      await handleAisSessionExpiry();
      return false;
    }
    if (classScheduleData) {
      scheduleMeta.textContent = "更新失敗，保留目前課表";
      scheduleMeta.title = error?.message || "";
      renderScheduleGrid();
      return;
    }

    if (error?.status === 401 || error?.code === "EPORTAL_LOGIN_REQUIRED") {
      scheduleMeta.textContent = "需要 Server ePortal 登入";
      setScheduleMessage("請先從右上角登入 Server ePortal，再載入課表。", {
        kind: "login",
      });
    } else if (error?.status === 409) {
      scheduleMeta.textContent = "Server ePortal 使用中";
      setScheduleMessage("Server ePortal 正在執行其他操作，稍後按更新重試。");
    } else {
      scheduleMeta.textContent = "課表載入失敗";
      scheduleMeta.title = error?.message || "";
      setScheduleMessage(error?.message || "無法載入 AIS 課表。", {
        kind: "error",
      });
    }
  } finally {
    scheduleRefreshButton.disabled = false;
    scheduleRefreshButton.querySelector("svg")?.classList.remove("animate-spin");
  }
}

function resetClassScheduleForLoggedOutState() {
  classScheduleData = null;
  scheduleMeta.textContent = "需要 Server ePortal 登入";
  scheduleMeta.title = "";
  setScheduleMessage("請先從右上角登入 Server ePortal，再載入課表。", {
    kind: "login",
  });
}

scheduleRefreshButton?.addEventListener("click", () => {
  void loadClassSchedule({ force: true });
});

// Date labels and holiday annotations must advance even in a tab left open
// across midnight (including when the browser wakes from sleep).
let lastScheduleTaipeiDate = taipeiTodayKey();
function checkScheduleDateRollover() {
  const currentDate = taipeiTodayKey();
  if (currentDate === lastScheduleTaipeiDate || scheduleRefreshButton?.disabled) {
    return;
  }
  lastScheduleTaipeiDate = currentDate;
  if (classScheduleData) void loadClassSchedule();
}

window.setInterval(() => {
  if (!document.hidden) checkScheduleDateRollover();
}, 60_000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) checkScheduleDateRollover();
});

function absenceItemAccent(item, index) {
  const palette = window.NutcTheme?.palette?.() || [
    "#f0a8c8",
    "#e8b86d",
    "#51314a",
    "#f07178",
  ];
  const usable = palette.slice(0, 4).filter(Boolean);
  const source = [
    item?.status,
    item?.course,
    item?.className,
    index,
  ]
    .filter((value) => value !== undefined && value !== null)
    .join("|");

  let hash = 0;
  for (const char of source) {
    hash = (hash * 31 + char.charCodeAt(0)) | 0;
  }

  return legibleAccent(usable[Math.abs(hash) % Math.max(1, usable.length)] || "#f0a8c8");
}

function setAbsenceMessage(message, { kind = "info" } = {}) {
  if (!absenceListContent) return;

  absenceListContent.setAttribute("aria-busy", String(kind === "loading"));
  absenceListContent.replaceChildren();

  const card = document.createElement("div");
  card.className =
    "flex min-h-[150px] items-center justify-center gap-3 px-3 text-center text-sm font-medium text-[var(--muted)]";

  const icon = document.createElement("i");
  icon.dataset.lucide =
    kind === "loading"
      ? "loader-circle"
      : kind === "error"
        ? "circle-alert"
        : kind === "login"
          ? "log-in"
          : "clipboard-list";
  icon.className =
    "h-4 w-4 shrink-0 " + (kind === "loading" ? "animate-spin" : "");

  const text = document.createElement("span");
  text.textContent = message;

  card.append(icon, text);
  absenceListContent.append(card);
  renderIcons();
  document.dispatchEvent(new CustomEvent("nutc:absences", {
    detail: kind === "info"
      ? { total: 0, summary: {} }
      : { kind, message: kind === "loading" ? "載入中…" : message },
  }));
}

function renderAbsenceList() {
  if (!absenceListContent || !absenceListData) return;

  const items = Array.isArray(absenceListData.items)
    ? absenceListData.items
    : [];

  if (!items.length) {
    setAbsenceMessage(
      absenceListData.emptyMessage || "目前沒有缺曠紀錄。",
    );
    return;
  }

  absenceListContent.setAttribute("aria-busy", "false");
  absenceListContent.replaceChildren();

  const summaryEntries = Object.entries(absenceListData.summary || {}).filter(
    ([, count]) => Number(count) > 0,
  );

  // One inline summary line, then hairline-divided rows: no boxes in boxes.
  if (summaryEntries.length) {
    const summary = document.createElement("p");
    summary.className =
      "pb-3 text-xs font-medium leading-5 text-[var(--muted)]";
    summaryEntries.forEach(([label, count], index) => {
      if (index) summary.append(" · ");
      const value = document.createElement("strong");
      value.className = "font-semibold tabular-nums text-[var(--foreground)]";
      value.textContent = String(count);
      summary.append(`${label} `, value);
    });
    absenceListContent.append(summary);
  }

  const list = document.createElement("ul");
  list.className = "divide-y divide-white/[.08] border-t border-white/[.08]";

  items.forEach((item, index) => {
    const accent = absenceItemAccent(item, index);
    const row = document.createElement("li");
    row.className = "py-3";

    const body = document.createElement("div");
    body.className = "min-w-0";

    const course = document.createElement("strong");
    course.className =
      "block break-words text-sm font-semibold leading-5 text-[var(--foreground)]";
    course.textContent = item.course || "未命名課程";

    const meta = document.createElement("p");
    meta.className =
      "mt-0.5 text-[11px] font-medium leading-4 text-[var(--muted)]";
    meta.textContent = [
      item.className,
      item.teacher,
      item.credits,
      item.required,
    ]
      .filter(Boolean)
      .join(" · ");

    body.append(course);
    if (meta.textContent) body.append(meta);

    const statuses = Array.isArray(item.statusLines) && item.statusLines.length
      ? item.statusLines
      : item.status
        ? [item.status]
        : [];

    if (statuses.length) {
      const statusWrap = document.createElement("p");
      statusWrap.className =
        "mt-1.5 flex items-baseline gap-2 text-xs font-medium leading-5 text-[var(--foreground)] [overflow-wrap:anywhere]";
      const dot = document.createElement("span");
      dot.className = "inline-block h-1.5 w-1.5 shrink-0 -translate-y-px rounded-full";
      dot.style.background = accent;
      dot.setAttribute("aria-hidden", "true");
      const statusText = document.createElement("span");
      statusText.className = "min-w-0";
      statusText.textContent = statuses.join(" · ");
      statusWrap.append(dot, statusText);
      body.append(statusWrap);
    }

    row.append(body);
    list.append(row);
  });

  absenceListContent.append(list);
  document.dispatchEvent(new CustomEvent("nutc:absences", {
    detail: { total: items.length, summary: absenceListData.summary || {} },
  }));
}

function updateAbsenceMeta(data) {
  if (!absenceMeta) return;

  const fetched = data?.fetchedAt
    ? new Intl.DateTimeFormat("zh-TW", {
        timeZone: "Asia/Taipei",
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(new Date(data.fetchedAt))
    : "";

  const parts = [];
  if (data?.termLabel) parts.push(data.termLabel);
  parts.push(`${Number(data?.total || 0)} 筆`);
  if (data?.stale) parts.push("顯示快取");
  if (fetched) parts.push(`更新 ${fetched}`);

  absenceMeta.textContent = parts.join(" · ");
  absenceMeta.title = data?.refreshError || "";
}

async function loadAbsenceList({ force = false } = {}) {
  if (!absenceRefreshButton) return;

  const refreshIcon = absenceRefreshButton.querySelector("svg");
  absenceRefreshButton.disabled = true;
  refreshIcon?.classList.add("animate-spin");

  if (!absenceListData) {
    setAbsenceMessage("正在從 AIS 載入缺曠紀錄…", { kind: "loading" });
    absenceMeta.textContent = "正在連線 NUTC AIS";
  } else {
    absenceMeta.textContent = "正在更新缺曠紀錄…";
  }

  try {
    const data = await api(
      force ? "/api/absence-list?refresh=1" : "/api/absence-list",
    );

    if (!Array.isArray(data?.items)) {
      throw new Error("AIS 缺曠資料格式不正確。");
    }

    absenceListData = data;
    renderAbsenceList();
    updateAbsenceMeta(data);
    hideSessionWarning();
  } catch (error) {
    if (isSessionExpiredError(error)) {
      absenceMeta.textContent = "AIS 登入可能已逾期";
      setAbsenceMessage("AIS 連線已逾期，請在上方重新連接 AIS 或登入 ePortal。", {
        kind: "login",
      });
      await handleAisSessionExpiry();
      return;
    }
    if (absenceListData) {
      absenceMeta.textContent = "更新失敗，保留目前紀錄";
      absenceMeta.title = error?.message || "";
      renderAbsenceList();
      return;
    }

    if (error?.status === 401 || error?.code === "EPORTAL_LOGIN_REQUIRED") {
      absenceMeta.textContent = "需要 Server ePortal 登入";
      setAbsenceMessage("請先登入 Server ePortal，再載入缺曠紀錄。", {
        kind: "login",
      });
    } else if (error?.status === 409) {
      absenceMeta.textContent = "Server ePortal 使用中";
      setAbsenceMessage("Server ePortal 正在執行其他操作，稍後按更新重試。");
    } else {
      absenceMeta.textContent = "缺曠紀錄載入失敗";
      absenceMeta.title = error?.message || "";
      setAbsenceMessage(error?.message || "無法載入 AIS 缺曠紀錄。", {
        kind: "error",
      });
    }
  } finally {
    absenceRefreshButton.disabled = false;
    absenceRefreshButton.querySelector("svg")?.classList.remove("animate-spin");
  }
}

function resetAbsenceListForLoggedOutState() {
  absenceListData = null;
  absenceMeta.textContent = "需要 Server ePortal 登入";
  absenceMeta.title = "";
  setAbsenceMessage("請先登入 Server ePortal，再載入缺曠紀錄。", {
    kind: "login",
  });
}

absenceRefreshButton?.addEventListener("click", () => {
  void loadAbsenceList({ force: true });
});

function openModule(module) {
  window.location.assign(module.launchPath);
}

function resolvedPinnedIds(modules) {
  const byId = new Map(modules.map((module) => [module.id, module]));
  if (Array.isArray(pinnedModulesPref)) {
    const valid = pinnedModulesPref.filter((id) => byId.has(id));
    if (valid.length) return valid;
  }
  const defaults = modules
    .filter((module) => module.defaultPinned)
    .map((module) => module.id);
  return defaults.length ? defaults : modules.slice(0, 5).map((module) => module.id);
}

async function savePinnedModules(nextIds) {
  const response = await fetch("/api/preferences/pinned-modules", {
    method: "PUT",
    credentials: "same-origin",
    cache: "no-store",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ pinnedModules: nextIds }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      data.error || `Unable to save pinned systems (${response.status}).`,
    );
  }
  return Array.isArray(data.pinnedModules) ? data.pinnedModules : null;
}

async function toggleModulePin(moduleId) {
  if (savingPinnedModules || !modulesCache.length) return;
  const currentPinned = resolvedPinnedIds(modulesCache);
  const isPinned = currentPinned.includes(moduleId);
  if (isPinned && currentPinned.length <= 1) return;

  const previousPref = Array.isArray(pinnedModulesPref)
    ? [...pinnedModulesPref]
    : null;
  const nextPinned = isPinned
    ? currentPinned.filter((id) => id !== moduleId)
    : [...currentPinned, moduleId];

  savingPinnedModules = true;
  pinnedModulesPref = nextPinned;
  renderModules(modulesCache, { animate: false });

  try {
    pinnedModulesPref = await savePinnedModules(nextPinned);
  } catch (error) {
    console.warn("Could not save pinned systems:", error?.message || error);
    pinnedModulesPref = previousPref;
  } finally {
    savingPinnedModules = false;
    renderModules(modulesCache, { animate: false });
  }
}

function buildModuleNode(module, index, { isPinned, canUnpin }) {
  const button = createDashboardModuleCard({
    accent: moduleAccent(index),
    iconName: module.icon || "route",
    titleText: module.shortName,
    descriptionText: module.description,
  });
  button.setAttribute("aria-label", "開啟 " + module.name);
  button.addEventListener("click", () => openModule(module));

  if (!modulesExpanded) return button;

  const slot = document.createElement("div");
  slot.className = "module-tile-slot";

  const pinButton = document.createElement("button");
  pinButton.type = "button";
  pinButton.className = "module-pin-btn";
  pinButton.setAttribute("aria-pressed", String(isPinned));
  pinButton.disabled = savingPinnedModules || (isPinned && !canUnpin);
  const pinLabel = isPinned
    ? canUnpin
      ? `取消釘選 ${module.shortName}`
      : "至少需保留一個常用系統"
    : `釘選 ${module.shortName} 到常用系統`;
  pinButton.setAttribute("aria-label", pinLabel);
  pinButton.title = pinLabel;

  const pinIcon = document.createElement("i");
  pinIcon.setAttribute("data-lucide", "pin");
  pinIcon.className = "h-3.5 w-3.5";
  pinIcon.setAttribute("aria-hidden", "true");
  pinButton.append(pinIcon);
  pinButton.addEventListener("click", () => {
    void toggleModulePin(module.id);
  });

  slot.append(button, pinButton);
  return slot;
}

function renderModules(modules, { animate = false } = {}) {
  modulesCache = modules;
  moduleGrid.setAttribute("aria-busy", "false");
  moduleGrid.replaceChildren();
  moreModuleGrid?.replaceChildren();

  const indexById = new Map(modules.map((module, index) => [module.id, index]));
  const byId = new Map(modules.map((module) => [module.id, module]));
  const pinnedIds = resolvedPinnedIds(modules);
  const pinnedSet = new Set(pinnedIds);
  const pinnedList = pinnedIds.map((id) => byId.get(id)).filter(Boolean);
  const unpinnedList = modules.filter((module) => !pinnedSet.has(module.id));
  const canUnpin = pinnedList.length > 1;

  moduleSection?.classList.toggle("modules-expanded", modulesExpanded);

  if (toggleAllModules) {
    const hideToggle = modules.length <= 1;
    toggleAllModules.hidden = hideToggle;
    toggleAllModules.classList.toggle("hidden", hideToggle);
    toggleAllModules.classList.toggle("inline-flex", !hideToggle);
    toggleAllModules.setAttribute("aria-expanded", String(modulesExpanded));
    if (toggleAllModulesLabel) {
      toggleAllModulesLabel.textContent = modulesExpanded
        ? unpinnedList.length
          ? "收合"
          : "完成"
        : unpinnedList.length
          ? `顯示全部 (${modules.length})`
          : "編輯釘選";
    }
    if (toggleAllModulesIcon) {
      const glyph = document.createElement("i");
      glyph.setAttribute(
        "data-lucide",
        modulesExpanded ? "chevron-up" : "chevron-down",
      );
      glyph.className = "h-3.5 w-3.5";
      glyph.setAttribute("aria-hidden", "true");
      toggleAllModulesIcon.replaceChildren(glyph);
    }
  }

  pinnedList.forEach((module, fallbackIndex) => {
    const colorIndex = indexById.get(module.id) ?? fallbackIndex;
    moduleGrid.append(
      buildModuleNode(module, colorIndex, { isPinned: true, canUnpin }),
    );
  });

  const showMore = modulesExpanded && unpinnedList.length > 0;
  if (moreModuleGrid) {
    moreModuleGrid.hidden = !showMore;
    moreModuleGrid.classList.toggle("hidden", !showMore);
    if (showMore) {
      unpinnedList.forEach((module, fallbackIndex) => {
        const colorIndex = indexById.get(module.id) ?? fallbackIndex;
        moreModuleGrid.append(
          buildModuleNode(module, colorIndex, { isPinned: false, canUnpin }),
        );
      });
    }
  }

  // Doors appear at rest; tilt and flip are the wall's only motion.
  renderIcons();
}

toggleAllModules?.addEventListener("click", () => {
  if (!modulesCache.length) return;
  modulesExpanded = !modulesExpanded;
  renderModules(modulesCache, { animate: false });
});

// Shortcuts only navigate in the user's own browser; the server never fetches them.
function safeCustomLinkUrl(raw) {
  try {
    const url = new URL(raw);
    return ["https:", "http:"].includes(url.protocol) &&
      url.hostname && !url.username && !url.password
      ? url.href
      : "";
  } catch {
    return "";
  }
}

function renderCustomLinks() {
  if (!customLinksGrid) return;
  customLinksGrid.replaceChildren();
  const pinned = customLinksCache.filter((link) =>
    link.pinned && safeCustomLinkUrl(link.url),
  );

  if (!pinned.length) {
    const empty = document.createElement("p");
    empty.className = "rounded-[6px] border border-dashed border-white/[.12] bg-white/[.025] p-4 text-sm text-[var(--muted)] col-span-full";
    empty.textContent = "尚未釘選捷徑。點選「新增 / 管理捷徑」加入常用網頁。";
    customLinksGrid.append(empty);
    return;
  }

  pinned.forEach((link, index) => {
    const href = safeCustomLinkUrl(link.url);
    const card = createDashboardModuleCard({
      tag: "a",
      accent: moduleAccent(index + modulesCache.length),
      iconName: "link-2",
      titleText: link.title,
      descriptionText: new URL(href).hostname,
      trailingIcon: "external-link",
    });
    card.href = href;
    card.target = "_blank";
    card.rel = "noopener noreferrer";
    card.referrerPolicy = "no-referrer";
    card.setAttribute("aria-label", "開啟自訂捷徑：" + link.title + "（新分頁）");
    customLinksGrid.append(card);
  });

  renderIcons();
}

function setCustomLinkStatus(message = "", error = false) {
  customLinkStatus.textContent = message;
  customLinkStatus.classList.toggle("text-[#f4a0a5]", error);
  customLinkStatus.classList.toggle("text-[var(--muted)]", !error);
}

function resetCustomLinkForm() {
  editingCustomLinkId = null;
  customLinkForm.reset();
  customLinkPinned.checked = true;
  customLinkSave.textContent = "新增捷徑";
  customLinkCancelEdit.classList.add("hidden");
}

function customLinkAction(label, handler, { tone = "neutral", icon = "" } = {}) {
  const button = document.createElement("button");
  button.type = "button";
  button.disabled = customLinkBusy;
  // Deleting keeps its red so it never looks like Save.
  button.className =
    (tone === "danger" ? "custom-link-control custom-link-control--danger" : "portal-button") +
    " inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-[5px] px-3 text-xs font-semibold";

  if (icon) {
    const pictogram = document.createElement("i");
    pictogram.setAttribute("data-lucide", icon);
    pictogram.className = "h-3.5 w-3.5 shrink-0";
    pictogram.setAttribute("aria-hidden", "true");
    button.append(pictogram);
  }

  const text = document.createElement("span");
  text.textContent = label;
  button.append(text);
  button.addEventListener("click", handler);
  return button;
}

function renderCustomLinksManager() {
  if (!customLinksManager) return;
  customLinksManager.replaceChildren();
  if (!customLinksCache.length) {
    const empty = document.createElement("p");
    empty.className = "rounded-[5px] bg-white/[.035] p-3 text-sm text-[var(--muted)]";
    empty.textContent = "尚無自訂捷徑（最多 30 個）。";
    customLinksManager.append(empty);
    return;
  }

  for (const link of customLinksCache) {
    const row = document.createElement("div");
    row.className = "custom-link-item rounded-[5px] border border-white/[.12] bg-white/[.055] p-3";

    const details = document.createElement("div");
    details.className = "custom-link-details";
    const name = document.createElement("strong");
    name.className = "block truncate text-sm font-semibold";
    name.textContent = link.title;
    const url = document.createElement("p");
    url.className = "mt-1 truncate text-xs text-[var(--muted)]";
    url.textContent = link.url;
    url.title = link.url;
    details.append(name, url);

    const actions = document.createElement("div");
    actions.className = "custom-link-actions";
    actions.append(
      customLinkAction(link.pinned ? "取消釘選" : "釘選", () => {
        void mutateCustomLink("PATCH", link.id, { pinned: !link.pinned });
      }, { tone: "accent", icon: link.pinned ? "pin-off" : "pin" }),
      customLinkAction("編輯", () => {
        editingCustomLinkId = link.id;
        customLinkTitle.value = link.title;
        customLinkUrl.value = link.url;
        customLinkPinned.checked = link.pinned;
        customLinkSave.textContent = "儲存修改";
        customLinkCancelEdit.classList.remove("hidden");
        setCustomLinkStatus("");
        customLinkTitle.focus();
      }, { icon: "pencil" }),
      customLinkAction("刪除", () => {
        if (window.confirm("確定刪除「" + link.title + "」嗎？")) {
          void mutateCustomLink("DELETE", link.id);
        }
      }, { tone: "danger", icon: "trash-2" }),
    );
    row.append(details, actions);
    customLinksManager.append(row);
  }
  renderIcons();
}

async function mutateCustomLink(method, id = "", body = null) {
  if (customLinkBusy) return false;
  customLinkBusy = true;
  customLinkSave.disabled = true;
  renderCustomLinksManager();
  setCustomLinkStatus("正在儲存…");

  try {
    const urlPath = "/api/preferences/custom-links" +
      (id ? "/" + encodeURIComponent(id) : "");
    const response = await fetch(urlPath, {
      method,
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        Accept: "application/json",
        ...(body === null ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === null ? {} : { body: JSON.stringify(body) }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.error || "儲存失敗（" + response.status + "）");
    }
    customLinksCache = Array.isArray(data.customLinks) ? data.customLinks : [];
    renderCustomLinks();
    if (method === "POST" ||
        (method === "PATCH" && body && Object.hasOwn(body, "title")) ||
        (method === "DELETE" && id === editingCustomLinkId)) {
      resetCustomLinkForm();
    } else if (method === "PATCH" && id === editingCustomLinkId &&
               body && Object.hasOwn(body, "pinned")) {
      customLinkPinned.checked = body.pinned;
    }
    setCustomLinkStatus("已儲存，釘選的捷徑會顯示在首頁。");
    return true;
  } catch (error) {
    setCustomLinkStatus(error?.message || "無法儲存捷徑。", true);
    return false;
  } finally {
    customLinkBusy = false;
    customLinkSave.disabled = false;
    renderCustomLinksManager();
  }
}

// Event delegation works for both the HTML fallback button and the
// shadcn/React button that replaces it once the UI bundle mounts.
document.addEventListener("click", (event) => {
  if (!event.target.closest("#manageCustomLinks")) return;
  setCustomLinkStatus("");
  resetCustomLinkForm();
  renderCustomLinksManager();
  customLinksDialog.showModal();
  customLinksDialog.scrollLeft = 0;
  customLinkTitle.focus({ preventScroll: true });
});
customLinksClose?.addEventListener("click", () => customLinksDialog.close());
if (customLinksDialog && !("closedBy" in HTMLDialogElement.prototype)) {
  const outside = (event) => {
    const rect = customLinksDialog.getBoundingClientRect();
    return (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    );
  };
  let pressedOutside = false;
  customLinksDialog.addEventListener("pointerdown", (event) => {
    pressedOutside = outside(event);
  });
  customLinksDialog.addEventListener("pointerup", (event) => {
    if (pressedOutside && outside(event)) customLinksDialog.close();
  });
}
customLinksDialog?.addEventListener("close", () => resetCustomLinkForm());
customLinkCancelEdit?.addEventListener("click", () => {
  resetCustomLinkForm();
  setCustomLinkStatus("");
});

customLinkForm?.addEventListener("submit", (event) => {
  event.preventDefault();
  const url = customLinkUrl.value.trim();
  if (!safeCustomLinkUrl(url)) {
    setCustomLinkStatus("請輸入有效的 http:// 或 https:// 網址（不可包含帳密）。", true);
    customLinkUrl.focus();
    return;
  }
  const body = {
    title: customLinkTitle.value.trim(),
    url,
    pinned: customLinkPinned.checked,
  };
  void mutateCustomLink(editingCustomLinkId ? "PATCH" : "POST", editingCustomLinkId || "", body);
});

function showLoadError(message) {
  moduleGrid.replaceChildren();

  const card = document.createElement("div");
  card.className =
    "rounded-[8px] border border-white/[.12] bg-[rgba(12,10,14,.34)] p-4 text-sm font-medium text-[var(--muted)] shadow-sm backdrop-blur-[18px] backdrop-saturate-[170%]";
  card.textContent = message || "校務系統載入失敗。";
  moduleGrid.append(card);
}

function setStatusButtonExpanded(expanded) {
  const next = String(expanded);
  if (serverStatusButton.dataset.statusExpanded === next) return;
  serverStatusButton.dataset.statusExpanded = next;

  serverStatusButton.classList.toggle("gap-2", expanded);
  serverStatusButton.classList.toggle("px-2.5", expanded);
  serverStatusButton.classList.toggle("pr-3", expanded);
  serverStatusButton.classList.toggle("gap-0", !expanded);
  serverStatusButton.classList.toggle("px-1.5", !expanded);

  serverStatusText.classList.toggle("max-w-[8rem]", expanded);
  serverStatusText.classList.toggle("opacity-100", expanded);
  serverStatusText.classList.toggle("max-w-0", !expanded);
  serverStatusText.classList.toggle("opacity-0", !expanded);

  serverStatusChevron.classList.toggle("w-4", expanded);
  serverStatusChevron.classList.toggle("opacity-100", expanded);
  serverStatusChevron.classList.toggle("ml-0.5", expanded);
  serverStatusChevron.classList.toggle("w-0", !expanded);
  serverStatusChevron.classList.toggle("opacity-0", !expanded);
  serverStatusChevron.classList.toggle("ml-0", !expanded);
}

function statusButtonHasRoom() {
  if (!portalHeader || !portalIdentity || !portalActions) return false;

  const headerWidth = portalHeader.getBoundingClientRect().width;
  const settingsWidth = settingsButton.getBoundingClientRect().width;
  const avatarWidth = accountAvatarButton.getBoundingClientRect().width;
  const identityText = portalIdentity.querySelector("div");
  const identityTextWidth = Math.min(
    330,
    Math.max(150, identityText?.scrollWidth || 150),
  );
  const identityNeeded = avatarWidth + 12 + identityTextWidth;

  const statusNeeded =
    28 +
    Math.min(128, Math.max(38, serverStatusText.scrollWidth)) +
    16 +
    16 +
    22;

  const outerGap = window.innerWidth >= 640 ? 12 : 8;
  const actionGap = 8;

  return (
    headerWidth >=
    identityNeeded +
      outerGap +
      statusNeeded +
      actionGap +
      settingsWidth
  );
}

function updateStatusButtonExpansion() {
  const menuOpen =
    serverStatusButton.getAttribute("aria-expanded") === "true";
  const forced =
    statusPointerInside ||
    statusFocusInside ||
    menuOpen;

  setStatusButtonExpanded(forced || statusButtonHasRoom());
}

function setFloatingMenuOpen(button, panel, open) {
  button.setAttribute("aria-expanded", String(open));
  panel.setAttribute("aria-hidden", String(!open));

  panel.classList.toggle("pointer-events-none", !open);
  panel.classList.toggle("invisible", !open);
  panel.classList.toggle("opacity-0", !open);
  panel.classList.toggle("-translate-y-2", !open);
  panel.classList.toggle("scale-[.97]", !open);

  panel.classList.toggle("pointer-events-auto", open);
  panel.classList.toggle("visible", open);
  panel.classList.toggle("opacity-100", open);
  panel.classList.toggle("translate-y-0", open);
  panel.classList.toggle("scale-100", open);
}

function setServerMenuOpen(open) {
  serverStatusChevron.classList.toggle("rotate-180", open);
  setFloatingMenuOpen(serverStatusButton, serverStatusMenu, open);
  updateStatusButtonExpansion();
}

serverStatusButton.addEventListener("pointerenter", () => {
  statusPointerInside = true;
  updateStatusButtonExpansion();
});

serverStatusButton.addEventListener("pointerleave", () => {
  statusPointerInside = false;
  updateStatusButtonExpansion();
});

serverStatusButton.addEventListener("focusin", () => {
  statusFocusInside = true;
  updateStatusButtonExpansion();
});

serverStatusButton.addEventListener("focusout", () => {
  statusFocusInside = false;
  requestAnimationFrame(updateStatusButtonExpansion);
});

serverStatusButton.addEventListener("click", (event) => {
  event.stopPropagation();
  setServerMenuOpen(
    serverStatusButton.getAttribute("aria-expanded") !== "true",
  );
});

settingsButton.addEventListener("click", () => {
  void motion?.emphasize?.(settingsButton, { duration: 180 });
  void openThemeDialog();
});

accountAvatarButton.addEventListener("click", () => {
  void motion?.emphasize?.(accountAvatarButton, { duration: 180 });
  void openAccountDialog();
});

accountSettingsAction.addEventListener("click", () => {
  void openAccountDialog();
});

accountDialogClose.addEventListener("click", () => {
  void closeAccountDialog();
});

accountSettingsCancel.addEventListener("click", () => {
  void closeAccountDialog();
});

accountDialog.addEventListener("cancel", (event) => {
  event.preventDefault();
  void closeAccountDialog();
});

accountDialog.addEventListener("click", (event) => {
  if (event.target === accountDialog) {
    void closeAccountDialog();
  }
});

accountAvatarChoose.addEventListener("click", () => {
  accountAvatarInput.value = "";
  accountAvatarInput.click();
});

accountAvatarInput.addEventListener("change", (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  void readAccountAvatarFile(file);
});

accountAvatarRemove.addEventListener("click", () => {
  stagedAccountAvatar = "";
  stagedAccountAvatarChanged = true;
  setAccountPreview("");
  setAccountSettingsStatus("帳號圖片會在儲存後移除。");
});

accountSettingsSave.addEventListener("click", async () => {
  const username = accountUsername.value.trim();

  if (!username) {
    setAccountSettingsStatus("請輸入 Username。", true);
    accountUsername.focus();
    return;
  }

  accountSettingsSave.disabled = true;
  accountAvatarChoose.disabled = true;
  setAccountSettingsStatus("正在儲存到 Server…");

  try {
    const account = await saveServerAccountProfile({
      username,
      avatarDataUrl: stagedAccountAvatar,
      includeAvatar: stagedAccountAvatarChanged,
    });

    currentAccountProfile = {
      initialized: true,
      username: account.username?.trim() || "User",
      avatarUrl: account.avatarUrl || "",
    };

    writeLocal(accountNameKey, "");
    writeLocal(accountAvatarKey, "");
    applyAccountProfile();
    setAccountSettingsStatus("已儲存到 Server。");
    await motion?.emphasize?.(accountSettingsSave, { duration: 180 });
    await closeAccountDialog();
  } catch (error) {
    setAccountSettingsStatus(
      "儲存失敗：" + (error?.message || String(error)),
      true,
    );
  } finally {
    accountSettingsSave.disabled = false;
    accountAvatarChoose.disabled = false;
  }
});

serverLoginAction.addEventListener("click", () => {
  if (serverLoginBridgeActive) {
    window.location.assign("/server-login/");
    return;
  }
  // This control explicitly says re-login. Do not silently reuse a valid
  // server session and bounce straight back to the dashboard.
  window.location.assign("/server-login/?force=1");
});

window.addEventListener("pagehide", () => {
  if (busyStatusRecheckTimer) {
    clearTimeout(busyStatusRecheckTimer);
    busyStatusRecheckTimer = null;
  }
});

themeDialogClose.addEventListener("click", () => {
  void closeThemeDialog();
});

themeDialog.addEventListener("click", (event) => {
  if (event.target === themeDialog) {
    void closeThemeDialog();
  }
});

themeDialog.addEventListener("cancel", (event) => {
  event.preventDefault();
  void closeThemeDialog();
});

themeColorfulness.addEventListener("input", () => {
  if (!stagedThemeSettings) return;
  stagedThemeSettings.colorfulness = Number(themeColorfulness.value);
  renderThemePreview();
});

themeBrightness.addEventListener("input", () => {
  if (!stagedThemeSettings) return;
  stagedThemeSettings.brightness = Number(themeBrightness.value);
  renderThemePreview();
});

backgroundBrightness.addEventListener("input", () => {
  if (!stagedThemeSettings) return;
  stagedThemeSettings.backgroundBrightness = Number(backgroundBrightness.value);
  backgroundBrightnessValue.value = backgroundBrightness.value + "%";
  syncSettingsSlider(backgroundBrightness);
  syncSettingsSummaries();
  window.NutcTheme.previewBackground(stagedThemeSettings);
});

backgroundBlur.addEventListener("input", () => {
  if (!stagedThemeSettings) return;
  stagedThemeSettings.backgroundBlur = Number(backgroundBlur.value);
  backgroundBlurValue.value = backgroundBlur.value + "%";
  syncSettingsSlider(backgroundBlur);
  syncSettingsSummaries();
  window.NutcTheme.previewBackground(stagedThemeSettings);
});

themeReset.addEventListener("click", () => {
  stagedThemeSettings = {
    ...window.NutcTheme.defaultSettings(),
  };
  stagedHitokotoSettings = normalizeHitokotoSettings();
  renderHitokotoSettings();
  renderThemePreview({ animate: true });
  window.NutcTheme.previewBackground(stagedThemeSettings);
});

themeApply.addEventListener("click", async () => {
  if (!stagedThemeSettings || themeApply.disabled) return;

  setAcademicProgramMenuOpen(false);
  setHitokotoLanguageMenuOpen(false);
  themeApply.disabled = true;
  academicProgramSelect.disabled = true;
  academicProgramStatus.textContent = "";
  try {
    if (stagedAcademicProgram !== currentAcademicProgram) {
      const response = await fetch("/api/preferences/academic-program", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ academicProgram: stagedAcademicProgram }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || `儲存學制失敗（${response.status}）`);
      }

      currentAcademicProgram = data.academicProgram;
      if (classScheduleData) {
        // Re-fetch the calendar for the displayed school week, not the
        // unshifted current week returned by the preference endpoint.
        void loadClassSchedule();
      }
    }

    if (stagedHitokotoSettings.enabled !== currentHitokotoSettings.enabled ||
        stagedHitokotoSettings.language !== currentHitokotoSettings.language ||
        stagedHitokotoSettings.showSpeaker !== currentHitokotoSettings.showSpeaker ||
        stagedHitokotoSettings.showSource !== currentHitokotoSettings.showSource) {
      const response = await fetch("/api/preferences/hitokoto", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(stagedHitokotoSettings),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || `儲存語錄設定失敗（${response.status}）`);
      }
      currentHitokotoSettings = normalizeHitokotoSettings(data.hitokoto);
      void hitokotoWidget.applySettings(currentHitokotoSettings);
    }

    window.NutcTheme.applySettings(stagedThemeSettings);
    syncThemeMenu();
    await closeThemeDialog();
  } catch (error) {
    academicProgramStatus.textContent =
      "設定儲存失敗：" + (error?.message || String(error));
    academicProgramStatus.classList.remove("text-[var(--muted)]");
    academicProgramStatus.classList.add("text-[#f4a0a5]");
  } finally {
    themeApply.disabled = false;
    academicProgramSelect.disabled = false;
  }
});

backgroundAction.addEventListener("click", () => {
  void openBackgroundUploadDialog();
});

backgroundChooseFile.addEventListener("click", () => {
  backgroundInput.value = "";
  backgroundInput.click();
});

backgroundInput.addEventListener("change", (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  readBackgroundImageFile(file, "從檔案選擇");
});

["dragenter", "dragover"].forEach((eventName) => {
  backgroundDropzone.addEventListener(eventName, (event) => {
    event.preventDefault();
    event.stopPropagation();
    backgroundDropzone.classList.add(
      "border-[var(--primary)]",
      "bg-[var(--primary-soft)]",
    );
  });
});

["dragleave", "drop"].forEach((eventName) => {
  backgroundDropzone.addEventListener(eventName, (event) => {
    event.preventDefault();
    event.stopPropagation();
    backgroundDropzone.classList.remove(
      "border-[var(--primary)]",
      "bg-[var(--primary-soft)]",
    );
  });
});

backgroundDropzone.addEventListener("drop", (event) => {
  const file = [...(event.dataTransfer?.files || [])].find((entry) =>
    String(entry.type || "").startsWith("image/"),
  );

  if (!file) {
    setBackgroundUploadStatus("請拖曳圖片檔案到這裡。", true);
    return;
  }

  readBackgroundImageFile(file, "拖曳到上傳視窗");
});

backgroundUploadDialog.addEventListener("paste", (event) => {
  const items = [...(event.clipboardData?.items || [])];
  const imageItem = items.find((item) =>
    String(item.type || "").startsWith("image/"),
  );
  const file = imageItem?.getAsFile();

  if (!file) {
    setBackgroundUploadStatus("剪貼簿裡沒有圖片。", true);
    return;
  }

  event.preventDefault();
  readBackgroundImageFile(file, "從剪貼簿貼上");
});

backgroundUploadApply.addEventListener("click", async () => {
  if (!pendingBackgroundFile) return;

  backgroundUploadApply.disabled = true;
  backgroundChooseFile.disabled = true;
  setBackgroundUploadStatus("正在處理並套用背景…");

  try {
    await window.NutcTheme.setBackgroundFile(pendingBackgroundFile);
    syncThemeMenu();
    void motion?.fade?.(portalBackdrop, {
      duration: 320,
      from: 0.55,
      to: 1,
    });
    await closeBackgroundUploadDialog({ reopenSettings: true });
  } catch (error) {
    backgroundUploadApply.disabled = false;
    setBackgroundUploadStatus(
      "無法套用背景：" + (error?.message || String(error)),
      true,
    );
  } finally {
    backgroundChooseFile.disabled = false;
  }
});

backgroundUploadClose.addEventListener("click", () => {
  void closeBackgroundUploadDialog({ reopenSettings: true });
});

backgroundUploadCancel.addEventListener("click", () => {
  void closeBackgroundUploadDialog({ reopenSettings: true });
});

backgroundUploadDialog.addEventListener("cancel", (event) => {
  event.preventDefault();
  void closeBackgroundUploadDialog({ reopenSettings: true });
});

backgroundUploadDialog.addEventListener("click", (event) => {
  if (event.target !== backgroundUploadDialog) return;
  void closeBackgroundUploadDialog({ reopenSettings: true });
});

clearBackgroundAction.addEventListener("click", async () => {
  clearBackgroundAction.disabled = true;

  try {
    await window.NutcTheme.clearBackground();
    syncThemeMenu();
    void motion?.fade?.(portalBackdrop, {
      duration: 280,
      from: 0.55,
      to: 1,
    });
  } catch (error) {
    console.error("Could not clear server background:", error);
  } finally {
    clearBackgroundAction.disabled = false;
  }
});

function setDebugRestartStatus(message, isError = false) {
  debugRestartStatus.textContent = message;
  debugRestartStatus.classList.toggle("text-[#f4a0a5]", isError);
  debugRestartStatus.classList.toggle("text-[var(--muted)]", !isError);
}

async function waitForServerRestart(previousInstanceId) {
  const deadline = Date.now() + 15_000;

  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 450));

    try {
      const response = await fetch("/api/server/status", {
        credentials: "same-origin",
        cache: "no-store",
        headers: { Accept: "application/json" },
      });

      if (!response.ok) continue;

      const status = await response.json();

      if (
        status.instanceId &&
        status.instanceId !== previousInstanceId
      ) {
        return true;
      }
    } catch {
      // Temporary failures are expected while the server restarts.
    }
  }

  return false;
}

debugRestartServer.addEventListener("click", async () => {
  if (debugRestartServer.disabled) return;

  debugRestartServer.disabled = true;
  debugRestartIcon.classList.add("animate-spin");
  setDebugRestartStatus("正在重新啟動 Server…");

  try {
    const before = await api("/api/server/status");

    const response = await fetch("/api/debug/restart", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/json" },
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(
        data.error || `Restart failed (${response.status})`,
      );
    }

    const restarted = await waitForServerRestart(before.instanceId);

    if (!restarted) {
      throw new Error("Server 沒有在 15 秒內重新上線。");
    }

    setDebugRestartStatus("Server 已重新啟動，正在重新載入…");
    await motion?.emphasize?.(debugRestartServer, {
      duration: 180,
    });

    window.location.reload();
  } catch (error) {
    debugRestartServer.disabled = false;
    debugRestartIcon.classList.remove("animate-spin");
    setDebugRestartStatus(
      "重新啟動失敗：" + (error?.message || String(error)),
      true,
    );
  }
});

// Async updates may run for minutes (dependency install + a staged Vite build).
// Poll a small status endpoint instead of holding one HTTP request open.
// The session is complete only after a NEW server instance is reachable.
async function waitForUpdateAndRestart(previousInstanceId, operationId) {
  const deadline = Date.now() + 8 * 60_000;
  let lastStage = "";

  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 850));
    const controller = new AbortController();
    const requestTimeout = window.setTimeout(() => controller.abort(), 6_000);
    try {
      const response = await fetch("/api/debug/update/status", {
        credentials: "same-origin",
        cache: "no-store",
        signal: controller.signal,
        headers: { Accept: "application/json" },
      });
      if (!response.ok) {
        if ([401, 403].includes(response.status)) {
          throw new Error("登入憑證已失效，請重新驗證管理權限。");
        }
        continue;
      }

      const state = await response.json();
      if (state.instanceId && state.instanceId !== previousInstanceId) {
        return state.instanceId;
      }
      if (state.id !== operationId) {
        // Another tab cannot complete or overwrite this operation.
        throw new Error("更新狀態已被另一項操作取代，請重新整理頁面。");
      }
      if (state.state === "error") {
        throw new Error(state.detail || "前端編譯或發佈失敗。");
      }
      if (state.stage !== lastStage || state.detail) {
        const message = state.detail || "正在更新 Server…";
        debugUpdateStatus.textContent = message;
        const bannerText = document.querySelector("#autoUpdateBannerText");
        if (bannerText) bannerText.textContent = message;
        lastStage = state.stage;
      }
    } catch (error) {
      // A connection reset is normal during restart. Don't swallow actual
      // update failures, expired access, or an operation ID mismatch.
      if (error instanceof TypeError || error?.name === "AbortError") continue;
      throw error;
    } finally {
      window.clearTimeout(requestTimeout);
    }
  }

  throw new Error("更新後的 Server 尚未重新上線，請檢查服務紀錄。");
}

async function trackUpdateAndReload(
  previousInstanceId,
  operationId,
  { initialDetail = "正在啟動更新與前端重建…", showBanner = false } = {},
) {
  const banner = document.querySelector("#autoUpdateBanner");
  const bannerText = document.querySelector("#autoUpdateBannerText");

  debugUpdateServer.disabled = true;
  debugRestartServer.disabled = true;
  debugUpdateIcon.classList.add("animate-spin");
  debugUpdateStatus.textContent = initialDetail;
  debugUpdateStatus.classList.remove("text-[#f4a0a5]");
  debugUpdateStatus.classList.add("text-[var(--muted)]");
  if (showBanner && banner && bannerText) {
    bannerText.textContent = initialDetail;
    banner.classList.remove("hidden");
    banner.classList.add("inline-flex");
  }

  try {
    const newInstanceId = await waitForUpdateAndRestart(previousInstanceId, operationId);
    const doneMessage = "前端檔案已更新，正在載入最新版…";
    debugUpdateStatus.textContent = doneMessage;
    if (bannerText) bannerText.textContent = doneMessage;
    // A new URL forces the mobile browser and its reverse proxy to retrieve
    // fresh HTML. Server also marks JS/CSS/HTML no-store.
    const target = new URL(window.location.href);
    target.searchParams.set("build", newInstanceId);
    window.location.replace(target.toString());
  } catch (error) {
    debugUpdateServer.disabled = false;
    debugRestartServer.disabled = false;
    debugUpdateIcon.classList.remove("animate-spin");
    debugUpdateStatus.textContent =
      "更新失敗：" + (error?.message || String(error));
    debugUpdateStatus.classList.remove("text-[var(--muted)]");
    debugUpdateStatus.classList.add("text-[#f4a0a5]");
    if (banner) {
      banner.classList.remove("inline-flex");
      banner.classList.add("hidden");
    }
  }
}

debugUpdateServer?.addEventListener("click", async () => {
  if (debugUpdateServer.disabled) return;

  debugUpdateServer.disabled = true;
  debugRestartServer.disabled = true;
  debugUpdateIcon.classList.add("animate-spin");
  debugUpdateStatus.textContent = "正在啟動更新與前端重建…";
  debugUpdateStatus.classList.remove("text-[#f4a0a5]");
  debugUpdateStatus.classList.add("text-[var(--muted)]");

  try {
    const before = await api("/api/server/status");
    const response = await fetch("/api/debug/update", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(data.error || "無法開始更新 (" + response.status + ")。");
    }
    if (!data.id) throw new Error("Server 未回傳更新工作 ID。");

    await trackUpdateAndReload(before.instanceId, data.id, {
      initialDetail: data.detail || "正在啟動更新與前端重建…",
    });
  } catch (error) {
    debugUpdateServer.disabled = false;
    debugRestartServer.disabled = false;
    debugUpdateIcon.classList.remove("animate-spin");
    debugUpdateStatus.textContent =
      "更新失敗：" + (error?.message || String(error));
    debugUpdateStatus.classList.remove("text-[var(--muted)]");
    debugUpdateStatus.classList.add("text-[#f4a0a5]");
  }
});

async function checkAutoServerUpdate() {
  try {
    const currentBuild = new URLSearchParams(window.location.search).get("build") || "";
    const qs = currentBuild ? `?build=${encodeURIComponent(currentBuild)}` : "";
    const response = await fetch(`/api/debug/update/auto${qs}`, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    if (!response.ok) return;
    const data = await response.json().catch(() => null);
    if (!data?.id || !data?.instanceId) return;
    if (data.state !== "running" && data.state !== "restarting") return;
    if (debugUpdateServer?.disabled) return;

    await trackUpdateAndReload(data.instanceId, data.id, {
      initialDetail: data.detail || "偵測到新版本，正在更新 Server…",
      showBanner: true,
    });
  } catch {
    // Background F5 check must fail silently offline.
  }
}
serverLogoutAction.addEventListener("click", async () => {
  if (serverLogoutAction.disabled) return;

  serverLogoutAction.disabled = true;
  serverLogoutAction.querySelector("span").textContent = "登出中…";

  try {
    const response = await fetch("/api/portal-logout", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/json" },
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(data.error || `Logout failed (${response.status})`);
    }

    setServerStatus({
      status: data.status || "needs-login",
      loginBridge: { active: false },
    });
    resetClassScheduleForLoggedOutState();
    resetAbsenceListForLoggedOutState();
    setServerMenuOpen(false);
  } catch (error) {
    console.error("Server ePortal logout failed:", error);
    serverStatusButton.title = error.message;
  } finally {
    serverLogoutAction.disabled = false;
    serverLogoutAction.querySelector("span").textContent = "登出";
  }
});

document.addEventListener("click", (event) => {
  if (!event.target.closest("#serverMenu")) {
    setServerMenuOpen(false);
  }
});

document.addEventListener("keydown", (event) => {
  if (
    event.key === "Escape" &&
    !themeDialog.open &&
    !backgroundUploadDialog.open &&
    !accountDialog.open
  ) {
    setServerMenuOpen(false);
    serverStatusButton.focus();
  }
});

// Also check when returning to an existing tab. A backgrounded dashboard can
// outlive the ePortal session, and BFCache navigation skips regular startup.
let portalReturnCheckInFlight = false;
async function checkPortalWhenReturning() {
  if (document.hidden || portalReturnCheckInFlight ||
      !lastPortalCheckAt || Date.now() - lastPortalCheckAt < 60_000) {
    return;
  }

  portalReturnCheckInFlight = true;
  lastPortalCheckAt = Date.now();
  try {
    const status = await api("/api/portal-status");
    setServerStatus(status);
    if (startAutomaticLogin(status)) return;
    if (status.status === "valid" && !scheduleRefreshButton.disabled) {
      const validSchedule = await loadClassSchedule({ force: true });
      if (validSchedule !== false && !absenceRefreshButton.disabled) {
        await loadAbsenceList();
      }
    }
  } catch (error) {
    console.warn("Could not re-check ePortal session:", error?.message || error);
  } finally {
    portalReturnCheckInFlight = false;
  }
}

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) void checkPortalWhenReturning();
});
window.addEventListener("pageshow", (event) => {
  if (event.persisted) void checkPortalWhenReturning();
});

let lastThemePaletteSignature = "";
window.addEventListener("nutc-theme-change", (event) => {
  syncThemeMenu();
  const nextPalette = event?.detail?.palette;
  const signature = Array.isArray(nextPalette) ? nextPalette.join(",") : "";
  if (signature && signature === lastThemePaletteSignature) return;
  lastThemePaletteSignature = signature;
  if (modulesCache.length) renderModules(modulesCache, { animate: false });
  if (classScheduleData) renderScheduleGrid();
  if (absenceListData) renderAbsenceList();
  renderCustomLinks();
});

if (typeof ResizeObserver !== "undefined") {
  let statusLayoutRaf = 0;
  const statusLayoutObserver = new ResizeObserver(() => {
    if (statusLayoutRaf) return;
    statusLayoutRaf = window.requestAnimationFrame(() => {
      statusLayoutRaf = 0;
      updateStatusButtonExpansion();
    });
  });
  statusLayoutObserver.observe(portalHeader);
  statusLayoutObserver.observe(portalIdentity);
} else {
  window.addEventListener("resize", updateStatusButtonExpansion);
}

(async () => {
  const loadingStartedAt = performance.now();
  const loadingTimer = window.setInterval(() => {
    if (!moduleLoadingElapsed?.isConnected) {
      window.clearInterval(loadingTimer);
      return;
    }

    moduleLoadingElapsed.textContent =
      ((performance.now() - loadingStartedAt) / 1000).toFixed(1) + "s";
  }, 100);

  const modulesRequest = api("/api/modules").then(
    (value) => {
      if (moduleLoadingModules?.isConnected) {
        const count = Array.isArray(value.modules) ? value.modules.length : 0;
        moduleLoadingModules.textContent = `received ${count} module${count === 1 ? "" : "s"}`;
        moduleLoadingModules.classList.remove("text-[var(--accent)]");
        moduleLoadingModules.classList.add("text-[var(--primary)]");
      }
      return value;
    },
    (error) => {
      if (moduleLoadingModules?.isConnected) {
        moduleLoadingModules.textContent = "failed";
        moduleLoadingModules.classList.remove("text-[var(--accent)]");
        moduleLoadingModules.classList.add("text-[#f4a0a5]");
      }
      throw error;
    },
  );

  const statusRequest = api("/api/portal-status").then(
    (value) => {
      if (moduleLoadingPortal?.isConnected) {
        moduleLoadingPortal.textContent = value.status || "received";
        moduleLoadingPortal.classList.remove("text-[var(--accent)]");
        moduleLoadingPortal.classList.add("text-[var(--primary)]");
      }
      return value;
    },
    (error) => {
      if (moduleLoadingPortal?.isConnected) {
        moduleLoadingPortal.textContent = "failed";
        moduleLoadingPortal.classList.remove("text-[var(--accent)]");
        moduleLoadingPortal.classList.add("text-[#f4a0a5]");
      }
      throw error;
    },
  );

  if (moduleLoadingDetail?.isConnected) {
    moduleLoadingDetail.textContent =
      "Waiting for /api/modules and /api/portal-status to finish before rendering the dashboard.";
  }

  void checkAutoServerUpdate();

  const preferencesRequest = api("/api/preferences").catch(() => null);
  const prefsReady = preferencesRequest.then((prefs) =>
    Promise.all([
      window.NutcTheme.init(prefs ?? undefined),
      loadServerAccountProfile(prefs ?? undefined),
    ]),
  );

  await prefsReady;
  lastThemePaletteSignature = (window.NutcTheme?.palette?.() || []).join(",");
  applyAccountProfile();
  void hitokotoWidget.applySettings(currentHitokotoSettings);
  syncThemeMenu();
  renderIcons();
  updateStatusButtonExpansion();

  const results = await Promise.allSettled([
    modulesRequest,
    statusRequest,
  ]);

  window.clearInterval(loadingTimer);

  if (moduleLoadingElapsed?.isConnected) {
    moduleLoadingElapsed.textContent =
      ((performance.now() - loadingStartedAt) / 1000).toFixed(1) + "s";
  }

  const [modulesResult, statusResult] = results;

  if (modulesResult.status === "fulfilled") {
    renderModules(modulesResult.value.modules || [], {
      animate: !initialModulesAnimated,
    });
    initialModulesAnimated = true;
  } else {
    showLoadError(modulesResult.reason?.message);
  }

  if (statusResult.status === "fulfilled") {
    lastPortalCheckAt = Date.now();
    setServerStatus(statusResult.value);

    if (startAutomaticLogin(statusResult.value)) return;

    if (statusResult.value.status === "valid") {
      void (async () => {
        // Do not trust a recently cached timetable as proof of an active AIS
        // session. Revalidate with a fresh AIS handoff on every dashboard visit.
        const scheduleVerified = await loadClassSchedule({ force: true });
        if (scheduleVerified !== false) await loadAbsenceList();
      })();
    } else if (statusResult.value.status === "busy") {
      scheduleMeta.textContent = "Server ePortal 使用中";
      setScheduleMessage("Server ePortal 正在執行其他操作，稍後按更新載入課表。");
      absenceMeta.textContent = "Server ePortal 使用中";
      setAbsenceMessage("Server ePortal 正在執行其他操作，稍後按更新載入缺曠紀錄。");
    } else {
      resetClassScheduleForLoggedOutState();
      resetAbsenceListForLoggedOutState();
    }
  } else {
    setServerStatus({
      status: "error",
      error: statusResult.reason?.message,
    });
    scheduleMeta.textContent = "無法確認 Server ePortal 狀態";
    setScheduleMessage("目前無法確認登入狀態，稍後按更新重試。", {
      kind: "error",
    });
    absenceMeta.textContent = "無法確認 Server ePortal 狀態";
    setAbsenceMessage("目前無法確認登入狀態，稍後按更新重試。", {
      kind: "error",
    });
  }
})();
