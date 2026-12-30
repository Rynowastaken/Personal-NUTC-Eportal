// 100% fictional fixture catalog, inline SVG cover art, saved books, and
// database directory for the Library Hub demo.

function escapeXml(text) {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function charDisplayWidth(ch) {
  const code = ch.codePointAt(0) || 0;
  return code > 0x2e7f ? 1.9 : 1;
}

function truncateCoverText(text, maxUnits) {
  let width = 0;
  let out = "";
  const chars = Array.from(String(text || "").trim());
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const w = charDisplayWidth(ch);
    if (width + w > maxUnits) {
      return `${out.replace(/[\s,，、.;；:：-]+$/, "")}…`;
    }
    width += w;
    out += ch;
  }
  return out;
}

function wrapCoverTitle(title, maxUnits = 15, maxLines = 2) {
  const clean = String(title || "").trim().replace(/\s+/g, " ");
  if (!clean) return ["館藏書目"];
  const tokens = clean.match(/[A-Za-z0-9.+_-]+\s*|[^\sA-Za-z0-9.+_-]\s*/g) || Array.from(clean);
  const measure = (s) => Array.from(s).reduce((sum, ch) => sum + charDisplayWidth(ch), 0);
  const lines = [];
  let current = "";
  let idx = 0;

  while (idx < tokens.length && lines.length < maxLines) {
    const token = tokens[idx];
    const candidate = `${current}${token}`.trimEnd();
    if (!current || measure(candidate) <= maxUnits) {
      current += token;
      idx++;
      continue;
    }
    lines.push(current.trimEnd());
    current = "";
  }
  if (current.trim()) lines.push(current.trimEnd());

  if (idx < tokens.length) {
    const lastIdx = Math.min(lines.length, maxLines) - 1;
    lines[lastIdx] = truncateCoverText(`${lines[lastIdx]} ${tokens.slice(idx).join("")}`, maxUnits - 1.2);
  } else if (lines.length > maxLines) {
    lines.length = maxLines;
    lines[maxLines - 1] = truncateCoverText(lines[maxLines - 1], maxUnits - 1.2);
  }
  return lines.slice(0, maxLines);
}

function makeBookCoverDataUri({ title, author, callNumber, bg, accent, badge }) {
  const titleLines = wrapCoverTitle(title, 15.5, 2);
  const titleLine1 = escapeXml(titleLines[0] || "");
  const titleLine2 = escapeXml(titleLines[1] || "");
  const shortAuthor = escapeXml(truncateCoverText(String(author || "").split(/[，、；;]/)[0], 17.5));
  const shortCall = escapeXml(truncateCoverText(callNumber || "", 22));
  const tag = escapeXml(truncateCoverText(badge || "NUTC LIB", 11));

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 340" width="240" height="340">`,
    `<defs>`,
    `<linearGradient id="g" x1="0" y1="0" x2="1" y2="1">`,
    `<stop offset="0%" stop-color="${bg}"/><stop offset="100%" stop-color="#110f15"/>`,
    `</linearGradient>`,
    `</defs>`,
    `<rect width="240" height="340" rx="10" fill="url(#g)"/>`,
    `<rect x="0" y="0" width="14" height="340" fill="rgba(0,0,0,0.34)"/>`,
    `<circle cx="204" cy="54" r="74" fill="${accent}" fill-opacity="0.16"/>`,
    `<circle cx="44" cy="296" r="56" fill="${accent}" fill-opacity="0.1"/>`,
    `<rect x="28" y="26" width="90" height="22" rx="4" fill="${accent}" fill-opacity="0.22" stroke="${accent}" stroke-opacity="0.45"/>`,
    `<text x="73" y="41" text-anchor="middle" font-family="system-ui,sans-serif" font-size="10.5" font-weight="700" fill="${accent}" letter-spacing="0.06em">${tag}</text>`,
    titleLine2
      ? `<text x="28" y="128" font-family="system-ui,sans-serif" font-size="18.5" font-weight="600" fill="#f7f2f6">${titleLine1}</text><text x="28" y="156" font-family="system-ui,sans-serif" font-size="18.5" font-weight="600" fill="#f7f2f6">${titleLine2}</text>`
      : `<text x="28" y="142" font-family="system-ui,sans-serif" font-size="20" font-weight="600" fill="#f7f2f6">${titleLine1}</text>`,
    `<line x1="28" y1="184" x2="112" y2="184" stroke="${accent}" stroke-width="2.5" stroke-opacity="0.8"/>`,
    `<text x="28" y="218" font-family="system-ui,sans-serif" font-size="12.5" fill="rgba(247,242,246,0.78)">${shortAuthor}</text>`,
    `<rect x="28" y="286" width="184" height="28" rx="4" fill="rgba(255,255,255,0.06)" stroke="rgba(255,255,255,0.12)"/>`,
    `<text x="36" y="304" font-family="monospace" font-size="10.5" fill="rgba(247,242,246,0.7)">${shortCall}</text>`,
    `</svg>`,
  ].join("");

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const PALETTES = [
  ["#2d1f2b", "#f0a8c8"],
  ["#1d2930", "#7cc7d1"],
  ["#27251d", "#e8b86d"],
  ["#241f30", "#c2a2ec"],
  ["#1d2b24", "#8fd8ad"],
  ["#30211d", "#eca28c"],
];

