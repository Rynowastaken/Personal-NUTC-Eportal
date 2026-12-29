import { SAMPLE_EXAM_MD } from "./sample-exam.js";
import { parseExamMarkdown } from "./parser.js";
import { renderPaginatedExam, PAPER_SPECS } from "./paginator.js";
import { InkManager } from "./ink.js";
import { exportExamToPdf, updatePrintPageRule } from "./pdf.js";

window.NutcIcons.render();

const STORAGE_KEY = "nutc-exam-paper:v2";
const LEGACY_STORAGE_KEY = "nutc-exam-paper:v1";
const HANDOFF_KEY = "nutc-exam-paper-handoff:v1";

const IS_COMPACT_VIEWPORT = typeof window !== "undefined" && window.innerWidth < 720;

const responsiveLayoutDefaults = () => ({
  paperSize: IS_COMPACT_VIEWPORT ? "A4" : "B4",
  columns: IS_COMPACT_VIEWPORT ? 1 : 2,
  bindingLine: !IS_COMPACT_VIEWPORT,
});

const DEFAULT_SETTINGS = {
  ...responsiveLayoutDefaults(),
  userPickedLayout: false,
  optionStyle: "alpha",
  scratchSpace: "normal",
  scratchGuide: "none",
  showAnswerGrid: "top",
  paperTone: "warm",
  classicFrame: true,
  showAnswerBrackets: true,
  showQuestionMeta: true,
  sensitivity: "standard",
  palmRejection: false,
  xiaomiPenKeys: true,
  touchGestures: true,
  penButtonKey: "",
};

const PEN_COLORS = ["#1a3668", "#1f2328", "#b91c1c", "#166534"];
const HIGHLIGHTER_COLORS = ["#fde047", "#86efac", "#f9a8d4", "#93c5fd"];

function purgeLegacyDemoCache() {
  try {
    localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

function loadSession() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed.markdown === "string" &&
      parsed.markdown.includes("試卷工坊範例測驗")
    ) {
      parsed.markdown = "";
    }
    return parsed;
  } catch {
    return null;
  }
}

