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
    await open();
    await wait("找到 2 張");
    await checks.first().check();
    await checks.last().check();
    await capture("results");
    await click("#issue-photo-save");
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
    await el("#issue-record-list .issue-photo-count").filter({ hasText: "照片 3 張" }).waitFor();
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

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.EDGE_EXECUTABLE });
  try {
    await test(browser, false);
    await test(browser, true);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