const SEED_BOOKS = [
  {
    title: "資料密集型應用系統設計",
    author: "Martin Kleppmann 著；張家維 譯",
    publisher: "歐萊禮",
    year: 2024,
    isbn: "9789865028817",
    callNumber: "312.93 8456 113",
    campus: "三民總館",
    scopes: ["ALL", "SM", "BOOK"],
    preset: "SMNEW",
    lang: ["CHI", "中文"],
    topic: ["ARCH", "系統架構與分散式設計"],
    sdg: ["SDG09", "SDG 9 工業與創新"],
    edition: "修訂二版",
    physicalDesc: "xxii, 614 頁 : 圖 ; 23 公分",
    series: "O'Reilly 技術經典系列",
    language: "繁體中文",
    subjects: ["分散式系統", "資料庫內部原理", "高可用架構", "串流處理"],
    summary:
      "本書深入解析現代資料系統背後的儲存引擎、複製協定、分片演算法與分散式共識（Consensus），將抽象論文理論與真實資料庫、訊息佇列實務設計緊密連結。\n\n全書分為資料系統基礎、分散式資料與衍生資料三大篇章，從 B+ Tree、LSM-Tree 的讀寫權衡一路談到批處理與即時事件串流架構，適合作為後端工程與資料工程的案頭經典。",
    summarySource: "三民網路書店書目摘要（示範資料）",
    authorBio: "Martin Kleppmann 為英國劍橋大學分散式系統研究員，曾參與多項大型資料基礎設施架構設計，擅長以清晰圖解剖析一致性和容錯議題。",
    notes: ["附中英文專有名詞對照索引", "館內提供教師指定參考複本"],
    holdings: [
      { branch: "臺中科技大學 - 三民總館 (5F)", callNumber: "312.93 8456 113", itemType: "一般圖書", barcode: "D390112", status: "在架上" },
      { branch: "臺中科技大學 - 三民總館 (5F)", callNumber: "312.93 8456 113 c.2", itemType: "一般圖書", barcode: "D390113", status: "已借出" },
      { branch: "臺中科技大學 - 民生分館", callNumber: "312.93 8456 113 c.3", itemType: "一般圖書", barcode: "M210445", status: "在架上" },
    ],
  },
  {
    title: "安那其的黑色流星",
    author: "童育園 著",
    publisher: "蓋亞文化",
    year: 2025,
    isbn: "9786263841703",
    callNumber: "863.57 0006 114",
    campus: "三民總館",
    scopes: ["ALL", "SM", "BOOK"],
    preset: "SMNEW",
    lang: ["CHI", "中文"],
    topic: ["LIT", "當代華文小說"],
    sdg: ["SDG04", "SDG 4 優質教育"],
    edition: "初版",
    physicalDesc: "352 頁 ; 21 公分",
    series: "Novel 輕科幻選",
    language: "繁體中文",
    subjects: ["臺灣現代小說", "推理科幻", "都會寓言"],
    summary:
      "一顆墜落於海港工業區邊緣的黑鐵隕石，牽動三名年輕工程師與檔案管理員跨越十年的記憶拼圖。\n\n作者以細膩的都市觀察融合科幻懸疑筆法，在緊湊敘事裡探索個體意志與集體秩序之間的張力。",
    summarySource: "誠品線上書目介紹（示範資料）",
    authorBio: "童育園，臺灣新生代小說創作者，作品多關注城市空間記憶與當代青年處境，曾獲多項文學創作獎助。",
    notes: ["三民總館新進主題展選書"],
    holdings: [
      { branch: "臺中科技大學 - 三民總館 (新進專區)", callNumber: "863.57 0006 114", itemType: "圖書", barcode: "D388152", status: "在架上" },
    ],
  },
  {
    title: "Clean Architecture：無瑕的軟體架構",
    author: "Robert C. Martin 著；陳韋廷 譯",
    publisher: "博碩文化",
    year: 2023,
    isbn: "9789864343577",
    callNumber: "312.92 8543 112",
    campus: "三民總館",
    scopes: ["ALL", "SM", "MS", "BOOK"],
    preset: "SMNEW",
    lang: ["CHI", "中文"],
    topic: ["ARCH", "系統架構與分散式設計"],
    sdg: ["SDG09", "SDG 9 工業與創新"],
    edition: "精裝修訂版",
    physicalDesc: "xxx, 398 頁 : 圖 ; 23 公分",
    series: "Clean Code 系列",
    language: "繁體中文",
    subjects: ["軟體架構", "SOLID 原則", "元件設計"],
    summary:
      "闡述如何透過清晰的邊界切分（Dependency Rule），讓商業核心邏輯獨立於資料庫、框架與 UI 呈現層之外，大幅降低系統長期維護成本。\n\n涵蓋程式設計典範演進、元件凝聚與耦合度量，並透過真實案例分析何時應刻意延後技術細節決策。",
    summarySource: "三民網路書店書目摘要（示範資料）",
    authorBio: "Robert C. Martin（Uncle Bob）為軟體工程領域資深講師與敏捷宣言共同發起人之一。",
    notes: ["資管系指定延伸閱讀"],
    holdings: [
      { branch: "臺中科技大學 - 三民總館", callNumber: "312.92 8543 112", itemType: "一般圖書", barcode: "D341908", status: "已借出" },
      { branch: "臺中科技大學 - 民生分館", callNumber: "312.92 8543 112 c.2", itemType: "一般圖書", barcode: "M204118", status: "在架上" },
    ],
  },
  {
    title: "Designing Web APIs: Building APIs That Developers Love",
    author: "Brenda Jin, Saurabh Sahni, Amir Shevat",
    publisher: "O'Reilly Media",
    year: 2022,
    isbn: "9781492026921",
    callNumber: "QA76.76.A63 J56 2022",
    campus: "三民總館 · 電子書",
    scopes: ["ALL", "SM", "EBOOK"],
    preset: "SMNEW",
    lang: ["ENG", "英文"],
    topic: ["ARCH", "系統架構與分散式設計"],
    sdg: ["SDG09", "SDG 9 工業與創新"],
    edition: "1st Ed.",
    physicalDesc: "1 online resource (xx, 236 p.)",
    series: "O'Reilly Online Learning",
    language: "英文",
    subjects: ["Web API 設計", "REST", "OpenAPI", "開發者體驗"],
    summary:
      "Focused on practical API product thinking: choosing between REST, GraphQL, and webhooks, designing predictable pagination and error schemas, and establishing sustainable versioning workflows.",
    summarySource: "Google Books（示範資料）",
    authorBio: "Authors led developer platform teams at Slack and Twitter, shaping public API ecosystems used by millions of developers.",
    notes: ["校內網域／圖書館帳密驗證後可直接線上閱讀全文 PDF / ePub"],
    holdings: [
      { branch: "臺中科技大學 - 電子書平台", callNumber: "EBOOK QA76.76.A63", itemType: "電子書 (無複本限制)", barcode: "EB-88201", status: "可線上閱讀" },
    ],
  },
  {
    title: "臨床照護溝通與病人安全實務",
    author: "林慧芳 主編",
    publisher: "華杏出版",
    year: 2025,
    isbn: "9789861947129",
    callNumber: "419.7 8742 114",
    campus: "民生分館",
    scopes: ["ALL", "MS", "BOOK"],
    preset: "MSNEW",
    lang: ["CHI", "中文"],
    topic: ["HEALTH", "健康與護理照護"],
    sdg: ["SDG03", "SDG 3 健康與福祉"],
    edition: "二版",
    physicalDesc: "320 頁 : 部分彩圖 ; 26 公分",
    series: "現代護理臨床指引",
    language: "繁體中文",
    subjects: ["醫病溝通", "病人安全", "跨團隊照護"],
    summary:
      "結合團隊資源管理（TRM）模式與 ISBAR 交班標準化工具，解析臨床急重症與長期照護現場的風險辨識與溝通技巧。",
    summarySource: "圖書館編目摘要（示範資料）",
    authorBio: "林慧芳現任醫護教育專任教授，長期投入臨床模擬情境教學與照護品質改善研究。",
    notes: ["民生校區中護健康學院核心館藏"],
    holdings: [
      { branch: "臺中科技大學 - 民生分館 (3F)", callNumber: "419.7 8742 114", itemType: "一般圖書", barcode: "M309812", status: "在架上" },
      { branch: "臺中科技大學 - 民生分館 (3F)", callNumber: "419.7 8742 114 c.2", itemType: "一般圖書", barcode: "M309813", status: "在架上" },
    ],
  },
  {
    title: "UIUX 設計的思考與實踐：從線框稿到設計系統",
    author: "高橋祐介 著；蔡明潔 譯",
    publisher: "旗標科技",
    year: 2024,
    isbn: "9789863127987",
    callNumber: "312.97 8348 113",
    campus: "三民總館",
    scopes: ["ALL", "SM", "BOOK"],
    preset: "SMNEW",
    lang: ["CHI", "中文"],
    topic: ["DESIGN", "設計與使用者體驗"],
    sdg: ["SDG04", "SDG 4 優質教育"],
    edition: "初版",
    physicalDesc: "296 頁 : 彩圖 ; 23 公分",
    language: "繁體中文",
    subjects: ["使用者介面", "Design Tokens", "設計系統"],
    summary:
      "從排版比例、對比度與可及性檢核出發，教你建立可跨網頁與行動裝置共用的設計系統元件庫與語意色彩架構。",
    summarySource: "三民網路書店書目摘要（示範資料）",
    notes: ["附設計 Token 命名規範附錄"],
    holdings: [
      { branch: "臺中科技大學 - 三民總館", callNumber: "312.97 8348 113", itemType: "一般圖書", barcode: "D377201", status: "在架上" },
    ],
  },
  {
    title: "Deep Learning with Python",
    author: "François Chollet",
    publisher: "Manning Publications",
    year: 2023,
    isbn: "9781617296864",
    callNumber: "Q325.7 .C46 2023",
    campus: "三民總館",
    scopes: ["ALL", "SM", "BOOK", "EBOOK"],
    preset: "",
    lang: ["ENG", "英文"],
    topic: ["AI", "人工智慧與機器學習"],
    sdg: ["SDG09", "SDG 9 工業與創新"],
    edition: "2nd Ed.",
    physicalDesc: "xxiv, 504 p. : ill. ; 24 cm",
    language: "英文",
    subjects: ["深度學習", "神經網路", "電腦視覺", "自然語言處理"],
    summary:
      "Written by the creator of Keras, offering an intuitive, code-first explanation of deep learning principles from gradient tape mechanics to Transformers.",
    summarySource: "Open Library（示範資料）",
    notes: ["含紙本與電子版雙載體"],
    holdings: [
      { branch: "臺中科技大學 - 三民總館", callNumber: "Q325.7 .C46 2023", itemType: "西文圖書", barcode: "D355120", status: "在架上" },
      { branch: "臺中科技大學 - 電子書平台", callNumber: "EBOOK Q325.7", itemType: "電子書", barcode: "EB-77102", status: "可線上閱讀" },
    ],
  },
  {
    title: "日本語のシンタクスと意味（現代日語句法入門）",
    author: "寺村秀夫 著",
    publisher: "くろしお出版",
    year: 2021,
    isbn: "9784874248027",
    callNumber: "803.16 4425 110",
    campus: "語言中心",
    scopes: ["ALL", "LANG", "BOOK"],
    preset: "",
    lang: ["JPN", "日文"],
    topic: ["LANG", "語言學習與文法"],
    sdg: ["SDG04", "SDG 4 優質教育"],
    edition: "新版",
    physicalDesc: "340 頁 ; 21 公分",
    language: "日文",
    subjects: ["日語語言學", "格助詞", "句法結構"],
    summary:
      "系統梳理現代日本語的補語結構、動詞態貌與敘述語氣變化，是應日系與自學者進階剖析長難句的重要參考。",
    summarySource: "OpenBD（示範資料）",
    notes: ["語言中心自學參考書架可借"],
    holdings: [
      { branch: "臺中科技大學 - 語言中心", callNumber: "803.16 4425 110", itemType: "語言學習圖書", barcode: "L102344", status: "在架上" },
    ],
  },
  {
    title: "資訊安全治理與零信任架構實戰（視聽課程光碟）",
    author: "財團法人資安研訓院 製作",
    publisher: "資安學院出版",
    year: 2024,
    isbn: "9786269123405",
    callNumber: "AV 312.98 8341 113",
    campus: "三民總館",
    scopes: ["ALL", "SM", "AV"],
    preset: "",
    lang: ["CHI", "中文"],
    topic: ["SEC", "資訊安全與網路協定"],
    sdg: ["SDG09", "SDG 9 工業與創新"],
    edition: "教學視聽版",
    physicalDesc: "2 片視聽光碟（共 180 分鐘）+ 講義手冊",
    language: "繁體中文",
    subjects: ["零信任網路", "身份驗證", "企業資安防護"],
    summary:
      "以實務演練畫面說明 Zero Trust 架構中微隔離（Micro-segmentation）、持續裝置信任驗證與反向代理憑證控管的落地做法。",
    summarySource: "館藏編目說明（示範資料）",
    notes: ["請持學生證至三民總館 4F 視聽區櫃檯辦理借閱或館內觀賞"],
    holdings: [
      { branch: "臺中科技大學 - 三民總館 (4F 視聽區)", callNumber: "AV 312.98 8341 113", itemType: "視聽影片", barcode: "AV90122", status: "在架上" },
    ],
  },
  {
    title: "永續商業模式與 ESG 企業報導實務",
    author: "黃怡嘉, 趙書銘 合著",
    publisher: "前程文化",
    year: 2025,
    isbn: "9789865774981",
    callNumber: "494.01 8334 114",
    campus: "三民總館",
    scopes: ["ALL", "SM", "BOOK"],
    preset: "SMNEW",
    lang: ["CHI", "中文"],
    topic: ["BIZ", "商業管理與永續發展"],
    sdg: ["SDG12", "SDG 12 責任消費與生產"],
    edition: "初版",
    physicalDesc: "412 頁 : 圖表 ; 23 公分",
    language: "繁體中文",
    subjects: ["ESG", "永續發展", "商業分析", "循環經濟"],
    summary:
      "拆解臺灣中小企業面臨碳盤查、供應鏈減碳與 GRI / ISSB 永續揭露準則的導入步驟與本土標竿個案。",
    summarySource: "三民網路書店書目摘要（示範資料）",
    notes: ["附企業永續報告書檢核表"],
    holdings: [
      { branch: "臺中科技大學 - 三民總館", callNumber: "494.01 8334 114", itemType: "一般圖書", barcode: "D391002", status: "在架上" },
    ],
  },
];

