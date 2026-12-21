/**
 * Authentic Taiwan Exam Paper Paginator & DOM Renderer
 * Supports:
 * - B4 (257 × 364 mm, classic Taiwanese big exam sheet) & A4 (210 × 297 mm)
 * - 1-column or 2-column layout with deterministic DOM measurement so questions
 *   never break awkwardly across columns or pages
 * - Classic double-line exam frame, left binding seam (裝訂線), score box (得分欄),
 *   optional mini answer grid (答案欄), scratch space & accounting guides
 */

import { escapeHtml, renderInlineMarkdown } from './parser.js';

// Exact 96-DPI CSS pixel dimensions matching physical mm (1mm = 96/25.4 px)
const MM_TO_PX = 96 / 25.4;

export const PAPER_SPECS = {
  B4: {
    label: 'B4 大考卷 (257×364mm)',
    widthMm: 257,
    heightMm: 364,
    widthPx: Math.round(257 * MM_TO_PX), // 971 px
    heightPx: Math.round(364 * MM_TO_PX), // 1376 px
  },
  A4: {
    label: 'A4 標準卷 (210×297mm)',
    widthMm: 210,
    heightMm: 297,
    widthPx: Math.round(210 * MM_TO_PX), // 794 px
    heightPx: Math.round(297 * MM_TO_PX), // 1123 px
  },
};

const OPTION_LABELS = {
  alpha: ['(A)', '(B)', '(C)', '(D)', '(E)', '(F)', '(G)', '(H)'],
  numeric: ['(1)', '(2)', '(3)', '(4)', '(5)', '(6)', '(7)', '(8)'],
  circled: ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧'],
};

const SCRATCH_HEIGHTS = {
  compact: 10,
  normal: 34,
  spacious: 72,
  extra: 120,
};

const ANSWER_GRID_LETTERS = {
  alpha: ['A', 'B', 'C', 'D'],
  numeric: ['1', '2', '3', '4'],
  circled: ['①', '②', '③', '④'],
};

function renderStemBlock(block) {
  if (block.type === 'paragraph') {
    return `<p class="q-para">${renderInlineMarkdown(block.text)}</p>`;
  }

  if (block.type === 'lines') {
    return `<div class="q-lines">${block.items
      .map((item) => `<p class="q-line">${renderInlineMarkdown(item)}</p>`)
      .join('')}</div>`;
  }

  if (block.type === 'events') {
    return `<ul class="q-events">${block.items
      .map((item) => `<li>${renderInlineMarkdown(item)}</li>`)
      .join('')}</ul>`;
  }

  if (block.type === 'list') {
    return `<ul class="q-bullet-list">${block.items
      .map((item) => `<li>${renderInlineMarkdown(item)}</li>`)
      .join('')}</ul>`;
  }

  if (block.type === 'quote') {
    return `<blockquote class="q-quote">${renderInlineMarkdown(block.text)}</blockquote>`;
  }

  if (block.type === 'code') {
    return `<pre class="q-code"><code>${escapeHtml(block.text)}</code></pre>`;
  }

  if (block.type === 'table') {
    const headHtml = block.header.map((h) => `<th>${renderInlineMarkdown(h)}</th>`).join('');
    const bodyHtml = block.body
      .map((row) => `<tr>${row.map((c) => `<td>${renderInlineMarkdown(c)}</td>`).join('')}</tr>`)
      .join('');
    return `<div class="q-table-wrap"><table class="q-md-table"><thead><tr>${headHtml}</tr></thead><tbody>${bodyHtml}</tbody></table></div>`;
  }

  if (block.type === 'accounting') {
    if (block.cols === 2) {
      const rowsHtml = block.rows
        .map((row) => {
          const left = row[0] || { label: '', value: '' };
          const right = row[1] || { label: '', value: '' };
          return `
            <tr>
              <td class="acct-label">${renderInlineMarkdown(left.label)}</td>
              <td class="acct-val">${escapeHtml(left.value)}</td>
              <td class="acct-gap"></td>
              <td class="acct-label">${renderInlineMarkdown(right.label)}</td>
              <td class="acct-val">${escapeHtml(right.value)}</td>
            </tr>`;
        })
        .join('');
      return `<table class="q-acct-table cols-2"><tbody>${rowsHtml}</tbody></table>`;
    }
    const rowsHtml = block.rows
      .map((row) => {
        const cell = row[0] || { label: '', value: '' };
        return `
          <tr>
            <td class="acct-label">${renderInlineMarkdown(cell.label)}</td>
            <td class="acct-val">${escapeHtml(cell.value)}</td>
          </tr>`;
      })
      .join('');
    return `<table class="q-acct-table cols-1"><tbody>${rowsHtml}</tbody></table>`;
  }

  return '';
}