function consumeTronclassHandoff() {
  try {
    const raw = sessionStorage.getItem(HANDOFF_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(HANDOFF_KEY);
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.markdown === "string" && parsed.markdown.trim()) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

const INK_PREFIX = "nutc-exam-paper:ink:";

function computeExamKey(markdown, examId = "") {
  if (examId) return `tc:${examId}`;
  const m = String(markdown || "").match(/^- 測驗編號[：:]\s*(\S+)/m);
  if (m && m[1] && m[1] !== "DEMO") return `tc:${m[1]}`;
  const titleMatch = String(markdown || "").match(/^#\s+(.+)$/m);
  const title = (titleMatch ? titleMatch[1] : "untitled").trim().slice(0, 60);
  const len = String(markdown || "").length;
  return `md:${title}:${len}`;
}

function loadInkForKey(key) {
  if (!key) return null;
  try {
    const raw = localStorage.getItem(INK_PREFIX + key);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function saveInkForKey(key, inkData) {
  if (!key) return;
  try {
    if (inkData && Object.keys(inkData).length > 0) {
      localStorage.setItem(INK_PREFIX + key, JSON.stringify(inkData));
    } else {
      localStorage.removeItem(INK_PREFIX + key);
    }
  } catch {
    // Ignore quota exceeded
  }
}

function saveNow() {
  try {
    const inkData = inkManager.exportData();
    if (state.examKey) {
      saveInkForKey(state.examKey, inkData);
    }
    const payload = {
      examKey: state.examKey || "",
      markdown: state.markdown,
      settings: state.settings,
      ink: inkData,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore quota exceeded
  }
}

let saveTimer = null;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 450);
}

window.addEventListener("pagehide", saveNow);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") saveNow();
});

purgeLegacyDemoCache();
const saved = loadSession();
const handoff = consumeTronclassHandoff();
const urlParams = new URLSearchParams(window.location.search);
const queryCourseId = urlParams.get("course") || "";
const queryExamId = urlParams.get("exam") || "";
const querySubmissionId = urlParams.get("submission") || "";

const initialSettings = { ...DEFAULT_SETTINGS, ...(saved?.settings || {}) };
if (!initialSettings.userPickedLayout) {
  Object.assign(initialSettings, responsiveLayoutDefaults());
}

const initialMarkdown = handoff?.markdown || saved?.markdown || "";
const initialExamKey =
  queryExamId
    ? computeExamKey("", queryExamId)
    : initialMarkdown
      ? computeExamKey(initialMarkdown)
      : saved?.examKey || "";

const state = {
  examKey: initialExamKey,
  markdown: initialMarkdown,
  settings: initialSettings,
  exam: null,
  pages: [],
  paperSpec: PAPER_SPECS[initialSettings.paperSize] || PAPER_SPECS.B4,
  zoom: 1,
  autoFit: true,
  currentPage: 1,
  exportCancelled: false,
};

// DOM references
const stageEl = document.getElementById("paper-stage");
const zoomWrapper = document.getElementById("paper-zoom-wrapper");
const deskViewport = document.getElementById("desk-viewport");
const statusEl = document.getElementById("status-announcer");
const docBadge = document.getElementById("doc-badge");
const pageIndicator = document.getElementById("page-indicator");
const zoomFitBtn = document.getElementById("btn-zoom-fit");
const undoBtn = document.getElementById("btn-undo");
const redoBtn = document.getElementById("btn-redo");
const pressurePill = document.getElementById("pressure-pill");
const pressureFill = document.getElementById("pressure-fill");
const pressureLabel = document.getElementById("pressure-label");
const sizeInput = document.getElementById("stroke-size");
const sizeDot = document.getElementById("size-preview-dot");
const swatchesWrap = document.getElementById("color-swatches");

const settingsPopover = document.getElementById("settings-popover");
const settingsBtn = document.getElementById("btn-settings");

const importDialog = document.getElementById("import-dialog");
const mdTextarea = document.getElementById("md-textarea");
const mdFileInput = document.getElementById("md-file-input");
const clearOnImportCheck = document.getElementById("opt-clear-ink-on-import");

const exportDialog = document.getElementById("export-dialog");
const exportFilenameInput = document.getElementById("export-filename");
const exportScaleSelect = document.getElementById("export-scale");
const exportProgressWrap = document.getElementById("export-progress");
const exportProgressText = document.getElementById("export-progress-text");
const exportProgressPct = document.getElementById("export-progress-pct");
const exportProgressBar = document.getElementById("export-progress-bar");
const exportConfirmBtn = document.getElementById("btn-export-confirm");
const exportCancelBtn = document.getElementById("btn-export-cancel");

const confirmDialog = document.getElementById("confirm-dialog");
const confirmTitle = document.getElementById("confirm-dialog-title");
const confirmMsg = document.getElementById("confirm-dialog-msg");

const dropOverlay = document.getElementById("drop-overlay");

function announce(msg) {
  if (!statusEl) return;
  statusEl.textContent = "";
  requestAnimationFrame(() => {
    statusEl.textContent = msg;
  });
}

const inkManager = new InkManager({
  onChange: () => {
    scheduleSave();
  },
  onHistoryChange: ({ canUndo, canRedo }) => {
    undoBtn.setAttribute("aria-disabled", String(!canUndo));
    redoBtn.setAttribute("aria-disabled", String(!canRedo));
  },
  onPressure: (pressure, pointerType, active) => {
    if (active) {
      pressurePill.classList.add("active");
      const pct = Math.round(Math.min(1, Math.max(0.05, pressure)) * 100);
      pressureFill.style.width = `${pct}%`;
      pressureLabel.textContent = pointerType === "pen" ? `筆壓 ${pct}%` : "模擬筆壓";
    } else {
      pressurePill.classList.remove("active");
      pressureFill.style.width = "0%";
      pressureLabel.textContent = "筆壓";
    }
  },
  onStylusButton: () => {
    toggleStylusEraser();
  },
});

const initialInk =
  loadInkForKey(state.examKey) ||
  (saved?.ink && (!saved.examKey || saved.examKey === state.examKey) ? saved.ink : null);
if (initialInk) {
  inkManager.importData(initialInk);
}

const gestureToastEl = document.getElementById("gesture-toast");
let gestureToastTimer = null;

function showGestureToast(msg) {
  if (!gestureToastEl) return;
  gestureToastEl.textContent = msg;
  gestureToastEl.classList.add("visible");
  clearTimeout(gestureToastTimer);
  gestureToastTimer = setTimeout(() => {
    gestureToastEl.classList.remove("visible");
  }, 950);
}

let lastDrawingTool = "pen";

function toggleStylusEraser() {
  if (inkManager.state.tool === "eraser") {
    setTool(lastDrawingTool || "pen");
    announce("已切回手寫筆");
    showGestureToast("已切回手寫筆");
  } else {
    if (inkManager.state.tool === "pen" || inkManager.state.tool === "highlighter") {
      lastDrawingTool = inkManager.state.tool;
    }
    setTool("eraser");
    announce("已切換為橡皮擦");
    showGestureToast("已切換為橡皮擦");
  }
}

function toggleStylusHighlighter() {
  if (inkManager.state.tool === "highlighter") {
    setTool("pen");
    announce("已切回手寫筆");
    showGestureToast("已切回手寫筆");
  } else {
    setTool("highlighter");
    announce("已切換為螢光筆");
    showGestureToast("已切換為螢光筆");
  }
}

function syncSwatchesForTool(tool) {
  const buttons = Array.from(swatchesWrap.querySelectorAll(".swatch-btn"));
  const palette = tool === "highlighter" ? HIGHLIGHTER_COLORS : PEN_COLORS;
  const activeColor =
    tool === "highlighter" ? inkManager.state.highlighterColor : inkManager.state.color;

  buttons.forEach((btn, i) => {
    const c = palette[i];
    btn.dataset.color = c;
    btn.style.setProperty("--swatch", c);
    btn.setAttribute("aria-pressed", String(c.toLowerCase() === activeColor.toLowerCase()));
  });

  const dotColor =
    tool === "highlighter" ? inkManager.state.highlighterColor : inkManager.state.color;
  sizeDot.style.background = tool === "eraser" ? "#9ca3af" : dotColor;
  const dotSize = Math.max(
    4,
    Math.min(14, Math.round(inkManager.state.size * (tool === "highlighter" ? 3.2 : 2.3))),
  );
  sizeDot.style.width = `${dotSize}px`;
  sizeDot.style.height = `${dotSize}px`;
}

function setTool(tool) {
  if (tool === "pen" || tool === "highlighter") {
    lastDrawingTool = tool;
  }
  inkManager.setState({ tool });
  document.querySelectorAll(".tool-btn").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.dataset.tool === tool));
  });
  document.body.classList.remove("tool-pen", "tool-highlighter", "tool-eraser", "tool-hand");
  document.body.classList.add(`tool-${tool}`);
  syncSwatchesForTool(tool);
}

function setPalmRejection(enabled) {
  state.settings.palmRejection = enabled;
  inkManager.setState({ palmRejection: enabled });
  document.body.classList.toggle("palm-rejection", enabled);
}

