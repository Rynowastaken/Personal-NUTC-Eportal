/**
 * Pressure-Sensitive Ink Engine
 * - Pointer Events API with getCoalescedEvents() for 120–240Hz stylus fidelity
 * - Real hardware pressure curve (Apple Pencil, Wacom, Surface Pen, S-Pen)
 * - Velocity-synthesized pressure fallback for mouse / trackpad testing
 * - Smooth variable-width ribbon polygon rendering (no dotted/beaded joins)
 * - Multiply-blend highlighter & vector stroke eraser
 * - Per-page undo/redo stacks & full high-DPI redraw for PDF export
 */

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

const SENSITIVITY_GAMMA = {
  soft: 0.65,
  standard: 0.95,
  firm: 1.4,
};

function mapPressure(raw, isRealPen, sensitivity = 'standard') {
  const gamma = SENSITIVITY_GAMMA[sensitivity] ?? 0.95;
  if (isRealPen) {
    // Hardware pressure: preserve crisp thin hairlines and strong downstrokes
    const p = clamp(raw, 0.03, 1);
    return 0.16 + 0.98 * Math.pow(p, gamma);
  }
  // Synthesized velocity-based pressure already arrives in [0.22, 0.95]
  return clamp(raw, 0.18, 1);
}

/**
 * Compute smooth perpendicular normal outline polygon for a variable-width stroke
 * and fill it onto a 2D canvas context.
 */
