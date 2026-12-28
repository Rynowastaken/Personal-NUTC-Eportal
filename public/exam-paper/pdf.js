/**
 * High-Resolution Multi-Page PDF Exporter (vendored html2canvas + jsPDF)
 * - Captures a fresh 1:1 unzoomed clone of each .exam-page positioned at (0, 0)
 *   so scroll offset, viewport width, or CSS zoom NEVER shifts the captured page
 *   relative to the vector-redrawn handwritten ink overlay.
 * - Composites the ink canvas directly on top at native target resolution with
 *   proper multiply blending for highlighters.
 */

const PDF_LIBRARIES = [
  "/vendor/exam-paper/html2canvas.min.js",
  "/vendor/exam-paper/jspdf.umd.min.js",
];
let pdfLibrariesLoading = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.addEventListener("load", () => resolve(), { once: true });
    script.addEventListener(
      "error",
      () => {
        script.remove();
        reject(new Error("PDF libraries failed to load."));
      },
      { once: true },
    );
    document.head.append(script);
  });
}

// Over 600 KB that only an export needs, so nothing is fetched until the first
// one. A failed load is forgotten so the next export can try again.
function loadPdfLibraries() {
  pdfLibrariesLoading ||= Promise.all(PDF_LIBRARIES.map(loadScript)).catch((error) => {
    pdfLibrariesLoading = null;
    throw error;
  });
  return pdfLibrariesLoading;
}

export function updatePrintPageRule(paperSpec) {
  let styleEl = document.getElementById("dynamic-print-page-style");
  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.id = "dynamic-print-page-style";
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = `
    @media print {
      @page {
        size: ${paperSpec.widthMm}mm ${paperSpec.heightMm}mm;
        margin: 0;
      }
    }
  `;
}

export async function exportExamToPdf({
  pages,
  paperSpec,
  inkManager,
  filename,
  includeInk = true,
  scale = 2,
  onProgress,
  isCancelled,
}) {
  await loadPdfLibraries();
  const html2canvasFn = window.html2canvas;
  const JsPdfCtor = window.jspdf?.jsPDF;
  if (!html2canvasFn || !JsPdfCtor) {
    throw new Error("PDF libraries failed to load.");
  }
  if (!pages || pages.length === 0) {
    throw new Error("No pages available to export.");
  }

  if (document.fonts && document.fonts.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed with fallback fonts
    }
  }

  const pdf = new JsPdfCtor({
    orientation: "portrait",
    unit: "mm",
    format: [paperSpec.widthMm, paperSpec.heightMm],
    compress: true,
  });

  const sandbox = document.createElement("div");
  sandbox.setAttribute("aria-hidden", "true");
  sandbox.style.cssText = `
    position: fixed;
    top: 0;
    left: 0;
    width: ${paperSpec.widthPx}px;
    height: ${paperSpec.heightPx}px;
    margin: 0;
    padding: 0;
    overflow: hidden;
    z-index: -1;
    pointer-events: none;
    background: transparent;
    opacity: 1;
  `;
  document.body.appendChild(sandbox);

  try {
    for (let i = 0; i < pages.length; i++) {
      if (isCancelled && isCancelled()) {
        throw new DOMException("Export cancelled", "AbortError");
      }

      if (onProgress) {
        onProgress({ current: i + 1, total: pages.length, stage: "rendering" });
      }

      const sourcePage = pages[i];
      const pageWidth = paperSpec.widthPx;
      const pageHeight = paperSpec.heightPx;

      const clone = sourcePage.cloneNode(true);
      clone.style.width = `${pageWidth}px`;
      clone.style.height = `${pageHeight}px`;
      clone.style.margin = "0";
      clone.style.boxShadow = "none";
      clone.style.borderRadius = "0";
      clone.style.transform = "none";
      clone.style.zoom = "1";
      clone.querySelectorAll(".ink-canvas").forEach((c) => c.remove());

      sandbox.innerHTML = "";
      sandbox.appendChild(clone);
      void clone.offsetHeight;

      const bgColor = sourcePage.classList.contains("tone-warm") ? "#fdfcfa" : "#ffffff";

      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

      const baseCanvas = await html2canvasFn(clone, {
        scale,
        useCORS: true,
        allowTaint: true,
        backgroundColor: bgColor,
        logging: false,
        x: 0,
        y: 0,
        scrollX: 0,
        scrollY: 0,
        width: pageWidth,
        height: pageHeight,
        windowWidth: pageWidth,
        windowHeight: pageHeight,
        onclone: (clonedDoc) => {
          clonedDoc.documentElement.style.margin = "0";
          clonedDoc.documentElement.style.padding = "0";
          clonedDoc.body.style.margin = "0";
          clonedDoc.body.style.padding = "0";
          clonedDoc.body.style.background = bgColor;

          // Inline already-loaded same-origin CSS directly into the html2canvas clone
          // so about:blank iframes never hit MIME/referrer/CSP failures re-fetching CSS.
          let inlinedCss = "";
          for (const sheet of Array.from(document.styleSheets)) {
            try {
              const rules = sheet.cssRules;
              if (!rules) continue;
              for (const rule of Array.from(rules)) {
                inlinedCss += rule.cssText + "\n";
              }
            } catch {
              // Skip cross-origin stylesheets (e.g. Google Fonts) safely
            }
          }
          if (inlinedCss) {
            clonedDoc.querySelectorAll('link[rel="stylesheet"]').forEach((link) => {
              const href = link.getAttribute("href") || "";
              if (href.startsWith("/") || href.startsWith(location.origin)) {
                link.remove();
              }
            });
            const styleEl = clonedDoc.createElement("style");
            styleEl.textContent = inlinedCss;
            clonedDoc.head.appendChild(styleEl);
          }
        },
      });

      const finalCanvas = document.createElement("canvas");
      finalCanvas.width = Math.round(pageWidth * scale);
      finalCanvas.height = Math.round(pageHeight * scale);
      const ctx = finalCanvas.getContext("2d");
      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, finalCanvas.width, finalCanvas.height);
      ctx.drawImage(baseCanvas, 0, 0, finalCanvas.width, finalCanvas.height);

      if (includeInk && inkManager) {
        inkManager.renderPageToContext(i, ctx, finalCanvas.width, finalCanvas.height);
      }

      const imgData = finalCanvas.toDataURL("image/jpeg", 0.92);

      if (i > 0) {
        pdf.addPage([paperSpec.widthMm, paperSpec.heightMm], "portrait");
      }
      pdf.addImage(imgData, "JPEG", 0, 0, paperSpec.widthMm, paperSpec.heightMm, undefined, "FAST");

      await new Promise((resolve) => setTimeout(resolve, 16));
    }

    if (onProgress) {
      onProgress({ current: pages.length, total: pages.length, stage: "saving" });
    }

    const safeName = (filename || "exam-paper")
      .replace(/[\\/:*?"<>|]+/g, "_")
      .replace(/\s+/g, "_")
      .slice(0, 80);
    pdf.save(`${safeName}.pdf`);
    return `${safeName}.pdf`;
  } finally {
    sandbox.remove();
  }
}