function renderWelcomeState() {
  state.exam = null;
  state.pages = [];
  inkManager.clearBindings();
  zoomWrapper.style.zoom = "";
  zoomWrapper.style.transform = "";
  docBadge.textContent = "尚未載入試卷";
  pageIndicator.textContent = "0 / 0";
  zoomFitBtn.textContent = "100%";

  stageEl.innerHTML = `
    <section class="exam-welcome-card" aria-label="匯入試卷">
      <div class="exam-welcome-seal" aria-hidden="true">試</div>
      <h1>尚未載入試卷</h1>
      <p>直接上傳 TronClass 匯出的 <code>.md</code> 檔案，或回到 TronClass 測驗頁面點擊「手寫試卷（PDF）」即可自動帶入全部題目。</p>
      <div class="exam-welcome-actions">
        <button type="button" class="btn-primary-solid" id="welcome-upload-btn">選擇 .md 檔案</button>
        <a class="btn-primary-soft" href="/tronclass">前往 TronClass 選擇測驗</a>
        <button type="button" class="btn-subtle" id="welcome-paste-btn">貼上 Markdown</button>
        <button type="button" class="btn-subtle" id="welcome-sample-btn">載入 4 題範例</button>
      </div>
    </section>
  `;

  document.getElementById("welcome-upload-btn")?.addEventListener("click", () => {
    mdFileInput.value = "";
    mdFileInput.click();
  });
  document.getElementById("welcome-paste-btn")?.addEventListener("click", () => {
    mdTextarea.value = "";
    importDialog.showModal();
  });
  document.getElementById("welcome-sample-btn")?.addEventListener("click", () => {
    state.markdown = SAMPLE_EXAM_MD;
    rebuildPaper({ preserveZoom: false });
    announce("已載入 4 題範例試卷");
  });
}

function rebuildPaper({ preserveZoom = true } = {}) {
  if (!state.markdown || !state.markdown.trim()) {
    renderWelcomeState();
    return;
  }

  state.exam = parseExamMarkdown(state.markdown);

  const shortTitle =
    state.exam.title.length > 22 ? state.exam.title.slice(0, 22) + "…" : state.exam.title;
  docBadge.textContent = `${shortTitle} · ${state.exam.totalCount} 題`;
  exportFilenameInput.value = state.exam.title.replace(/\s+/g, "_");

  zoomWrapper.style.zoom = "";
  zoomWrapper.style.transform = "";

  inkManager.clearBindings();
  const result = renderPaginatedExam(stageEl, state.exam, state.settings);
  state.pages = result.pages;
  state.paperSpec = result.paperSpec;

  state.pages.forEach((pageEl, idx) => {
    const canvas = pageEl.querySelector(".ink-canvas");
    if (canvas) {
      inkManager.attachCanvas(idx, canvas, state.paperSpec.widthPx, state.paperSpec.heightPx);
    }
  });

  updatePrintPageRule(state.paperSpec);

  if (state.autoFit || !preserveZoom) {
    fitWidth();
  } else {
    applyZoom(state.zoom);
  }

  updateCurrentPageIndicator();
  scheduleSave();
}

function applyZoom(zoom) {
  const clamped = Math.max(0.45, Math.min(2.0, zoom));
  state.zoom = clamped;
  if (CSS.supports("zoom", "1")) {
    zoomWrapper.style.zoom = String(clamped);
    zoomWrapper.style.transform = "";
  } else {
    zoomWrapper.style.zoom = "";
    zoomWrapper.style.transform = `scale(${clamped})`;
  }
  zoomFitBtn.textContent = `${Math.round(clamped * 100)}%`;
}

function fitWidth() {
  const avail = Math.max(320, deskViewport.clientWidth - 44);
  const ratio = avail / state.paperSpec.widthPx;
  const target = Math.min(1.06, Math.max(0.45, Number(ratio.toFixed(2))));
  state.autoFit = true;
  applyZoom(target);
}

function updateCurrentPageIndicator() {
  const total = state.pages.length || 1;
  if (state.currentPage > total) state.currentPage = total;
  if (state.currentPage < 1) state.currentPage = 1;

  const probeY = window.innerHeight * 0.35;
  let best = state.currentPage;
  let bestDist = Infinity;
  state.pages.forEach((page, i) => {
    const rect = page.getBoundingClientRect();
    const dist = Math.abs(rect.top - probeY);
    if (rect.bottom > 80 && dist < bestDist) {
      bestDist = dist;
      best = i + 1;
    }
  });
  state.currentPage = best;
  pageIndicator.textContent = `${best} / ${total}`;
}

function scrollToPage(pageNum) {
  const clamped = Math.max(1, Math.min(state.pages.length, pageNum));
  const target = state.pages[clamped - 1];
  if (!target) return;
  state.currentPage = clamped;
  target.scrollIntoView({ behavior: "smooth", block: "start" });
  pageIndicator.textContent = `${clamped} / ${state.pages.length}`;
}

function syncSettingsUI() {
  document.getElementById("opt-paper-size").value = state.settings.paperSize;
  document.getElementById("opt-columns").value = String(state.settings.columns);
  document.getElementById("opt-option-style").value = state.settings.optionStyle;
  document.getElementById("opt-scratch-space").value = state.settings.scratchSpace;
  document.getElementById("opt-scratch-guide").value = state.settings.scratchGuide;
  document.getElementById("opt-answer-grid").value = state.settings.showAnswerGrid;
  document.getElementById("opt-paper-tone").value = state.settings.paperTone;
  document.getElementById("opt-sensitivity").value = state.settings.sensitivity;
  document.getElementById("opt-frame").checked = state.settings.classicFrame;
  document.getElementById("opt-binding").checked = state.settings.bindingLine;
  document.getElementById("opt-brackets").checked = state.settings.showAnswerBrackets;
  document.getElementById("opt-qmeta").checked = state.settings.showQuestionMeta;
  document.getElementById("opt-palm").checked = state.settings.palmRejection;
  const xiaomiKeysEl = document.getElementById("opt-xiaomi-keys");
  if (xiaomiKeysEl) xiaomiKeysEl.checked = state.settings.xiaomiPenKeys !== false;
  const gesturesEl = document.getElementById("opt-gestures");
  if (gesturesEl) gesturesEl.checked = state.settings.touchGestures !== false;
  inkManager.setState({ sensitivity: state.settings.sensitivity });
  setPalmRejection(state.settings.palmRejection);
}

