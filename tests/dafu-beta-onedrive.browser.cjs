"use strict";

// Simulate both Microsoft endpoints in a separate browser context. No live
// identifiers, credentials, external requests, or changes to the operator's data.
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const { render } = require("../tools/build-dafu-beta.cjs");
const origin = "https://warehouse.test";
const base = origin + "/DS-DAFU-WAREHOUSE-BETA/";
const clientId = "11111111-2222-3333-4444-555555555555";
const drive = "0123456789abcdef";
const folderId = drive.toUpperCase() + "!s" + "f".repeat(32);
const childPath = "/v1.0/drives/" + drive + "/items/" + folderId + "/children";
const headers = { "access-control-allow-origin": origin, "access-control-allow-headers": "authorization" };
const file = (suffix, name) => {
  const id = drive.toUpperCase() + "!s" + suffix.repeat(32);
  return { name, id, file: { mimeType: "image/jpeg" }, webUrl: "https://onedrive.live.com/?cid=" + drive + "&id=" + id };
};
const one = file("1", "BETA-M02_WH_000001_01.jpg");
const two = file("2", "BETA-M02_WH_000001_02.jpg");
const extra = file("3", "BETA-M02_WH-000001_03.HEIC");
const manual = "https://1drv.ms/i/example";
const folder = "https://1drv.ms/f/example";