const TOPIC_LIBRARY = [
  ["ARCH", "系統架構與分散式設計", ["分散式系統", "資料庫原理", "微服務架構"]],
  ["AI", "人工智慧與機器學習", ["機器學習", "深度學習", "自然語言處理"]],
  ["SEC", "資訊安全與網路協定", ["資訊安全", "密碼學", "弱點防護"]],
  ["DESIGN", "設計與使用者體驗", ["介面設計", "互動原型", "色彩學"]],
  ["BIZ", "商業管理與永續發展", ["財務管理", "電子商務", "ESG 治理"]],
  ["HEALTH", "健康與護理照護", ["長期照護", "健康促進", "臨床溝通"]],
  ["LANG", "語言學習與文法", ["學術寫作", "職場英文", "日語句法"]],
  ["LIT", "當代華文小說", ["現代散文", "都市小說", "文化觀察"]],
];

/** Same shape as a real catalog record id, so the page treats demo books alike. */
function demoRecordId(index) {
  return `99${String(index + 1).padStart(10, "0")}`;
}

/** The three states the real catalog reports for a record. */
function demoAvailability(book, availableCount) {
  if (book.scopes.includes("EBOOK")) return "online";
  return availableCount > 0 ? "available" : "unavailable";
}

function generateDemoCatalog() {
  const list = SEED_BOOKS.map((book, index) => {
    const pal = PALETTES[index % PALETTES.length];
    const id = demoRecordId(index);
    const avail = book.holdings.filter((h) => /在架|可/.test(h.status)).length;
    return {
      ...book,
      id,
      detailPath: `/demo/bib/${id}`,
      officialUrl: "#demo-external",
      publisherYear: `${book.publisher}，${book.year}`,
      availabilityStatus: demoAvailability(book, avail),
      availableCount: avail,
      totalCount: book.holdings.length,
      holdsCount: avail === 0 ? 2 : 0,
      coverProxyUrl: makeBookCoverDataUri({
        title: book.title,
        author: book.author,
        callNumber: book.callNumber,
        bg: pal[0],
        accent: pal[1],
        badge: book.scopes.includes("EBOOK") ? "E-BOOK" : book.scopes.includes("AV") ? "MEDIA" : book.campus.slice(0, 4),
      }),
    };
  });

  const extraTitles = [
    ["高效能網頁與瀏覽器架構", "林致誠 著", "碁峰資訊", 2024, "0", "MS"],
    ["現代 JavaScript 非同步設計模式", "張宇軒 著", "博碩文化", 2023, "0", "SM"],
    ["SQL 查詢調校與索引設計手冊", "吳俊宏 著", "松崗文化", 2025, "0", "SM"],
    ["Statistics for Business & Economics", "Anderson, Sweeney", "Cengage", 2023, "4", "SM"],
    ["健康體適能與運動生理學導論", "李佳樺 主編", "永大書局", 2024, "5", "MS"],
    ["設計心理學：以人為本的設計思考", "唐納·諾曼 著", "遠流出版", 2022, "3", "SM"],
    ["TOEIC 商業實戰聽讀解析", "Sarah Jenkins", "敦煌書局", 2024, "6", "LANG"],
    ["微服務監控與可觀測性實務", "陳建霖 著", "旗標科技", 2025, "0", "SM"],
    ["Generative AI in Education", "Elena Vance", "Springer", 2024, "1", "EBOOK"],
    ["供應鏈韌性與智慧物流管理", "王柏鈞 著", "五南圖書", 2023, "4", "SM"],
    ["網頁滲透測試與紅藍隊防禦演練", "黃冠博 著", "深智數位", 2024, "2", "SM"],
    ["日本語能力試驗 N2 文法總複習", "山田晃子 著", "大新書局", 2023, "6", "LANG"],
    ["城市光影：臺灣戰後建築手記", "梁心怡 著", "麥田出版", 2024, "7", "SM"],
    ["React 與前端狀態管理實戰", "賴俊宇 著", "碁峰資訊", 2025, "0", "EBOOK"],
    ["高齡化社會長照政策與跨專業合作", "周婉蓉 著", "巨流圖書", 2024, "5", "MS"],
    ["The Pragmatic Programmer", "David Thomas, Andrew Hunt", "Addison-Wesley", 2020, "0", "SM"],
    ["資料視覺化敘事：圖表設計的邏輯", "林詠晴 著", "原點出版", 2023, "3", "SM"],
    ["分散式快取 Redis 原理與營運指南", "郭家誠 著", "深智數位", 2024, "0", "SM"],
    ["企業數位轉型與 AI 導入個案選輯", "臺中科技大學商學院", "華泰文化", 2025, "4", "SM"],
    ["醫療資訊系統與 FHIR 資料交換標準", "許文豪 著", "合記圖書", 2024, "5", "MS"],
    ["Rust 系統程式設計與記憶體安全", "陳冠宇 著", "博碩文化", 2025, "0", "EBOOK"],
    ["演算法圖解：從陣列到圖論（影像課程）", "數位教材中心", "校內出版", 2024, "0", "AV"],
    ["金融科技與開放銀行 API 規範", "蕭銘賢 著", "東華書局", 2023, "4", "SM"],
    ["簡約排版與字體排印設計", "佐藤健一 著", "臉譜出版", 2022, "3", "SM"],
    ["Linux 核心與容器虛擬化原理", "楊宗儒 著", "深智數位", 2024, "2", "SM"],
    ["商業英語簡報與談判實務", "David Ross", "Oxford Press", 2023, "6", "LANG"],
    ["臺灣地方創生與社區共好觀察", "洪敏慧 著", "春山出版", 2024, "7", "MS"],
    ["Graph Neural Networks Foundations", "Kenji Takahashi", "MIT Press", 2024, "1", "EBOOK"],
    ["會計資訊系統與內部控制實務", "張佩珊 著", "智勝文化", 2023, "4", "SM"],
    ["大型語言模型微調與檢索增強 (RAG)", "周致遠, 陳冠宇", "旗標科技", 2025, "0", "SM"],
    ["臨床藥物學重點速查", "柯麗萍 編著", "華杏出版", 2024, "5", "MS"],
    ["TypeScript 嚴格型別系統設計模式", "劉品妤 著", "博碩文化", 2025, "0", "SM"],
    ["創意寫作與非虛構敘事工作坊", "葉心嵐 著", "聯經出版", 2023, "7", "SM"],
    ["Zero Knowledge Proofs Intro", "Claire Moreau", "Cambridge", 2024, "2", "EBOOK"],
    ["行動應用開發：Android Jetpack Compose", "許舒涵 著", "碁峰資訊", 2025, "0", "SM"],
    ["消費者行為與社群資料分析", "蔡宛廷 著", "雙葉書廊", 2024, "4", "SM"],
    ["臨床英文護理溝通會話", "Grace Miller", "Elsevier", 2022, "5", "MS"],
    ["數位音效設計與影片配樂工作坊（光碟）", "多媒體設計系", "校內出版", 2024, "3", "AV"],
  ];

  extraTitles.forEach(([title, author, publisher, year, topicIdxStr, kindTag], i) => {
    const idx = list.length;
    const topicDef = TOPIC_LIBRARY[Number(topicIdxStr) % TOPIC_LIBRARY.length];
    const pal = PALETTES[idx % PALETTES.length];
    const isEnglish = /^[A-Za-z]/.test(title);
    const isJapanese = /日本語|くろしお/.test(title);
    const lang = isJapanese ? ["JPN", "日文"] : isEnglish ? ["ENG", "英文"] : ["CHI", "中文"];
    const campus =
      kindTag === "MS"
        ? "民生分館"
        : kindTag === "LANG"
          ? "語言中心"
          : kindTag === "EBOOK"
            ? "三民總館 · 電子書"
            : "三民總館";
    const scopes = ["ALL"];
    if (kindTag === "MS") scopes.push("MS", "BOOK");
    else if (kindTag === "LANG") scopes.push("SM", "LANG", "BOOK");
    else if (kindTag === "EBOOK") scopes.push("SM", "EBOOK");
    else if (kindTag === "AV") scopes.push("SM", "AV");
    else scopes.push("SM", "BOOK");

    const callNumber = `${312 + i}.${10 + (i * 7) % 89} ${8100 + i * 13} ${year - 1911}`;
    const isbn = `978626${String(3100000 + idx * 173).slice(0, 7)}`;
    const id = demoRecordId(idx);
    const inStock = idx % 5 !== 4;
    const holdings = [
      {
        branch: `臺中科技大學 - ${campus.split(" ·")[0]}`,
        callNumber,
        itemType: kindTag === "EBOOK" ? "電子書" : kindTag === "AV" ? "視聽資料" : "一般圖書",
        barcode: `${kindTag === "MS" ? "M" : "D"}${370000 + idx * 11}`,
        status: kindTag === "EBOOK" ? "可線上閱讀" : inStock ? "在架上" : "已借出",
      },
    ];
    if (idx % 3 === 0 && kindTag !== "EBOOK") {
      holdings.push({
        branch: "臺中科技大學 - 民生分館",
        callNumber: `${callNumber} c.2`,
        itemType: "一般圖書",
        barcode: `M${210000 + idx * 9}`,
        status: "在架上",
      });
    }
    const availCount = holdings.filter((h) => /在架|可/.test(h.status)).length;
    const sdgPool = [
      ["SDG04", "SDG 4 優質教育"],
      ["SDG09", "SDG 9 工業與創新"],
      ["SDG03", "SDG 3 健康與福祉"],
      ["SDG12", "SDG 12 責任消費與生產"],
    ];
    const sdg = sdgPool[idx % sdgPool.length];

    list.push({
      id,
      detailPath: `/demo/bib/${id}`,
      officialUrl: "#demo-external",
      title,
      author,
      publisher,
      year,
      publisherYear: `${publisher}，${year}`,
      isbn,
      callNumber,
      campus,
      scopes,
      preset: year >= 2025 ? (kindTag === "MS" ? "MSNEW" : "SMNEW") : "",
      lang,
      topic: [topicDef[0], topicDef[1]],
      sdg,
      edition: year >= 2024 ? "二版" : "初版",
      physicalDesc: kindTag === "EBOOK" ? "1 online resource (PDF / ePub)" : `${260 + (idx % 9) * 24} 頁 : 圖表 ; 23 公分`,
      series: idx % 2 === 0 ? "圖書館推薦精選館藏" : "",
      language: lang[1],
      subjects: topicDef[2],
      summary: `《${title}》聚焦「${topicDef[1]}」核心知識與實務案例，從基礎理論架構出發，逐步引導讀者完成實作演練與專案整合。\n\n本條目為公開展示用範例書目資料（ISBN ${isbn}），可用於測試分類篩選、書目詳情版面與複本館藏顯示。`,
      summarySource: "圖書館示範書目資料庫",
      authorBio: `${author.split(" ")[0]} 長期投入相關教學與技術寫作，出版多部專書與研討論文（示範傳記）。`,
      notes: [`館藏分類號：${callNumber}`, "展示資料僅供介面功能預覽"],
      holdings,
      availabilityStatus: demoAvailability({ scopes }, availCount),
      availableCount: availCount,
      totalCount: holdings.length,
      holdsCount: availCount === 0 ? 1 : 0,
      coverProxyUrl: makeBookCoverDataUri({
        title,
        author,
        callNumber,
        bg: pal[0],
        accent: pal[1],
        badge: kindTag === "EBOOK" ? "E-BOOK" : kindTag === "AV" ? "MEDIA" : campus.slice(0, 4),
      }),
    });
  });

  return list;
}