function bindSettingsControls() {
  const bindSelect = (id, key, parse = (v) => v, rerender = true) => {
    document.getElementById(id).addEventListener("change", (e) => {
      state.settings[key] = parse(e.target.value);
      if (key === "paperSize" || key === "columns") {
        state.settings.userPickedLayout = true;
      }
      if (key === "sensitivity") {
        inkManager.setState({ sensitivity: state.settings.sensitivity });
      }
      if (rerender) {
        rebuildPaper({ preserveZoom: true });
      } else {
        scheduleSave();
      }
    });
  };

  const bindCheck = (id, key, onChange) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener("change", (e) => {
      state.settings[key] = e.target.checked;
      if (onChange) {
        onChange(e.target.checked);
        scheduleSave();
      } else {
        rebuildPaper({ preserveZoom: true });
      }
    });
  };

  bindSelect("opt-paper-size", "paperSize", (v) => v, true);
  bindSelect("opt-columns", "columns", Number, true);
  bindSelect("opt-option-style", "optionStyle", (v) => v, true);
  bindSelect("opt-scratch-space", "scratchSpace", (v) => v, true);
  bindSelect("opt-scratch-guide", "scratchGuide", (v) => v, true);
  bindSelect("opt-answer-grid", "showAnswerGrid", (v) => v, true);
  bindSelect("opt-paper-tone", "paperTone", (v) => v, true);
  bindSelect("opt-sensitivity", "sensitivity", (v) => v, false);

  bindCheck("opt-frame", "classicFrame");
  bindCheck("opt-binding", "bindingLine");
  bindCheck("opt-brackets", "showAnswerBrackets");
  bindCheck("opt-qmeta", "showQuestionMeta");
  bindCheck("opt-palm", "palmRejection", (checked) => setPalmRejection(checked));
  bindCheck("opt-xiaomi-keys", "xiaomiPenKeys", () => {});
  bindCheck("opt-gestures", "touchGestures", () => {});

  // Stylus button detector & binder (for Xiaomi Smart Pen / Via Browser)
  const bindPenBtn = document.getElementById("btn-bind-pen");
  const clearPenBindBtn = document.getElementById("btn-clear-pen-bind");
  const penBindStatus = document.getElementById("pen-bind-status");
  let penListenCleanup = null;

  const updatePenBindStatus = () => {
    if (!penBindStatus) return;
    if (state.settings.penButtonKey) {
      penBindStatus.textContent = `已綁定按鍵：${state.settings.penButtonKey}（按下可切換手寫筆／橡皮擦）`;
      if (clearPenBindBtn) clearPenBindBtn.hidden = false;
    } else {
      penBindStatus.textContent =
        "支援側鍵按住擦除、懸停按鍵切換；若 Via 瀏覽器以按鍵送出可點此偵測綁定。";
      if (clearPenBindBtn) clearPenBindBtn.hidden = true;
    }
  };
  updatePenBindStatus();

  if (clearPenBindBtn) {
    clearPenBindBtn.addEventListener("click", () => {
      state.settings.penButtonKey = "";
      saveNow();
      updatePenBindStatus();
      announce("已清除觸控筆按鍵綁定");
    });
  }

  if (bindPenBtn && penBindStatus) {
    bindPenBtn.addEventListener("click", () => {
      if (penListenCleanup) {
        penListenCleanup();
        updatePenBindStatus();
        return;
      }
      bindPenBtn.textContent = "等待按鍵中…（點此取消）";
      penBindStatus.textContent =
        "請按一下小米筆側鍵（懸停或輕觸畫面皆可），10 秒內將自動顯示瀏覽器收到的訊號…";

      const stopListening = () => {
        window.removeEventListener("keydown", onKey, true);
        window.removeEventListener("pointerdown", onPointer, true);
        window.removeEventListener("pointermove", onPointer, true);
        clearTimeout(timeoutId);
        bindPenBtn.textContent = "偵測小米筆／側鍵";
        penListenCleanup = null;
      };

      const onKey = (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const token =
          ev.code && ev.code !== "Unidentified"
            ? ev.code
            : ev.key && ev.key !== "Unidentified"
              ? ev.key
              : `keyCode:${ev.keyCode}`;
        state.settings.penButtonKey = token;
        saveNow();
        stopListening();
        updatePenBindStatus();
        announce(`已綁定觸控筆按鍵 ${token}`);
      };

      const onPointer = (ev) => {
        if (ev.pointerType !== "pen") return;
        const sideMask = 2 | 4 | 32;
        if ((ev.buttons & sideMask) !== 0 || ev.button === 1 || ev.button === 2 || ev.button === 5) {
          ev.preventDefault();
          stopListening();
          penBindStatus.textContent = `已偵測到原生觸控筆側鍵（pointerType=${ev.pointerType}, button=${ev.button}, buttons=${ev.buttons}），已自動啟用！`;
          announce("已偵測到原生觸控筆側鍵");
        }
      };

      const timeoutId = setTimeout(() => {
        stopListening();
        penBindStatus.textContent =
          "10 秒內未收到任何訊號：Via 瀏覽器或 HyperOS 可能在系統層攔截了小米筆按鍵（可到「設定 → 觸控筆」關閉全域捷徑，或改用 Chrome／Edge）。";
      }, 10_000);

      penListenCleanup = stopListening;
      window.addEventListener("keydown", onKey, true);
      window.addEventListener("pointerdown", onPointer, true);
      window.addEventListener("pointermove", onPointer, true);
    });
  }

  let pendingClearAction = null;

  document.getElementById("btn-clear-page").addEventListener("click", () => {
    if (settingsPopover.matches(":popover-open")) settingsPopover.hidePopover?.();
    const pageIdx = state.currentPage - 1;
    if (inkManager.getPageCountWithInk(pageIdx) === 0) {
      announce(`第 ${state.currentPage} 頁目前沒有筆跡`);
      return;
    }
    pendingClearAction = "page";
    confirmTitle.textContent = `清除第 ${state.currentPage} 頁筆跡？`;
    confirmMsg.textContent = "清除後仍可按 Ctrl+Z 復原。";
    confirmDialog.showModal();
  });

  document.getElementById("btn-clear-all").addEventListener("click", () => {
    if (settingsPopover.matches(":popover-open")) settingsPopover.hidePopover?.();
    if (!inkManager.hasAnyInk()) {
      announce("目前沒有任何筆跡可清除");
      return;
    }
    pendingClearAction = "all";
    confirmTitle.textContent = "清除全部頁面筆跡？";
    confirmMsg.textContent = "所有頁面的手寫內容將被清除，仍可按 Ctrl+Z 復原。";
    confirmDialog.showModal();
  });

  confirmDialog.addEventListener("close", () => {
    const val = confirmDialog.returnValue;
    confirmDialog.returnValue = "";
    if (val === "confirm") {
      if (pendingClearAction === "page") {
        inkManager.clearPage(state.currentPage - 1);
        announce(`已清除第 ${state.currentPage} 頁筆跡`);
      } else if (pendingClearAction === "all") {
        inkManager.clearAll();
        announce("已清除全部筆跡");
      }
    }
    pendingClearAction = null;
  });
}

