import test from "node:test";
import assert from "node:assert/strict";
import {
  decodeHtmlEntities,
  stripHtml,
  htmlToCleanParagraphs,
  stripBookstorePromo,
  cleanAuthorText,
  cleanBookDescription,
  normalizeIsbn,
  sanminCoverUrlFromIsbn,
  parseSanminProductDetail,
} from "../src/library-parsers.js";

test("decodeHtmlEntities and stripHtml safely normalize library HTML fragments", () => {
  assert.equal(decodeHtmlEntities("A &amp; B &#39;C&#39; &#x2713;"), "A & B 'C' ✓");
  assert.equal(
    stripHtml('<p>Hello<script>alert(1)</script><style>.x{}</style><br>World &amp; <b>All</b></p>'),
    "Hello World & All",
  );
});

test("normalizeIsbn and sanminCoverUrlFromIsbn validate and format ISBNs", () => {
  assert.equal(normalizeIsbn("978-986-451-448-9 (平裝)"), "9789864514489");
  assert.equal(normalizeIsbn("0-596-15810-6 ; 9780596158102"), "9780596158101");
  assert.equal(normalizeIsbn("043942089X"), "9780439420891");
  assert.equal(normalizeIsbn("9791090636071"), "9791090636071");
  assert.equal(normalizeIsbn("9780596158109"), "");
  assert.equal(normalizeIsbn("not-an-isbn"), "");

  assert.equal(
    sanminCoverUrlFromIsbn("978-986-451-448-9"),
    "https://cdnec.sanmin.com.tw/product_images/986/986451448.jpg",
  );
  assert.equal(sanminCoverUrlFromIsbn("9791090636071"), "");
  assert.equal(sanminCoverUrlFromIsbn("bad"), "");
});

test("htmlToCleanParagraphs, stripBookstorePromo, and parseSanminProductDetail format clean descriptions", () => {
  assert.equal(
    htmlToCleanParagraphs("<P>第一段&amp;細節。<BR>第二行。</P><P>第二段。</P><script>evil()</script>"),
    "第一段&細節。\n第二行。\n\n第二段。",
  );
  assert.equal(htmlToCleanParagraphs("甲乙丙丁戊己庚辛", { maxLength: 5 }), "甲乙丙丁戊…");

  const withPromo =
    "【誠品會員獨家贈點】\n凡購買新書即贈 700 點。\n\n注意事項如下：\n1. 活動期間 2026 年。\n\n真正的第一段書籍簡介。\n\n真正的第二段簡介。";
  assert.equal(stripBookstorePromo(withPromo), "真正的第一段書籍簡介。\n\n真正的第二段簡介。");
  assert.equal(stripBookstorePromo("一般書籍簡介。"), "一般書籍簡介。");

  const sanminHtml = `
    <meta name="description" content="&#26360;&#21517;&#65306;&#23433;&#37027;&#20854;&#65292;ISBN&#65306;978-626-384-170-3&#65292;頁數：320，類別：台灣文學">
    <h2 id="Intro1">商品簡介</h2>
    <div class="SectionBody"><P>&#31532;&#19968;&#27573;&#31777;&#20171;&#12290;</P><P>第二段介紹。<BR>換行繼續。</P></div>
    <h2 id="Intro2">作者簡介</h2>
    <div class="SectionBody">童育園<BR>台灣小說創作者。</div>
  `;
  assert.equal(parseSanminProductDetail(sanminHtml, "9780000000002"), null);
  const parsed = parseSanminProductDetail(sanminHtml, "9786263841703");
  assert.deepEqual(parsed, {
    description: "第一段簡介。\n\n第二段介紹。\n換行繼續。",
    authorBio: "童育園\n台灣小說創作者。",
    pages: "320",
    category: "台灣文學",
    source: "三民書局",
  });
});

test("cleanAuthorText and cleanBookDescription clean MARC noise", () => {
  assert.equal(cleanAuthorText("方丈貴惠, 1984- 著"), "方丈貴惠 著");
  assert.equal(cleanAuthorText("方丈貴惠, 1984- 作"), "方丈貴惠 作");
  assert.equal(cleanAuthorText("王小明, 1955-2020"), "王小明");
  assert.equal(
    cleanBookDescription("\"'「從現在起，要請各位賭命參加遊戲」\n\n故事開始。\n\n\""),
    "「從現在起，要請各位賭命參加遊戲」\n\n故事開始。",
  );
});

