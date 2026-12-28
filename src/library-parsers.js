const LIBRARY_ORIGIN = "https://library.nutc.edu.tw";
const NAMED_ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  "#39": "'",
  ldquo: '"',
  rdquo: '"',
  lsquo: "'",
  rsquo: "'",
  ndash: "-",
  mdash: "-",
};

/**
 * Decode common named and numeric HTML entities to plain text.
 */
export function decodeHtmlEntities(raw = "") {
  return String(raw || "").replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9#]+);/gi, (m, code) => {
    const lower = code.toLowerCase();
    if (Object.hasOwn(NAMED_ENTITIES, lower)) return NAMED_ENTITIES[lower];
    if (lower.startsWith("#x")) {
      const cp = Number.parseInt(lower.slice(2), 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff
        ? String.fromCodePoint(cp)
        : m;
    }
    if (lower.startsWith("#")) {
      const cp = Number.parseInt(lower.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff
        ? String.fromCodePoint(cp)
        : m;
    }
    return m;
  });
}

/**
 * Remove scripts, styles, and HTML tags, collapsing runs of whitespace.
 */
export function stripHtml(raw = "") {
  const withoutBlocks = String(raw || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, " ");
  return decodeHtmlEntities(withoutBlocks).replace(/\s+/g, " ").trim();
}

/**
 * Convert HTML markup into clean multi-paragraph plain text while preserving readable breaks.
 */
export function htmlToCleanParagraphs(rawHtml = "", { maxLength = 2200 } = {}) {
  const normalizedTags = String(rawHtml || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|li|h[1-6]|tr|blockquote)>/gi, "\n\n")
    .replace(/<(?:p|li|blockquote)\b[^>]*>/gi, "\n\n")
    .replace(/<[^>]+>/g, " ");
  const decoded = decodeHtmlEntities(normalizedTags);
  const lines = decoded
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]+/g, " ").trim());
  const outLines = [];
  let blankRun = 0;
  for (const line of lines) {
    if (!line) {
      if (outLines.length > 0 && blankRun === 0) outLines.push("");
      blankRun += 1;
    } else {
      outLines.push(line);
      blankRun = 0;
    }
  }
  while (outLines.length && !outLines[outLines.length - 1]) outLines.pop();
  let result = outLines.join("\n").trim();
  if (maxLength > 0 && result.length > maxLength) {
    let cut = result.slice(0, maxLength);
    const stopIdx = Math.max(
      cut.lastIndexOf("\n"),
      cut.lastIndexOf("。"),
      cut.lastIndexOf("."),
      cut.lastIndexOf(" "),
    );
    if (stopIdx > maxLength * 0.6) {
      const keepDelim = cut[stopIdx] === "。" || cut[stopIdx] === "." ? 1 : 0;
      cut = cut.slice(0, stopIdx + keepDelim);
    }
    result = `${cut.trim()}…`;
  }
  return result;
}

/**
 * Strip leading online-bookstore promo banners (e.g. member-points notices) without losing book content.
 */
export function stripBookstorePromo(raw = "") {
  const original = String(raw || "").trim();
  if (!original) return "";
  const paragraphs = original.split(/\n{2,}/);
  if (paragraphs.length < 2) return original;

  let idx = 0;
  let droppedPromo = false;
  while (idx < paragraphs.length - 1) {
    const p = paragraphs[idx].trim();
    const isPromoHead =
      /^【[^】]*(?:誠品|會員|獨家|優惠|活動|贈點|滿額|預購|限量)[^】]*】/.test(p) ||
      /^(?:誠品|博客來|三民).{0,24}(?:活動|會員|贈點|折扣|獨家)/.test(p);
    const isPromoContinuation =
      droppedPromo &&
      (/^(?:注意事項|活動期間|活動辦法)/.test(p) ||
        /^(?:\d+\.|[•●])\s*(?:活動期間|黑卡|金卡|白卡|會員)/.test(p));
    if (isPromoHead || isPromoContinuation) {
      droppedPromo = true;
      idx += 1;
    } else {
      break;
    }
  }

  const remaining = paragraphs.slice(idx).join("\n\n").trim();
  return remaining || original;
}

/**
 * Strip stray outer API/JSON wrapper quotes (e.g. Eslite `" '..."`) from book descriptions
 * without touching inner narrative quotation marks.
 */