settingsPopover.addEventListener("toggle", ({ newState }) => {
  settingsBtn.setAttribute("aria-expanded", String(newState === "open"));
  if (newState !== "open" || CSS.supports("position-area", "block-end")) return;
  const t = settingsBtn.getBoundingClientRect();
  const p = settingsPopover.getBoundingClientRect();
  const below = t.bottom + p.height + 8 <= window.innerHeight;
  settingsPopover.style.top = `${below ? t.bottom + 6 : Math.max(8, t.top - p.height - 6)}px`;
  settingsPopover.style.left = `${Math.max(8, Math.min(t.right - p.width, window.innerWidth - p.width - 8))}px`;
});

document.querySelectorAll(".tool-btn").forEach((btn) => {
  btn.addEventListener("click", () => setTool(btn.dataset.tool));
});

swatchesWrap.querySelectorAll(".swatch-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const color = btn.dataset.color;
    if (inkManager.state.tool === "highlighter") {
      inkManager.setState({ highlighterColor: color });
    } else {
      inkManager.setState({ color });
      if (inkManager.state.tool === "eraser" || inkManager.state.tool === "hand") {
        setTool("pen");
        return;
      }
    }
    syncSwatchesForTool(inkManager.state.tool);
  });
});

sizeInput.addEventListener("input", (e) => {
  const size = Number(e.target.value);
  inkManager.setState({ size });
  syncSwatchesForTool(inkManager.state.tool);
});

undoBtn.addEventListener("click", () => {
  if (undoBtn.getAttribute("aria-disabled") === "true") return;
  if (inkManager.undo()) announce("已復原筆跡");
});

redoBtn.addEventListener("click", () => {
  if (redoBtn.getAttribute("aria-disabled") === "true") return;
  if (inkManager.redo()) announce("已重做筆跡");
});

document.getElementById("btn-prev-page").addEventListener("click", () => scrollToPage(state.currentPage - 1));
document.getElementById("btn-next-page").addEventListener("click", () => scrollToPage(state.currentPage + 1));
document.getElementById("btn-zoom-out").addEventListener("click", () => {
  state.autoFit = false;
  applyZoom(state.zoom - 0.12);
});
document.getElementById("btn-zoom-in").addEventListener("click", () => {
  state.autoFit = false;
  applyZoom(state.zoom + 0.12);
});
zoomFitBtn.addEventListener("click", () => fitWidth());

window.addEventListener("scroll", () => updateCurrentPageIndicator(), { passive: true });
window.addEventListener("resize", () => {
  if (state.autoFit) fitWidth();
});

document.getElementById("btn-import").addEventListener("click", () => {
  mdTextarea.value = state.markdown;
});

document.getElementById("btn-choose-file").addEventListener("click", () => {
  mdFileInput.value = "";
  mdFileInput.click();
});

document.getElementById("btn-load-sample").addEventListener("click", () => {
  mdTextarea.value = SAMPLE_EXAM_MD;
  announce("已載入範例試卷內容");
});

async function handleImportedFile(file) {
  if (!file) return;
  const text = await file.text();
  if (importDialog.open) {
    mdTextarea.value = text;
    announce(`已讀取檔案 ${file.name}`);
  } else {
    state.markdown = text;
    state.examKey = computeExamKey(text);
    if (clearOnImportCheck.checked) {
      inkManager.pages.clear();
      inkManager.history = [];
      inkManager.redoStack = [];
      inkManager.emitHistory();
    } else {
      const existingInk = loadInkForKey(state.examKey);
      if (existingInk) inkManager.importData(existingInk);
    }
    saveNow();
    rebuildPaper({ preserveZoom: true });
    scrollToPage(1);
    announce(`已匯入試卷 ${file.name}`);
  }
}

mdFileInput.addEventListener("change", (e) => {
  const file = e.target.files?.[0];
  if (file) handleImportedFile(file);
});