const DEMO_DATABASES = [
  { name: "IEEE Xplore Digital Library", publisher: "", categories: ["英文", "資訊與流通學院"], description: "收錄電機、電子、資訊科學與工程技術期刊、會議論文與標準。", openPath: "#demo-external", guides: [{ label: "使用說明", url: "#demo-external" }] },
  { name: "ACM Digital Library", publisher: "", categories: ["英文", "資訊與流通學院"], description: "計算機科學全域權威學會出版之期刊、會議集與技術電子報。", openPath: "#demo-external", guides: [{ label: "使用說明", url: "#demo-external" }] },
  { name: "Airiti Library 華藝線上圖書館", publisher: "", categories: ["中文"], description: "臺灣核心中文學術期刊、博碩士論文與會議論文全文檢索資料庫。", openPath: "#demo-external", guides: [{ label: "使用說明", url: "#demo-external" }] },
  { name: "Turnitin Feedback Studio 論文原創性比對系統", publisher: "", categories: ["英文", "論文比對"], description: "論文比對系統，支援中英文學術論文與專題報告相似度檢測。", openPath: "#demo-external", guides: [{ label: "使用說明", url: "#demo-external" }] },
  { name: "FastMatch 中文論文比對系統", publisher: "", categories: ["中文", "論文比對"], description: "專為繁體中文論文、學位報告打造的全文檢索與文獻相似度比對服務。", openPath: "#demo-external", guides: [{ label: "使用說明", url: "#demo-external" }] },
  { name: "ScienceDirect (Elsevier)", publisher: "", categories: ["英文"], description: "收錄科學、工程、商業與健康護理領域大量國際同儕審查期刊。", openPath: "#demo-external", guides: [{ label: "使用說明", url: "#demo-external" }] },
  { name: "UDN 數位閱讀電子書庫", publisher: "", categories: ["中文"], description: "中文暢銷非文學、資訊工具與設計美學電子書借閱平台。", openPath: "#demo-external", guides: [] },
  { name: "ProQuest ABI/INFORM Collection", publisher: "", categories: ["英文", "商學院"], description: "商管、經濟、財務金融與企業經營案例全文資料庫。", openPath: "#demo-external", guides: [] },
  { name: "TEJ 台灣經濟新報資料庫", publisher: "", categories: ["中文", "商學院"], description: "臺灣上市櫃財報、股價與總體經濟實證金融數據庫。", openPath: "#demo-external", guides: [] },
  { name: "Cinahl Ultimate 護理與健康資料庫", publisher: "", categories: ["英文", "中護健康學院"], description: "實證護理、復健與臨床照護研究核心索引及全文平台。", openPath: "#demo-external", guides: [] },
  { name: "Cinii Research 日文學術情報檢索", publisher: "", categories: ["日文", "語文學院"], description: "日本國立情報學研究所建置之日語學術論文與書籍綜合目錄。", openPath: "#demo-external", guides: [] },
  { name: "Behance / Pantone Color & Design Hub（示範資源）", publisher: "", categories: ["英文", "設計學院"], description: "視覺傳達、互動設計案例作品集與色彩系統參考資料。", openPath: "#demo-external", guides: [] },
];

