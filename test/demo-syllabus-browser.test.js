import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { resolve, extname, sep, join } from "node:path";
import { fileURLToPath } from "node:url";

const enabled = process.env.EPORTAL_DEMO_BROWSER_TEST === "1";
const dist = fileURLToPath(new URL("../demo-dist/", import.meta.url));
const types = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript",
  ".css": "text/css", ".woff2": "font/woff2", ".svg": "image/svg+xml",
};

test("demo AIS syllabus week labels stay entirely inside their pills on narrow phones", {
  skip: !enabled && "Build demo then set EPORTAL_DEMO_BROWSER_TEST=1 for the browser smoke test",
  timeout: 60_000,
}, async (t) => {
  const { chromium } = await import("playwright");
  // Only serve the static demo build, never connect to the real portal.
  const base = resolve(dist);
  const server = createServer(async (req, res) => {
    try {
      const pathname = new URL(req.url, "http://localhost").pathname;
      const path = resolve(base, "." + pathname);
      if (!path.startsWith(base + sep)) throw new Error("outside demo");
      const bytes = await readFile(path);
      res.writeHead(200, { "Content-Type": types[extname(path)] || "application/octet-stream" });
      res.end(bytes);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = "http://127.0.0.1:" + server.address().port;
  const executablePath = process.env.EPORTAL_TEST_CHROMIUM
    || (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined);
  const browser = await chromium.launch({ headless: true, executablePath });
  t.after(() => browser.close());
  const qaDir = process.env.EPORTAL_DEMO_QA_DIR;
  if (qaDir) await mkdir(qaDir, { recursive: true });

  for (const width of [390, 320]) {
    await t.test(width + "px mobile viewport", async () => {
      const page = await browser.newPage({ viewport: { width, height: 844 }, isMobile: true, deviceScaleFactor: 1 });
      try {
        const errors = [];
        page.on("pageerror", error => errors.push(error.message));
        await page.route("**/*", route => route.request().url().startsWith(origin + "/")
          ? route.continue() : route.abort());
        await page.goto(origin + "/ais.html?r=course%2F3101");
        const rows = page.locator(".week-item");
        await rows.first().waitFor();
        assert.equal(await rows.count(), 9, "published fictional database course fixture rendered");
        assert.equal(await rows.nth(1).locator(".week-no").textContent(), "第 2 週");
        await page.evaluate(() => document.fonts.ready);

        // Existing fixture has 9 weeks. Extend a copy of its actual rendered
        // row markup to exercise the widest (two-digit) labels, without
        // changing production UI or the published sample dataset.
        const measures = await page.evaluate(() => {
          const list = document.querySelector(".week-list");
          const template = list.lastElementChild;
          for (let week = 10; week <= 18; week++) {
            const row = template.cloneNode(true);
            row.querySelector(".week-no").textContent = "第 " + week + " 週";
            if (week === 18) row.querySelector(".week-topic").textContent = "LongUnbrokenSyntheticTopicForNarrowScreen";
            list.append(row);
          }
          const listRect = list.getBoundingClientRect();
          return [...list.querySelectorAll(".week-item")].map(row => {
            const badge = row.querySelector(".week-no");
            const body = row.querySelector(".week-body");
            const box = badge.getBoundingClientRect();
            const rowBox = row.getBoundingClientRect();
            const bodyBox = body.getBoundingClientRect();
            const range = document.createRange();
            range.selectNodeContents(badge);
            const rects = [...range.getClientRects()];
            const style = getComputedStyle(badge);
            return {
              text: badge.textContent,
              nowrap: style.whiteSpace === "nowrap",
              width: box.width, height: box.height,
              textWidth: range.getBoundingClientRect().width,
              textHeight: range.getBoundingClientRect().height,
              textFits: rects.length > 0 && rects.every(r => r.left >= box.left - 1 && r.right <= box.right + 1 && r.top >= box.top - 1 && r.bottom <= box.bottom + 1),
              rowFits: rowBox.left >= listRect.left - 1 && rowBox.right <= listRect.right + 1
                && bodyBox.left >= box.right && bodyBox.right <= rowBox.right + 1
                && body.scrollWidth <= body.clientWidth + 1 && row.scrollWidth <= row.clientWidth + 1,
              badgeFits: badge.scrollWidth <= badge.clientWidth + 1 && badge.scrollHeight <= badge.clientHeight + 1,
            };
          });
        });
        assert.equal(measures.length, 18);
        for (const [index, m] of measures.entries()) {
          assert.equal(m.text, "第 " + (index + 1) + " 週");
          assert.ok(m.nowrap && m.textFits && m.rowFits && m.badgeFits,
            JSON.stringify({ viewport: width, ...m }));
          assert.ok(m.width >= m.textWidth + 10, "label includes breathing room");
          assert.ok(m.height >= m.textHeight);
        }
        const first = measures[0], last = measures.at(-1);
        t.diagnostic(width + "px: " + first.text + " / " + last.text
          + " pills " + first.width + "×" + first.height + " / " + last.width + "×" + last.height
          + "; text " + first.textWidth.toFixed(1) + " / " + last.textWidth.toFixed(1) + "px");
        if (qaDir) {
          // Capture the real mobile viewport twice: typical single-digit
          // rows first, then the longest double-digit rows.
          for (const [selector, suffix] of [[".week-list", ""], [".week-item:nth-child(12)", "-last"]]) {
            await page.evaluate(selector => {
              const top = document.querySelector(selector).getBoundingClientRect().top + window.scrollY;
              window.scrollTo({ top: Math.max(0, top - 128), behavior: "instant" });
            }, selector);
            await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
            await page.screenshot({ path: join(qaDir, "ais-syllabus-" + width + "px" + suffix + ".png"), animations: "disabled" });
          }
        }

        // Check that the normal demo course view still routes back to schedule.
        await page.locator("a.back").click();
        await page.locator(".week-wrap").waitFor();
        assert.match(page.url(), /r=schedule/);
        assert.deepEqual(errors, []);
      } finally {
        await page.close();
      }
    });
  }
});