function renderQuestionElement(q, settings) {
  const el = document.createElement('article');
  el.className = 'exam-question';
  el.dataset.qNumber = String(q.number);

  const labels = OPTION_LABELS[settings.optionStyle] || OPTION_LABELS.alpha;
  const ptsText = q.points != null ? `${q.points}分` : '';
  const typeText = q.type || '單選';
  const showMetaTag = settings.showQuestionMeta;

  const stemHtml = q.stemBlocks.map(renderStemBlock).join('');

  let optionsHtml = '';
  if (q.options.length > 0) {
    // Allow slightly looser packing in 1-column mode
    let effectiveLayout = q.optionLayout;
    if (settings.columns === 1 && effectiveLayout === 'grid-2') {
      const maxLen = Math.max(...q.options.map((o) => o.text.length));
      if (q.options.length === 4 && maxLen <= 22 && !q.options.some((o) => o.pairValues || o.journal)) {
        effectiveLayout = 'grid-4';
      }
    }
    if (settings.columns === 2 && effectiveLayout === 'grid-4') {
      const maxLen = Math.max(...q.options.map((o) => o.text.length));
      if (maxLen > 9) effectiveLayout = 'grid-2';
    }

    const items = q.options
      .map((opt, idx) => {
        const lbl = labels[idx] || `(${idx + 1})`;
        if (opt.journal) {
          const rows = opt.journal
            .map(
              (entry) =>
                `<div class="journal-row"><span class="journal-acct">${escapeHtml(entry.account)}</span><span class="journal-amt">${escapeHtml(entry.amount)}</span></div>`
            )
            .join('');
          return `<li class="exam-opt opt-journal"><span class="opt-label">${lbl}</span><div class="journal-box">${rows}</div></li>`;
        }
        if (opt.pairValues) {
          return `<li class="exam-opt opt-pair"><span class="opt-label">${lbl}</span><span class="pair-vals"><span>${escapeHtml(opt.pairValues[0])}</span><span>${escapeHtml(opt.pairValues[1])}</span></span></li>`;
        }
        return `<li class="exam-opt"><span class="opt-label">${lbl}</span><span class="opt-text">${renderInlineMarkdown(opt.text)}</span></li>`;
      })
      .join('');

    optionsHtml = `<ol class="exam-options layout-${effectiveLayout}">${items}</ol>`;
  }

  // Scratch writing space below each question
  const baseScratch = SCRATCH_HEIGHTS[settings.scratchSpace] ?? 34;
  // Give open-ended/short-answer questions more writing room automatically
  const isOpenEnded = q.options.length === 0;
  const scratchHeight = isOpenEnded ? Math.max(baseScratch, 96) : baseScratch;

  let scratchHtml = '';
  if (scratchHeight > 0 || settings.scratchGuide !== 'none') {
    const guideClass =
      settings.scratchGuide === 'lines'
        ? 'guide-lines'
        : settings.scratchGuide === 'dots'
          ? 'guide-dots'
          : settings.scratchGuide === 'grid'
            ? 'guide-grid'
            : '';
    scratchHtml = `<div class="q-scratch ${guideClass}" style="height: ${scratchHeight}px;" aria-hidden="true"></div>`;
  }

  const answerBlank = settings.showAnswerBrackets
    ? `<span class="q-ans-bracket" aria-hidden="true">(　　)</span>`
    : '';

  const metaTagHtml =
    showMetaTag && (typeText || ptsText)
      ? `<span class="q-meta">${escapeHtml([typeText, ptsText].filter(Boolean).join('，'))}</span>`
      : '';

  el.innerHTML = `
    <div class="q-header-row">
      <div class="q-num-col">
        ${answerBlank}<span class="q-number">${q.number}.</span>
      </div>
      <div class="q-body-col">
        <div class="q-stem">
          ${stemHtml}
          ${metaTagHtml}
        </div>
        ${optionsHtml}
        ${scratchHtml}
      </div>
    </div>
  `;
  return el;
}