async function test(browser, mobile) {
  const context = await browser.newContext(mobile ? { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true } : {});
  if (mobile) await context.addInitScript(() => { window.showDirectoryPicker = undefined; });
  const errors = [];
  const states = new Set();
  let challenge, count = 0, mode = "ok";
  context.on("page", p => p.on("pageerror", error => errors.push(error.message)));
  await context.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const json = (data, status = 200) => route.fulfill({ status, headers, json: data });
    if (url.origin === origin && url.pathname === new URL(base).pathname) {
      return route.fulfill({ contentType: "text/html", body: render() });
    }
    if (request.method() === "OPTIONS") return json({});
    if (url.origin === "https://login.microsoftonline.com" && url.pathname.endsWith("/authorize")) {
      const q = url.searchParams;
      assert.equal(q.get("client_id"), clientId);
      assert.equal(q.get("redirect_uri"), base);
      assert.equal(q.get("scope"), "https://graph.microsoft.com/Files.Read");
      assert.equal(q.get("code_challenge_method"), "S256");
      assert.equal(q.get("response_mode"), "fragment");
      challenge = q.get("code_challenge");
      const state = q.get("state");
      assert.ok(state && !states.has(state));
      states.add(state);
      const fragment = (mode === "denied" ? "error=access_denied" : "code=mock-code") + "&state=" + state;
      return route.fulfill({ status: 302, headers: { location: base + "#" + fragment } });
    }
    if (url.origin === "https://login.microsoftonline.com" && url.pathname.endsWith("/token")) {
      const body = new URLSearchParams(request.postData());
      assert.equal(request.method(), "POST");
      assert.equal(body.get("code"), "mock-code");
      assert.equal(body.get("client_secret"), null);
      assert.equal(body.get("redirect_uri"), base);
      assert.equal(createHash("sha256").update(body.get("code_verifier")).digest("base64url"), challenge);
      return json({ access_token: "mock-access", expires_in: 3600 });
    }
    if (url.origin === "https://graph.microsoft.com") {
      assert.equal(url.pathname, childPath);
      assert.equal(request.method(), "GET");
      assert.equal(request.headers().authorization, "Bearer mock-access");
      count++;
      if (typeof mode === "number") return json({}, mode);
      if (mode === "slow") {
        await new Promise(resolve => setTimeout(resolve, 500));
        return json({ value: [extra] });
      }
      if (mode === "badpage") return json({ value: [one], "@odata.nextLink": "https://bad.test/page" });
      if (mode === "updated") return json({ value: [{ ...one, webUrl: one.webUrl + "&v=2" }, two, extra] });
      if (url.searchParams.has("$skiptoken")) return json({ value: [two, { ...one, webUrl: one.webUrl + "&v=1" }] });
      const value = [
        one, { ...two, folder: {} }, file("4", "BETA-M02_WH_0000010_01.jpg"),
        file("5", "BETA-M02_WH_000001_01.txt"), file("6", "BETA-M01_WH_000001_01.jpg"),
        { ...extra, webUrl: "https://bad.test/image" }, file("7", "BETA-M02_WH_000002_01.jpg"),
      ];
      return json({ value, "@odata.nextLink": url.href + "&$skiptoken=next" });
    }
    errors.push(url.origin);
    return route.abort();
  });

  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  const el = selector => page.locator(selector);
  const click = selector => el(selector).click();
  const status = el("#issue-photo-detection-status");
  const wait = text => status.filter({ hasText: text }).waitFor();
  const open = () => el("#issue-record-list").getByText("補照片", { exact: true }).click();
  const read = () => page.evaluate(() => JSON.parse(localStorage.getItem("ds-dafu-public-beta:0.2:demo-ledger")).issues[0]);
  const detect = () => click("#issue-photo-detect");
  const checks = el("#issue-photo-candidates input");
  const capture = async name => {
    if (process.env.DAFU_CAPTURES) await page.screenshot({ path: process.env.DAFU_CAPTURES + "/" + name + (mobile ? "-mobile" : "") + ".png" });
    assert.ok(await el("#issue-photo-dialog").evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth + 1));
  };
  try {
    await page.goto(base + "?role=operator");
    await click("#warehouse-menu");
    await click("#show-issues");
    await el("#issue-machine").fill("BETA-M02");
    await el("#issue-type").selectOption({ label: "部品NG" });
    await el("#issue-description").fill("模擬照片測試");
    await el("#issue-photo-folder").fill(folder);
    await click("#issue-submit");
    await click("#issue-tab-records");
    await open();
    assert.equal((await read()).id, "WH-000001");
    if (mobile) assert.equal(await el("#issue-sync-pick").isVisible(), false);
    assert.equal(count, 0);
    const paste = data => el("#issue-photo-add-links").evaluate((input, text) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", text);
      return input.dispatchEvent(new ClipboardEvent("paste", { clipboardData, cancelable: true }));
    }, JSON.stringify(data));
    await paste({ value: [one] });
    await wait("請貼上 Graph Explorer");
    const preview = {
      "@odata.context": "https://graph.microsoft.com/v1.0/$metadata#drives('mock')/items('mock')/children(id,name,webUrl)",
      value: [one, two, { ...one, webUrl: "https://bad.test/file" }, { ...extra, folder: {} }],
    };
    assert.equal(await paste(preview), false);
    await wait("找到 2 張");
    assert.equal(await el("#issue-photo-add-links").inputValue(), "");
    assert.equal(await checks.count(), 2);
    assert.equal(count, 0);
    await click("#issue-photo-cancel");
    await open();
    await click("#issue-drive-settings summary");
    await detect();
    await el("#issue-drive-client").fill(clientId);
    await el("#issue-drive-folder").fill(folderId);
    await capture("settings");
    mode = "denied";
    await detect();
    await wait("已取消");
    mode = "ok";
    await detect();
    await wait("找到 2 張");
    assert.equal(count, 2);
    assert.deepEqual(await el("#issue-photo-candidates label").allTextContents(), [one.name, two.name]);
    assert.equal(await el("#issue-photo-candidates :checked").count(), 0);
    await checks.first().check();
    await detect();
    await wait("找到 2 張");
    assert.equal(await checks.first().isChecked(), true);
    await click("#issue-photo-cancel");
    assert.deepEqual((await read()).photoLinks, []);
    await el("#issue-record-list .issue-photo-count").filter({ hasText: "照片 2 張" }).waitFor();
    assert.equal(await el("#issue-record-list li button").count(), 0);
    await open();
    await wait("找到 2 張");
    await checks.first().check();
    await checks.last().check();
    await capture("results");
    await click("#issue-photo-save");
    await el("#issue-photo-dialog").waitFor({ state: "hidden" });
    await el("#issue-record-list .issue-photo-count").filter({ hasText: "照片 2 張" }).waitFor();
    assert.deepEqual((await read()).photoLinks, [one.webUrl, two.webUrl]);
    assert.deepEqual((await read()).photoFolderLinks, [folder]);
    assert.equal((await read()).photoUpdates[0].count, 2);
    assert.equal(await el("#issue-record-list a[target=_blank]").count(), 3);
    await open();
    await wait("沒有符合的新照片");
    assert.equal(await checks.count(), 0);
    mode = "updated";
    await detect();
    await wait("找到 1 張");
    await checks.first().check();
    await el("#issue-photo-add-links").fill(manual + "\n" + one.webUrl + "&v=3");
    await click("#issue-photo-save");
    await el("#issue-record-list .issue-photo-count").filter({ hasText: "照片 4 張" }).waitFor();
    assert.deepEqual((await read()).photoLinks, [one.webUrl, two.webUrl, extra.webUrl, manual]);
    await el("#issue-record-list summary").click();
    await el("#issue-record-list li button").first().click();
    await click("#issue-photo-remove-confirm");
    await el("#issue-record-list").getByText("含自動偵測 1 張").waitFor();
    assert.equal((await read()).photoLinks.length, 3);
    assert.ok(!(one.webUrl in (await read()).photoIds));
    mode = "slow";
    await open();
    await wait("正在查找");
    await click("#issue-photo-cancel");
    mode = "ok";
    await open();
    await wait("找到 1 張");
    await page.waitForTimeout(600);
    assert.equal(await checks.first().inputValue(), one.webUrl);
    for (const [response, message] of [["badpage", "分頁異常"], [403, "無法讀取"], [404, "找不到資料夾"], [429, "過於頻繁"], [401, "已過期"]]) {
      mode = response;
      await detect();
      await wait(message);
      assert.equal(await checks.count(), 0);
    }
    assert.equal(await el("#issue-drive-disconnect").isVisible(), false);
    await el("#issue-photo-add-links").fill("https://1drv.ms/i/after-error");
    await click("#issue-photo-save");
    await el("#issue-record-list .issue-photo-count").filter({ hasText: "照片 4 張" }).waitFor();
    assert.ok(!await page.evaluate(() => /mock-access|mock-code/.test(JSON.stringify([localStorage, sessionStorage]))));
    const before = count;
    await page.reload();
    await click("#warehouse-menu");
    await click("#show-issues");
    await click("#issue-tab-records");
    await open();
    assert.equal(count, before);
    assert.equal(await el("#issue-drive-folder").inputValue(), folderId);
    mode = "ok";
    await click("#issue-drive-settings summary");
    await detect();
    await wait("找到 1 張");
    await click("#issue-drive-disconnect");
    assert.equal(await checks.count(), 0);
    assert.equal(await page.evaluate(() => window.DS_PORTAL_BRIDGE.oneDrive.connected()), false);
    assert.deepEqual(errors, []);
    console.log("PASS", mobile ? "mobile" : "desktop", "OAuth PKCE, matching, pagination, deduplication, save, cancel, remove, retries, manual fallback and reload");
  } catch (error) {
    console.error(errors, await status.textContent().catch(() => ""), (await page.locator("body").innerText()).slice(-600));
    throw error;
  } finally {
    await context.close();
  }
}

