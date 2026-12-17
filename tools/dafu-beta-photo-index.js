"use strict";

// Reuse the 0.7.1 device grant and count endpoint. Only fetch per-issue
// item IDs on demand. Microsoft handles authorization when opening the file.
function createDafuPhotoIndex() {
  const storage = "ds-dafu-public-beta:071:test-device";
  const format = /^([\w-]{20,256})\.([a-f0-9]{64})$/;
  const issueKey = /^[A-Z0-9][A-Z0-9.-]{0,39}\/WH-\d{6}$/;
  const messages = {
    access: "裝置授權已到期或被撤銷，請重新配對。",
    invite: "配對碼已使用或過期，請取得新配對碼。",
    limit: "測試版最多登記 100 筆異常單。",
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
  async function post(id, input, signal) {
    let result;
    try {
      const response = await fetch("https://script.google.com/macros/s/" + id + "/exec", {
        method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ version: "0.7.1", ...input }), signal,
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
      throw new Error(Object.hasOwn(messages, result?.error) ? messages[result.error] : "雲端回覆異常，請稍後再試。");
    }
    return result;
  }
  async function pair(code, signal) {
    // A device code must be distinct from the private Actions job setting.
    const match = /^([\w-]{20,256})\.p[a-f0-9]{64}$/.exec(code);
    if (!match) throw new Error("請貼上 DAFU071_PAIR 一次性配對碼。");
    const id = match[1];
    const { role, token } = await post(id, { action: "pair", code }, signal);
    if (!["report", "view"].includes(role) || !/^[a-f0-9]{64}$/.test(token)) throw new Error("配對回覆異常。");
    localStorage.setItem(storage, JSON.stringify({ role, id, token }));
  }
  function key(record) {
    return record.machine.trim().toUpperCase() + "/" + record.id.trim().toUpperCase();
  }
  async function read(records, signal, refresh) {
    const current = device();
    if (!current) throw new Error("請重新配對這台裝置。");
    const { id, role, token } = current;
    const keys = role === "report" ? records.filter(r => r.type === "部品NG").map(key) : undefined;
    if (keys && (!keys.every(k => issueKey.test(k)) || keys.length > 100)) throw new Error("請核對測試機番、六位單號及登記筆數。");
    const data = await post(id, { action: "list", role, token, keys, refresh, withPhotos: true }, signal);
    if (device()?.token !== token) throw new Error("配對設定已變更，請重新更新。");
    const counts = new Map();
    const openable = new Set();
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
      matched += row.count || 0;
    }
    if (matched > data.total || keys?.some(k => !counts.has(k))) invalid();
    return { counts, openable, at: data.at, total: data.total, failed: data.failed,
      pending: data.pending === true, capped: data.capped === true, matched };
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
  return { role: () => device()?.role, changed: event => !event.key || event.key === storage, pair, read, key, photos, forget: () => localStorage.removeItem(storage) };
}