export function renderStroke(ctx, stroke, scaleX = 1, scaleY = 1) {
  const pts = stroke.points;
  if (!pts || pts.length === 0) return;

  ctx.save();
  const isHighlighter = stroke.tool === 'highlighter';
  const baseWidth = stroke.size * ((scaleX + scaleY) * 0.5);

  if (isHighlighter) {
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = stroke.opacity ?? 0.34;
    ctx.fillStyle = stroke.color;
    ctx.strokeStyle = stroke.color;
    ctx.lineCap = 'square';
    ctx.lineJoin = 'round';
    ctx.lineWidth = baseWidth * 3.8;
    ctx.beginPath();
    if (pts.length === 1) {
      const p0 = pts[0];
      const hw = baseWidth * 1.9;
      ctx.fillRect(p0.x * scaleX - hw, p0.y * scaleY - hw, hw * 2, hw * 2);
      ctx.restore();
      return;
    }
    ctx.moveTo(pts[0].x * scaleX, pts[0].y * scaleY);
    for (let i = 1; i < pts.length - 1; i++) {
      const xc = ((pts[i].x + pts[i + 1].x) * 0.5) * scaleX;
      const yc = ((pts[i].y + pts[i + 1].y) * 0.5) * scaleY;
      ctx.quadraticCurveTo(pts[i].x * scaleX, pts[i].y * scaleY, xc, yc);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x * scaleX, last.y * scaleY);
    ctx.stroke();
    ctx.restore();
    return;
  }

  // Pen stroke: variable-width smooth ribbon polygon
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = stroke.opacity ?? 1;
  ctx.fillStyle = stroke.color;

  if (pts.length === 1) {
    const p = pts[0];
    const r = Math.max(0.5, (baseWidth * p.p) * 0.5);
    ctx.beginPath();
    ctx.arc(p.x * scaleX, p.y * scaleY, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  // Resample/smooth lightly using midpoint interpolation so sharp corners stay lush
  const smoothed = [];
  smoothed.push({ x: pts[0].x * scaleX, y: pts[0].y * scaleY, p: pts[0].p });
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1];
    const cur = pts[i];
    const next = pts[i + 1];
    smoothed.push({
      x: (prev.x * 0.2 + cur.x * 0.6 + next.x * 0.2) * scaleX,
      y: (prev.y * 0.2 + cur.y * 0.6 + next.y * 0.2) * scaleY,
      p: prev.p * 0.2 + cur.p * 0.6 + next.p * 0.2,
    });
  }
  const end = pts[pts.length - 1];
  smoothed.push({ x: end.x * scaleX, y: end.y * scaleY, p: end.p });

  // Deduplicate ultra-close points to avoid unstable normals
  const filtered = [smoothed[0]];
  for (let i = 1; i < smoothed.length; i++) {
    const prev = filtered[filtered.length - 1];
    const cur = smoothed[i];
    const dist = Math.hypot(cur.x - prev.x, cur.y - prev.y);
    if (dist > 0.35 || i === smoothed.length - 1) {
      filtered.push(cur);
    }
  }

  if (filtered.length < 2) {
    const p = filtered[0];
    const r = Math.max(0.5, (baseWidth * p.p) * 0.5);
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  const left = [];
  const right = [];

  for (let i = 0; i < filtered.length; i++) {
    const prev = filtered[Math.max(0, i - 1)];
    const next = filtered[Math.min(filtered.length - 1, i + 1)];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const radius = Math.max(0.45, (baseWidth * filtered[i].p) * 0.5);

    left.push({ x: filtered[i].x + nx * radius, y: filtered[i].y + ny * radius });
    right.push({ x: filtered[i].x - nx * radius, y: filtered[i].y - ny * radius });
  }

  ctx.beginPath();
  // Start rounded cap
  const start = filtered[0];
  const sNext = filtered[1];
  const sAngle = Math.atan2(sNext.y - start.y, sNext.x - start.x);
  const sR = Math.max(0.45, (baseWidth * start.p) * 0.5);
  ctx.arc(start.x, start.y, sR, sAngle + Math.PI * 0.5, sAngle - Math.PI * 0.5, false);

  // Left edge with smooth quadratic segments
  for (let i = 1; i < left.length - 1; i++) {
    const mx = (left[i].x + left[i + 1].x) * 0.5;
    const my = (left[i].y + left[i + 1].y) * 0.5;
    ctx.quadraticCurveTo(left[i].x, left[i].y, mx, my);
  }
  const lLast = left[left.length - 1];
  ctx.lineTo(lLast.x, lLast.y);

  // End rounded cap
  const last = filtered[filtered.length - 1];
  const lPrev = filtered[filtered.length - 2];
  const eAngle = Math.atan2(last.y - lPrev.y, last.x - lPrev.x);
  const eR = Math.max(0.45, (baseWidth * last.p) * 0.5);
  ctx.arc(last.x, last.y, eR, eAngle - Math.PI * 0.5, eAngle + Math.PI * 0.5, false);

  // Right edge back to start
  for (let i = right.length - 2; i >= 1; i--) {
    const mx = (right[i].x + right[i - 1].x) * 0.5;
    const my = (right[i].y + right[i - 1].y) * 0.5;
    ctx.quadraticCurveTo(right[i].x, right[i].y, mx, my);
  }
  ctx.lineTo(right[0].x, right[0].y);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

/**
 * Hit-test if point (x, y) is near a stroke (for vector stroke eraser).
 */
function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / lenSq, 0, 1);
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function hitTestStroke(stroke, x, y, radius) {
  const pts = stroke.points;
  const pad = stroke.tool === 'highlighter' ? stroke.size * 2.1 : stroke.size * 0.8;
  const threshold = radius + pad;
  if (pts.length === 1) {
    return Math.hypot(x - pts[0].x, y - pts[0].y) <= threshold;
  }
  for (let i = 0; i < pts.length - 1; i++) {
    if (distToSegment(x, y, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y) <= threshold) {
      return true;
    }
  }
  return false;
}

/**
 * Manages ink state, canvases, undo/redo history, and pointer interaction across all pages.
 */
export class InkManager {
  constructor({ onChange, onPressure, onHistoryChange, onStylusButton } = {}) {
    this.onChange = onChange || (() => {});
    this.onPressure = onPressure || (() => {});
    this.onHistoryChange = onHistoryChange || (() => {});
    this.onStylusButton = onStylusButton || (() => {});
    this.hoverButtons = new Map();

    // Normalized coordinates in page logical CSS pixels (base zoom = 1)
    // Map<pageIndex, { strokes: Stroke[], undone: Stroke[] }>
    this.pages = new Map();
    this.canvases = new Map();
    this.pageMeta = new Map(); // { width, height } logical px

    // Global undo/redo timeline across pages
    this.history = [];
    this.redoStack = [];

    this.state = {
      tool: 'pen', // 'pen' | 'highlighter' | 'eraser' | 'hand'
      color: '#1a3668', // Exam blue
      highlighterColor: '#fde047',
      size: 2.2,
      sensitivity: 'standard',
      palmRejection: false,
    };

    this.activeDraw = null;
  }

  setState(patch) {
    Object.assign(this.state, patch);
  }

  getPageStrokes(pageIndex) {
    if (!this.pages.has(pageIndex)) {
      this.pages.set(pageIndex, []);
    }
    return this.pages.get(pageIndex);
  }

  exportData() {
    const out = {};
    for (const [idx, strokes] of this.pages.entries()) {
      if (strokes.length > 0) {
        out[idx] = strokes;
      }
    }
    return out;
  }

  importData(data) {
    this.pages.clear();
    this.history = [];
    this.redoStack = [];
    if (data && typeof data === 'object') {
      for (const [k, strokes] of Object.entries(data)) {
        const idx = Number(k);
        if (Number.isInteger(idx) && Array.isArray(strokes)) {
          this.pages.set(idx, strokes);
        }
      }
    }
    this.redrawAll();
    this.emitHistory();
  }

  clearBindings() {
    this.canvases.clear();
    this.pageMeta.clear();
  }

  attachCanvas(pageIndex, canvas, logicalWidth, logicalHeight) {
    this.canvases.set(pageIndex, canvas);
    this.pageMeta.set(pageIndex, { width: logicalWidth, height: logicalHeight });
    this.resizeCanvas(pageIndex);
    this.bindPointerEvents(pageIndex, canvas);
    this.redrawPage(pageIndex);
  }

  resizeCanvas(pageIndex) {
    const canvas = this.canvases.get(pageIndex);
    const meta = this.pageMeta.get(pageIndex);
    if (!canvas || !meta) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const targetW = Math.round(meta.width * dpr);
    const targetH = Math.round(meta.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
  }

  redrawAll() {
    for (const pageIndex of this.canvases.keys()) {
      this.redrawPage(pageIndex);
    }
  }

  redrawPage(pageIndex) {
    const canvas = this.canvases.get(pageIndex);
    const meta = this.pageMeta.get(pageIndex);
    if (!canvas || !meta) return;
    this.resizeCanvas(pageIndex);
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const scaleX = canvas.width / meta.width;
    const scaleY = canvas.height / meta.height;

    const strokes = this.getPageStrokes(pageIndex);
    // Draw highlighters beneath ink strokes so text + ink stay crisp
    for (const s of strokes) {
      if (s.tool === 'highlighter') renderStroke(ctx, s, scaleX, scaleY);
    }
    for (const s of strokes) {
      if (s.tool !== 'highlighter') renderStroke(ctx, s, scaleX, scaleY);
    }
  }

  /**
   * Draw a page's ink onto an arbitrary target 2D canvas (for crisp PDF export).
   */
  renderPageToContext(pageIndex, ctx, targetWidth, targetHeight) {
    const meta = this.pageMeta.get(pageIndex);
    const strokes = this.pages.get(pageIndex);
    if (!meta || !strokes || strokes.length === 0) return;
    const scaleX = targetWidth / meta.width;
    const scaleY = targetHeight / meta.height;
    for (const s of strokes) {
      if (s.tool === 'highlighter') renderStroke(ctx, s, scaleX, scaleY);
    }
    for (const s of strokes) {
      if (s.tool !== 'highlighter') renderStroke(ctx, s, scaleX, scaleY);
    }
  }

  hasAnyInk() {
    for (const strokes of this.pages.values()) {
      if (strokes.length > 0) return true;
    }
    return false;
  }

  getPageCountWithInk(pageIndex) {
    return (this.pages.get(pageIndex) || []).length;
  }

  bindPointerEvents(pageIndex, canvas) {
    const toLogical = (e) => {
      const rect = canvas.getBoundingClientRect();
      const meta = this.pageMeta.get(pageIndex);
      if (!meta || rect.width === 0 || rect.height === 0) {
        return { x: 0, y: 0 };
      }
      return {
        x: ((e.clientX - rect.left) / rect.width) * meta.width,
        y: ((e.clientY - rect.top) / rect.height) * meta.height,
      };
    };

    const handleEraserAt = (pt) => {
      const strokes = this.getPageStrokes(pageIndex);
      const removed = [];
      const kept = [];
      const radius = Math.max(9, this.state.size * 3.5);
      for (const s of strokes) {
        if (hitTestStroke(s, pt.x, pt.y, radius)) {
          removed.push(s);
        } else {
          kept.push(s);
        }
      }
      if (removed.length > 0) {
        this.pages.set(pageIndex, kept);
        this.redrawPage(pageIndex);
        this.activeDraw.erasedBatch.push(...removed);
      }
    };

    canvas.addEventListener('contextmenu', (e) => {
      if (this.state.tool !== 'hand') {
        e.preventDefault();
      }
    });

    const markPenPresent = () => {
      this.lastPenActivityAt = performance.now();
      canvas.classList.add('pen-active');
      clearTimeout(this._penIdleTimer);
      this._penIdleTimer = setTimeout(() => {
        if (!this.activeDraw) {
          canvas.classList.remove('pen-active');
        }
      }, 650);
    };

    // On Android WebView (Via Browser) & iPadOS, prevent touch scrolling while a pen
    // is actively hovering or drawing, while letting fingers scroll naturally when palmRejection is on.
    const onTouchGuard = (e) => {
      const touches = e.touches;
      const isStylusTouch =
        touches &&
        touches.length > 0 &&
        Array.from(touches).some((t) => t.touchType === 'stylus');
      const penRecentlyActive =
        this.activeDraw?.isRealPen || performance.now() - (this.lastPenActivityAt || 0) < 450;
      if (isStylusTouch || penRecentlyActive) {
        if (e.cancelable) e.preventDefault();
      }
    };
    canvas.addEventListener('touchstart', onTouchGuard, { passive: false });
    canvas.addEventListener('touchmove', onTouchGuard, { passive: false });

    canvas.addEventListener('pointerdown', (e) => {
      if (this.state.tool === 'hand') return;
      if (e.pointerType === 'pen') {
        markPenPresent();
      } else {
        // Strict finger/palm rejection: when enabled, ONLY real stylus ('pen') may draw.
        if (this.state.palmRejection) return;
        // Automatic palm rejection: ignore finger/palm touches while a stylus is actively drawing or just lifted.
        if (
          e.pointerType === 'touch' &&
          (this.activeDraw?.isRealPen || performance.now() - (this.lastPenActivityAt || 0) < 450)
        ) {
          return;
        }
      }
      if (e.button !== 0 && e.pointerType === 'mouse') return;

      e.preventDefault();
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture unsupported
      }

      // Stylus button handling:
      // - Eraser bitmask (buttons & 32) or button === 5 (tail/eraser button; handles 33 = contact + eraser)
      // - Barrel / primary / auxiliary side button (buttons & 2, buttons & 4, button === 2, button === 1)
      const isStylusEraser =
        e.pointerType === 'pen' &&
        ((e.buttons & 32) !== 0 ||
          e.button === 5 ||
          (e.buttons & 2) !== 0 ||
          e.button === 2 ||
          (e.buttons & 4) !== 0 ||
          e.button === 1);
      const effectiveTool = isStylusEraser ? 'eraser' : this.state.tool;
      const isRealPen =
        e.pointerType === 'pen' || (e.pressure > 0 && e.pressure !== 0.5 && e.pressure !== 1);
      const pt = toLogical(e);

      if (effectiveTool === 'eraser') {
        this.activeDraw = {
          pageIndex,
          pointerId: e.pointerId,
          tool: 'eraser',
          isRealPen,
          erasedBatch: [],
        };
        handleEraserAt(pt);
        return;
      }

      const rawP = isRealPen ? e.pressure : 0.65;
      const mappedP = mapPressure(rawP, isRealPen, this.state.sensitivity);
      this.onPressure(isRealPen ? e.pressure : 0.5, e.pointerType, true);

      const stroke = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        tool: effectiveTool,
        color: effectiveTool === 'highlighter' ? this.state.highlighterColor : this.state.color,
        size: this.state.size,
        opacity: effectiveTool === 'highlighter' ? 0.34 : 1,
        points: [{ x: pt.x, y: pt.y, p: mappedP }],
      };

      const strokes = this.getPageStrokes(pageIndex);
      strokes.push(stroke);

      this.activeDraw = {
        pageIndex,
        pointerId: e.pointerId,
        tool: effectiveTool,
        stroke,
        isRealPen,
        lastPt: pt,
        lastTime: performance.now(),
        smoothP: mappedP,
      };

      this.redrawPage(pageIndex);
    });

    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'pen') {
        markPenPresent();
      }
      // Detect hover-tap stylus side button (pressing side button while hovering above screen)
      if (!this.activeDraw && e.pointerType === 'pen') {
        const sideMask = 2 | 4 | 32;
        const prev = this.hoverButtons.get(e.pointerId) || 0;
        const cur = e.buttons & sideMask;
        this.hoverButtons.set(e.pointerId, cur);
        if (cur !== 0 && prev === 0) {
          this.onStylusButton({ source: 'hover', button: e.button, buttons: e.buttons });
        }
        return;
      }

      if (!this.activeDraw) return;
      if (this.activeDraw.pageIndex !== pageIndex) return;
      if (this.activeDraw.pointerId !== e.pointerId) return;

      e.preventDefault();
      const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
      const list = events.length > 0 ? events : [e];

      if (this.activeDraw.tool === 'eraser') {
        for (const ev of list) {
          handleEraserAt(toLogical(ev));
        }
        return;
      }

      const { stroke, isRealPen } = this.activeDraw;
      for (const ev of list) {
        const pt = toLogical(ev);
        const now = ev.timeStamp || performance.now();
        const dt = Math.max(4, now - this.activeDraw.lastTime);
        const dist = Math.hypot(pt.x - this.activeDraw.lastPt.x, pt.y - this.activeDraw.lastPt.y);

        if (dist < 0.7 && list.length > 1) continue;

        let targetP;
        if (isRealPen) {
          const evPen = ev.pressure > 0 ? ev.pressure : 0.5;
          targetP = mapPressure(evPen, true, this.state.sensitivity);
          this.onPressure(evPen, 'pen', true);
        } else {
          // Velocity-based synthetic pressure: faster = slightly thinner, slower = richer ink
          const velocity = dist / dt; // px/ms
          const velPressure = clamp(0.92 - velocity * 0.42, 0.28, 0.92);
          targetP = mapPressure(velPressure, false, this.state.sensitivity);
          this.onPressure(velPressure, e.pointerType || 'mouse', true);
        }

        // Smooth nib pressure transitions
        this.activeDraw.smoothP = this.activeDraw.smoothP * 0.55 + targetP * 0.45;
        stroke.points.push({ x: pt.x, y: pt.y, p: this.activeDraw.smoothP });
        this.activeDraw.lastPt = pt;
        this.activeDraw.lastTime = now;
      }

      this.redrawPage(pageIndex);
    });

    const finishStroke = (e) => {
      if (!this.activeDraw) return;
      if (this.activeDraw.pageIndex !== pageIndex) return;
      if (e && this.activeDraw.pointerId !== e.pointerId) return;

      const draw = this.activeDraw;
      this.activeDraw = null;
      this.onPressure(0, e?.pointerType || 'pen', false);

      if (draw.tool === 'eraser') {
        if (draw.erasedBatch.length > 0) {
          this.history.push({ type: 'erase', pageIndex, strokes: draw.erasedBatch });
          this.redoStack = [];
          this.emitHistory();
          this.onChange();
        }
        return;
      }

      // Natural subtle tail taper on lift if velocity-driven
      if (draw.stroke.points.length >= 3 && !draw.isRealPen) {
        const last = draw.stroke.points[draw.stroke.points.length - 1];
        last.p = Math.max(0.18, last.p * 0.65);
        this.redrawPage(pageIndex);
      }

      this.history.push({ type: 'add', pageIndex, stroke: draw.stroke });
      this.redoStack = [];
      this.emitHistory();
      this.onChange();
    };

    canvas.addEventListener('pointerup', finishStroke);
    canvas.addEventListener('pointercancel', finishStroke);
  }

  cancelActiveTouchStroke() {
    const draw = this.activeDraw;
    if (!draw || draw.isRealPen) return false;
    this.activeDraw = null;
    this.onPressure(0, 'touch', false);
    if (draw.tool === 'eraser') {
      if (draw.erasedBatch && draw.erasedBatch.length > 0) {
        const strokes = this.getPageStrokes(draw.pageIndex);
        strokes.push(...draw.erasedBatch);
        this.redrawPage(draw.pageIndex);
      }
      return true;
    }
    if (draw.stroke) {
      const strokes = this.getPageStrokes(draw.pageIndex);
      const idx = strokes.findIndex((s) => s.id === draw.stroke.id);
      if (idx !== -1) {
        strokes.splice(idx, 1);
        this.redrawPage(draw.pageIndex);
      }
    }
    return true;
  }

  canUndo() {
    return this.history.length > 0;
  }

  canRedo() {
    return this.redoStack.length > 0;
  }

  undo() {
    const action = this.history.pop();
    if (!action) return false;
    const strokes = this.getPageStrokes(action.pageIndex);

    if (action.type === 'add') {
      const idx = strokes.findIndex((s) => s.id === action.stroke.id);
      if (idx !== -1) strokes.splice(idx, 1);
    } else if (action.type === 'erase') {
      strokes.push(...action.strokes);
    } else if (action.type === 'clearPage') {
      this.pages.set(action.pageIndex, [...action.strokes]);
    } else if (action.type === 'clearAll') {
      for (const [pi, list] of Object.entries(action.snapshot)) {
        this.pages.set(Number(pi), [...list]);
      }
      this.redoStack.push(action);
      this.redrawAll();
      this.emitHistory();
      this.onChange();
      return true;
    }

    this.redoStack.push(action);
    this.redrawPage(action.pageIndex);
    this.emitHistory();
    this.onChange();
    return true;
  }

  redo() {
    const action = this.redoStack.pop();
    if (!action) return false;
    const strokes = this.getPageStrokes(action.pageIndex);

    if (action.type === 'add') {
      strokes.push(action.stroke);
    } else if (action.type === 'erase') {
      const ids = new Set(action.strokes.map((s) => s.id));
      this.pages.set(
        action.pageIndex,
        strokes.filter((s) => !ids.has(s.id))
      );
    } else if (action.type === 'clearPage') {
      this.pages.set(action.pageIndex, []);
    } else if (action.type === 'clearAll') {
      this.pages.clear();
      this.history.push(action);
      this.redrawAll();
      this.emitHistory();
      this.onChange();
      return true;
    }

    this.history.push(action);
    this.redrawPage(action.pageIndex);
    this.emitHistory();
    this.onChange();
    return true;
  }

  clearPage(pageIndex) {
    const prev = [...this.getPageStrokes(pageIndex)];
    if (prev.length === 0) return false;
    this.pages.set(pageIndex, []);
    this.history.push({ type: 'clearPage', pageIndex, strokes: prev });
    this.redoStack = [];
    this.redrawPage(pageIndex);
    this.emitHistory();
    this.onChange();
    return true;
  }

  clearAll() {
    if (!this.hasAnyInk()) return false;
    const snapshot = this.exportData();
    this.pages.clear();
    this.history.push({ type: 'clearAll', snapshot });
    this.redoStack = [];
    this.redrawAll();
    this.emitHistory();
    this.onChange();
    return true;
  }

  emitHistory() {
    this.onHistoryChange({ canUndo: this.canUndo(), canRedo: this.canRedo() });
  }
}