importDialog.addEventListener("close", () => {
  const val = importDialog.returnValue;
  importDialog.returnValue = "";
  if (val === "apply") {
    const text = mdTextarea.value.trim();
    if (!text) return;
    state.markdown = mdTextarea.value;
    state.examKey = computeExamKey(state.markdown);
    if (clearOnImportCheck.checked) {
      inkManager.pages.clear();
      inkManager.history = [];
      inkManager.redoStack = [];
      inkManager.emitHistory();
    } else {
      const existingInk = loadInkForKey(state.examKey);
      if (existingInk) inkManager.importData(existingInk);
    }
    saveNow();
    rebuildPaper({ preserveZoom: true });
    scrollToPage(1);
    announce(`已產生試卷，共 ${state.exam.totalCount} 題，${state.pages.length} 頁`);
  }
});

let dragDepth = 0;
window.addEventListener("dragenter", (e) => {
  if (e.dataTransfer?.types?.includes("Files")) {
    dragDepth++;
    dropOverlay.hidden = false;
  }
});
window.addEventListener("dragover", (e) => {
  if (e.dataTransfer?.types?.includes("Files")) e.preventDefault();
});
window.addEventListener("dragleave", () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) dropOverlay.hidden = true;
});
window.addEventListener("drop", (e) => {
  if (!e.dataTransfer?.files?.length) return;
  e.preventDefault();
  dragDepth = 0;
  dropOverlay.hidden = true;
  const file = e.dataTransfer.files[0];
  if (file && /\.(md|markdown|txt)$/i.test(file.name)) {
    handleImportedFile(file);
  } else {
    announce("請拖放 .md 或 .txt 試卷檔案");
  }
});

let isExporting = false;

exportCancelBtn.addEventListener("click", (e) => {
  if (isExporting) {
    e.preventDefault();
    state.exportCancelled = true;
  }
});

document.getElementById("btn-print-vector").addEventListener("click", () => {
  exportDialog.close();
  setTimeout(() => {
    window.print();
  }, 100);
});

exportConfirmBtn.addEventListener("click", async () => {
  if (isExporting) return;
  isExporting = true;
  state.exportCancelled = false;

  const mode = document.querySelector('input[name="export-mode"]:checked')?.value || "annotated";
  const scale = Number(exportScaleSelect.value) || 2;
  const filename = exportFilenameInput.value.trim() || state.exam.title || "exam-paper";

  exportConfirmBtn.disabled = true;
  exportProgressWrap.hidden = false;
  exportProgressBar.value = 0;
  exportProgressPct.textContent = "0%";
  exportProgressText.textContent = "正在初始化 PDF…";

  try {
    const outName = await exportExamToPdf({
      pages: state.pages,
      paperSpec: state.paperSpec,
      inkManager,
      filename: mode === "annotated" ? `${filename}_作答卷` : `${filename}_空白卷`,
      includeInk: mode === "annotated",
      scale,
      isCancelled: () => state.exportCancelled,
      onProgress: ({ current, total, stage }) => {
        const pct = stage === "saving" ? 100 : Math.round(((current - 0.35) / total) * 100);
        exportProgressBar.value = pct;
        exportProgressPct.textContent = `${pct}%`;
        exportProgressText.textContent =
          stage === "saving" ? "正在打包 PDF 檔案…" : `正在繪製第 ${current} / ${total} 頁…`;
      },
    });
    announce(`已下載 ${outName}`);
    exportDialog.close();
  } catch (err) {
    if (err?.name === "AbortError") {
      announce("已取消 PDF 匯出");
    } else {
      console.error(err);
      exportProgressText.textContent = "匯出失敗，請改用「列印／向量 PDF」";
      announce("PDF 匯出失敗");
    }
  } finally {
    isExporting = false;
    exportConfirmBtn.disabled = false;
    exportProgressWrap.hidden = true;
    applyZoom(state.zoom);
  }
});

window.addEventListener("keydown", (e) => {
  const target = e.target;
  const isEditing =
    target instanceof HTMLElement &&
    (target.tagName === "INPUT" ||
      target.tagName === "TEXTAREA" ||
      target.tagName === "SELECT" ||
      target.isContentEditable);
  if (isEditing) return;

  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
    e.preventDefault();
    if (e.shiftKey) {
      if (inkManager.redo()) announce("已重做筆跡");
    } else {
      if (inkManager.undo()) announce("已復原筆跡");
    }
    return;
  }

  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
    e.preventDefault();
    if (inkManager.redo()) announce("已重做筆跡");
    return;
  }

  const bound = state.settings.penButtonKey;
  const keyToken =
    e.code && e.code !== "Unidentified"
      ? e.code
      : e.key && e.key !== "Unidentified"
        ? e.key
        : `keyCode:${e.keyCode}`;

  const isPageDown = e.key === "PageDown" || e.code === "PageDown" || e.keyCode === 34;
  const isPageUp = e.key === "PageUp" || e.code === "PageUp" || e.keyCode === 33;

  if (
    (bound && (keyToken === bound || e.key === bound || e.code === bound)) ||
    e.key === "F18" ||
    e.key === "F19" ||
    e.key === "F20"
  ) {
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) toggleStylusEraser();
    return;
  }

  if (state.settings.xiaomiPenKeys !== false && (isPageDown || isPageUp)) {
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) {
      if (isPageDown) toggleStylusEraser();
      else toggleStylusHighlighter();
    }
    return;
  }

  switch (e.key.toLowerCase()) {
    case "p":
      setTool("pen");
      break;
    case "h":
      setTool("highlighter");
      break;
    case "e":
      setTool("eraser");
      break;
    case "v":
      setTool("hand");
      break;
    case "1":
    case "2":
    case "3":
    case "4": {
      const idx = Number(e.key) - 1;
      const palette = inkManager.state.tool === "highlighter" ? HIGHLIGHTER_COLORS : PEN_COLORS;
      if (inkManager.state.tool === "highlighter") {
        inkManager.setState({ highlighterColor: palette[idx] });
      } else {
        inkManager.setState({ color: palette[idx] });
        if (inkManager.state.tool !== "pen") setTool("pen");
      }
      syncSwatchesForTool(inkManager.state.tool);
      break;
    }
    default:
      break;
  }
}, { capture: true });

