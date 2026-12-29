import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../public/server-login.js", import.meta.url), "utf8");
const [helper] = source.match(/function onlyVerificationFailed\([\s\S]*?\n\}\n/);
const onlyVerificationFailed = vm.runInNewContext(`(${helper})`);

// The school's lockout notice is always on the page and mentions wrong passwords.
const NOTICE = "為確保系統安全，凡使用者密碼連續輸入錯誤3次，將暫停ePortal使用權限「15分鐘」";

test("a wrong or expired code alone is recognised as a code-only failure", () => {
  assert.equal(onlyVerificationFailed([NOTICE, "驗證碼錯誤，請重新輸入"]), true);
  assert.equal(onlyVerificationFailed([NOTICE, "驗證碼已過期，請重新輸入"]), true);
});

test("a failure that may involve the password never keeps it", () => {
  assert.equal(onlyVerificationFailed([NOTICE]), false);
  assert.equal(onlyVerificationFailed([NOTICE, "密碼錯誤"]), false);
  assert.equal(onlyVerificationFailed([NOTICE, "帳號、密碼或驗證碼錯誤"]), false);
  assert.equal(onlyVerificationFailed(["請輸入驗證碼"]), false);
  assert.equal(onlyVerificationFailed(undefined), false);
});

test("the kept password stays in the form and is never written to storage", () => {
  assert.match(source, /onlyVerificationFailed\(state\.page\?\.messages\)\) \{\s*restorePasswords\(sentPasswords\);/);
  const writes = source.match(/(?:sessionStorage|localStorage)\.setItem\([^)]*\)/g) || [];
  assert.deepEqual(writes, ["sessionStorage.setItem(TOKEN_STORAGE_KEY, value)"]);
});

test("a late refresh never redraws a form that is being retyped", () => {
  assert.match(source, /if \(!editedSinceRender\) await refresh\(\);/);
});
