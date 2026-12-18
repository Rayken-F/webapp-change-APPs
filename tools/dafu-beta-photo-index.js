"use strict";

// Keep the original pairing. Only the reporting device can publish card fields.
// Fetch previews on demand, never put them in the browser's ledger.
function createDafuPhotoIndex(frontVersion, showVersion) {
  let lookup = 0;
  let previewVersion = frontVersion;
  const storage = "ds-dafu-public-beta:071:test-device";
  const format = /^([\w-]{20,256})\.([a-f0-9]{64})$/;
  const issueKey = /^[A-Z0-9][A-Z0-9.-]{0,39}\/WH-\d{6}$/;
  const messages = {
    access: "裝置授權已到期或被撤銷，請重新配對。",
    invite: "配對碼已使用或過期，請取得新配對碼。",
    limit: "測試版最多登記 100 筆異常單。",
    records: "異常單資料不完整，請確認機番、單號和提報時間。",
    capacity: "測試專案儲存空間不足，本次未同步。原始資料仍保留在登記電腦。",
    invalid: "請確認原 Apps Script 部署已更新為 " + frontVersion + "。",
    stale: "照片清單已變更，請關閉後按「更新」再試。",
    busy: "雲端正在更新，請稍後再試。"
  };
  function device() {
    try {
      const data = JSON.parse(localStorage.getItem(storage));
      if (["report", "view"].includes(data?.role) && format.test(data.id + "." + data.token)) return data;
    } catch {}
    return null;
  }
  function resetVersion() {
    lookup++;
    previewVersion = frontVersion;
    showVersion(device() ? "待確認（開啟異常單）" : "未配對");
  }
  resetVersion();

  async function post(id, input, signal, version = frontVersion) {
    let result;
    try {
      const response = await fetch("https://script.google.com/macros/s/" + id + "/exec", {
        method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ version, ...input }), signal,
        credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store",
      });
      if (!response.ok) throw new Error();
      result = await response.json();
    } catch {
      signal.throwIfAborted();
      throw new Error("連不上雲端測試服務，請確認網路和 Apps Script 部署。");
    }
    signal.throwIfAborted();
    if (result?.ok !== true) {
      // Only retry an unsupported protocol, never a denied grant or preview.
      if (result?.error === "invalid" && ["list","pair","photos"].includes(input.action)) {
        if (version === frontVersion) return post(id, input, signal, "0.7.4");
        if (version === "0.7.4") return post(id, input, signal, "0.7.3");
        if (version === "0.7.3") {
          const { records, ...legacy } = input;
          const data = await post(id, legacy, signal, "0.7.1");
          return { ...data, legacy: true };
        }
      }
      throw new Error(Object.hasOwn(messages, result?.error) ? messages[result.error] : "雲端回覆異常，請稍後再試。");
    }
    return input.action === "list" ? { ...result, protocol: version } : result;
  }
  async function pair(code, signal) {
    // A device code must be distinct from the private Actions job setting.
    const match = /^([\w-]{20,256})\.p[a-f0-9]{64}$/.exec(code);
    if (!match) throw new Error("請貼上 DAFU071_PAIR 一次性配對碼。");
    const id = match[1];
    const { role, token } = await post(id, { action: "pair", code }, signal);
    if (!["report", "view"].includes(role) || !/^[a-f0-9]{64}$/.test(token)) throw new Error("配對回覆異常。");
    localStorage.setItem(storage, JSON.stringify({ role, id, token }));
    resetVersion();
  }
  function key(record) {
    return record.machine.trim().toUpperCase() + "/" + record.id.trim().toUpperCase();
  }
  function card(record) {
    const fields = ["id","machine","type","description","at","reportedBy","status","reviewedAt","reviewedBy",
      "barcode","part","fabrication","tracking","item","spec","reference"];
    const row = {};
    for (const name of fields) {
      const value = record?.[name];
      if (typeof value === "string" || typeof value === "number") row[name] = String(value);
    }
    row.machine = row.machine?.trim().toUpperCase();
    row.id = row.id?.trim().toUpperCase();
    if (!row.machine || !row.id || !issueKey.test(key(row)) || !row.description || !row.type ||
        !Number.isFinite(Date.parse(row.at)) || !["pending","approved","returned"].includes(row.status)) {
      throw new Error(messages.records);
    }
    return row;
  }
  // Reuse the authenticated list request. Never infer a version from the request
  // protocol, an older response or the presence of a device token.
  async function read(records, signal, refresh) {
    const request = ++lookup;
    showVersion("查詢中…");
    try {
      const { protocol, ...data } = await readList(records, signal, refresh);
      signal.throwIfAborted();
      if (lookup === request) {
        previewVersion = protocol;
        showVersion("未回報版本", data.serverVersion);
      }
      return data;
    } catch (error) {
      if (lookup === request) showVersion(!device() ? "未配對" :
        error.message === messages.access ? "授權失效" : "查詢失敗");
      throw error;
    }
  }
  async function readList(records, signal, refresh) {
    const current = device();
    if (!current) throw new Error("請重新配對這台裝置。");
    const { id, role, token } = current;
    const rows = role === "report" ? records.map(card) : undefined;
    if (rows?.length > 100) throw new Error(messages.limit);
    const keys = rows?.filter(r => r.type === "部品NG").map(key);
    const data = await post(id, { action: "list", role, token, keys, records: rows, refresh, withPhotos: true }, signal);
    if (device()?.token !== token) throw new Error("配對設定已變更，請重新更新。");
    const counts = new Map();
    const openable = new Set();
    const previews = new Map();
    const invalid = () => { throw new Error("雲端回覆不完整，請再按更新。"); };
    if (data.mode !== "manual" || typeof data.pending !== "boolean" || !Array.isArray(data.items) || data.items.length > 100 || typeof data.failed !== "boolean" ||
        !Number.isSafeInteger(data.at) || data.at < 0 || data.at > 8640000000000000 ||
        (data.at ? !Number.isSafeInteger(data.total) || data.total < 0 || data.total > 20000 : data.total !== null)) invalid();
    let matched = 0;
    for (const row of data.items) {
      if (typeof row?.key !== "string" || !issueKey.test(row.key) || counts.has(row.key) ||
          (data.at ? !Number.isSafeInteger(row.count) || row.count < 0 : row.count !== null)) invalid();
      counts.set(row.key, row.count);
      if (row.canOpen === true && row.count > 0 && !data.pending && !data.failed && !data.capped) openable.add(row.key);
      if (row.previewCount) {
        if (!openable.has(row.key) || !Number.isInteger(row.previewCount) || row.previewCount < 1 ||
            row.previewCount > Math.min(12, row.count)) invalid();
        previews.set(row.key, row.previewCount);
      }
      matched += row.count || 0;
    }
    if (matched > data.total || keys?.some(k => !counts.has(k))) invalid();
    if (data.reports && (!Array.isArray(data.reports.rows) || data.reports.rows.length > 100 ||
        !Number.isSafeInteger(data.reports.at) || data.reports.at <= 0)) invalid();
    const reports = (data.reports?.rows || []).map(card);
    if (new Set(reports.map(key)).size !== reports.length || reports.some(r => r.type === "部品NG" && !counts.has(key(r)))) invalid();
    const serverVersion = typeof data.serverVersion === "string" && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(data.serverVersion)
      ? data.serverVersion : null;
    return { counts, openable, previews, reports, serverVersion, protocol: data.protocol,
      legacy: data.legacy === true, syncedAt: data.reports?.at, at: data.at, total: data.total, failed: data.failed,
      pending: data.pending === true, capped: data.capped === true, matched };
  }
  async function preview(key, at, count, signal) {
    const current = device();
    if (!current) throw new Error(messages.access);
    const { id, role, token } = current;
    const data = await post(id, { action: "preview", role, token, key, at }, signal, previewVersion);
    if (device()?.token !== token) throw new Error(messages.access);
    if (data.key !== key || data.at !== at || !Array.isArray(data.images) || data.images.length !== count ||
        !count || count > 12) throw new Error(messages.stale);
    return data.images.map(value => {
      if (typeof value !== "string" || value.length > 165000 || value.length % 4 ||
          !value.startsWith("/9j/") || !/^[a-zA-Z0-9+/]+={0,2}$/.test(value) ||
          !atob(value).endsWith("\xff\xd9")) throw new Error(messages.stale);
      return "data:image/jpeg;base64," + value;
    });
  }
  async function photos(key, at, count, signal) {
    const current = device();
    if (!current) throw new Error(messages.access);
    const { id, role, token } = current;
    const data = await post(id, { action: "photos", role, token, key, at }, signal);
    if (device()?.token !== token) throw new Error(messages.access);
    const { drive, ids } = data;
    if (data.key !== key || data.at !== at || typeof drive !== "string" || !/^[A-F0-9]{16}$/.test(drive) ||
        typeof ids !== "string" || ids.length !== Math.ceil(count * 64 / 3) || !/^[\w-]+$/.test(ids)) {
      throw new Error(messages.stale);
    }
    // Each packed 16-byte ID is the suffix of a personal OneDrive item.
    // Construct only Microsoft web URLs, never accept a destination from the API.
    const bytes = atob(ids.replace(/-/g, "+").replace(/_/g, "/"));
    if (bytes.length !== count * 16) throw new Error(messages.stale);
    const links = new Set();
    for (let i = 0; i < bytes.length; i += 16) {
      const hex = Array.from(bytes.slice(i, i + 16), c => c.charCodeAt(0).toString(16).padStart(2, "0")).join("");
      links.add("https://onedrive.live.com/?cid=" + drive + "&id=" + drive + "!s" + hex);
    }
    if (links.size !== count) throw new Error(messages.stale);
    return Array.from(links);
  }
  function changed(event) {
    if (event.key && event.key !== storage) return false;
    resetVersion();
    return true;
  }
  function forget() {
    localStorage.removeItem(storage);
    resetVersion();
  }
  return { role: () => device()?.role, changed, pair, read, key, photos, preview, forget };
}
