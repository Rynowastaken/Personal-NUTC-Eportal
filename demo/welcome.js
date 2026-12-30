/* Only static local simulation. No forms, credentials, tokens, storage, API,
 * authentication, popups, redirects, or external resource requests. */
import "../public/icons.js";

const $ = (id) => document.getElementById(id);
const page = document.body.dataset.page;
const params = new URLSearchParams(location.search);
const reduce = matchMedia("(prefers-reduced-motion: reduce)");
const icons = () => window.NutcIcons?.render();
const targets = Object.freeze({
  ais: Object.freeze({ title: "學生管理", file: "./ais.html" }),
  tronclass: Object.freeze({ title: "TronClass", file: "./tronclass.html" }),
  library: Object.freeze({ title: "圖書館", file: "./library.html" }),
  dashboard: Object.freeze({ title: "首頁", file: "./index.html" }),
});
const knownTarget = (key) => typeof key === "string" && Object.hasOwn(targets, key);
const show = (element, visible) => element?.classList.toggle("hidden", !visible);
const goHome = () => location.assign("./index.html");

let generation = 0;
const timers = new Set();
function clearRun() {
  generation += 1;
  for (const handle of timers) {
    clearTimeout(handle); clearInterval(handle);
  }
  timers.clear();
}
function thenAfter(ms, fn) {
  const run = generation;
  const handle = setTimeout(() => {
    timers.delete(handle);
    if (generation === run) fn();
  }, reduce.matches ? Math.min(ms, 100) : ms);
  timers.add(handle);
}
function repeatEvery(ms, fn) {
  const run = generation;
  const handle = setInterval(() => { if (generation === run) fn(); }, ms);
  timers.add(handle);
  return () => { clearInterval(handle); timers.delete(handle); };
}
function selectButtons(selector, value) {
  document.querySelectorAll(selector).forEach((b) => {
    b.setAttribute("aria-pressed", String(b.dataset.serverScenario === value || b.dataset.launchScenario === value));
  });
}

if (page === "server") initServer();
if (page === "launch") initLaunch();
icons();

function initServer() {
  const pageCard = $("pageCard"), busyCard = $("busyCard"), errorCard = $("errorCard"), successCard = $("successCard");
  const submit = $("demoSubmit");
  const returnTarget = params.get("target") ?? params.get("next");
  if (knownTarget(returnTarget)) {
    $("serverOpenDemo").href = "./launch.html?target=" + returnTarget;
    $("serverOpenDemo").textContent = "試用開啟" + targets[returnTarget].title;
  }
  const allowed = new Set(["ready", "busy", "error"]);
  const initial = allowed.has(params.get("scenario")) ? params.get("scenario") : "ready";
  const setStatus = (kind, text) => {
    $("statusDot").style.backgroundColor = ({ready: "var(--accent)", busy: "var(--accent)", error: "#f07178", success: "#7fd5ad"})[kind];
    $("statusTitle").textContent = text;
  };
  $("statusTitle").setAttribute("aria-live", "polite");
  function display(mode) {
    show(pageCard, mode === "ready");
    show(busyCard, mode === "busy");
    show(errorCard, mode === "error");
    show(successCard, mode === "success");
  }
  function scenario(mode) {
    clearRun();
    submit.disabled = false;
    submit.textContent = "模擬登入";
    selectButtons("[data-server-scenario]", mode);
    display(mode);
    if (mode === "busy") {
      setStatus("busy", "示範：Server ePortal 正在忙碌");
      let seconds = 3;
      $("busyCountdown").textContent = "將於 3 秒後模擬重試…";
      const stop = repeatEvery(1000, () => {
        seconds -= 1;
        $("busyCountdown").textContent = "將於 " + Math.max(0, seconds) + " 秒後模擬重試…";
        if (seconds <= 0) { stop(); scenario("ready"); }
      });
    } else if (mode === "error") {
      setStatus("error", "示範登入失敗");
      $("errorTitle").textContent = "無法登入（示範）";
      $("errorMessage").textContent = "這是預設的登入失敗展示，不代表真實學校系統的狀態。";
      $("errorCode").textContent = "DEMO_LOGIN_FAILED";
    } else if (mode === "success") {
      setStatus("success", "示範登入完成");
    } else {
      setStatus("ready", "等待示範登入");
    }
    icons();
  }
  submit.addEventListener("click", () => {
    if (submit.disabled) return;
    clearRun();
    submit.disabled = true;
    submit.textContent = "正在模擬登入…";
    setStatus("busy", "正在模擬登入…");
    thenAfter(850, () => scenario("success"));
  });
  $("closeButton").addEventListener("click", goHome);
  $("busyRetryButton").addEventListener("click", () => scenario("ready"));
  $("retryButton").addEventListener("click", () => scenario("ready"));
  document.querySelectorAll("[data-server-scenario]").forEach((b) => {
    b.addEventListener("click", () => scenario(b.dataset.serverScenario));
  });
  scenario(initial);
  window.addEventListener("pagehide", clearRun);
  window.addEventListener("pageshow", (event) => { if (event.persisted) scenario(initial); });
}