function renderSectionBanner(title, showSectionIndex) {
  const el = document.createElement('div');
  el.className = 'exam-section-banner';
  el.innerHTML = `<span>${renderInlineMarkdown(title)}</span>`;
  return el;
}

function renderAnswerGridBlock(exam, settings) {
  const block = document.createElement('section');
  block.className = 'exam-answer-grid';
  const letters = ANSWER_GRID_LETTERS[settings.optionStyle] || ANSWER_GRID_LETTERS.alpha;
  const perRow = settings.paperSize === 'B4' ? 10 : 10;
  const total = exam.questions.length;
  const rows = [];

  for (let start = 0; start < total; start += perRow) {
    const slice = exam.questions.slice(start, start + perRow);
    const numCells = slice
      .map((q) => `<th>${q.number}</th>`)
      .concat(Array(perRow - slice.length).fill('<th class="empty-cell"></th>'))
      .join('');
    const ansCells = slice
      .map(
        () =>
          `<td class="ans-write-cell" aria-label="作答格"></td>`
      )
      .concat(Array(perRow - slice.length).fill('<td class="empty-cell"></td>'))
      .join('');
    rows.push(`
      <tr class="ans-num-row">${numCells}</tr>
      <tr class="ans-val-row">${ansCells}</tr>
    `);
  }

  block.innerHTML = `
    <div class="ans-grid-title">
      <strong>答案欄</strong>
      <span>請將正確答案代號（${letters.join('／')}）填入對應格內</span>
    </div>
    <table class="ans-grid-table">
      <tbody>${rows.join('')}</tbody>
    </table>
  `;
  return block;
}

function buildFirstPageHeader(exam, settings) {
  const header = document.createElement('header');
  header.className = 'exam-header-block';

  const metaItems = exam.meta
    .filter((m) => m.key && m.value)
    .map((m) => `<span class="meta-pair"><span class="meta-k">${escapeHtml(m.key)}：</span><span class="meta-v">${escapeHtml(m.value)}</span></span>`)
    .join('');

  const summaryParts = [];
  if (exam.countLabel) summaryParts.push(`共 ${exam.countLabel}`);
  if (exam.totalPointsLabel) summaryParts.push(`總分 ${exam.totalPointsLabel}`);
  if (exam.metaMap['限時']) summaryParts.push(`時間：${exam.metaMap['限時']}`);

  header.innerHTML = `
    <div class="exam-header-main">
      <div class="exam-header-titles">
        <div class="exam-eyebrow">臺灣大專／中學測驗標準格式試卷</div>
        <h1 class="exam-title">${escapeHtml(exam.title)}</h1>
        ${metaItems ? `<div class="exam-meta-strip">${metaItems}</div>` : ''}
      </div>
      <div class="exam-score-box" aria-label="得分欄">
        <div class="score-label">得分</div>
        <div class="score-space"></div>
      </div>
    </div>
    <div class="exam-student-bar">
      <div class="student-field"><span class="sf-label">班級 / Class：</span><span class="sf-line"></span></div>
      <div class="student-field short"><span class="sf-label">座號 / No.：</span><span class="sf-line"></span></div>
      <div class="student-field"><span class="sf-label">姓名 / Name：</span><span class="sf-line"></span></div>
      <div class="student-field short"><span class="sf-label">學號 / ID：</span><span class="sf-line"></span></div>
    </div>
    <div class="exam-instructions">
      <strong>作答說明：</strong>${summaryParts.length ? `${escapeHtml(summaryParts.join('，'))}。` : ''}請使用手寫筆或原子筆直接作答，計算過程可書寫於各題空白處；完成後可匯出含筆跡之 PDF。
    </div>
  `;

  return header;
}

