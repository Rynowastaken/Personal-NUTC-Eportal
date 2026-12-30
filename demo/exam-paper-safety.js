import { parseExamMarkdown } from "../public/exam-paper/parser.js";
export const EXAM_DEMO_STORAGE_KEY = "nutc-demo-exam-paper:v2";
export const EXAM_DEMO_HANDOFF_KEY = "nutc-demo-exam-paper-handoff:v1";
export const EXAM_DEMO_INK_PREFIX = "nutc-demo-exam-paper:ink:";
const MAX_MARKDOWN_LENGTH = 120_000;
const MAX_RAW_STORAGE_LENGTH = 5_100_000;
const MAX_QUESTIONS = 120;

export function markdownIssue(text) {
  if (typeof text !== "string" || text.length > MAX_MARKDOWN_LENGTH ||
      text.split("\n").length > 10_000 || text.split("\n").some((line) => line.length > 12_000)) {
    return "試卷內容過大。請分成較小的 Markdown 檔案（最多 120 題）。";
  }
  if (/\u0000|\ufffd/.test(text)) return "無法讀取文字格式。請使用 UTF-8 Markdown 或純文字檔。";
  try {
    if (parseExamMarkdown(text).totalCount > MAX_QUESTIONS) return "示範試卷最多支援 120 題，請分開匯入。";
  } catch {
    return "無法讀取試卷格式，請確認 Markdown 內容。";
  }
  return null;
}

export async function readMarkdownFile(file) {
  if (!file || !/\.(md|markdown|txt)$/i.test(file.name)) throw new Error("請選擇 .md 或 .txt 試卷檔案。");
  if (file.size > MAX_MARKDOWN_LENGTH * 4) throw new Error("試卷檔案過大。請分成較小的 Markdown 檔案。");
  const text = await file.text();
  const issue = markdownIssue(text);
  if (issue) throw new Error(issue);
  return text;
}

const ENUM_SETTINGS = {
  paperSize: ["B4", "A4"], columns: [1, 2],
  optionStyle: ["alpha", "numeric", "circled"],
  scratchSpace: ["compact", "normal", "spacious", "extra"],
  scratchGuide: ["none", "dots", "lines", "grid"],
  showAnswerGrid: ["top", "bottom", "none"], paperTone: ["warm", "white"],
  sensitivity: ["soft", "standard", "firm"],
};
const BOOL_SETTINGS = ["userPickedLayout", "bindingLine", "classicFrame", "showAnswerBrackets",
  "showQuestionMeta", "palmRejection", "xiaomiPenKeys", "touchGestures"];
const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);
const bounded = (v, min, max) => Number.isFinite(v) && v >= min && v <= max;
export function cleanSettings(raw) {
  if (!isRecord(raw)) return {};
  const result = {};
  for (const [key, values] of Object.entries(ENUM_SETTINGS)) {
    if (values.includes(raw[key])) result[key] = raw[key];
  }
  for (const key of BOOL_SETTINGS) if (typeof raw[key] === "boolean") result[key] = raw[key];
  if (typeof raw.penButtonKey === "string" && raw.penButtonKey.length <= 100) result.penButtonKey = raw.penButtonKey;
  return result;
}

export function cleanInk(raw) {
  if (!isRecord(raw)) return {};
  const result = {};
  let totalPoints = 0;
  for (const [page, strokes] of Object.entries(raw)) {
    if (!/^(?:0|[1-9]\d{0,2})$/.test(page) || Number(page) >= 160 || !Array.isArray(strokes)) continue;
    const good = [];
    for (const s of strokes.slice(0, 3500)) {
      if (!isRecord(s) || !["pen", "highlighter"].includes(s.tool) ||
          typeof s.id !== "string" || s.id.length > 100 ||
          !/^#[a-f0-9]{6}$/i.test(s.color) || !bounded(s.size, .2, 30) ||
          !bounded(s.opacity, 0, 1) || !Array.isArray(s.points) || !s.points.length ||
          s.points.length > 40_000 || totalPoints + s.points.length > 200_000) continue;
      if (s.points.some(p => !isRecord(p) || !bounded(p.x, -1000, 8000) ||
          !bounded(p.y, -1000, 8000) || !bounded(p.p, 0, 2))) continue;
      totalPoints += s.points.length;
      good.push({ id: s.id, tool: s.tool, color: s.color, size: s.size, opacity: s.opacity,
        points: s.points.map(({x, y, p}) => ({ x, y, p })) });
    }
    if (good.length) result[page] = good;
  }
  return result;
}

function safeJson(text) {
  try { return typeof text === "string" && text.length <= MAX_RAW_STORAGE_LENGTH ? JSON.parse(text) : null; }
  catch { return null; }
}

export function sanitizeExamDemoStorage(local, session) {
  // Never read or remove production keys. These namespaced keys are the only
  // persistent state that the demo's transformed production code accesses.
  try {
    const raw = local.getItem(EXAM_DEMO_STORAGE_KEY);
    if (raw != null) {
      const data = safeJson(raw);
      if (!isRecord(data) || typeof data.markdown !== "string" || markdownIssue(data.markdown)) {
        local.removeItem(EXAM_DEMO_STORAGE_KEY);
      } else {
        local.setItem(EXAM_DEMO_STORAGE_KEY, JSON.stringify({
          markdown: data.markdown, settings: cleanSettings(data.settings),
          examKey: typeof data.examKey === "string" ? data.examKey.slice(0, 512) : "",
          ink: cleanInk(data.ink),
        }));
      }
    }
    const keys = Array.from({ length: local.length }, (_, i) => local.key(i))
      .filter(key => key?.startsWith(EXAM_DEMO_INK_PREFIX));
    for (const key of keys) {
      const data = cleanInk(safeJson(local.getItem(key)));
      if (Object.keys(data).length) local.setItem(key, JSON.stringify(data));
      else local.removeItem(key);
    }
  } catch { /* localStorage can be disabled/full; the production UI handles that too. */ }
  try {
    const raw = session.getItem(EXAM_DEMO_HANDOFF_KEY);
    if (raw != null) {
      const data = safeJson(raw);
      if (!isRecord(data) || typeof data.markdown !== "string" || !data.markdown.trim() || markdownIssue(data.markdown)) {
        session.removeItem(EXAM_DEMO_HANDOFF_KEY);
      }
    }
  } catch { /* sessionStorage disabled */ }
}
