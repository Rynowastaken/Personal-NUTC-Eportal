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
  parseLibraryPortalLinks,
  parseEndnoteDownloads,
  parseDatabasesList,
} from "../src/library-parsers.js";

test("decodeHtmlEntities and stripHtml safely normalize library HTML fragments", () => {
  assert.equal(decodeHtmlEntities("A &amp; B &#39;C&#39; &#x2713;"), "A & B 'C' ✓");
  assert.equal(
    stripHtml('<p>Hello<script>alert(1)</script><style>.x{}</style><br>World &amp; <b>All</b></p>'),
    "Hello World & All",
  );
});

test("parseLibraryPortalLinks extracts SSO destinations and drops javascript URLs", () => {
  const html = `
    <a href="javascript:void(0)">館藏查詢、圖書預約</a>
    <a href="https://ntit.ent.sirsidynix.net/custom/web/decryptuid.html?u=abc">館藏查詢、圖書預約</a>
    <a href="CheckSSO.aspx?url=OrderRoom2.aspx">預約研究小間</a>
    <a href="CheckSSO.aspx?url=CancelRoom2.aspx">研究小間預約紀錄</a>
    <a href="CheckSSO.aspx?url=OrderRoom1.aspx">預約團體討論室</a>
    <a href="CheckSSO.aspx?url=OrderRoom.aspx">預約團體放映室</a>
    <a href="OrderRoom.aspx?t=t">預約新生利用教育</a>
    <a href="https://brs.nutc.edu.tw/recommend">書刊推薦</a>
    <a href="activeacc2.aspx">讀者權益聲明</a>
    <a href="resetPIN.aspx">重設館藏查詢密碼</a>
    <a href="/database/search/indexDB.asp">資料庫</a>
    <a href="https://example.serialssolutions.com/ejournals">電子期刊</a>
    <a href="dslist.aspx">Endnote 下載</a>
  `;
  const links = parseLibraryPortalLinks(html);
  assert.equal(links.opac, "https://ntit.ent.sirsidynix.net/custom/web/decryptuid.html?u=abc");
  assert.equal(links.carrel, "https://library.nutc.edu.tw/sso/CheckSSO.aspx?url=OrderRoom2.aspx");
  assert.equal(links.carrelCancel, "https://library.nutc.edu.tw/sso/CheckSSO.aspx?url=CancelRoom2.aspx");
  assert.equal(links.groupDiscuss, "https://library.nutc.edu.tw/sso/CheckSSO.aspx?url=OrderRoom1.aspx");
  assert.equal(links.groupScreening, "https://library.nutc.edu.tw/sso/CheckSSO.aspx?url=OrderRoom.aspx");
  assert.equal(links.orientation, "https://library.nutc.edu.tw/sso/OrderRoom.aspx?t=t");
  assert.equal(links.recommend, "https://brs.nutc.edu.tw/recommend");
  assert.equal(links.patronRights, "https://library.nutc.edu.tw/sso/activeacc2.aspx");
  assert.equal(links.resetPin, "https://library.nutc.edu.tw/sso/resetPIN.aspx");
  assert.equal(links.databases, "https://library.nutc.edu.tw/database/search/indexDB.asp");
  assert.equal(links.ejournals, "https://example.serialssolutions.com/ejournals");
  assert.equal(links.endnote, "https://library.nutc.edu.tw/sso/dslist.aspx");
});

test("parseEndnoteDownloads extracts unique installers and infers platform", () => {
  const html = `
    <a href="dlfile.aspx?fid=101&amp;fk=abc1">EndNote 21 WIN 安裝檔</a>
    <a href="dlfile.aspx?fid=102&amp;fk=abc2">EndNote 21 MAC dmg</a>
    <a href="dlfile.aspx?fid=101&amp;fk=dup">Duplicate</a>
    <a href="dlfile.aspx?fid=103&amp;fk=abc3">中文書目格式 Style 包</a>
  `;
  const list = parseEndnoteDownloads(html);
  assert.deepEqual(list, [
    { fid: "101", fk: "abc1", title: "EndNote 21 WIN 安裝檔", platform: "Windows" },
    { fid: "102", fk: "abc2", title: "EndNote 21 MAC dmg", platform: "macOS" },
    { fid: "103", fk: "abc3", title: "中文書目格式 Style 包", platform: "其他" },
  ]);
});

test("parseDatabasesList extracts rows from DatabasesList.asp", () => {
  const html = `
    <table>
      <tr class="dataresult">
        <td><a href="https://ieeexplore.ieee.org/">IEEE Xplore (IEL)</a></td>
        <td>網域內 / 校外連線</td>
        <td>收錄電機電子與資訊期刊、會議論文集。</td>
        <td><a href="guides/ieee.pdf">使用手冊</a></td>
        <td>2027/12/31</td>
        <td><a href="Detail.asp?Item=DB42">詳細</a></td>
      </tr>
    </table>
  `;
  const rows = parseDatabasesList(html);
  assert.deepEqual(rows, [
    {
      id: "DB42",
      name: "IEEE Xplore (IEL)",
      url: "https://ieeexplore.ieee.org/",
      accessType: "網域內 / 校外連線",
      description: "收錄電機電子與資訊期刊、會議論文集。",
      guideUrl: "https://library.nutc.edu.tw/database/search/guides/ieee.pdf",
      expiry: "2027/12/31",
      detailUrl: "https://library.nutc.edu.tw/database/search/Detail.asp?Item=DB42",
    },
  ]);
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

test("parseLibraryPortalLinks ignores commented-out maintain.html and resolves decryptuid2.jsp", () => {
  const html = `
    <!-- <a href="maintain.html">館藏查詢、圖書預約、個人借閱查詢</a> -->
    <a href="http://lib1.nutc.edu.tw:8080/ntit/decryptuid2.jsp?user_id=586159">館藏查詢、圖書預約、個人借閱查詢</a>
  `;
  const links = parseLibraryPortalLinks(html, "https://library.nutc.edu.tw/sso/default2.aspx");
  assert.equal(
    links.opac,
    "http://lib1.nutc.edu.tw:8080/ntit/decryptuid2.jsp?user_id=586159",
  );
});