// Multi-finger touch gestures (Procreate / GoodNotes style) for tablets & Via Browser:
// - 2-finger tap: Undo
// - 3-finger tap: Redo
// - 3-finger swipe left: Toggle Eraser <-> Pen
// - 3-finger swipe right: Toggle Highlighter <-> Pen
// - 4-finger tap: Toggle Eraser <-> Pen
(function initTouchGestures() {
  let g = null;

  const hasStylusTouch = (list) =>
    list && Array.from(list).some((t) => t.touchType === "stylus");

  deskViewport.addEventListener(
    "touchstart",
    (e) => {
      if (state.settings.touchGestures === false) return;
      if (hasStylusTouch(e.touches) || inkManager.activeDraw?.isRealPen) {
        g = null;
        return;
      }

      if (!g) {
        g = {
          startTime: performance.now(),
          maxFingers: e.touches.length,
          points: new Map(),
          cancelled: false,
        };
      } else {
        g.maxFingers = Math.max(g.maxFingers, e.touches.length);
      }

      // When a 2nd+ finger lands quickly, abort any accidental dot started by finger #1
      if (g.maxFingers >= 2 && performance.now() - g.startTime < 220) {
        inkManager.cancelActiveTouchStroke();
      }

      for (const t of Array.from(e.changedTouches)) {
        g.points.set(t.identifier, {
          startX: t.clientX,
          startY: t.clientY,
          lastX: t.clientX,
          lastY: t.clientY,
        });
      }
    },
    { passive: true },
  );

  deskViewport.addEventListener(
    "touchmove",
    (e) => {
      if (!g) return;
      if (hasStylusTouch(e.touches) || inkManager.activeDraw?.isRealPen) {
        g = null;
        return;
      }
      g.maxFingers = Math.max(g.maxFingers, e.touches.length);
      for (const t of Array.from(e.changedTouches)) {
        const pt = g.points.get(t.identifier);
        if (pt) {
          pt.lastX = t.clientX;
          pt.lastY = t.clientY;
        }
      }
    },
    { passive: true },
  );

  deskViewport.addEventListener(
    "touchcancel",
    () => {
      g = null;
    },
    { passive: true },
  );

  deskViewport.addEventListener(
    "touchend",
    (e) => {
      if (!g) return;
      for (const t of Array.from(e.changedTouches)) {
        const pt = g.points.get(t.identifier);
        if (pt) {
          pt.lastX = t.clientX;
          pt.lastY = t.clientY;
        }
      }
      if (e.touches.length > 0) return;

      const session = g;
      g = null;
      if (state.settings.touchGestures === false || session.maxFingers < 2) return;

      const duration = performance.now() - session.startTime;
      const pts = Array.from(session.points.values());
      if (!pts.length) return;

      let maxMove = 0;
      let sumDx = 0;
      let sumDy = 0;
      for (const pt of pts) {
        const dx = pt.lastX - pt.startX;
        const dy = pt.lastY - pt.startY;
        maxMove = Math.max(maxMove, Math.hypot(dx, dy));
        sumDx += dx;
        sumDy += dy;
      }
      const avgDx = sumDx / pts.length;
      const avgDy = sumDy / pts.length;

      // Clean multi-finger tap
      if (duration <= 340 && maxMove <= 26) {
        if (session.maxFingers === 2) {
          if (inkManager.undo()) {
            announce("已復原筆跡");
            showGestureToast("已復原");
          } else {
            showGestureToast("沒有可復原的筆跡");
          }
        } else if (session.maxFingers === 3) {
          if (inkManager.redo()) {
            announce("已重做筆跡");
            showGestureToast("已重做");
          } else {
            showGestureToast("沒有可重做的筆跡");
          }
        } else if (session.maxFingers >= 4) {
          toggleStylusEraser();
        }
        return;
      }

      // 3-finger horizontal swipe (Left = Eraser <-> Pen, Right = Highlighter <-> Pen)
      if (
        session.maxFingers === 3 &&
        duration <= 520 &&
        Math.abs(avgDx) >= 48 &&
        Math.abs(avgDx) > Math.abs(avgDy) * 1.35
      ) {
        if (avgDx < 0) {
          toggleStylusEraser();
        } else {
          toggleStylusHighlighter();
        }
      }
    },
    { passive: true },
  );
})();

if (!("focusGroup" in HTMLElement.prototype)) {
  const bar = document.getElementById("studio-toolbar");
  const items = Array.from(bar.querySelectorAll('button, input[type="range"]'));
  items.forEach((el, i) => (el.tabIndex = i === 0 ? 0 : -1));
  bar.addEventListener("focusin", ({ target }) => {
    if (items.includes(target)) {
      items.forEach((el) => (el.tabIndex = el === target ? 0 : -1));
    }
  });
  bar.addEventListener("keydown", (e) => {
    const rtl = getComputedStyle(bar).direction === "rtl";
    const steps = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 };
    if (e.key in steps || e.key === "Home" || e.key === "End") {
      if (e.target.tagName === "INPUT" && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        return;
      }
      const idx = items.indexOf(document.activeElement);
      if (idx === -1) return;
      let nextIdx = idx;
      if (e.key === "Home") nextIdx = 0;
      else if (e.key === "End") nextIdx = items.length - 1;
      else nextIdx = (idx + steps[e.key] + items.length) % items.length;
      e.preventDefault();
      items[nextIdx].focus();
    }
  });
}

