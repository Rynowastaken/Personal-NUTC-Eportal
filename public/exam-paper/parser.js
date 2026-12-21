/**
 * Taiwan Exam Markdown Parser
 * Supports LMS quiz exports (e.g., NTU Cool / TronClass style) as well as
 * general markdown exam sheets with sections, tables, and numbered options.
 */

const CURRENCY_RE = /[$€¥£₤NT\u0024]+/;
const AMOUNT_TAIL_RE = /^(.*?)((?:(?:US|NT)?[$€¥£₤]\s*)?(?:\?{2,}|-?\d{1,3}(?:,\d{3})*(?:\.\d+)?|-?\d+(?:\.\d+)?)\s*%?)\s*$/;
const STRICT_AMOUNT_PAIR_RE = /^([A-Za-z][A-Za-z0-9 &/'(),.\-]*?)\s*((?:(?:US|NT)?[$€¥£₤]\s*)?(?:\?{2,}|\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{2,}(?:\.\d+)?))\s*$/;

export function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function renderInlineMarkdown(text) {
  let out = escapeHtml(text);
  // Inline code
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  // Bold + italic
  out = out.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
  // Bold
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  // Italic (avoid matching currency or underscores inside identifiers)
  out = out.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,;:!?]|$)/g, '$1<em>$2</em>');
  // Inline math $...$ only when it looks like a math expression, not a currency amount like $150,000
  out = out.replace(/\$([^$\d][^$]{0,60})\$/g, '<span class="math-inline">$1</span>');
  return out;
}

/**
 * Normalize full-width & non-breaking spaces gently while keeping NBSP markers
 * when needed for splitting cramped accounting lines.
 */
function normalizeRawText(md) {
  return md.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

/**
 * Detect whether a stem block contains accounting label+amount pairs
 * cramped together with NBSP or missing spaces (common in PDF/LMS exports).
 * Returns { rows: Array<Array<{label:string, value:string}>> } or null.
 */
function parseAccountingBlock(lines) {
  const nonEmpty = lines.map((l) => l.trim()).filter(Boolean);
  if (nonEmpty.length < 2) return null;

  // Case A: Two pairs per line separated by \u00a0 (like Q8, Q25)
  const pairsPerLine = nonEmpty.map((rawLine) => {
    const chunks = rawLine
      .split(/\u00a0+(?=[A-Za-z])|\t+/)
      .map((c) => c.replace(/\u00a0/g, ' ').trim())
      .filter(Boolean);
    return chunks;
  });

  // Check if at least 2 lines look like label + amount pairs
  let matchedPairs = 0;
  let totalChunks = 0;
  let maxCols = 0;
  const parsedRows = [];

  for (const chunks of pairsPerLine) {
    const row = [];
    for (const chunk of chunks) {
      totalChunks++;
      const m = chunk.match(STRICT_AMOUNT_PAIR_RE);
      if (m && m[1].trim().length >= 2 && m[1].trim().length <= 45) {
        matchedPairs++;
        row.push({ label: m[1].trim(), value: m[2].replace(/\s+/g, ' ').trim() });
      } else {
        row.push({ label: chunk, value: '' });
      }
    }
    if (row.length > maxCols) maxCols = row.length;
    parsedRows.push(row);
  }

  // Only treat as accounting table if most chunks matched cleanly and we have real values
  const hasRealAmounts = matchedPairs >= 2 && matchedPairs / totalChunks >= 0.65;
  if (!hasRealAmounts) return null;

  // Ensure line lengths aren't full English sentences
  const avgLabelLen =
    parsedRows.flat().reduce((acc, c) => acc + c.label.length, 0) / Math.max(1, totalChunks);
  if (avgLabelLen > 32) return null;

  return { cols: Math.min(maxCols, 2), rows: parsedRows };
}

/**
 * Parse journal-entry style options like:
 * "Cash 6,664 Sales Returns and Allowances 1,200 Sales Discounts 136 Accounts Receivable  8,000"
 * or "Cost of Goods Sold\u00a0100 Inventory\u00a0\u00a0100"
 * Returns Array<{account:string, amount:string}> or null.
 */
function parseJournalOption(text) {
  const cleaned = text.replace(/\u00a0+/g, ' ').replace(/\s+/g, ' ').trim();
  // Must have at least 2 "<Account Name> <amount>" chunks filling the entire option
  const pairRe = /([A-Z][A-Za-z&/.'()\-]*(?:\s+(?:of|and|for|on|in|to|by|from|the|a|an|[A-Z][A-Za-z&/.'()\-]*))*)\s*((?:[$€¥£₤]\s*)?\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)(?=\s+[A-Z]|$)/g;
  const entries = [];
  let lastIndex = 0;
  let match;

  while ((match = pairRe.exec(cleaned)) !== null) {
    if (match.index > lastIndex) {
      const gap = cleaned.slice(lastIndex, match.index).trim();
      if (gap.length > 0) return null;
    }
    const account = match[1].trim();
    const amount = match[2].trim();
    if (account.length < 2 || account.length > 36) return null;
    entries.push({ account, amount });
    lastIndex = match.index + match[0].length;
  }

  if (entries.length < 2) return null;
  if (lastIndex !== cleaned.length) return null;
  // Sanity: avoid matching normal sentence options with numbers at the end
  if (cleaned.includes('.') && !/\d+\.\d+/.test(cleaned)) return null;
  return entries;
}

