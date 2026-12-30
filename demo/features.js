import OpenCC from "opencc-js";
import {defaults as paletteDefaults, paletteForScheme, applyDemoPalette, prepareBackground, extractPalette} from "./dashboard-theme.js";

(() => {
  "use strict";
  // Static GitHub Pages preview; only Hitokoto public API is contacted.
  const $ = id => document.getElementById(id);
  const KEY = "nutc-portal-demo-features-v1";
  const toTraditional = OpenCC.Converter({ from: "cn", to: "twp" });
  const schemes = [
    ["tonalSpot","Tonal Spot",343], ["vibrant","Vibrant",338],
    ["expressive","Expressive",274], ["fidelity","Fidelity",345],
    ["content","Content",326], ["monochrome","Monochrome",0],
    ["neutral","Neutral",320], ["rainbow","Rainbow",200], ["fruitSalad","Fruit Salad",42],
  ];
  const defaults = () => ({
    username:"Demo User", avatar:"", background:"", sourcePalette:[...paletteDefaults], scheme:"tonalSpot",
    colorfulness:1, themeBrightness:1, program:"day",
    hitokotoEnabled:false, hitokotoLanguage:"original",
    hitokotoSpeaker:true, hitokotoSource:true,
  });
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  function load() {
    const state = defaults();
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || "null");
      if (!saved || typeof saved !== "object") return state;
      if (typeof saved.username === "string" && saved.username.trim()) state.username = saved.username.trim().slice(0, 40);
      if (typeof saved.avatar === "string" && /^data:image\/(png|jpeg|webp);base64,/i.test(saved.avatar)) state.avatar = saved.avatar.slice(0, 3000000);
      if (typeof saved.background === "string" && /^data:image\/(png|jpeg|webp|gif);base64,/i.test(saved.background)) state.background = saved.background.slice(0, 4500000);
      if (Array.isArray(saved.sourcePalette)&&saved.sourcePalette.length===5&&saved.sourcePalette.every(v=>/^#[0-9a-f]{6}$/i.test(v))) state.sourcePalette=[...saved.sourcePalette];
      if (schemes.some(item => item[0] === saved.scheme)) state.scheme = saved.scheme;
      if (Number.isFinite(saved.colorfulness)) state.colorfulness = clamp(saved.colorfulness, .5, 1.5);
      if (Number.isFinite(saved.themeBrightness)) state.themeBrightness = clamp(saved.themeBrightness, .5, 1.5);
      if (["day","evening","weekend"].includes(saved.program)) state.program = saved.program;
      state.hitokotoEnabled = saved.hitokotoEnabled === true;
      if (["original","en","ja"].includes(saved.hitokotoLanguage)) state.hitokotoLanguage = saved.hitokotoLanguage;
      state.hitokotoSpeaker = saved.hitokotoSpeaker !== false;
      state.hitokotoSource = saved.hitokotoSource !== false;
    } catch { /* Browser-local storage may be unavailable. */ }
    return state;
  }
  const state = load();
  let settingsSnapshot=null, quoteSnapshot=null;
  function notify(text) { $("demoFeatureStatus").textContent = text; }
  function persist(value=state, force=false) {
    if(settingsSnapshot&&!force) return;
    try { localStorage.setItem(KEY, JSON.stringify(value)); }
    catch { notify("瀏覽器儲存空間不足：設定僅能暫時預覽。"); }
  }
  const sampleQuote = {
    text:"每一個不曾起舞的日子，都是對生命的辜負。",
    speaker:"尼采（展示資料）", source:"範例語錄",
    url:"https://hitokoto.cn/", sample:true,
  };
  let quote = null, quoteRequest = 0, lastFetchAt = 0;

  function renderProfile() {
    $("demoUsername").textContent = state.username;
    $("demoAvatarInitial").hidden = !!state.avatar;
    $("demoAvatarImage").hidden = !state.avatar;
    if (state.avatar) $("demoAvatarImage").src = state.avatar;
    else $("demoAvatarImage").removeAttribute("src");
  }
  function syncFeatureRange(input) {
    if (!input) return;
    input.style.setProperty("--attr-min", input.min || "0");
    input.style.setProperty("--attr-max", input.max || "100");
    input.style.setProperty("--control-value", input.value || "0");
  }
  function schemePalette(scheme, colorfulness, themeBrightness) {
    const colors = paletteForScheme(state.sourcePalette, {colorScheme:scheme[0],colorfulness,brightness:themeBrightness});
    return {primary:colors[0],colors};
  }
  function renderAppearance() {
    const scheme = schemes.find(item => item[0] === state.scheme) || schemes[0];
    const generated = schemePalette(scheme, state.colorfulness, state.themeBrightness);
    applyDemoPalette(document.documentElement,state.sourcePalette,{colorScheme:state.scheme,colorfulness:state.colorfulness,brightness:state.themeBrightness});
    $("demoColorfulness").value = String(state.colorfulness);
    $("demoColorfulnessValue").textContent = state.colorfulness.toFixed(2);
    syncFeatureRange($("demoColorfulness"));
    $("demoThemeBrightness").value = String(state.themeBrightness);
    $("demoThemeBrightnessValue").textContent = state.themeBrightness.toFixed(2);
    syncFeatureRange($("demoThemeBrightness"));
    for (const item of $("demoColorSchemeOptions").children) {
      item.setAttribute("aria-checked", String(item.dataset.scheme === state.scheme));
      const itemScheme = schemes.find(entry => entry[0] === item.dataset.scheme);
      const swatch = item.querySelector("[data-scheme-swatch]");
      if (itemScheme && swatch) {
        const { colors } = schemePalette(itemScheme, state.colorfulness, state.themeBrightness);
        swatch.style.background = "linear-gradient(180deg, " + colors[0] + " 50%, " + (colors[1] || colors[0]) + " 50%)";
      }
    }
    const summaryDot = $("demoSummaryThemeDot");
    const summaryName = $("demoSummaryThemeName");
    if (summaryName) summaryName.textContent = scheme[1];
    if (summaryDot) {
      summaryDot.style.background = "linear-gradient(180deg, " + generated.colors[0] + " 50%, " + (generated.colors[1] || generated.colors[0]) + " 50%)";
    }
    const themeIcon = $("demoIconTheme");
    const bgIcon = $("demoIconBackground");
    const featuresIcon = $("demoIconFeatures");
    if (themeIcon) themeIcon.style.setProperty("--card-chip-accent", generated.colors[0]);
    if (bgIcon) bgIcon.style.setProperty("--card-chip-accent", generated.colors[1] || generated.colors[0]);
    if (featuresIcon) featuresIcon.style.setProperty("--card-chip-accent", generated.colors[2] || generated.colors[0]);
    const preview = $("demoColorPreview");
    preview.replaceChildren();
    for (const color of generated.colors) {
      const swatch = document.createElement("span");
      swatch.style.backgroundColor = color;
      preview.append(swatch);
    }
    if (state.background) {
      document.body.style.setProperty("--demo-background-image", 'url("' + state.background + '")');
      document.body.dataset.customBackground = "true";
    } else {
      document.body.style.removeProperty("--demo-background-image");
      delete document.body.dataset.customBackground;
    }
    $("demoRemoveBackground").disabled = !state.background;
    $("demoRemoveBackground").hidden = !state.background;
  }
  function syncDemoFeaturesSummary() {
    const label = { day:"日間部", evening:"進修部夜間班", weekend:"進修部假日班" }[state.program] || "日間部";
    const summary = $("demoSummaryFeatures");
    if (summary) summary.textContent = label + " · 一言" + (state.hitokotoEnabled ? "開" : "關");
  }
  function renderProgram() {
    $("demoAcademicProgram").value = state.program;
    $("demoAcademicProgram").dispatchEvent(new Event("demo:sync"));
    $("demoProgramLabel").textContent = {
      day:"日間部", evening:"進修部夜間班", weekend:"進修部假日班",
    }[state.program];
    if(!settingsSnapshot) window.NutcDemo?.setAcademicProgram(state.program);
    syncDemoFeaturesSummary();
  }
  function credits() {
    const visible = state.hitokotoEnabled && Boolean(quote);
    const speaker = visible && state.hitokotoSpeaker, source = visible && state.hitokotoSource;
    $("demoQuoteSpeakerRow").hidden = !speaker;
    $("demoQuoteSourceRow").hidden = !source;
    $("demoQuoteCredits").hidden = !(speaker || source);
    $("demoQuoteLink").hidden = !(speaker || source);
    if (!visible) return;
    $("demoQuoteSpeaker").textContent = quote.speaker || "未提供";
    $("demoQuoteSource").textContent = quote.source || "未提供";
    $("demoQuoteLink").href = quote.url;
  }
  function quoteControls() {
    $("demoHitokotoEnabled").checked = state.hitokotoEnabled;
    $("demoHitokotoLanguage").value = state.hitokotoLanguage;
    $("demoHitokotoLanguage").dispatchEvent(new Event("demo:sync"));
    $("demoHitokotoSpeaker").checked = state.hitokotoSpeaker;
    $("demoHitokotoSource").checked = state.hitokotoSource;
    for (const id of ["demoHitokotoLanguage","demoHitokotoSpeaker","demoHitokotoSource"]) $(id).disabled = !state.hitokotoEnabled;
    $("demoQuoteRefresh").hidden = !state.hitokotoEnabled;
    syncDemoFeaturesSummary();
  }
  async function translate(text, language) {
    const localTranslator = window.Translator;
    if (!localTranslator?.create || !localTranslator.availability) return null;
    try {
      if (await localTranslator.availability({sourceLanguage:"zh", targetLanguage:language}) !== "available") return null;
      const translator = await localTranslator.create({sourceLanguage:"zh", targetLanguage:language});
      try {
        const result = await Promise.race([
          translator.translate(text),
          new Promise((_, reject) => setTimeout(() => reject(new Error("Translation timeout")), 3500)),
        ]);
        return typeof result === "string" && result.trim() ? result.trim() : null;
      } finally { translator.destroy?.(); }
    } catch { return null; }
  }
  async function renderQuote() {
    const version = ++quoteRequest;
    if (!state.hitokotoEnabled || !quote) {
      $("demoWelcomeSubtitle").textContent = "你的校園日常，一眼掌握。";
      $("demoWelcomeSubtitle").lang = "zh-Hant";
      $("demoQuoteStatus").textContent = "";
      credits(); return;
    }
    $("demoWelcomeSubtitle").textContent = "「" + quote.text + "」";
    $("demoWelcomeSubtitle").lang = "zh-Hant";
    $("demoQuoteStatus").textContent = quote.sample ? "離線展示語錄（非即時來源）" : "";
    credits();
    if (state.hitokotoLanguage === "original") return;
    const translated = await translate(quote.text, state.hitokotoLanguage);
    if (version !== quoteRequest || !state.hitokotoEnabled) return;
    if (translated) {
      $("demoWelcomeSubtitle").textContent = "「" + translated + "」";
      $("demoWelcomeSubtitle").lang = state.hitokotoLanguage;
      $("demoQuoteStatus").textContent = quote.sample ? "示範語錄 · 本機翻譯" : "";
    } else {
      $("demoQuoteStatus").textContent = "本機翻譯不支援此語言，顯示繁體中文" +
        (quote.sample ? "（離線範例）" : "") + "。";
    }
  }
  async function refreshQuote() {
    if (!state.hitokotoEnabled || $("demoQuoteRefresh").disabled) return;
    if (Date.now() - lastFetchAt < 5000) {
      $("demoQuoteStatus").textContent = "請稍候再換一句。";
      return;
    }
    lastFetchAt = Date.now();
    $("demoQuoteRefresh").disabled = true;
    $("demoQuoteStatus").textContent = "正在取得一言…";
    try {
      // The only external API. Never sends user cookies or university data.
      const response = await fetch("https://v1.hitokoto.cn/?encode=json&max_length=100", {
        method:"GET", mode:"cors", credentials:"omit", cache:"no-store", signal:AbortSignal.timeout(5500),
      });
      if (!response.ok) throw new Error("Hitokoto unavailable");
      const data = await response.json();
      if (typeof data.hitokoto !== "string" || !data.hitokoto.trim()) throw new Error("Invalid response");
      const uuid = typeof data.uuid === "string" && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(data.uuid) ? data.uuid : null;
      quote = {
        text:toTraditional(data.hitokoto.trim().slice(0,280)),
        speaker:toTraditional(typeof data.from_who === "string" ? data.from_who.slice(0,100) : ""),
        source:toTraditional(typeof data.from === "string" ? data.from.slice(0,100) : ""),
        url:uuid ? "https://hitokoto.cn?uuid=" + uuid : "https://hitokoto.cn/",
        sample:false,
      };
    } catch { quote = quote || sampleQuote; }
    finally { $("demoQuoteRefresh").disabled = false; }
    void renderQuote();
  }

  const readImage = file => new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result||""));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
  async function validatedImage(file, background) {
    const limit=background?3000000:2000000;
    const allowed=background?/^image\/(png|jpeg|webp|gif)$/:/^image\/(png|jpeg|webp)$/;
    if(!file||!allowed.test(file.type)||file.size>limit||file.size<12)
      throw new Error("請選擇有效圖片：背景上限 3 MB、頭像上限 2 MB。");
    const b=new Uint8Array(await file.slice(0,16).arrayBuffer());
    const four=(start,end)=>String.fromCharCode(...b.slice(start,end));
    const magic=(b[0]===255&&b[1]===216&&b[2]===255)||(b[0]===137&&four(1,4)==="PNG")||(four(0,4)==="RIFF"&&four(8,12)==="WEBP")||(background&&four(0,3)==="GIF");
    if(!magic)throw new Error("圖片格式不正確。");
    const data=await readImage(file);
    const image=await new Promise((resolve,reject)=>{const i=new Image();i.onload=()=>resolve(i);i.onerror=()=>reject(new Error("無法讀取圖片。"));i.src=data;});
    if(!image.naturalWidth||image.naturalWidth*image.naturalHeight>60000000)throw new Error("圖片尺寸過大。");
    if(background){
      const result=await prepareBackground(data);
      if(!result.palette||!result.prepared.startsWith("data:image/jpeg"))throw new Error("無法處理圖片。");
      return {data:result.prepared,palette:result.palette};
    }
    const scale=Math.min(1,512/Math.max(image.naturalWidth,image.naturalHeight));
    const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
    canvas.getContext("2d").drawImage(image,0,0,canvas.width,canvas.height);
    return {data:canvas.toDataURL("image/webp",.9)};
  }
  let accountAvatar="",accountEpoch=0;
  function accountPreview(){
    const img=$("demoAvatarPreview"),fallback=$("demoAvatarPreviewFallback");
    img.hidden=!accountAvatar;fallback.hidden=!!accountAvatar;
    if(accountAvatar)img.src=accountAvatar;else img.removeAttribute("src");
    $("demoRemoveAvatar").disabled=!accountAvatar;
  }
  function openAccount(){
    if($("demoAccountDialog").open)return;
    accountEpoch++;accountAvatar=state.avatar;
    $("demoUsernameInput").value=state.username;
    $("demoAccountStatus").textContent="";
    $("demoAccountSave").disabled=false;
    accountPreview();$("demoAccountDialog").showModal();
  }
  $("demoAccountButton").addEventListener("click",openAccount);
  $("demoAccountDialog").addEventListener("close",()=>{if(!$("demoAccountDialog").open){accountEpoch++;accountAvatar="";}});
  $("demoAccountForm").addEventListener("submit",event=>{
    event.preventDefault();
    const name=$("demoUsernameInput").value.trim().slice(0,40);
    if(!name){$("demoAccountStatus").textContent="請輸入顯示名稱。";$("demoUsernameInput").focus();return;}
    state.username=name;state.avatar=accountAvatar;persist();renderProfile();$("demoAccountDialog").close();
  });
  $("demoAvatarChoose").addEventListener("click",()=>{$("demoAvatarFile").value="";$("demoAvatarFile").click();});
  $("demoAvatarFile").addEventListener("change",async event=>{
    const file=event.target.files?.[0];if(!file)return;
    const epoch=++accountEpoch;$("demoAccountSave").disabled=true;$("demoAccountStatus").textContent="讀取圖片…";
    try{const result=await validatedImage(file,false);if(epoch!==accountEpoch||!$("demoAccountDialog").open)return;accountAvatar=result.data;accountPreview();$("demoAccountStatus").textContent="圖片會在儲存後套用。";}
    catch(error){if(epoch===accountEpoch)$("demoAccountStatus").textContent=error.message;}
    finally{if(epoch===accountEpoch)$("demoAccountSave").disabled=false;event.target.value="";}
  });
  $("demoRemoveAvatar").addEventListener("click",()=>{
    accountEpoch++;accountAvatar="";accountPreview();$("demoAccountSave").disabled=false;$("demoAccountStatus").textContent="帳號圖片會在儲存後移除。";
  });
  let backgroundEpoch=0,pendingBackground=null;
  function resetBackgroundChooser(){
    backgroundEpoch++;pendingBackground=null;$("demoBackgroundPreview").hidden=true;
    $("demoBackgroundPreviewImage").removeAttribute("src");$("demoBackgroundApply").disabled=true;
    $("demoBackgroundStatus").textContent="";$("demoChooseBackgroundFile").disabled=false;$("demoBackgroundFile").value="";
  }
  $("demoBackgroundChoose").addEventListener("click",()=>{
    if($("demoBackgroundDialog").open)return;resetBackgroundChooser();$("demoBackgroundDialog").showModal();
  });
  for(const id of ["demoBackgroundClose","demoBackgroundCancel"])$(id).addEventListener("click",()=>$("demoBackgroundDialog").close());
  $("demoBackgroundDialog").addEventListener("close",()=>{if(!$("demoBackgroundDialog").open)resetBackgroundChooser();});
  $("demoChooseBackgroundFile").addEventListener("click",()=>{$("demoBackgroundFile").value="";$("demoBackgroundFile").click();});
  async function chooseBackground(file,source){
    if(!file||!$("demoBackgroundDialog").open)return;
    const epoch=++backgroundEpoch;
    pendingBackground=null;$("demoBackgroundApply").disabled=true;$("demoBackgroundPreview").hidden=true;$("demoBackgroundStatus").textContent="讀取圖片…";
    try{const result=await validatedImage(file,true);if(epoch!==backgroundEpoch||!$("demoBackgroundDialog").open)return;
      pendingBackground=result;$("demoBackgroundPreviewImage").src=result.data;$("demoBackgroundPreviewName").textContent=file.name||"圖片";$("demoBackgroundPreviewSource").textContent=source;$("demoBackgroundPreview").hidden=false;$("demoBackgroundApply").disabled=false;$("demoBackgroundStatus").textContent="";
    }catch(error){if(epoch===backgroundEpoch)$("demoBackgroundStatus").textContent=error.message;}
  }
  $("demoBackgroundFile").addEventListener("change",event=>void chooseBackground(event.target.files?.[0],"從檔案選擇"));
  const drop=$("demoBackgroundDropzone");
  ["dragover","dragenter"].forEach(type=>drop.addEventListener(type,event=>{event.preventDefault();drop.classList.add("drag-over");}));
  ["drop","dragleave"].forEach(type=>drop.addEventListener(type,event=>{event.preventDefault();drop.classList.remove("drag-over");}));
  drop.addEventListener("drop",event=>void chooseBackground(event.dataTransfer?.files?.[0],"拖曳圖片"));
  $("demoBackgroundDialog").addEventListener("paste",event=>{
    const img=[...(event.clipboardData?.files||[])].find(file=>file.type.startsWith("image/"));
    event.preventDefault();if(img)void chooseBackground(img,"從剪貼簿貼上");else $("demoBackgroundStatus").textContent="剪貼簿裡沒有圖片。";
  });
  function commitBackground(data,palette){
    state.background=data;state.sourcePalette=[...palette];
    if(settingsSnapshot){settingsSnapshot.background=data;settingsSnapshot.sourcePalette=[...palette];persist(settingsSnapshot,true);} else persist();
    renderAppearance();
  }
  $("demoBackgroundApply").addEventListener("click",()=>{
    if(!pendingBackground)return;commitBackground(pendingBackground.data,pendingBackground.palette);$("demoBackgroundDialog").close();notify("背景已儲存在此瀏覽器。");
  });
  $("demoRemoveBackground").addEventListener("click",()=>{
    commitBackground("",paletteDefaults);notify("背景圖片已清除。");
  });
  window.NutcDemoFeatures={
    beginSettings(){ settingsSnapshot={...state,sourcePalette:[...state.sourcePalette]};quoteSnapshot=quote;notify(""); },
    applySettings(){ settingsSnapshot=null;quoteSnapshot=null;persist();renderProgram();quoteControls();if(state.hitokotoEnabled&&!quote)void refreshQuote();else void renderQuote(); },
    cancelSettings(){ if(!settingsSnapshot)return;Object.assign(state,settingsSnapshot);settingsSnapshot=null;quote=quoteSnapshot;quoteSnapshot=null;renderAppearance();renderProgram();quoteControls();void renderQuote(); }
  };
  for (const [id,name] of schemes) {
    const button = document.createElement("button");
    button.type = "button"; button.className = "theme-scheme-tile";
    button.dataset.scheme = id;
    button.setAttribute("role","radio");
    const swatch = document.createElement("span");
    swatch.className = "theme-scheme-swatch";
    swatch.dataset.schemeSwatch = id;
    swatch.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    label.className = "min-w-0 truncate";
    label.textContent = name;
    button.append(swatch, label);
    button.addEventListener("click", () => { state.scheme = id; renderAppearance(); persist(); });
    $("demoColorSchemeOptions").append(button);
  }
  $("demoColorfulness").addEventListener("input", event => {
    state.colorfulness = Number(event.target.value); renderAppearance(); persist();
  });
  $("demoThemeBrightness").addEventListener("input", event => {
    state.themeBrightness = Number(event.target.value); renderAppearance(); persist();
  });
  $("resetAppearance").addEventListener("click", () => {
    Object.assign(state, {
      scheme: "tonalSpot",
      colorfulness: 1,
      themeBrightness: 1,
      hitokotoEnabled: false,
      hitokotoLanguage: "original",
      hitokotoSpeaker: true,
      hitokotoSource: true,
    });
    quote = null;
    notify("");
    renderAppearance();
    quoteControls();
    if(!settingsSnapshot) void renderQuote();
    persist();
  });
  $("demoAcademicProgram").addEventListener("change", event => {
    if (!["day","evening","weekend"].includes(event.target.value)) return;
    state.program = event.target.value; persist(); renderProgram();
  });
  $("demoHitokotoEnabled").addEventListener("change", event => {
    state.hitokotoEnabled = event.target.checked; persist(); quoteControls();
    if(!settingsSnapshot){if(state.hitokotoEnabled&&!quote)void refreshQuote();else void renderQuote();}
  });
  $("demoHitokotoLanguage").addEventListener("change", event => {
    state.hitokotoLanguage = event.target.value; persist(); if(!settingsSnapshot)void renderQuote();
  });
  $("demoHitokotoSpeaker").addEventListener("change", event => {
    state.hitokotoSpeaker = event.target.checked; persist(); if(!settingsSnapshot)credits();
  });
  $("demoHitokotoSource").addEventListener("change", event => {
    state.hitokotoSource = event.target.checked; persist(); if(!settingsSnapshot)credits();
  });
  $("demoQuoteRefresh").addEventListener("click", () => void refreshQuote());

  // Attendance category filters operate exclusively on invented fixture data.
  const absences = [{kind:"leave",title:"已核准請假",detail:"10/15 · 事假 · 1 節（範例）"}];
  function renderAbsences(kind) {
    const container = $("demoAbsenceEvents"); container.replaceChildren();
    const subset = absences.filter(entry => kind === "all" || entry.kind === kind);
    for (const item of subset) {
      const card = document.createElement("div"), dot = document.createElement("span");
      card.className = "attendance-event"; dot.className = "event-dot";
      const content = document.createElement("div");
      const title = document.createElement("strong"); title.textContent = item.title;
      const sub = document.createElement("small"); sub.textContent = item.detail;
      content.append(title,sub); card.append(dot,content); container.append(card);
    }
    if (!subset.length) {
      const empty = document.createElement("p");
      empty.className = "absence-empty"; empty.textContent = "這個分類目前沒有示範紀錄。";
      container.append(empty);
    }
    document.querySelectorAll("[data-demo-absence]").forEach(button => {
      button.setAttribute("aria-pressed",String(button.dataset.demoAbsence === kind));
    });
  }
  document.querySelectorAll("[data-demo-absence]").forEach(button => {
    button.addEventListener("click", () => renderAbsences(button.dataset.demoAbsence));
  });

  const serverButton=$("demoServerButton"),menu=$("demoServerOptions"),menuRoot=$("demoServerMenu");
  function serverMenu(open,focus=false){
    serverButton.setAttribute("aria-expanded",String(open));menu.setAttribute("aria-hidden",String(!open));menu.inert=!open;menu.dataset.state=open?"open":"closed";
    if(open&&focus)menu.querySelector("[role=menuitem]").focus();
    if(!open&&focus)serverButton.focus();
  }
  serverButton.addEventListener("click",()=>serverMenu(serverButton.getAttribute("aria-expanded")!=="true"));
  menuRoot.addEventListener("keydown",event=>{
    const items=[...menu.querySelectorAll("[role=menuitem]")],index=items.indexOf(document.activeElement);
    if(event.key==="Escape"){event.preventDefault();serverMenu(false,true);}
    if(event.key==="ArrowDown"||event.key==="ArrowUp"){event.preventDefault();serverMenu(true);items[(index+(event.key==="ArrowDown"?1:items.length-1)+items.length)%items.length]?.focus();}
  });
  document.addEventListener("pointerdown",e=>{if(!menuRoot.contains(e.target))serverMenu(false);});
  $("demoServerAccount").addEventListener("click",()=>{serverMenu(false);openAccount();});
  $("demoServerLogout").addEventListener("click",()=>{serverMenu(false);$("demoServerDialog").showModal();});
  $("demoServerLogoutConfirm").addEventListener("click",()=>{
    serverButton.dataset.demoSession="signed-out";
    serverButton.title="模擬已登出";
    $("demoServerDialog").close();
  });
  function simulate(steps,statusId) {
    const update=$("demoUpdateServer"),restart=$("demoRestartServer");
    if(update.disabled||restart.disabled)return;
    update.disabled=restart.disabled=true;let step=0;
    const next=()=>{
      $(statusId).textContent=steps[step++];
      if(step<steps.length)setTimeout(next,350);
      else{update.disabled=restart.disabled=false;$(statusId).textContent+="（純展示，沒有修改伺服器）";}
    };next();
  }
  $("demoUpdateServer").addEventListener("click",()=>simulate(["模擬檢查版本…","模擬安裝依賴…","模擬重新編譯…","模擬驗證資源…","模擬更新完成"],"demoUpdateStatus"));
  $("demoRestartServer").addEventListener("click",()=>simulate(["模擬停止服務…","模擬重新啟動…","模擬已連線"],"demoRestartStatus"));

  renderProfile(); renderAppearance(); renderProgram();
  quoteControls(); renderAbsences("all");
  if(state.background && state.sourcePalette.every((v,i)=>v===paletteDefaults[i])) {const source=state.background;void extractPalette(source).then(palette=>{if(state.background===source){state.sourcePalette=palette;persist();renderAppearance();}});}
  if (state.hitokotoEnabled) void refreshQuote();
  else void renderQuote();
})();