export function cleanBookDescription(raw = "") {
  let text = String(raw || "").trim();
  if (!text) return "";
  if (
    /^["']+["']?(?=[「『（(\[\u4e00-\u9fff\u3040-\u30ff\u3400-\u4dbfA-Za-z0-9【◆★●•◎※])/.test(text) &&
    (text.startsWith("\"'") || text.startsWith("'\"") || /["']$/.test(text))
  ) {
    text = text.replace(/^["']+/, "").trim();
  }
  if (/(?<=[。！？」』）】…\n])\s*["']+$/.test(text) || /^["']/.test(raw) && /["']$/.test(text)) {
    text = text.replace(/\s*["']+$/, "").trim();
  }
  return text;
}

/**
 * Remove MARC authority lifespan dates (e.g. `, 1984-` or `, 1955-2021`) from author display strings.
 */
export function cleanAuthorText(raw = "") {
  return String(raw || "")
    .replace(
      /[,，]\s*\d{4}-(?:\d{4})?(?=\s*(?:[著編譯繪寫作攝影審訂主編述註釋選編輯]|$))/g,
      "",
    )
    .replace(/\s{2,}/g, " ")
    .trim();
}

function ean13CheckDigit(twelveDigits) {
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    sum += Number(twelveDigits[i]) * (i % 2 === 0 ? 1 : 3);
  }
  return String((10 - (sum % 10)) % 10);
}

function isValidIsbn13(digits) {
  return /^97[89]\d{10}$/.test(digits) && ean13CheckDigit(digits.slice(0, 12)) === digits[12];
}

function isbn10To13(rawIsbn10) {
  const upper = String(rawIsbn10 || "").toUpperCase();
  if (!/^\d{9}[\dX]$/.test(upper)) return "";
  let sum = 0;
  for (let i = 0; i < 9; i += 1) {
    sum += Number(upper[i]) * (10 - i);
  }
  const last = upper[9] === "X" ? 10 : Number(upper[9]);
  if ((sum + last) % 11 !== 0) return "";
  const core = `978${upper.slice(0, 9)}`;
  return `${core}${ean13CheckDigit(core)}`;
}

/**
 * Extract and validate an ISBN-13 (converting valid ISBN-10 to ISBN-13) from noisy metadata.
 */
export function normalizeIsbn(raw = "") {
  const text = String(raw || "");
  if (!text.trim()) return "";

  const isbn13Matches = text.match(/(?<![0-9])97[89](?:[ -]?\d){10}(?![0-9])/g) || [];
  for (const candidate of isbn13Matches) {
    const clean = candidate.replace(/[\s-]+/g, "");
    if (isValidIsbn13(clean)) return clean;
  }

  const isbn10Matches =
    text.match(/(?<![0-9])\d(?:[ -]?\d){8}[ -]?[\dXx](?![0-9A-Za-z])/g) || [];
  for (const candidate of isbn10Matches) {
    const clean = candidate.replace(/[\s-]+/g, "");
    const converted = isbn10To13(clean);
    if (converted) return converted;
  }

  return "";
}

/**
 * Derive Sanmin's direct CDN book cover URL from a valid 978-* ISBN-13.
 */
export function sanminCoverUrlFromIsbn(rawIsbn = "") {
  const isbn13 = normalizeIsbn(rawIsbn);
  if (!isbn13 || !isbn13.startsWith("978")) return "";
  const isbn9 = isbn13.slice(3, 12);
  return `https://cdnec.sanmin.com.tw/product_images/${isbn9.slice(0, 3)}/${isbn9}.jpg`;
}

function resolveLibraryHref(rawHref, baseUrl) {
  if (!rawHref || rawHref === "#") return "";
  const normalized = decodeHtmlEntities(rawHref).replace(/\\/g, "/").trim();
  if (!normalized || /^javascript:/i.test(normalized)) return "";
  try {
    return new URL(normalized, baseUrl).toString();
  } catch {
    return "";
  }
}

/**
 * Extract authenticated destination links from `library.nutc.edu.tw/sso/default2.aspx`.
 */
export function parseLibraryPortalLinks(
  html = "",
  baseUrl = `${LIBRARY_ORIGIN}/sso/default2.aspx`,
) {
  const out = {};
  const uncommentedHtml = String(html || "").replace(/<!--[\s\S]*?-->/g, "");
  const anchors = [
    ...uncommentedHtml.matchAll(
      /<a\b[^>]*href=(["'])([^"']*)\1[^>]*>([\s\S]*?)<\/a>/gi,
    ),
  ];

  const matchers = [
    [
      "opac",
      (t, u) =>
        u.includes("decryptuid") ||
        (t.includes("館藏查詢、圖書預約") && !/maintain\.html/i.test(u)),
    ],
    ["carrel", (t, u) => t.includes("預約研究小間") || /url=OrderRoom2\.aspx/i.test(u)],
    ["carrelCancel", (t, u) => t.includes("研究小間預約紀錄") || /url=CancelRoom2\.aspx/i.test(u)],
    ["groupDiscuss", (t, u) => t.includes("預約團體討論室") || /url=OrderRoom1\.aspx/i.test(u)],
    ["groupScreening", (t, u) => t.includes("預約團體放映室") || (/url=OrderRoom\.aspx/i.test(u) && !u.includes("?t=t"))],
    ["orientation", (t, u) => t.includes("預約新生利用教育") || /OrderRoom\.aspx\?t=t/i.test(u)],
    ["recommend", (t, u) => t.includes("書刊推薦") || u.includes("brs.nutc.edu.tw")],
    ["patronRights", (t, u) => t.includes("讀者權益聲明") || /activeacc2\.aspx/i.test(u)],
    ["resetPin", (t, u) => t.includes("重設館藏查詢密碼") || /resetPIN\.aspx/i.test(u)],
    ["databases", (t, u) => t === "資料庫" || /indexDB\.asp/i.test(u)],
    ["ejournals", (t, u) => t.includes("電子期刊") || u.includes("serialssolutions.com")],
    ["endnote", (t, u) => t.includes("Endnote") || /dslist\.aspx/i.test(u)],
  ];

  for (const [, , href, inner] of anchors) {
    const text = stripHtml(inner);
    const resolved = resolveLibraryHref(href, baseUrl);
    if (!resolved) continue;
    for (const [key, testFn] of matchers) {
      if (!out[key] && testFn(text, resolved)) {
        out[key] = resolved;
      }
    }
  }

  return out;
}

/**
 * Parse EndNote installer download records from `dslist.aspx`.
 */
export function parseEndnoteDownloads(html = "") {
  const results = [];
  const seen = new Set();
  const anchors = [
    ...String(html || "").matchAll(
      /<a\b[^>]*href=(["'])([^"']*dlfile\.aspx\?[^"']*)\1[^>]*>([\s\S]*?)<\/a>/gi,
    ),
  ];

  for (const [, , rawHref, inner] of anchors) {
    const title = stripHtml(inner);
    if (!title) continue;
    let url;
    try {
      url = new URL(decodeHtmlEntities(rawHref), `${LIBRARY_ORIGIN}/sso/`);
    } catch {
      continue;
    }
    const fid = (url.searchParams.get("fid") || "").trim();
    const fk = (url.searchParams.get("fk") || "").trim();
    if (!fid || !fk || seen.has(fid)) continue;
    seen.add(fid);

    let platform = "其他";
    if (/\bWIN/i.test(title)) platform = "Windows";
    else if (/\bMAC/i.test(title)) platform = "macOS";

    results.push({ fid, fk, title, platform });
  }

  return results;
}

/**
 * Parse database entries from `library.nutc.edu.tw/database/search/DatabasesList.asp`.
 */
export function parseDatabasesList(
  html = "",
  baseUrl = `${LIBRARY_ORIGIN}/database/search/`,
) {
  const rows = [
    ...String(html || "").matchAll(
      /<tr\b[^>]*class=(["'])[^"']*\bdataresult\b[^"']*\1[^>]*>([\s\S]*?)<\/tr>/gi,
    ),
  ];

  const items = [];
  for (const [, , rowHtml] of rows) {
    const cells = [
      ...rowHtml.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi),
    ].map((m) => m[1]);
    if (cells.length < 3) continue;

    const firstAnchor = cells[0].match(
      /<a\b[^>]*href=(["'])([^"']*)\1[^>]*>([\s\S]*?)<\/a>/i,
    );
    const name = firstAnchor ? stripHtml(firstAnchor[3]) : stripHtml(cells[0]);
    const directUrl = firstAnchor ? resolveLibraryHref(firstAnchor[2], baseUrl) : "";
    if (!name) continue;

    const accessType = stripHtml(cells[1] || "");
    const description = stripHtml(cells[2] || "");

    const guideAnchor = (cells[3] || "").match(
      /<a\b[^>]*href=(["'])([^"']*)\1[^>]*>/i,
    );
    const guideUrl = guideAnchor ? resolveLibraryHref(guideAnchor[2], baseUrl) : "";

    const expiry = stripHtml(cells[4] || "");

    const detailAnchor = (cells[5] || "").match(
      /<a\b[^>]*href=(["'])([^"']*)\1[^>]*>/i,
    );
    const detailUrl = detailAnchor
      ? resolveLibraryHref(detailAnchor[2], baseUrl)
      : "";

    let id = "";
    if (detailUrl) {
      try {
        id = new URL(detailUrl).searchParams.get("Item") || "";
      } catch {
        id = "";
      }
    }
    if (!id) id = `db-${items.length + 1}`;

    items.push({
      id,
      name,
      url: directUrl,
      accessType,
      description,
      guideUrl,
      expiry,
      detailUrl,
    });
  }

  return items;
}

function extractBalancedTagBlocks(html, startPattern, tagName = "div") {
  const blocks = [];
  const regex = new RegExp(startPattern, "gi");
  const safeTag = String(tagName || "div").replace(/[^a-z0-9]/gi, "");
  const tagRegex = new RegExp(`<\\/?${safeTag}\\b[^>]*>`, "gi");
  let match;
  while ((match = regex.exec(html)) !== null) {
    const start = match.index;
    let cursor = start;
    let depth = 0;
    tagRegex.lastIndex = start;
    let tagMatch;
    while ((tagMatch = tagRegex.exec(html)) !== null) {
      if (tagMatch[0].startsWith("</")) {
        depth -= 1;
        if (depth === 0) {
          cursor = tagRegex.lastIndex;
          break;
        }
      } else {
        depth += 1;
      }
    }
    if (cursor > start) {
      blocks.push(html.slice(start, cursor));
      regex.lastIndex = cursor;
    }
  }
  return blocks;
}

function firstMatch(text, pattern, group = 1) {
  const match = String(text || "").match(pattern);
  return match ? match[group] : "";
}

function extractSanminSection(decodedHtml, sectionId) {
  const idMatch = decodedHtml.match(new RegExp(`id=["']${sectionId}["']`, "i"));
  if (!idMatch) return "";
  const start = idMatch.index;
  const nextHeaderOffset = decodedHtml
    .slice(start + 10)
    .search(/class="[^"]*IntroSection[^"]*"|id="Intro\d+"/i);
  const end =
    nextHeaderOffset >= 0 ? start + 10 + nextHeaderOffset : start + 30000;
  const slice = decodedHtml.slice(start, end);
  const blocks = extractBalancedTagBlocks(
    slice,
    `<div\\b[^>]*class="[^"]*SectionBody[^"]*"[^>]*>`,
  );
  return blocks[0] || "";
}

/**
 * Parse Sanmin product detail HTML (`product/index/...`) into book description, author bio, and metadata.
 */
export function parseSanminProductDetail(html = "", expectedIsbn = "") {
  const rawHtml = String(html || "");
  if (!rawHtml.trim()) return null;

  if (expectedIsbn) {
    const cleanExpected = String(expectedIsbn)
      .replace(/[^0-9Xx]/gi, "")
      .toUpperCase();
    const compact = rawHtml.replace(/[- ]+/g, "").toUpperCase();
    if (!cleanExpected || !compact.includes(cleanExpected)) return null;
  }

  const rawIntro1 = extractSanminSection(rawHtml, "Intro1");
  const rawIntro2 = extractSanminSection(rawHtml, "Intro2");

  const description = rawIntro1
    ? cleanBookDescription(
        stripBookstorePromo(
          htmlToCleanParagraphs(rawIntro1).replace(/^商品簡介\s*/, ""),
        ),
      )
    : "";
  const authorBio = rawIntro2
    ? cleanBookDescription(
        htmlToCleanParagraphs(rawIntro2, { maxLength: 1400 }).replace(
          /^作者簡介\s*/,
          "",
        ),
      )
    : "";

  const metaDesc = decodeHtmlEntities(
    firstMatch(
      rawHtml,
      /<meta\b[^>]*name=["']description["'][^>]*content=(["'])([\s\S]*?)\1/i,
      2,
    ) ||
      firstMatch(
        rawHtml,
        /<meta\b[^>]*content=(["'])([\s\S]*?)\1[^>]*name=["']description["']/i,
        2,
      ),
  );
  const pages = firstMatch(metaDesc, /頁數[:：]\s*(\d+)/);
  const category = firstMatch(metaDesc, /類別[:：]\s*([^，,<\n]+)/).trim();

  if (!description && !authorBio) return null;
  return {
    description,
    authorBio,
    pages,
    category,
    source: "三民書局",
  };
}