/**
 * Parse structured header-value option like Q25:
 * "Sales Revenue Gross Profit €830,000 €330,000"
 */
function parsePairHeaderOption(text, stemHeaderHint) {
  const cleaned = text.replace(/\u00a0+/g, ' ').replace(/\s+/g, ' ').trim();
  const amountMatches = cleaned.match(/([$€¥£₤]\s?\d{1,3}(?:,\d{3})*(?:\.\d+)?)/g);
  if (!amountMatches || amountMatches.length !== 2) return null;
  const idx = cleaned.indexOf(amountMatches[0]);
  const prefix = cleaned.slice(0, idx).trim();
  if (!prefix) return null;
  // If prefix duplicates the column header right before the options, keep values crisp
  if (stemHeaderHint && prefix.toLowerCase() === stemHeaderHint.toLowerCase()) {
    return {
      compact: true,
      values: amountMatches.map((v) => v.trim()),
    };
  }
  return null;
}

/**
 * Parse markdown table lines (| a | b |) into structured rows.
 */
function parseMarkdownTable(lines) {
  if (lines.length < 2) return null;
  const isPipeRow = (l) => l.includes('|') && l.trim().replace(/^\|/, '').replace(/\|$/, '').length > 0;
  if (!lines.every(isPipeRow)) return null;
  const splitRow = (l) =>
    l
      .trim()
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((cell) => cell.trim());

  const header = splitRow(lines[0]);
  let startBody = 1;
  if (lines[1] && /^[\s|:\-]+$/.test(lines[1])) {
    startBody = 2;
  }
  const body = lines.slice(startBody).map(splitRow);
  return { header, body };
}

/**
 * Split question stem into structured blocks (paragraphs, accounting tables,
 * markdown tables, bullet lists, code fences, blockquotes).
 */