if (!("commandForElement" in HTMLButtonElement.prototype)) {
  document.querySelectorAll('button[command="show-modal"][commandfor]').forEach((btn) => {
    btn.addEventListener("click", () => {
      const dlg = document.getElementById(btn.getAttribute("commandfor"));
      if (dlg && typeof dlg.showModal === "function") dlg.showModal();
    });
  });
}

if (!("closedBy" in HTMLDialogElement.prototype)) {
  const outside = (e, dialog) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  document.querySelectorAll('dialog[closedby="any"]').forEach((dialog) => {
    let pressedOutside = false;
    dialog.addEventListener("pointerdown", (e) => {
      pressedOutside = outside(e, dialog);
    });
    dialog.addEventListener("pointerup", (e) => {
      if (pressedOutside && outside(e, dialog)) dialog.close();
    });
  });
}

function htmlToPlainText(html) {
  if (!html) return "";
  try {
    const doc = new DOMParser().parseFromString(String(html), "text/html");
    doc.querySelectorAll("br").forEach((br) => br.replaceWith("\n"));
    doc.querySelectorAll("p, div, li, tr").forEach((el) => el.append("\n"));
    return (doc.body.textContent || "").replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  } catch {
    return String(html).replace(/<[^>]+>/g, "").trim();
  }
}

function flattenTronclassSubjects(items, out = []) {
  for (const item of items || []) {
    if (!item) continue;
    if (Array.isArray(item.sub_subjects) && item.sub_subjects.length) {
      flattenTronclassSubjects(item.sub_subjects, out);
    } else {
      out.push(item);
    }
  }
  return out;
}

const TC_TYPE_LABELS = {
  single_selection: "單選",
  multiple_selection: "多選",
  true_or_false: "是非",
  fill_in_blank: "填空",
  short_answer: "簡答",
  clozed: "克漏字",
};

async function loadFromTronclassQuery() {
  if (!queryExamId || !querySubmissionId) return false;
  docBadge.textContent = "正在從 TronClass 載入…";
  const safeExamId = String(queryExamId).replace(/[^0-9A-Za-z_-]/g, "");
  stageEl.innerHTML = `<section class="exam-welcome-card"><div class="exam-welcome-seal" aria-hidden="true">試</div><h1>正在載入試題…</h1><p>正在讀取測驗 #${safeExamId} 的全部題目。</p></section>`;
  try {
    const [examRes, subRes] = await Promise.all([
      fetch(`/tronclass/api/exams/${encodeURIComponent(queryExamId)}`),
      fetch(
        `/tronclass/api/exams/${encodeURIComponent(queryExamId)}/submissions/${encodeURIComponent(querySubmissionId)}`,
      ),
    ]);
    if (!examRes.ok || !subRes.ok) throw new Error("fetch_failed");
    const exam = await examRes.json();
    const sub = await subRes.json();
    const questions = flattenTronclassSubjects(sub?.subjects_data?.subjects || []);
    if (!questions.length) throw new Error("no_questions");

    const totalPts =
      questions.reduce((sum, q) => sum + (Number(q.point) || 0), 0) ||
      Number(exam.total_points) ||
      0;
    const meta = [
      `- 測驗編號：${queryExamId}`,
      queryCourseId ? `- 課程編號：${queryCourseId}` : null,
      `- 題數：${questions.length} 題`,
      `- 總分：${totalPts} 分`,
      exam.limit_time ? `- 限時：${exam.limit_time} 分鐘` : "- 限時：不限時",
    ].filter(Boolean);

    const body = questions.map((q, idx) => {
      const typeLabel = TC_TYPE_LABELS[q.type] || q.type || "單選";
      const pts = Number(q.point) || 0;
      const stem = htmlToPlainText(q.description) || "（題目內容為空）";
      const lines = [`## 第 ${idx + 1} 題（${typeLabel}，${pts} 分）`, "", stem, ""];
      const opts = [...(q.options || [])].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
      opts.forEach((opt, oi) => {
        const text = htmlToPlainText(opt.content).replace(/\s*\n+\s*/g, " ").trim();
        lines.push(`${oi + 1}. ${text || "（空白選項）"}`);
      });
      if (opts.length) lines.push("");
      return lines.join("\n");
    });

    const nextKey = computeExamKey("", queryExamId);
    state.examKey = nextKey;
    state.markdown =
      [`# ${exam.title || "測驗"}`, "", ...meta, "", "---", "", ...body].join("\n").trimEnd() + "\n";

    // Restore any saved handwritten progress for this exact exam instead of wiping it.
    const existingInk =
      loadInkForKey(nextKey) ||
      (saved?.ink && (!saved.examKey || saved.examKey === nextKey) ? saved.ink : null);
    if (existingInk) {
      inkManager.importData(existingInk);
    } else {
      inkManager.pages.clear();
      inkManager.history = [];
      inkManager.redoStack = [];
      inkManager.emitHistory();
    }

    saveNow();
    rebuildPaper({ preserveZoom: false });
    announce(`已從 TronClass 載入試卷，共 ${state.exam.totalCount} 題`);
    return true;
  } catch (err) {
    console.error("Failed to load exam from TronClass:", err);
    renderWelcomeState();
    announce("無法直接讀取 TronClass 試題，請改從「匯出試題」或上傳 .md");
    return false;
  }
}

syncSettingsUI();
setTool("pen");
bindSettingsControls();
if (handoff) {
  saveNow();
  rebuildPaper({ preserveZoom: false });
  announce(`已從 TronClass 載入試卷，共 ${state.exam.totalCount} 題`);
} else if (queryExamId && querySubmissionId) {
  loadFromTronclassQuery();
} else {
  rebuildPaper({ preserveZoom: false });
}
if (document.fonts && document.fonts.ready) {
  document.fonts.ready.then(() => {
    if (state.markdown && state.markdown.trim()) {
      rebuildPaper({ preserveZoom: true });
    }
  });
}