function initLaunch() {
  /* Only predefined local entry pages. URL query strings never become URLs,
   * endpoint paths, HTML, or an untrusted label. */
  const requestedTarget = params.get("target") ?? params.get("module") ?? "ais";
  const target = knownTarget(requestedTarget) ? targets[requestedTarget] : null;
  const allowed = new Set(["success", "busy", "error", "login-required"]);
  const initial = allowed.has(params.get("scenario")) ? params.get("scenario") : "success";
  const log = $("launchLog"), success = $("launchSuccess"), error = $("launchError"), iconTile = $("launchSpinner");
  const stage = $("launchStage"), detail = $("launchDetail"), heading = $("launchTitle"), description = $("launchDescription");
  const elapsed = $("launchElapsed"), targetCaption = $("launchTarget");
  const retry = $("launchRetry"), login = $("launchLogin"), openDemo = $("launchOpenDemo");
  let startedAt = 0, stopClock = () => {};
  const clockText = () => ((performance.now() - startedAt) / 1000).toFixed(1) + "s";
  function addLog(name, copy, color) {
    if (log.children.length >= 12) return;
    const li = document.createElement("li");
    li.className = "welcome-log-row";
    const time = document.createElement("time");
    time.textContent = clockText();
    const body = document.createElement("div");
    const label = document.createElement("strong");
    label.textContent = name;
    if (color) label.style.color = color;
    const text = document.createElement("p"); text.textContent = copy;
    body.append(label, text); li.append(time, body); log.append(li);
    log.scrollTop = log.scrollHeight;
  }
  function phase(name, copy, color = "") {
    stage.textContent = name; detail.textContent = copy;
    stage.style.color = color || "var(--accent)";
    addLog(name, copy, color);
  }
  function icon(name, spin = false) {
    iconTile.replaceChildren();
    const mark = document.createElement("i");
    mark.dataset.icon = name;
    mark.className = "h-5 w-5" + (spin ? " animate-spin" : "");
    iconTile.append(mark);
    iconTile.classList.toggle("danger", name === "warning");
    iconTile.classList.toggle("welcome-success", name === "check");
    icons();
  }
  function finishError(kind) {
    clearRun(); stopClock();
    elapsed.textContent = clockText();
    let title, copy, code;
    if (!target) {
      title = "未支援的示範系統"; copy = "此頁僅能開啟已提供的靜態示範系統。請回到示範首頁。"; code = "DEMO_TARGET_UNAVAILABLE";
    } else if (kind === "busy") {
      title = "Server ePortal 正在忙碌（示範）"; copy = "模擬其他背景作業正在使用瀏覽器設定檔。按重試可重新播放成功流程。"; code = "DEMO_PROFILE_BUSY";
    } else if (kind === "login-required") {
      title = "需要登入 Server ePortal（示範）"; copy = "模擬尚未登入的情況。您可前往不接受真實帳密的示範登入頁。"; code = "DEMO_LOGIN_REQUIRED";
    } else {
      title = "無法開啟（示範）"; copy = "模擬 ePortal 啟動失敗。沒有向學校發送請求或建立工作階段。"; code = "DEMO_LAUNCH_FAILED";
    }
    heading.textContent = title;
    description.textContent = "本機模擬流程已停止。";
    phase("error", copy, "#f4a0a5");
    icon("warning");
    $("launchErrorTitle").textContent = title;
    $("launchErrorMessage").textContent = copy;
    $("launchErrorRawText").textContent = code + "\nFictional preview; no live request was made.";
    show($("launchErrorRaw"), true);
    show(login, target !== null && kind === "login-required");
    show($("launchOfficialEportal"), target === null);
    retry.disabled = !target;
    show(error, true); show(success, false);
  }
  function finishSuccess() {
    clearRun(); stopClock();
    elapsed.textContent = clockText();
    heading.textContent = target.title + " · 示範就緒";
    description.textContent = "已完成本機模擬交接，未建立任何真實登入或 SSO 工作階段。";
    phase("ready", "靜態示範頁面已準備完成。", "#7fd5ad");
    icon("check");
    openDemo.href = target.file;
    openDemo.textContent = "開啟示範" + target.title;
    show(success, true); show(error, false);
  }
  function run(mode) {
    clearRun(); stopClock();
    log.replaceChildren();
    show(error, false); show(success, false); show(login, false);
    show($("launchOfficialEportal"), false);
    $("launchErrorRaw").open = false;
    retry.disabled = false;
    selectButtons("[data-launch-scenario]", mode);
    startedAt = performance.now();
    elapsed.textContent = "0.0s";
    targetCaption.textContent = target?.title || "未支援的示範系統";
    if (!target) { finishError("error"); return; }
    heading.textContent = "準備開啟…";
    description.textContent = "正在本機模擬建立 ePortal 單一登入交接，不會連線至任何系統。";
    icon("loader", true);
    phase("初始化", "載入啟動示範…");
    stopClock = repeatEvery(100, () => { elapsed.textContent = clockText(); });
    const steps = [
      ["request accepted", "已接收模擬開啟請求。"],
      ["profile check", "模擬檢查瀏覽器設定檔。"],
      ["browser ready", "示範瀏覽器環境就緒，未啟動校方系統。"],
      ["session verified", "模擬檢查示範工作階段。"],
      ["handoff captured", "已產生靜態示範連結，未交換任何登入資訊。"],
    ];
    let count = mode === "success" ? steps.length : (mode === "busy" ? 2 : 3);
    function next(i) {
      if (i >= count) {
        if (mode === "success") finishSuccess();
        else finishError(mode);
        return;
      }
      phase(steps[i][0], steps[i][1]);
      thenAfter(260 + (i % 2) * 90, () => next(i + 1));
    }
    thenAfter(330, () => next(0));
  }
  retry.addEventListener("click", () => run("success"));
  login.addEventListener("click", () => { if (target) location.assign("./server-login.html?target=" + requestedTarget); });
  $("launchBack").addEventListener("click", goHome);
  document.querySelectorAll("[data-launch-scenario]").forEach((b) => {
    b.addEventListener("click", () => run(b.dataset.launchScenario));
  });
  run(initial);
  window.addEventListener("pagehide", clearRun);
  window.addEventListener("pageshow", (event) => { if (event.persisted) run(initial); });
}