function computeFacets(items) {
  const tally = (extractor) => {
    const map = new Map();
    for (const item of items) {
      const pair = extractor(item);
      if (!pair) continue;
      const [key, qf, label] = pair;
      if (!map.has(qf)) map.set(qf, { key, qf, label, count: 0 });
      map.get(qf).count += 1;
    }
    return [...map.values()].sort((a, b) => b.count - a.count).slice(0, 8);
  };

  return [
    {
      key: "TOPIC",
      label: "主題標籤",
      items: tally((b) => [`TOPIC_${b.topic[0]}`, `TOPIC\t主題\t${b.topic[0]}\t${b.topic[1]}`, b.topic[1]]),
    },
    {
      key: "LANGUAGE",
      label: "語言",
      items: tally((b) => [`LANG_${b.lang[0]}`, `LANGUAGE\t語言\t${b.lang[0]}\t${b.lang[1]}`, b.lang[1]]),
    },
    {
      key: "PUBYEAR",
      label: "出版年",
      items: tally((b) => [`YEAR_${b.year}`, `PUBYEAR\t出版年\t${b.year}\t${b.year}`, `${b.year} 年`]),
    },
    {
      key: "SDGS",
      label: "SDGs 永續",
      items: tally((b) => [`SDG_${b.sdg[0]}`, `SDGS\t永續發展目標\t${b.sdg[0]}\t${b.sdg[1]}`, b.sdg[1]]),
    },
  ].filter((group) => group.items.length > 0);
}