function createPageShell(pageIndex, paperSpec, settings, exam) {
  const page = document.createElement('section');
  page.className = `exam-page paper-${settings.paperSize.toLowerCase()} cols-${settings.columns} ${settings.classicFrame ? 'has-frame' : ''} ${settings.bindingLine ? 'has-binding' : ''} ${settings.paperTone === 'warm' ? 'tone-warm' : 'tone-white'}`;
  page.dataset.pageIndex = String(pageIndex);
  page.style.width = `${paperSpec.widthPx}px`;
  page.style.height = `${paperSpec.heightPx}px`;

  // Optional left binding line (裝訂線 / 彌封線)
  if (settings.bindingLine) {
    const binding = document.createElement('div');
    binding.className = 'binding-seam';
    binding.setAttribute('aria-hidden', 'true');
    binding.innerHTML = `<span class="binding-text">裝　訂　線　・　請　勿　在　此　區　域　作　答</span>`;
    page.appendChild(binding);
  }

  // Outer classic double-line exam frame
  const sheetInner = document.createElement('div');
  sheetInner.className = 'exam-sheet-inner';

  // Running header for pages 2+
  if (pageIndex > 0) {
    const runHead = document.createElement('div');
    runHead.className = 'exam-running-header';
    const examId = exam.metaMap['測驗編號'] ? `測驗編號：${exam.metaMap['測驗編號']}` : '';
    runHead.innerHTML = `
      <span class="rh-title">${escapeHtml(exam.title)}</span>
      <span class="rh-meta">${escapeHtml(examId)}</span>
      <span class="rh-page-slot"></span>
    `;
    sheetInner.appendChild(runHead);
  }

  const body = document.createElement('div');
  body.className = 'exam-page-body';

  const colsContainer = document.createElement('div');
  colsContainer.className = `exam-columns cols-${settings.columns}`;

  const cols = [];
  for (let c = 0; c < settings.columns; c++) {
    const col = document.createElement('div');
    col.className = 'exam-col';
    colsContainer.appendChild(col);
    cols.push(col);
  }
  body.appendChild(colsContainer);
  sheetInner.appendChild(body);

  const footer = document.createElement('footer');
  footer.className = 'exam-page-footer';
  footer.innerHTML = `
    <span class="pf-left">${escapeHtml(exam.metaMap['課程編號'] ? `課程編號 ${exam.metaMap['課程編號']}` : exam.title)}</span>
    <span class="pf-center"></span>
    <span class="pf-right"></span>
  `;
  sheetInner.appendChild(footer);

  page.appendChild(sheetInner);

  return { page, sheetInner, body, colsContainer, cols, footer };
}

/**
 * Render and deterministically paginate the parsed exam into real DOM pages.
 * Returns { pages: HTMLElement[], paperSpec, totalPages }.
 */