// Use real Chromium file/directory handles in an isolated origin. Only the
// native picker and the permission prompt are simulated, never a user folder.
async function testSyncFolder(browser, listOnly = false) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  await context.route("**/*", route => {
    if (route.request().url() === base) return route.fulfill({ contentType: "text/html", body: render() });
    errors.push(route.request().url());
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(() => {
    window.reads = [];
    window.prompts = 0;
    window.scans = 0;
    const values = FileSystemDirectoryHandle.prototype.values;
    FileSystemDirectoryHandle.prototype.values = function () {
      window.scans++;
      return values.call(this);
    };
    window.pick = "original";
    window.testDir = async key => {
      const root = await navigator.storage.getDirectory();
      const parent = await root.getDirectoryHandle(key, { create: true });
      return parent.getDirectoryHandle("test", { create: true });
    };
    window.showDirectoryPicker = async options => {
      if (options.mode !== "read") throw new Error("Expected read-only picker");
      if (window.pick === "cancel") throw new DOMException("Cancelled", "AbortError");
      return window.testDir(window.pick);
    };
    const getFile = FileSystemFileHandle.prototype.getFile;
    FileSystemFileHandle.prototype.getFile = function () {
      window.reads.push(this.name);
      return getFile.call(this);
    };
    FileSystemDirectoryHandle.prototype.queryPermission = async ({ mode }) =>
      mode === "read" && !window.needsPermission ? "granted" : "prompt";
    FileSystemDirectoryHandle.prototype.requestPermission = async ({ mode }) => {
      window.prompts++;
      return mode === "read" && !window.denied ? "granted" : "denied";
    };
  });
  const el = selector => page.locator(selector);
  const click = selector => el(selector).click();
  const status = el("#issue-photo-detection-status");
  const wait = text => status.filter({ hasText: text }).waitFor();
  const records = async () => {
    await click("#warehouse-menu");
    await click("#show-issues");
    await click("#issue-tab-records");
  };
  const open = () => el("#issue-record-list").getByText("補照片", { exact: true }).click();
  const read = () => page.evaluate(() => JSON.parse(localStorage.getItem("ds-dafu-public-beta:0.2:demo-ledger")).issues[0]);
  const count = n => el("#issue-record-list .issue-photo-count").filter({ hasText: "照片 " + n + " 張" }).waitFor();
  const checks = el("#issue-photo-candidates input");
  const capture = async name => {
    if (process.env.DAFU_CAPTURES) await el("#issue-photo-dialog").screenshot({ path: process.env.DAFU_CAPTURES + "/" + name + ".png" });
  };
  try {
    await page.goto(base);
    if (listOnly) {
      await testIssueList(page, records);
      assert.deepEqual(errors, []);
      return;
    }
    await page.evaluate(async names => {
      const dir = await window.testDir("original");
      for (const name of names) await dir.getFileHandle(name, { create: true });
      const file = await dir.getFileHandle(names[0]);
      const out = await file.createWritable();
      const canvas = new OffscreenCanvas(2, 2);
      canvas.getContext("2d");
      await out.write(await canvas.convertToBlob({ type: "image/jpeg" }));
      await out.close();
      await dir.getDirectoryHandle("BETA-M02_WH_000001_folder.jpg", { create: true });
    }, [one.name, two.name, "BETA-M01_WH_000001_01.jpg", "BETA-M02_WH_0000010_01.jpg", "BETA-M02_WH_000001_01.txt"]);
    await click("#warehouse-menu");
    await click("#show-issues");
    await el("#issue-machine").fill("BETA-M02");
    await el("#issue-type").selectOption("部品NG");
    await el("#issue-description").fill("測試同步照片");
    await el("#issue-photo-folder").fill(folder);
    await click("#issue-submit");
    await click("#issue-tab-records");
    await open();
    await capture("sync-pick");
    assert.equal(await el("#issue-photo-detect").isVisible(), false);
    await click("#issue-sync-pick");
    await wait("找到 2 張");
    assert.deepEqual(await el("#issue-photo-candidates label").allTextContents(), [one.name, two.name]);
    assert.equal(await el("#issue-photo-candidates :checked").count(), 0);
    await checks.first().check();
    await click("#issue-sync-refresh");
    await wait("找到 2 張");
    assert.equal(await checks.first().isChecked(), true);
    await page.evaluate(() => { window.pick = "cancel"; });
    await click("#issue-sync-pick");
    assert.equal(await checks.first().isChecked(), true);
    await click("#issue-photo-cancel");
    await count(2);
    assert.equal((await read()).localPhotos, undefined);
    assert.deepEqual(await page.evaluate(() => window.reads), []);
    await page.reload();
    await page.evaluate(() => { window.needsPermission = true; });
    await records();
    await open();
    await wait("請允許瀏覽器");
    assert.equal(await page.evaluate(() => window.prompts), 0);
    await page.evaluate(() => { window.denied = true; });
    await click("#issue-sync-refresh");
    await wait("請允許瀏覽器");
    assert.equal(await checks.count(), 0);
    await page.evaluate(() => { window.denied = window.needsPermission = false; });
    await click("#issue-sync-refresh");
    await wait("找到 2 張");
    await checks.first().check();
    await checks.last().check();
    await capture("sync-photos");
    await click("#issue-photo-save");
    await el("#issue-photo-dialog").waitFor({ state: "hidden" });
    await count(2);
    const saved = await read();
    assert.deepEqual(saved.localPhotos.map(p => p.name), [one.name, two.name]);
    assert.deepEqual(saved.photoLinks, []);
    assert.deepEqual(saved.photoFolderLinks, [folder]);
    assert.equal(saved.photoUpdates[0].count, 2);
    const duplicate = await page.evaluate(({ id, localPhotos }) =>
      window.DS_PORTAL_BRIDGE.addDafuIssuePhotos("", { id, localPhotos }), saved);
    assert.equal(duplicate.addedPhotoCount, 0);
    assert.equal((await read()).photoUpdates.length, 1);
    await click('.issue-refresh[data-scope="records"]');
    await el("#issue-records-refresh-status").filter({ hasText: "共 2 張照片" }).waitFor();
    await open();
    await wait("沒有符合的新照片");
    await page.evaluate(async name => (await window.testDir("original")).getFileHandle(name, { create: true }), extra.name);
    await click("#issue-photo-cancel");
    await open();
    await wait("找到 1 張");
    assert.equal(await checks.first().inputValue(), extra.name);
    assert.deepEqual(await page.evaluate(() => window.reads), []);
    await page.evaluate(async name => {
      window.pick = "other";
      await (await window.testDir("other")).getFileHandle(name, { create: true });
    }, one.name);
    await click("#issue-sync-pick");
    await el("#issue-photo-candidates label").filter({ hasText: one.name }).waitFor();
    await wait("找到 1 張");
    assert.equal(await checks.first().inputValue(), one.name);
    const stale = await page.evaluate(({ id, localPhotos }) =>
      window.DS_PORTAL_BRIDGE.addDafuIssuePhotos("", { id, localPhotos }).catch(e => e.message), saved);
    assert.match(stale, /同步資料夾或檔名已變更/);
    await click("#issue-sync-stop");
    await wait("已停止自動偵測");
    await click("#issue-photo-cancel");
    await page.reload();
    await records();
    await click("#issue-record-list summary");
    await click("#issue-record-list li:first-child .text-btn");
    await el("#issue-sync-image").waitFor();
    assert.deepEqual(await page.evaluate(() => window.reads), [one.name]);
    await click("#issue-sync-preview button");
    await page.waitForFunction(() => !document.querySelector("#issue-sync-image").hasAttribute("src"));
    await page.evaluate(async name => (await window.testDir("original")).removeEntry(name), two.name);
    await click("#issue-record-list li:last-child .text-btn");
    await el("#issue-sync-status").filter({ hasText: "找不到原照片" }).waitFor();
    await click("#issue-sync-preview button");
    await el("#issue-record-list li:first-child").getByText("移除連結").click();
    await click("#issue-photo-remove-confirm");
    await count(1);
    await open();
    await click("#issue-sync-pick");
    await wait("找到 2 張");
    await el("#issue-photo-candidates label").filter({ hasText: one.name }).locator("input").check();
    await el("#issue-photo-add-links").fill(manual);
    await click("#issue-photo-save");
    await count(4);
    const updated = await read();
    assert.equal(updated.localPhotos[1].folderId, saved.localPhotos[0].folderId);
    assert.deepEqual(updated.photoLinks, [manual]);
    assert.deepEqual(updated.photoFolderLinks, [folder]);
    assert.deepEqual(errors, []);
    console.log("PASS sync folder selection, auto-detection, permission recovery, lazy preview, missing file, folder identity, remove and mixed links");
  } catch (error) {
    console.error(errors, await status.textContent(), (await el("body").innerText()).slice(-650));
    throw error;
  } finally {
    await context.close();
  }
}

async function testIssueList(page, records) {
  const storageKey = "ds-dafu-public-beta:0.2:demo-ledger";
  const ledger = () => page.evaluate(key => localStorage.getItem(key), storageKey);
  const panel = page.locator("#issue-records");
  const card = id => panel.locator('article[data-issue-id="' + id + '"]');
  const scan = text => panel.locator("#issue-list-scan").filter({ hasText: text }).waitFor();
  const count = (id, n) => card(id).locator(".issue-photo-count").filter({ hasText: "照片 " + n + " 張" }).waitFor();
  const click = selector => panel.locator(selector).click();
  const capture = async name => {
    if (process.env.DAFU_CAPTURES) await page.screenshot({ path: process.env.DAFU_CAPTURES + "/" + name + ".png" });
    assert.ok(await panel.evaluate(node => node.scrollWidth <= node.clientWidth + 1));
  };
  const third = "WH-000003";
  const fourth = "WH-000004";
  const names = [one.name, two.name];
  const matches = names.map(name => name.replace("000001", "000003"));
  await page.evaluate(async ({ storageKey, names, folder }) => {
    const issues = [
      ["WH-000001", "BETA-M01", "部品損傷", "returned"],
      ["WH-000002", "BETA-M01", "單號異常", "returned"],
      ["WH-000003", "BETA-M02", "部品NG", "approved"],
    ].map(([id, machine, type, status]) => ({ id, machine, type, status, at: new Date().toISOString(),
      reportedBy: "範例主管", description: "照片比對測試" }));
    issues[2].photoFolderLinks = [folder];
    localStorage.setItem(storageKey, JSON.stringify({ issues, receipts: {}, barcodes: {}, manual: [] }));
    const dir = await window.testDir("original");
    for (const name of names) await dir.getFileHandle(name, { create: true });
  }, { storageKey, names, folder });
  await page.reload();
  const original = await ledger();
  await records();
  await click("#issue-list-pick");
  await scan("讀到 2 張照片，符合異常單 0 張");
  await count(third, 0);
  assert.equal(await card("WH-000001").locator(".issue-photo-actions").count(), 0);
  assert.equal(await card("WH-000002").locator(".issue-photo-actions").count(), 0);
  assert.ok((await card(third).innerText()).includes(matches[0]));
  await capture("list-mismatch");
  await page.evaluate(async names => {
    const dir = await window.testDir("original");
    for (const name of names) await dir.getFileHandle(name, { create: true });
    const out = await (await dir.getFileHandle(names[0])).createWritable();
    const canvas = new OffscreenCanvas(2, 2);
    canvas.getContext("2d");
    await out.write(await canvas.convertToBlob({ type: "image/jpeg" }));
    await out.close();
  }, matches);
  await click(".issue-refresh");
  await scan("讀到 4 張照片，符合異常單 2 張");
  await count(third, 2);
  await panel.locator("#issue-records-refresh-status").filter({ hasText: "共 2 張照片" }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.reads), []);
  assert.equal(await ledger(), original);
  assert.equal(await page.locator("#issue-photo-dialog").isVisible(), false);
  await capture("list-automatic");
  await card(third).locator("summary").click();
  await card(third).locator("li button").first().click();
  await page.locator("#issue-sync-image").waitFor();
  assert.deepEqual(await page.evaluate(() => window.reads), [matches[0]]);
  await page.click("#issue-sync-preview button");
  await page.evaluate(async ({ storageKey, file }) => {
    const db = JSON.parse(localStorage.getItem(storageKey));
    db.issues.push({ ...db.issues[2], id: "WH-000004", machine: "BETA-M01", photoLinks: ["https://1drv.ms/i/existing"] });
    localStorage.setItem(storageKey, JSON.stringify(db));
    const dir = await window.testDir("original");
    await dir.removeEntry(file);
    await dir.getDirectoryHandle("BETA-M02_WH_000003_dir.jpg", { create: true });
    for (const name of ["BETA-M01_WH-000004_01.JPEG", "BETA-M02_WH_000003.txt", "BETA-M02_WH_0000030_01.jpg",
      "BETA-M02_WH_000004_01.jpg", "BETA-M01_WH_000003_01.jpg"]) await dir.getFileHandle(name, { create: true });
  }, { storageKey, file: matches[1] });
  const updated = await ledger();
  await page.reload();
  await records();
  await count(third, 1);
  await count(fourth, 2);
  assert.equal(await page.evaluate(() => window.scans), 1);
  await page.click("#issue-tab-workbench");
  await page.evaluate(async name => (await window.testDir("original")).getFileHandle(name, { create: true }), matches[1]);
  await page.click("#issue-tab-records");
  await count(third, 2);
  await click(".issue-refresh");
  await panel.locator("#issue-records-refresh-status").filter({ hasText: "共 4 張照片" }).waitFor();
  assert.equal(await page.evaluate(() => window.scans), 3);
  await page.evaluate(() => { window.needsPermission = true; });
  await click(".issue-refresh");
  await scan("尚未取得");
  await count(third, 0);
  await count(fourth, 1);
  assert.equal(await page.evaluate(() => window.prompts), 0);
  await click("#issue-list-allow");
  await count(third, 2);
  assert.equal(await page.evaluate(() => window.prompts), 1);
  await page.evaluate(() => { window.needsPermission = false; window.pick = "cancel"; });
  await click("#issue-list-pick");
  await click("#issue-list-stop");
  await scan("已停止偵測");
  await count(third, 0);
  await count(fourth, 1);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.evaluate(() => { window.pick = "original"; });
  await click("#issue-list-pick");
  await count(third, 2);
  await capture("list-compact");
  assert.equal(await ledger(), updated);
  assert.deepEqual(await page.evaluate(() => window.reads), []);
  console.log("PASS records list only: legacy types, ticket mismatch, one scan per open/update, totals, lazy preview, deletions, permissions and no ledger writes");
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.EDGE_EXECUTABLE });
  try {
    await testSyncFolder(browser, true);
    await testSyncFolder(browser);
    await test(browser, false);
    await test(browser, true);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
