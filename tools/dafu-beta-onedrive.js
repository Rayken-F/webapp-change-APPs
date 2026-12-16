"use strict";

// Only bundled in the public BETA. The popup returns a one-use code on a
// same-origin channel named by an unpredictable OAuth state. No token in storage.
function finishDafuPhotoLogin() {
  const params = new URLSearchParams(location.hash.slice(1));
  const state = params.get("state");
  if (!/^dafu-photo-[A-Za-z0-9_-]{43}$/.test(state)) return false;
  history.replaceState(null, "", location.pathname);
  const channel = new BroadcastChannel(state);
  channel.postMessage({ state, code: params.get("code"), error: params.get("error") });
  channel.close();
  document.body.textContent = "請回到倉儲 BETA 確認登入結果，可關閉此視窗。";
  window.close();
  return true;
}

function createDafuBetaOneDrive() {
  const settingsKey = "ds-dafu-public-beta:onedrive";
  const authority = "https://login.microsoftonline.com/consumers/oauth2/v2.0/";
  const scope = "https://graph.microsoft.com/Files.Read";
  const graph = "https://graph.microsoft.com";
  const redirect = new URL("./", location.href).href;
  const encode = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const random = () => encode(crypto.getRandomValues(new Uint8Array(32)));
  let session;

  function settings() {
    try {
      const saved = JSON.parse(localStorage.getItem(settingsKey));
      return { clientId: saved?.clientId || "", folderId: saved?.folderId || "" };
    } catch {
      return { clientId: "", folderId: "" };
    }
  }

  function disconnect() {
    session = null;
  }
  window.addEventListener("pagehide", disconnect);

  function connected() {
    if (session && session.expires <= Date.now()) disconnect();
    return !!session;
  }

  // Create the window inside the button click, before the first asynchronous
  // operation. A closed or cancelled popup must never finish a later login.
  async function authorize(clientId, verifier, signal) {
    const state = "dafu-photo-" + random();
    const popup = window.open("", "_blank", "popup,width=520,height=690");
    if (!popup) throw new Error("瀏覽器擋住登入視窗，請允許此網站開啟彈出式視窗。");
    popup.opener = null;
    const channel = new BroadcastChannel(state);
    let poll, abort;
    try {
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
      signal.throwIfAborted();
      const query = new URLSearchParams({
        client_id: clientId, redirect_uri: redirect, scope, state, prompt: "select_account",
        response_type: "code", response_mode: "fragment",
        code_challenge: encode(new Uint8Array(digest)), code_challenge_method: "S256",
      });
      return await new Promise((resolve, reject) => {
        abort = () => reject(signal.reason);
        signal.addEventListener("abort", abort, { once: true });
        channel.onmessage = ({ data }) => {
          if (data?.state !== state) return;
          if (data.error === "access_denied") reject(new Error("已取消 Microsoft 授權。"));
          else if (data.error || !data.code) reject(new Error("Microsoft 登入失敗，請核對應用程式及帳戶類型。"));
          else resolve(data.code);
        };
        popup.location.replace(authority + "authorize?" + query);
        poll = setInterval(() => {
          if (popup.closed) reject(new Error("登入視窗已關閉，請重新連線。"));
        }, 1000);
      });
    } finally {
      clearInterval(poll);
      if (abort) signal.removeEventListener("abort", abort);
      channel.close();
      popup.close();
    }
  }

  async function connect({ clientId, folderId }, signal) {
    if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(clientId)) {
      throw new Error("請填入 Microsoft 應用程式（用戶端）ID。");
    }
    if (!/^[\da-f]{16}!(?:s[\da-f]{32}|\d+)$/i.test(folderId)) {
      throw new Error("請填入個人版 OneDrive 的資料夾 ID，包含驚嘆號前後兩段。");
    }
    if (!window.isSecureContext || !window.BroadcastChannel || window.top !== window) {
      throw new Error("請使用新版瀏覽器，直接開啟倉儲 BETA 的 HTTPS 網址。");
    }
    const verifier = random();
    const code = await authorize(clientId, verifier, signal);
    signal.throwIfAborted();
    const response = await fetch(authority + "token", {
      method: "POST", credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer", signal,
      body: new URLSearchParams({
        grant_type: "authorization_code", code, client_id: clientId,
        code_verifier: verifier, redirect_uri: redirect, scope,
      }),
    });
    const result = await response.json();
    signal.throwIfAborted();
    if (!response.ok || !result.access_token || !(Number(result.expires_in) > 30)) {
      throw new Error("登入未完成，請確認註冊平台為單頁應用程式（SPA）及重新導向 URI。");
    }
    localStorage.setItem(settingsKey, JSON.stringify({ clientId, folderId }));
    session = { token: result.access_token, folderId, expires: Date.now() + (result.expires_in - 30) * 1000 };
  }

  async function listPhotos(signal) {
    if (!connected()) throw new Error("請重新登入 Microsoft。");
    const current = session;
    const drive = current.folderId.split("!")[0].toLowerCase();
    const path = "/v1.0/drives/" + drive + "/items/" + current.folderId + "/children";
    let next = graph + path + "?$select=id,name,webUrl,file,folder&$top=200";
    const seen = new Set();
    const photos = [];
    while (next) {
      signal.throwIfAborted();
      const url = new URL(next);
      // Never forward the bearer token to a redirect or a different collection.
      if (url.origin !== graph || url.username || url.password || decodeURIComponent(url.pathname) !== path ||
          seen.has(url.href) || seen.size >= 100) throw new Error("OneDrive 分頁異常或檔案過多，請確認資料夾。");
      seen.add(url.href);
      const response = await fetch(url, {
        signal, credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer",
        headers: { Authorization: "Bearer " + current.token },
      });
      if (response.status === 401) {
        if (session === current) disconnect();
        throw new Error("Microsoft 授權已過期，請重新登入。");
      }
      if (response.status === 403) throw new Error("無法讀取資料夾，請確認帳號有檢視權限及 Files.Read 授權。");
      if (response.status === 404) throw new Error("找不到資料夾，請確認 OneDrive 帳號和資料夾 ID。");
      if (response.status === 429) throw new Error("OneDrive 查詢過於頻繁，請稍後再試。");
      if (!response.ok) throw new Error("OneDrive 讀取失敗（" + response.status + "），請稍後再試。");
      const page = await response.json();
      signal.throwIfAborted();
      if (current !== session || !Array.isArray(page.value)) throw new Error("OneDrive 回應不完整，請重新連線。");
      for (const item of page.value) {
        if (!item?.file || item.folder || typeof item.id !== "string" || !item.id) continue;
        if (!dafuPhotoName(item.name)) continue;
        const webUrl = dafuOneDriveLink(item.webUrl);
        if (webUrl && new URL(webUrl).hostname === "onedrive.live.com") {
          photos.push({ id: item.id, name: item.name, webUrl });
        }
      }
      next = page["@odata.nextLink"];
    }
    return photos;
  }

  async function findDafuIssuePhotos(_account, { machine, id }, signal) {
    return (await listPhotos(signal)).filter(file => dafuMatchesPhoto(file.name, machine, id));
  }

  return { oneDrive: { settings, connect, disconnect, connected, listPhotos }, findDafuIssuePhotos };
}