function parseStemBlocks(rawLines) {
  const blocks = [];
  let i = 0;

  while (i < rawLines.length) {
    const raw = rawLines[i];
    const trimmed = raw.replace(/\u00a0/g, ' ').trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const codeLines = [];
      i++;
      while (i < rawLines.length && !rawLines[i].trim().startsWith('```')) {
        codeLines.push(rawLines[i]);
        i++;
      }
      i++;
      blocks.push({ type: 'code', lang, text: codeLines.join('\n') });
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const qLines = [];
      while (i < rawLines.length && rawLines[i].replace(/\u00a0/g, ' ').trim().startsWith('>')) {
        qLines.push(rawLines[i].replace(/\u00a0/g, ' ').trim().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push({ type: 'quote', text: qLines.join(' ') });
      continue;
    }

    // Markdown pipe table
    if (trimmed.includes('|') && i + 1 < rawLines.length && rawLines[i + 1].includes('|')) {
      const tLines = [];
      while (i < rawLines.length && rawLines[i].includes('|') && rawLines[i].trim()) {
        tLines.push(rawLines[i]);
        i++;
      }
      const table = parseMarkdownTable(tLines);
      if (table) {
        blocks.push({ type: 'table', ...table });
        continue;
      }
    }

    // Markdown bullet list inside stem
    if (/^[-*+]\s+/.test(trimmed)) {
      const items = [];
      while (i < rawLines.length && /^[-*+]\s+/.test(rawLines[i].replace(/\u00a0/g, ' ').trim())) {
        items.push(rawLines[i].replace(/\u00a0/g, ' ').trim().replace(/^[-*+]\s+/, ''));
        i++;
      }
      blocks.push({ type: 'list', items });
      continue;
    }

    // Consecutive non-empty lines -> paragraph or accounting table
    const groupRaw = [];
    while (i < rawLines.length) {
      const lineRaw = rawLines[i];
      const lineTrim = lineRaw.replace(/\u00a0/g, ' ').trim();
      if (!lineTrim || lineTrim.startsWith('```') || lineTrim.startsWith('>') || /^[-*+]\s+/.test(lineTrim)) {
        break;
      }
      groupRaw.push(lineRaw);
      i++;
    }

    // Check if group has a lead-in sentence (ending with : or .) followed by accounting rows
    let leadEnd = 0;
    while (leadEnd < groupRaw.length) {
      const l = groupRaw[leadEnd].replace(/\u00a0/g, ' ').trim();
      const looksLikeAccounting = STRICT_AMOUNT_PAIR_RE.test(
        l.split(/\u00a0+(?=[A-Za-z])|\t+/)[0].replace(/\u00a0/g, ' ').trim()
      );
      if (
        !looksLikeAccounting &&
        (l.endsWith(':') || l.endsWith('：') || l.length > 52 || /\b(presented below|available for|show the following|following events|missing amounts)/i.test(l))
      ) {
        leadEnd++;
      } else {
        break;
      }
    }

    const beforeLines = groupRaw.slice(0, leadEnd);
    const candidateLines = groupRaw.slice(leadEnd);

    // Also check if trailing lines are a question prompt (e.g. "The missing amounts above are:")
    let tailStart = candidateLines.length;
    while (tailStart > 0) {
      const l = candidateLines[tailStart - 1].replace(/\u00a0/g, ' ').trim();
      const firstChunk = l.split(/\u00a0+(?=[A-Za-z])|\t+/)[0].replace(/\u00a0/g, ' ').trim();
      const isPair = STRICT_AMOUNT_PAIR_RE.test(firstChunk) && firstChunk.length <= 58;
      if (!isPair) {
        tailStart--;
      } else {
        break;
      }
    }

    const accountingSlice = candidateLines.slice(0, tailStart);
    const afterLines = candidateLines.slice(tailStart);

    const accounting = parseAccountingBlock(accountingSlice);
    if (accounting) {
      if (beforeLines.length) {
        blocks.push({
          type: 'paragraph',
          text: beforeLines.map((l) => l.replace(/\u00a0/g, ' ').trim()).join(' '),
        });
      }
      blocks.push({ type: 'accounting', ...accounting });
      if (afterLines.length) {
        const cleanAfter = afterLines.map((l) => l.replace(/\u00a0/g, ' ').trim());
        blocks.push({ type: 'paragraph', text: cleanAfter.join(' ') });
      }
      continue;
    }

    // Fallback: if multiple short event lines (like Q49), render line breaks cleanly
    const cleanGroup = groupRaw.map((l) => l.replace(/\u00a0/g, ' ').trim());
    const hasLeadColon = cleanGroup.length >= 3 && /[:：]$/.test(cleanGroup[0]);
    if (hasLeadColon) {
      blocks.push({ type: 'paragraph', text: cleanGroup[0] });
      blocks.push({ type: 'events', items: cleanGroup.slice(1) });
    } else if (cleanGroup.length >= 2 && cleanGroup.some((l) => /[.?!:：]$/.test(l) && l.length < 75)) {
      blocks.push({ type: 'lines', items: cleanGroup });
    } else {
      blocks.push({ type: 'paragraph', text: cleanGroup.join(' ') });
    }
  }

  return blocks;
}

/**
 * Determine if options can be displayed in 4 columns, 2x2 grid, or vertical stack.
 */
function decideOptionLayout(options) {
  if (!options.length) return 'vertical';
  if (options.some((o) => o.journal || o.text.length > 62)) return 'vertical';
  if (options.some((o) => o.pairValues)) {
    return options.length <= 4 ? 'grid-2' : 'vertical';
  }
  const maxLen = Math.max(...options.map((o) => o.text.length));
  if (options.length === 4 && maxLen <= 14) return 'grid-4';
  if (options.length >= 2 && maxLen <= 32) return 'grid-2';
  return 'vertical';
}

/**
 * Extract question metadata from heading text like:
 * "第 1 題（單選，2 分）" or "第 12 題 (多選, 4分)" or "Q5. (2 pts)" or "1. Something"
 */
function parseQuestionHeading(headingText, fallbackNum) {
  const twMatch = headingText.match(
    /^第\s*(\d+)\s*題\s*(?:[（(]\s*([^）)]*)\s*[）)])?\s*(.*)$/
  );
  if (twMatch) {
    const num = Number(twMatch[1]);
    const metaRaw = (twMatch[2] || '').trim();
    let rest = (twMatch[3] || '').trim();
    let verdict = '';
    const vMatch = rest.match(/^[—–-]\s*(答對|答錯|未作答|部分正確|待批改|無法判定)\s*$/);
    if (vMatch) {
      verdict = vMatch[1];
      rest = '';
    }
    let type = '單選';
    let points = null;
    if (metaRaw) {
      const parts = metaRaw.split(/[，,／/、]+/).map((s) => s.trim()).filter(Boolean);
      for (const p of parts) {
        const ptMatch = p.match(/^(\d+(?:\.\d+)?)\s*(?:分|pts?|points?)?$/i);
        if (ptMatch) {
          points = Number(ptMatch[1]);
        } else if (/單選|多選|是非|填空|簡答|申論|計算|題組|問答|配合/.test(p)) {
          type = p;
        } else if (p && p !== '分') {
          type = p;
        }
      }
    }
    return { number: num, type, points, verdict, inlineStem: rest };
  }

  const qMatch = headingText.match(/^(?:Q|Question)\s*(\d+)[.:)]?\s*(?:[（(]([^）)]*)[）)])?\s*(.*)$/i);
  if (qMatch) {
    const num = Number(qMatch[1]);
    const metaRaw = (qMatch[2] || '').trim();
    const ptMatch = metaRaw.match(/(\d+(?:\.\d+)?)\s*(?:分|pts?|points?)/i);
    return {
      number: num,
      type: '單選',
      points: ptMatch ? Number(ptMatch[1]) : null,
      inlineStem: (qMatch[3] || '').trim(),
    };
  }

  const numOnly = headingText.match(/^(\d+)[.)、]\s*(.*)$/);
  if (numOnly) {
    return {
      number: Number(numOnly[1]),
      type: '單選',
      points: null,
      inlineStem: numOnly[2].trim(),
    };
  }

  return null;
}