export function renderPaginatedExam(container, exam, settings) {
  const paperSpec = PAPER_SPECS[settings.paperSize] || PAPER_SPECS.B4;
  container.innerHTML = '';

  // Build flow items (section banners + question nodes)
  const items = [];
  if (exam.sections.length > 0) {
    for (const sec of exam.sections) {
      if (sec.title) {
        items.push({ kind: 'section', el: renderSectionBanner(sec.title) });
      }
      for (const q of sec.questions) {
        items.push({ kind: 'question', el: renderQuestionElement(q, settings) });
      }
    }
  } else {
    for (const q of exam.questions) {
      items.push({ kind: 'question', el: renderQuestionElement(q, settings) });
    }
  }

  // Fallback empty state if markdown had no questions
  if (items.length === 0) {
    const empty = createPageShell(0, paperSpec, settings, exam);
    empty.sheetInner.insertBefore(buildFirstPageHeader(exam, settings), empty.body);
    const notice = document.createElement('div');
    notice.className = 'exam-empty-notice';
    notice.innerHTML = `<p>尚未偵測到題目。請匯入符合格式之 <code>.md</code> 檔案，例如：</p><pre>## 第 1 題（單選，2 分）\n\n題目敘述...\n\n1. 選項一\n2. 選項二\n3. 選項三\n4. 選項四</pre>`;
    empty.cols[0].appendChild(notice);
    container.appendChild(empty.page);
    return { pages: [empty.page], paperSpec, totalPages: 1 };
  }

  const pageShells = [];
  const createNextPage = () => {
    const shell = createPageShell(pageShells.length, paperSpec, settings, exam);
    if (pageShells.length === 0) {
      shell.sheetInner.insertBefore(buildFirstPageHeader(exam, settings), shell.body);
      if (settings.showAnswerGrid === 'top') {
        shell.sheetInner.insertBefore(renderAnswerGridBlock(exam, settings), shell.body);
      }
    }
    container.appendChild(shell.page);
    pageShells.push(shell);
    return shell;
  };

  let curShell = createNextPage();
  let curColIdx = 0;

  // Compute exact available column height using DOM layout measurement
  const getColCapacity = (shell) => {
    return Math.max(120, Math.floor(shell.body.clientHeight));
  };

  // Measure used height in a column reliably (including margins)
  const colOverflows = (shell, col) => {
    return col.scrollHeight > getColCapacity(shell) + 1;
  };

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const targetCol = curShell.cols[curColIdx];
    const isEmptyCol = targetCol.children.length === 0;

    targetCol.appendChild(item.el);

    // Avoid leaving an orphaned section header at the very bottom of a column
    const overflows = colOverflows(curShell, targetCol);
    if (overflows && !isEmptyCol) {
      targetCol.removeChild(item.el);
      curColIdx++;
      if (curColIdx >= settings.columns) {
        curShell = createNextPage();
        curColIdx = 0;
      }
      curShell.cols[curColIdx].appendChild(item.el);
    } else if (item.kind === 'section' && i + 1 < items.length) {
      // Peek next question to avoid orphan section banner
      const nextEl = items[i + 1].el;
      targetCol.appendChild(nextEl);
      const nextOverflows = colOverflows(curShell, targetCol);
      targetCol.removeChild(nextEl);
      if (nextOverflows && !isEmptyCol) {
        targetCol.removeChild(item.el);
        curColIdx++;
        if (curColIdx >= settings.columns) {
          curShell = createNextPage();
          curColIdx = 0;
        }
        curShell.cols[curColIdx].appendChild(item.el);
      }
    }
  }

  // Optional answer grid placed neatly at the end (full width on bottom of last page or new page)
  if (settings.showAnswerGrid === 'bottom') {
    const gridEl = renderAnswerGridBlock(exam, settings);
    curShell.sheetInner.insertBefore(gridEl, curShell.footer);
    // If columns overflow after inserting full-width grid, move it to its own page
    if (curShell.cols.some((col) => col.scrollHeight > curShell.body.clientHeight + 1)) {
      curShell.sheetInner.removeChild(gridEl);
      const endShell = createNextPage();
      endShell.sheetInner.insertBefore(gridEl, endShell.footer);
    }
  }

  const totalPages = pageShells.length;

  // Fill page numbers, classic Taiwan footer notices, and mount ink canvases
  pageShells.forEach((shell, idx) => {
    const pageNum = idx + 1;
    const isLast = pageNum === totalPages;

    const rhSlot = shell.page.querySelector('.rh-page-slot');
    if (rhSlot) {
      rhSlot.textContent = `第 ${pageNum} 頁，共 ${totalPages} 頁`;
    }

    const pfCenter = shell.footer.querySelector('.pf-center');
    const pfRight = shell.footer.querySelector('.pf-right');
    if (pfCenter) {
      pfCenter.textContent = `第 ${pageNum} 頁／共 ${totalPages} 頁`;
    }
    if (pfRight) {
      pfRight.textContent = isLast ? '【本試卷結束】' : '※ 請翻頁繼續作答 ※';
    }

    // Mount dedicated pressure-sensitive ink canvas overlay on top of the entire sheet
    const canvas = document.createElement('canvas');
    canvas.className = 'ink-canvas';
    canvas.dataset.pageIndex = String(idx);
    canvas.setAttribute('aria-label', `第 ${pageNum} 頁手寫作答畫布`);
    shell.page.appendChild(canvas);
  });

  return {
    pages: pageShells.map((s) => s.page),
    paperSpec,
    totalPages,
  };
}