// Local OneDrive sync. Only the user can pick a directory. Persist handles
// separately from the demo ledger, which only needs a folder key and filename.
function createDafuSyncFolder(readLedger, writeLedger) {
  if (!window.isSecureContext || window.top !== window || typeof window.showDirectoryPicker !== "function") return;
  const readOnly = { mode: "read" };

  async function folders(value) {
    const db = await new Promise((resolve, reject) => {
      const open = indexedDB.open("ds-dafu-public-beta:photo-folders", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("sync");
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction("sync", value ? "readwrite" : "readonly");
        const store = tx.objectStore("sync");
        const request = value ? store.put(value, "folders") : store.get("folders");
        tx.oncomplete = () => resolve(request.result || { entries: [] });
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  }

  async function active() {
    const { activeId, entries } = await folders();
    return entries.find(entry => entry.id === activeId);
  }

  async function choose(signal, stop = false) {
    const handle = stop ? null : await window.showDirectoryPicker({ id: "dafu-ng", ...readOnly });
    return writeLedger(async () => {
      const { entries } = await folders();
      // Two folders may have identical display names. Never relink old
      // attachments to a different folder just because their names match.
      let selected;
      if (handle) {
        let id = crypto.randomUUID();
        for (const entry of entries) {
          if (await handle.isSameEntry(entry.handle).catch(() => false)) {
            id = entry.id;
            break;
          }
        }
        selected = { id, handle };
      }
      const used = new Set((readLedger().issues || []).flatMap(issue =>
        (issue.localPhotos || []).map(photo => photo.folderId)));
      const kept = entries.filter(entry => used.has(entry.id) && entry.id !== selected?.id);
      if (selected) kept.push(selected);
      signal.throwIfAborted();
      await folders({ activeId: selected?.id, entries: kept });
      return selected;
    });
  }

  async function listPhotos(folder, signal, allowPrompt) {
    const { handle } = folder;
    const permission = allowPrompt ? await handle.requestPermission(readOnly) : await handle.queryPermission(readOnly);
    if (permission !== "granted") return null;
    const files = [];
    // Listing names does not require getFile(), even for online-only files.
    for await (const entry of handle.values()) {
      signal.throwIfAborted();
      if (entry.kind === "file" && dafuPhotoName(entry.name)) {
        files.push({ folderId: folder.id, name: entry.name });
      }
    }
    const order = new Intl.Collator("zh-TW", { numeric: true });
    return files.sort((a, b) => order.compare(a.name, b.name));
  }

  async function list(folder, { machine, id }, signal, allowPrompt) {
    const files = await listPhotos(folder, signal, allowPrompt);
    return files && files.filter(file => dafuMatchesPhoto(file.name, machine, id));
  }

  async function open({ folderId, name }, signal) {
    const { entries } = await folders();
    const folder = entries.find(entry => entry.id === folderId);
    signal.throwIfAborted();
    if (!folder) throw new Error("找不到原本的資料夾，請在「補照片」重新選擇來源。");
    if (await folder.handle.requestPermission(readOnly) !== "granted") throw new Error("請允許讀取原本的同步資料夾。");
    const file = await folder.handle.getFileHandle(name);
    signal.throwIfAborted();
    return file.getFile();
  }

  return { active, choose, list, listPhotos, open };
}