export function createLibraryMockHandler({ now = () => Date.now(), persist = true } = {}) {
  const catalog = generateDemoCatalog();
  const byId = new Map(catalog.map((b) => [b.id, b]));

  const DEMO_FAV_STORAGE_KEY = "nutc-library-demo-favorites-v2";
  const DEMO_SESSION_KEY = "nutc-library-demo-session-v1";
  const readStorage = (kind, key) => {
    if (!persist || typeof window === "undefined") return null;
    try { return JSON.parse(window[kind].getItem(key) || "null"); } catch { return null; }
  };
  const writeStorage = (kind, key, value) => {
    if (!persist || typeof window === "undefined") return;
    try { window[kind].setItem(key, JSON.stringify(value)); } catch { /* private browsing */ }
  };
  const toFavSnapshot = (b) => ({
    id: String(b.id),
    title: b.title || "",
    author: b.author || "",
    publisherYear: b.publisherYear || "",
    isbn: b.isbn || "",
    callNumber: b.callNumber || "",
    campus: b.campus || "",
    detailPath: b.detailPath || "",
    officialUrl: b.officialUrl || "",
    coverProxyUrl: b.coverProxyUrl || "",
    savedAt: new Date(now()).toISOString(),
  });
  let favorites = (() => {
    const saved = readStorage("localStorage", DEMO_FAV_STORAGE_KEY);
    if (Array.isArray(saved)) {
      // Migrate old snapshot records to fixture ids. Never replay arbitrary
      // titles, URLs or covers from localStorage into an image/link element.
      const ids = [...new Set(saved.slice(0, catalog.length).map((item) => String(item?.id ?? item)))];
      return ids.map((id) => byId.get(id)).filter(Boolean).map(toFavSnapshot);
    }
    return catalog.slice(0, 2).map(toFavSnapshot);
  })();
  const saveDemoFavorites = (next) => {
    favorites = next;
    writeStorage("localStorage", DEMO_FAV_STORAGE_KEY, next.map((item) => item.id));
  };

  // Sample account: due dates move with today so the reminders always show.
  const demoDate = (days) =>
    new Date(now() + 8 * 3_600_000 + days * 86_400_000).toISOString().slice(0, 10);
  const demoLoan = (book, daysLeft, renewable) => ({
    id: `loan-${book.id}`,
    renewable,
    title: book.title,
    author: book.author,
    dueDate: demoDate(daysLeft),
    dueTime: "23:59",
    daysLeft,
    overdue: daysLeft < 0,
    status: "",
    location: book.campus,
    callNumber: book.callNumber,
    loanDate: demoDate(daysLeft - 30),
    renewUntil: demoDate(daysLeft + 30),
    detailPath: book.detailPath,
  });
  // Keep only canonical fixture ids/dates/times in this tab's session. Neither
  // free-text search nor any typed contact, name, email or comment is retained.
  const today = demoDate(0);
  const stored = readStorage("sessionStorage", DEMO_SESSION_KEY);
  const session = stored?.today === today ? stored : null;
  const validDate = (date) => {
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    const at = Date.parse(`${date}T00:00:00Z`);
    return Number.isFinite(at) && new Date(at).toISOString().slice(0, 10) === date;
  };
  const isClosed = (date) => new Date(`${date}T00:00:00Z`).getUTCDay() === 0;
  let accountConnected = session?.connected !== false;
  let loans = [demoLoan(catalog[4], 2, true), demoLoan(catalog[0], 12, true), demoLoan(catalog[7], 26, false)];
  const renewableIds = new Set(loans.filter((loan) => loan.renewable).map((loan) => loan.id));
  const renewedIds = new Set((Array.isArray(session?.renewed) ? session.renewed : []).filter((id) => renewableIds.has(id)));
  const renew = (loan) => {
    loan.daysLeft += 14;
    loan.dueDate = demoDate(loan.daysLeft);
    loan.overdue = false;
    loan.renewable = false;
    renewedIds.add(loan.id);
    return { id: loan.id, title: loan.title, result: "renewed", status: "", dueDate: loan.dueDate, dueTime: loan.dueTime };
  };
  for (const loan of loans) if (renewedIds.has(loan.id)) renew(loan);

  const pickups = [{ key: "SM", label: "三民總館" }, { key: "MS", label: "民生分館" }];
  const seedRequest = { id: "request-1", bookId: catalog[9].id, pickup: "SM", ready: true };
  const validRequest = (entry) => entry && /^request-\d{1,8}$/.test(entry.id) && byId.has(entry.bookId) &&
    pickups.some((p) => p.key === entry.pickup) && (!entry.ready || entry.id === seedRequest.id && entry.bookId === seedRequest.bookId);
  let requestSpecs = Array.isArray(session?.requests)
    ? session.requests.slice(0, catalog.length).filter(validRequest).map(({id, bookId, pickup, ready}) => ({id, bookId, pickup, ready: ready === true}))
    : [seedRequest];
  requestSpecs = [...new Map(requestSpecs.map((entry) => [entry.bookId, entry])).values()];
  let nextRequestId = Math.max(2, ...requestSpecs.map((entry) => Number(entry.id.slice(8)) + 1));
  const buildRequest = ({ id, bookId, pickup, ready }) => {
    const book = byId.get(bookId);
    return {
      id, cancellable: true, type: "預約", title: book.title, author: book.author,
      status: ready ? "已到館" : "處理中", ready, pickup: pickups.find((p) => p.key === pickup).label,
      requestDate: demoDate(ready ? -6 : 0), pickupBy: ready ? demoDate(4) : "", detailPath: book.detailPath,
    };
  };

  // Rooms: deterministic synthetic occupied slots and the visitor's own
  // synthetic appointments. Booking ids stay stable; calendar never shows names.
  const CARREL_SLOTS = ["9-13時", "13-17時", "17-21時"];
  const CARREL_ROOMS = ["1", "2", "3", "4", "5", "6", "7"];
  const carrelBooking = (id, date, room, slot) => ({ id, date, room, slot });
  const baseCarrelSlots = (date) => {
    if (isClosed(date)) return [];
    const index = Number(date.slice(8)) - 1;
    return [
      { room: String((index % 7) + 1), time: CARREL_SLOTS[index % 3], state: index % 3 ? "approved" : "pending" },
      { room: String(((index * 3) % 7) + 1), time: CARREL_SLOTS[(index + 1) % 3], state: "approved" },
    ];
  };
  const seedDate = Array.from({ length: 7 }, (_, i) => demoDate(i + 2)).find((date) => !isClosed(date));
  const seedSlot = CARREL_SLOTS.find((slot) => !baseCarrelSlots(seedDate).some((entry) => entry.room === "2" && entry.time === slot));
  const validCarrel = (entry) => entry && typeof entry.id === "string" && /^\d{1,8}$/.test(entry.id) && validDate(entry.date) && entry.date >= today &&
    !isClosed(entry.date) && CARREL_ROOMS.includes(entry.room) && CARREL_SLOTS.includes(entry.slot);
  let carrelBookings = Array.isArray(session?.carrels)
    ? session.carrels.slice(0, 100).filter(validCarrel).map(({id, date, room, slot}) => carrelBooking(id, date, room, slot))
    : [carrelBooking("1", seedDate, "2", seedSlot)];
  carrelBookings = [...new Map(carrelBookings.map((entry) => [`${entry.date}|${entry.room}|${entry.slot}`, entry])).values()];
  let nextCarrelId = Math.max(2, ...carrelBookings.map((entry) => Number(entry.id) + 1));
  const validTime = (time) => {
    const m = String(time || "").match(/^(\d{2}):(\d{2})$/);
    if (!m || Number(m[1]) < 8 || Number(m[1]) > 21 || ![0, 10, 20, 30, 40, 50].includes(Number(m[2]))) return null;
    return Number(m[1]) * 60 + Number(m[2]);
  };
  const validDiscussion = (entry) => {
    if (!entry || !validDate(entry.date) || entry.date < today || isClosed(entry.date)) return false;
    const [start, end, extra] = String(entry.time || "").split("~");
    const a = validTime(start), z = validTime(end);
    return !extra && a !== null && z !== null && z > a && z - a <= 240;
  };
  let discussionBookings = Array.isArray(session?.discussions)
    ? session.discussions.slice(0, 100).filter(validDiscussion).map(({date,time}) => ({date,time})) : [];
  discussionBookings = [...new Map(discussionBookings.map((entry) => [`${entry.date}|${entry.time}`, entry])).values()];
  const saveSession = () => writeStorage("sessionStorage", DEMO_SESSION_KEY, {
    today, connected: accountConnected, renewed: [...renewedIds], requests: requestSpecs,
    carrels: carrelBookings, discussions: discussionBookings,
  });
  const publicBookings = () => carrelBookings.map(({ id, date, room, slot }) => ({
    id: date > today ? id : "", details: [
      { label: "研究小間", value: `10F-${room}` }, { label: "日期", value: date },
      { label: "時段", value: slot }, { label: "狀態", value: "尚未審核" },
    ],
  }));
  const roomDays = (kind, month, room = "1") => {
    const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
    return Array.from({ length: last }, (_, index) => {
      const date = `${month}-${String(index + 1).padStart(2, "0")}`;
      const closed = isClosed(date);
      const state = index % 3 ? "approved" : "pending";
      let bookings = [];
      if (!closed && kind === "carrel") {
        bookings = [
          ...baseCarrelSlots(date),
          ...carrelBookings.filter((entry) => entry.date === date)
            .map((entry) => ({ room: entry.room, time: entry.slot, state: "pending" })),
        ];
      } else if (!closed) {
        if (kind === "screening") {
          const screen = Number(room);
          if ((index + screen) % (screen + 1)) bookings.push({ time: `第${screen * 2 - 1}節~第${screen * 2}節`, state });
        } else if (index % 2) {
          bookings.push({ time: "10:00~12:00", state });
        }
        if (kind === "discussion") {
          bookings.push(...discussionBookings.filter((entry) => entry.date === date).map(({ time }) => ({ time, state: "pending" })));
        }
      }
      return { date, closed, bookings };
    });
  };
  const options = (list) => list.map(([value, label]) => ({ value, label }));
  const CARREL_FORM = {
    kind: "carrel",
    role: "學生",
    name: "王小明",
    email: "student@example.invalid",
    rooms: options([1, 2, 3, 4, 5, 6, 7].map((n) => [String(n), `研究小間10F-${n}`])),
    slots: options([["1", "整天"], ["2", "9時-13時"], ["3", "13時-17時"], ["4", "17時-21時"]]),
    maxDays: 1,
  };
  const DISCUSSION_FORM = {
    kind: "discussion",
    name: CARREL_FORM.name,
    email: CARREL_FORM.email,
    rooms: options([["1", "10樓團體討論室"]]),
    people: { min: 6, max: 20 },
    hours: [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21],
    minutes: [0, 10, 20, 30, 40, 50],
  };
  const NOT_CONNECTED = {
    status: 409,
    body: { error: "請先連接圖書館帳號。", code: "LIBRARY_ACCOUNT_NOT_CONNECTED" },
  };
  const getAccount = () =>
    accountConnected
      ? {
          connected: true,
          expired: false,
          fetchedAt: new Date(now()).toISOString(),
          sectionErrors: {},
          loans: [...loans].sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
          requests: requestSpecs.map(buildRequest),
          fines: [],
          notices: [],
        }
      : { connected: false, expired: false };

  const routeMethods = new Map([
    ["account", ["GET"]], ["account/login", ["GET", "POST"]], ["account/login/stop", ["POST"]],
    ["account/disconnect", ["POST"]], ["account/renew", ["POST"]], ["account/requests/cancel", ["POST"]],
    ["account/holds/options", ["GET"]], ["account/holds", ["POST"]], ["rooms/calendar", ["GET"]],
    ["rooms/form", ["GET"]], ["rooms/bookings", ["GET"]], ["rooms/book", ["POST"]], ["rooms/cancel", ["POST"]],
    ["downloads", ["GET"]], ["favorites/school", ["GET"]], ["favorites", ["GET", "POST"]],
    ["catalog/search", ["GET"]], ["catalog/availability", ["GET"]], ["catalog/item", ["GET"]],
    ["catalog/marc", ["GET"]], ["databases", ["GET"]],
  ]);
  const failure = (status, code, error) => ({ status, body: { code, error } });
  const invalidBooking = (error) => failure(400, "LIBRARY_BOOKING_INVALID", error);
  const refusedBooking = (error) => failure(409, "LIBRARY_BOOKING_REFUSED", error);
  const actionInvalid = (error, status = 400) => failure(status, "LIBRARY_ACTION_INVALID", error);
  const actionRefused = (error) => failure(409, "LIBRARY_ACTION_REFUSED", error);
  const holdOffered = (book) => book && book.availabilityStatus !== "online" && book.holdings.length > 0 &&
    !requestSpecs.some((entry) => entry.bookId === book.id);
  const nonempty = (v, max) => typeof v === "string" && v.trim().length > 0 && v.length <= max;
  const validEmail = (v) => nonempty(v, 100) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
  const currentMonth = today.slice(0, 7);
  const maxMonth = new Date(Date.UTC(Number(currentMonth.slice(0,4)), Number(currentMonth.slice(5)) + 2, 1)).toISOString().slice(0,7);
  const validMonth = (month) => /^\d{4}-(?:0[1-9]|1[0-2])$/.test(month) && month >= currentMonth && month <= maxMonth;
  const validBookingDate = (date) => validDate(date) && date >= today && date.slice(0, 7) <= maxMonth;
  const dayCalendar = (kind, date) => roomDays(kind, date.slice(0, 7)).find((entry) => entry.date === date);

  return async (method, url, body) => {
    const p = url.pathname;
    const route = p.startsWith("/api/library/") ? p.slice("/api/library/".length) : "";
    const allowed = routeMethods.get(route) || (/^favorites\/99\d{10}$/.test(route) ? ["DELETE"] : null);
    if (allowed && !allowed.includes(method)) return failure(405, "DEMO_METHOD_NOT_ALLOWED", "示範模式不支援此操作方式。");

    if (p === "/api/library/account") return { status: 200, body: getAccount() };
    // The demo never asks for a login: connecting simply switches the sample back on.
    if (p === "/api/library/account/login") {
      if (method === "POST") { accountConnected = true; saveSession(); }
      return accountConnected ? { status: 200, body: { token: "demo", phase: "complete" } } : NOT_CONNECTED;
    }
    if (p === "/api/library/account/login/stop") return { status: 200, body: { ok: true } };
    if (p === "/api/library/account/disconnect") {
      accountConnected = false;
      saveSession();
      return { status: 200, body: getAccount() };
    }

    if (!accountConnected && /^\/api\/library\/(?:account\/|rooms\/|downloads|favorites\/school)/.test(p)) {
      return NOT_CONNECTED;
    }
    if (p === "/api/library/account/renew") {
      if (body?.all !== true && !loans.some((loan) => loan.id === body?.id)) {
        return actionInvalid("找不到這筆借閱，請重新整理。", 404);
      }
      const wanted = loans.filter((loan) => loan.renewable && (body?.all === true || loan.id === body?.id));
      if (!wanted.length) return actionRefused("目前沒有可以續借的館藏，或這本書已經續借過了。");
      const results = wanted.map(renew);
      saveSession();
      return { status: 200, body: { results } };
    }
    if (p === "/api/library/account/requests/cancel") {
      if (!requestSpecs.some((entry) => entry.id === body?.id)) return actionInvalid("找不到這筆預約，請重新整理。", 404);
      requestSpecs = requestSpecs.filter((entry) => entry.id !== body.id);
      saveSession();
      return { status: 200, body: { ok: true } };
    }
    if (p === "/api/library/account/holds/options") {
      const book = byId.get(url.searchParams.get("id"));
      if (!book) return actionInvalid("找不到示範館藏條目。", 404);
      return { status: 200, body: holdOffered(book) ? { offered: true, pickups } : { offered: false, elsewhere: false } };
    }
    if (p === "/api/library/account/holds") {
      const book = byId.get(String(body?.id));
      if (!book) return actionInvalid("找不到示範館藏條目。", 404);
      if (!holdOffered(book)) return actionRefused("這本書目前不開放預約，或你已經預約過了。");
      if (!pickups.some((pickup) => pickup.key === body.pickup)) return actionInvalid("請選擇取書地點。");
      if (typeof body.comment === "string" && body.comment.length > 500) return actionInvalid("備註最多 500 字。");
      requestSpecs.push({ id: `request-${nextRequestId++}`, bookId: book.id, pickup: body.pickup, ready: false });
      saveSession();
      return { status: 200, body: { ok: true } };
    }

    if (p === "/api/library/rooms/calendar") {
      const kind = url.searchParams.get("kind") || "carrel";
      const month = url.searchParams.get("month") || currentMonth;
      const room = url.searchParams.get("room") || "1";
      if (!["carrel", "discussion", "screening"].includes(kind) || !validMonth(month) ||
          (kind === "screening" && !["1", "2", "3"].includes(room))) return invalidBooking("只能查看這個月到三個月後的預約並選擇有效空間。");
      return { status: 200, body: { kind, room, month, days: roomDays(kind, month, room) } };
    }
    if (p === "/api/library/rooms/form") {
      const kind = url.searchParams.get("kind");
      if (!["carrel", "discussion"].includes(kind)) return invalidBooking("這種空間請到學校的系統預約。");
      return { status: 200, body: kind === "discussion" ? DISCUSSION_FORM : CARREL_FORM };
    }
    if (p === "/api/library/rooms/bookings") return { status: 200, body: { bookings: publicBookings() } };
    if (p === "/api/library/rooms/book") {
      const kind = body?.kind;
      if (!["carrel", "discussion"].includes(kind)) return invalidBooking("請選擇可預約的空間。");
      const date = body?.date;
      if (!validBookingDate(date)) return invalidBooking("請選擇今天或三個月內的使用日期。");
      const calendar = dayCalendar(kind, date);
      if (calendar.closed) return refusedBooking("這一天暫不開放預約。");
      if (!nonempty(body.department, 100) || !nonempty(body.phone, 30)) return invalidBooking("請填寫系所和聯絡電話。");
      if (kind === "discussion") {
        const start = validTime(body.start), end = validTime(body.end);
        if (date > demoDate(7)) return invalidBooking("討論室只能預約 7 天內的時段。");
        if (start === null || end === null || end <= start || end - start > 240) return invalidBooking("結束時間必須晚於開始時間，一次最多預約 4 小時。");
        const contact = body.contact || {};
        if (!nonempty(body.purpose, 300) || !nonempty(contact.name, 50) || !nonempty(contact.id, 20) ||
            !nonempty(contact.phone, 30) || !validEmail(contact.email)) return invalidBooking("請完整填寫事由與聯絡人資料。");
        if (contact.name.trim() === DISCUSSION_FORM.name) return invalidBooking("聯絡人不能是申請人自己。");
        if (!Array.isArray(body.people) || body.people.length < 6 || body.people.length > 20 ||
            !body.people.every((person) => nonempty(person?.id, 20) && nonempty(person?.name, 50)) ||
            new Set(body.people.map((person) => person.id.trim().toLowerCase())).size !== body.people.length) {
          return invalidBooking("請填寫 6 到 20 位不同使用人的完整資料。");
        }
        const conflict = calendar.bookings.some((entry) => {
          const [a, z] = entry.time.split("~").map(validTime);
          return a !== null && z !== null && start < z && end > a;
        });
        if (conflict) return refusedBooking("這個時段已被預約，請選擇其他時間。");
        discussionBookings.push({ date, time: `${body.start}~${body.end}` });
        saveSession();
        return { status: 200, body: { ok: true, message: "示範：討論室預約已送出，等待審核。" } };
      }
      const slot = CARREL_SLOTS[Number(body.slot) - 2];
      if (!CARREL_ROOMS.includes(body.room) || !["2", "3", "4"].includes(body.slot) || !validEmail(body.altEmail) ||
          (body.endDate && body.endDate !== date)) return invalidBooking("學生一次只能預約一個時段；請選擇有效研究小間並填寫備用電子郵件。");
      if (Number(body.room) > 3 && date !== today) return refusedBooking("4 到 7 號保留給教師與研究生，當天有空才開放學生使用。");
      if (calendar.bookings.some((entry) => entry.room === body.room && entry.time === slot) ||
          carrelBookings.some((entry) => entry.date === date)) return refusedBooking("這個時段已被預約，或當天已有你的研究小間預約。");
      carrelBookings.push(carrelBooking(String(nextCarrelId++), date, body.room, slot));
      saveSession();
      return { status: 200, body: { ok: true, message: "示範：研究小間預約已送出，等待審核。", bookings: publicBookings() } };
    }
    if (p === "/api/library/rooms/cancel") {
      if (!carrelBookings.some((entry) => entry.id === body?.id && entry.date > today)) return failure(404, "LIBRARY_BOOKING_INVALID", "找不到可以取消的預約，學校只開放取消明天以後的預約。");
      carrelBookings = carrelBookings.filter((entry) => entry.id !== body.id);
      saveSession();
      return { status: 200, body: { ok: true, message: "示範：已取消預約。", bookings: publicBookings() } };
    }

    if (p === "/api/library/downloads") {
      const files = [
        { id: "1", title: "EndNote 21 校園授權版（Windows 安裝程式 · 示範）", platform: "Windows" },
        { id: "2", title: "EndNote 21 校園授權版（macOS 安裝映像檔 · 示範）", platform: "macOS" },
      ];
      return { status: 200, body: { files } };
    }

    if (p === "/api/library/favorites/school") {
      return { status: 200, body: { items: catalog.slice(1, 5).map(toFavSnapshot), skipped: 0 } };
    }

    if (p === "/api/library/favorites" && method === "GET") {
      return { status: 200, body: { ok: true, items: favorites } };
    }

    if (p === "/api/library/favorites" && method === "POST") {
      const id = String(body?.id || "").trim();
      const book = byId.get(id);
      if (!book) return failure(400, "DEMO_INVALID_FAVORITE", "無效的館藏收藏項目。");
      const nextItem = toFavSnapshot(book);
      const next = [nextItem, ...favorites.filter((item) => item.id !== id)];
      saveDemoFavorites(next);
      return { status: 200, body: { ok: true, item: nextItem, items: next } };
    }

    const favDeleteMatch = method === "DELETE" && p.match(/^\/api\/library\/favorites\/([^/]+)$/);
    if (favDeleteMatch) {
      const id = favDeleteMatch[1];
      if (!byId.has(id)) return failure(400, "DEMO_INVALID_FAVORITE", "無效的館藏收藏項目。");
      const next = favorites.filter((item) => item.id !== id);
      saveDemoFavorites(next);
      return { status: 200, body: { ok: true, removed: next.length !== favorites.length, items: next } };
    }

    if (p === "/api/library/catalog/search") {
      const q = (url.searchParams.get("q") || "").trim().toLowerCase();
      const field = url.searchParams.get("field") || "ALL";
      const scope = url.searchParams.get("scope") || "ALL";
      const preset = url.searchParams.get("preset") || "";
      const sort = url.searchParams.get("sort") || "RE";
      const tags = url.searchParams.getAll("tag").filter(Boolean);
      const rawPageSize = Number.parseInt(url.searchParams.get("pageSize") || "24", 10);
      const pageSize = [12, 24, 36, 48].includes(rawPageSize) ? rawPageSize : 24;

      let filtered = catalog.slice();
      if (preset) {
        filtered = filtered.filter((b) => b.preset === preset);
      } else if (scope && scope !== "ALL") {
        filtered = filtered.filter((b) => b.scopes.includes(scope));
      }

      if (q) {
        filtered = filtered.filter((b) => {
          if (field === "TITLE") return b.title.toLowerCase().includes(q);
          if (field === "AUTHOR") return b.author.toLowerCase().includes(q);
          if (field === "SUBJECT") return b.subjects.some((s) => s.toLowerCase().includes(q)) || b.topic[1].toLowerCase().includes(q);
          if (field === "ISBN") return String(b.isbn || "").toLowerCase().includes(q);
          if (field === "JOURNAL") return String(b.journal || "").toLowerCase().includes(q);
          if (field === "ISSN") return String(b.issn || "").toLowerCase().includes(q);
          return `${b.title} ${b.author} ${b.isbn} ${b.subjects.join(" ")} ${b.topic[1]} ${b.publisher}`.toLowerCase().includes(q);
        });
      }

      for (const qf of tags) {
        const parts = qf.split("\t");
        const groupKey = parts[0];
        const code = parts[2];
        filtered = filtered.filter((b) => {
          if (groupKey === "TOPIC") return b.topic[0] === code;
          if (groupKey === "LANGUAGE") return b.lang[0] === code;
          if (groupKey === "PUBYEAR") return String(b.year) === String(code);
          if (groupKey === "SDGS") return b.sdg[0] === code;
          return true;
        });
      }

      if (sort === "PD") filtered.sort((a, b) => b.year - a.year || a.id.localeCompare(b.id));
      else if (sort === "PA") filtered.sort((a, b) => a.year - b.year || a.id.localeCompare(b.id));
      else if (sort === "TL") filtered.sort((a, b) => a.title.localeCompare(b.title, "zh-Hant"));
      else if (sort === "AT") filtered.sort((a, b) => a.author.localeCompare(b.author, "zh-Hant"));

      const totalResults = filtered.length;
      const totalPages = Math.max(1, Math.ceil(totalResults / pageSize));
      const page = Math.min(totalPages, Math.max(1, Math.trunc(Number(url.searchParams.get("page"))) || 1));
      const start = (page - 1) * pageSize;
      const pageItems = filtered.slice(start, start + pageSize);

      return {
        status: 200,
        body: {
          query: url.searchParams.get("q") || "",
          field,
          scope,
          preset,
          sort,
          tags,
          page,
          pageSize,
          totalPages,
          totalResults,
          truncated: false,
          facetsPending: false,
          facets: computeFacets(filtered),
          items: pageItems,
        },
      };
    }

    if (p === "/api/library/catalog/availability") {
      const ids = (url.searchParams.get("ids") || "").split(",").filter(Boolean);
      const items = {};
      for (const id of ids) {
        const b = byId.get(id);
        if (b) {
          items[id] = { availabilityStatus: b.availabilityStatus };
        }
      }
      return { status: 200, body: { items } };
    }

    if (p === "/api/library/catalog/item") {
      const itemPath = url.searchParams.get("path") || "";
      const id = itemPath.match(/^\/demo\/bib\/(99\d{10})$/)?.[1];
      const hit = byId.get(id);
      if (!hit) return { status: 404, body: { error: "找不到示範館藏條目。" } };
      return {
        status: 200,
        body: {
          ...hit,
          availability: {
            availableCount: hit.availableCount,
            totalCount: hit.totalCount,
            holdsCount: hit.holdsCount,
          },
        },
      };
    }

    if (p === "/api/library/catalog/marc") {
      const rawId = url.searchParams.get("id") || url.searchParams.get("path") || "";
      const id = rawId.match(/^(?:\/demo\/bib\/)?(99\d{10})$/)?.[1];
      const hit = byId.get(id);
      if (!hit) return { status: 404, body: { error: "找不到示範 MARC 紀錄。" } };
      const entries = [
        { tag: "001", indicators: "  ", text: String(hit.id) },
        hit.isbn ? { tag: "020", indicators: "  ", text: hit.isbn } : null,
        hit.callNumber ? { tag: "090", indicators: "  ", text: hit.callNumber } : null,
        hit.author ? { tag: "100", indicators: "1 ", text: hit.author } : null,
        { tag: "245", indicators: "10", text: hit.title },
        hit.publisherYear ? { tag: "260", indicators: "  ", text: hit.publisherYear } : null,
        hit.physicalDesc ? { tag: "300", indicators: "  ", text: hit.physicalDesc } : null,
        hit.summary ? { tag: "520", indicators: "  ", text: hit.summary } : null,
        ...(Array.isArray(hit.subjects)
          ? hit.subjects.map((s) => ({ tag: "650", indicators: " 4", text: s }))
          : []),
      ].filter(Boolean);
      return {
        status: 200,
        body: {
          titleId: String(hit.id),
          source: "detail",
          entries,
        },
      };
    }

    if (p === "/api/library/databases") {
      const q = (url.searchParams.get("q") || "").trim().toLowerCase();
      const category = url.searchParams.get("category") || "";
      const filtered = DEMO_DATABASES.filter(
        (db) =>
          (!q || `${db.name} ${db.description}`.toLowerCase().includes(q)) &&
          (!category || db.categories.includes(category)),
      );
      return { status: 200, body: { count: filtered.length, items: filtered } };
    }

    return { status: 404, body: { error: "示範模式未實作此圖書館端點。" } };
  };
}