/**
 * Main parser entry point.
 */
export function parseExamMarkdown(markdown) {
  const normalized = normalizeRawText(markdown || '');
  const lines = normalized.split('\n');

  let title = '未命名試卷';
  const meta = [];
  const sections = [];
  let currentSection = null;
  const allQuestions = [];

  let i = 0;
  let inHeader = true;

  // First pass: capture title + metadata bullets before first --- or ##
  while (i < lines.length && inHeader) {
    const raw = lines[i];
    const trimmed = raw.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    if (/^#\s+/.test(trimmed) && title === '未命名試卷') {
      title = trimmed.replace(/^#\s+/, '').trim();
      i++;
      continue;
    }

    if (/^[-*+]\s+/.test(trimmed)) {
      const content = trimmed.replace(/^[-*+]\s+/, '').trim();
      const kv = content.match(/^([^：:]+)[：:]\s*(.*)$/);
      if (kv) {
        meta.push({ key: kv[1].trim(), value: kv[2].trim() });
      } else {
        meta.push({ key: '備註', value: content });
      }
      i++;
      continue;
    }

    if (/^---+$/.test(trimmed)) {
      i++;
      inHeader = false;
      break;
    }

    if (/^##\s+/.test(trimmed)) {
      inHeader = false;
      break;
    }

    inHeader = false;
    break;
  }

  // Helper to finalize a parsed question chunk
  const pushQuestion = (qMeta, bodyLines) => {
    // Separate stem lines from option lines
    const stemLines = [];
    const options = [];
    let currentOpt = null;
    let inOptions = false;

    for (const rawLine of bodyLines) {
      const cleanLine = rawLine.replace(/\u00a0/g, ' ').trim();
      // Match option start: "1. text", "1) text", "A. text", "A) text", or "(A) text"
      const optMatch = cleanLine.match(/^(?:(\d+)[.)]|(?:([A-E])[.)])|(?:\(([A-E])\)))\s+(.+)$/);
      const letterLabel = optMatch ? optMatch[2] || optMatch[3] : null;
      const isValidSequentialOpt =
        optMatch &&
        (optMatch[1]
          ? Number(optMatch[1]) === options.length + 1 || (inOptions && Number(optMatch[1]) <= 10)
          : inOptions
            ? letterLabel.charCodeAt(0) - 65 === options.length
            : letterLabel === 'A');

      if (isValidSequentialOpt) {
        inOptions = true;
        if (currentOpt) options.push(currentOpt);
        const optContent = optMatch[4].trim();
        currentOpt = {
          rawIndex: options.length,
          text: optContent,
          rawText: rawLine.replace(/^(?:\s*(?:\d+[.)]|[A-E][.)]|\([A-E]\)))\s+/, ''),
        };
      } else if (inOptions && cleanLine && currentOpt) {
        // Multi-line continuation of an option (unless it's a standalone HR or note)
        if (!/^---+$/.test(cleanLine)) {
          currentOpt.text += ' ' + cleanLine;
          currentOpt.rawText += '\n' + rawLine;
        }
      } else if (!inOptions) {
        stemLines.push(rawLine);
      }
    }
    if (currentOpt) options.push(currentOpt);

    if (qMeta.inlineStem) {
      stemLines.unshift(qMeta.inlineStem);
    }

    const stemBlocks = parseStemBlocks(stemLines);

    // Check if the last stem paragraph is a 2-column header hint matching Q25 options
    let stemHeaderHint = '';
    const lastBlock = stemBlocks[stemBlocks.length - 1];
    if (lastBlock && lastBlock.type === 'paragraph') {
      const m = lastBlock.text.match(/:\s*([A-Za-z ]+)$/);
      if (m && m[1].trim().length < 40) {
        stemHeaderHint = m[1].trim();
      } else if (/^[A-Za-z\s]{6,40}$/.test(lastBlock.text) && !lastBlock.text.endsWith('?')) {
        stemHeaderHint = lastBlock.text.trim();
      }
    }

    // Format special options (journal entries or repeated column headers)
    let hasJournal = false;
    const processedOptions = options.map((opt) => {
      const journal = parseJournalOption(opt.rawText || opt.text);
      if (journal) hasJournal = true;
      const pairMatch = !journal ? parsePairHeaderOption(opt.rawText || opt.text, stemHeaderHint) : null;
      return {
        index: opt.rawIndex,
        text: opt.text,
        journal,
        pairValues: pairMatch ? pairMatch.values : null,
      };
    });

    // If any option looks like a journal entry, only enable journal formatting if at least 2 options matched
    const journalCount = processedOptions.filter((o) => o.journal).length;
    if (hasJournal && journalCount < 2) {
      processedOptions.forEach((o) => {
        o.journal = null;
      });
    }

    const layout = decideOptionLayout(processedOptions);

    // Determine effective type if not specified
    let type = qMeta.type || (processedOptions.length ? '單選' : '簡答');
    if (processedOptions.length === 2 && processedOptions.every((o) => /^(true|false|對|錯|是|否)$/i.test(o.text))) {
      type = '是非';
    }

    const q = {
      id: `q-${allQuestions.length + 1}`,
      number: qMeta.number || allQuestions.length + 1,
      type,
      points: qMeta.points,
      stemBlocks,
      options: processedOptions,
      optionLayout: layout,
      sectionTitle: currentSection ? currentSection.title : null,
    };

    allQuestions.push(q);
    if (!currentSection) {
      currentSection = { title: null, questions: [] };
      sections.push(currentSection);
    }
    currentSection.questions.push(q);
  };

  // Second pass: collect sections & questions
  let activeHeading = null;
  let buffer = [];

  const flushActive = () => {
    if (activeHeading) {
      pushQuestion(activeHeading, buffer);
      activeHeading = null;
      buffer = [];
    }
  };

  while (i < lines.length) {
    const raw = lines[i];
    const trimmed = raw.trim();

    if (/^##\s+/.test(trimmed)) {
      const hText = trimmed.replace(/^##\s+/, '').trim();
      const qMeta = parseQuestionHeading(hText, allQuestions.length + 1);
      if (qMeta) {
        flushActive();
        activeHeading = qMeta;
      } else {
        // Section header (e.g., ## 一、單選題)
        flushActive();
        currentSection = { title: hText, questions: [] };
        sections.push(currentSection);
      }
      i++;
      continue;
    }

    if (/^###\s+/.test(trimmed)) {
      const hText = trimmed.replace(/^###\s+/, '').trim();
      const qMeta = parseQuestionHeading(hText, allQuestions.length + 1);
      if (qMeta) {
        flushActive();
        activeHeading = qMeta;
      } else {
        flushActive();
        currentSection = { title: hText, questions: [] };
        sections.push(currentSection);
      }
      i++;
      continue;
    }

    if (/^---+$/.test(trimmed)) {
      // Horizontal rule between questions is ignored; keep collecting only inside question
      i++;
      continue;
    }

    if (activeHeading) {
      buffer.push(raw);
    } else if (trimmed) {
      // Stray text before first heading -> ignore if purely metadata repeat, else start implicit question
      const maybeInlineQ = parseQuestionHeading(trimmed, allQuestions.length + 1);
      if (maybeInlineQ) {
        activeHeading = maybeInlineQ;
      }
    }
    i++;
  }
  flushActive();

  // Compute total points & question count fallbacks
  const metaMap = Object.fromEntries(meta.map((m) => [m.key, m.value]));
  const computedTotalPts = allQuestions.reduce((sum, q) => sum + (Number(q.points) || 0), 0);
  const totalPointsLabel =
    metaMap['總分'] || (computedTotalPts > 0 ? `${computedTotalPts} 分` : '');
  const countLabel = metaMap['題數'] || `${allQuestions.length} 題`;

  return {
    title,
    meta,
    metaMap,
    sections,
    questions: allQuestions,
    totalCount: allQuestions.length,
    totalPoints: computedTotalPts,
    totalPointsLabel,
    countLabel,
  };
}
