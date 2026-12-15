"use strict";

const BATCH_SIZE = 50;
const DRAFT_KEY = "current";
const dateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit",
});
const $ = (id) => document.getElementById(id);
const entry = $("entry-form");
const barcode = $("barcode");
const machine = $("machine");
const item = $("item");
const quantity = $("quantity");
const note = $("note");
const save = $("save");
const rescan = $("rescan");
const syncButton = $("sync-now");
const categorySelect = $("part-category");
const typeSelect = $("part-type");
const specificationSelect = $("part-specification");
const partSelects = [categorySelect, typeSelect, specificationSelect];
const manualFields = ["category", "type", "item", "unit"].map(field => $("manual-" + field));
const partNameOrder = new Intl.Collator("zh-Hant", { numeric: true });
const bindingCode = /^DSP[0-9]{6}$/;

let saving = false;
let syncing = false;
let syncTimer;
let retries = 0;
let viewVersion = 0;
let syncProblem = "";
let operator = "";
let database;
let formReady = false;
let draftId = "";
let draftTimer;
let draftVersion = 0;
let partReference = null;
let partChoice = null;
let partPath = [];
let barcodeLookup;
let catalog;
let catalogLoading = false;

function workstationAccess() {
  if (!window.DS_PORTAL_CONTEXT?.embedded) return null;
  const bridge = window.parent.DS_PORTAL_BRIDGE;
  const context = bridge?.getSessionContext();
  const account = context?.profile?.user?.account;
  if (!context?.token || typeof account !== "string" || !account ||
      context.profile.permissions?.dafu_warehouse_enabled !== true) return null;
  return { bridge, account };
}

function openDatabase(account) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(`ds-dafu-receipts:${encodeURIComponent(account)}`, 3);
    request.onupgradeneeded = ({ oldVersion }) => {
      if (oldVersion < 1) {
        const entries = request.result.createObjectStore("receipts", { keyPath: "id" });
        entries.createIndex("byState", "state");
        entries.createIndex("byTime", "recordedAt");
        entries.createIndex("byStateTime", ["state", "recordedAt", "id"]);
      }
      if (oldVersion < 2) request.result.createObjectStore("drafts");
      if (oldVersion < 3) request.result.createObjectStore("catalog");
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => {
      $("warehouse").hidden = false;
      setSyncMessage("請關閉其他正在開啟大福入料的分頁，讓本機資料更新完成", "waiting");
    };
  });
}

async function transaction(mode, getOutcome, { withDraft = false, durable = false } = {}) {
  const db = await database;
  return new Promise((resolve, reject) => {
    const stores = withDraft ? ["receipts", "drafts"] : "receipts";
    const tx = db.transaction(stores, mode, durable ? { durability: "strict" } : undefined);
    const result = getOutcome(tx.objectStore("receipts"), withDraft ? tx.objectStore("drafts") : null);
    tx.oncomplete = () => resolve(result?.());
    tx.onabort = () => reject(tx.error || new Error("本機資料未儲存"));
  });
}

function commitEntry(row) {
  return transaction("readwrite", (store, drafts) => {
    let inserted = false;
    const receipt = store.getKey(row.id);
    receipt.onsuccess = () => {
      if (receipt.result === undefined) {
        store.add(row);
        inserted = true;
      }
      const current = drafts.get(DRAFT_KEY);
      current.onsuccess = () => {
        if (current.result?.id === row.id) drafts.delete(DRAFT_KEY);
      };
    };
    return () => inserted;
  }, { withDraft: true, durable: true });
}

function readDraft() {
  return transaction("readonly", (_store, drafts) => {
    const request = drafts.get(DRAFT_KEY);
    return () => request.result;
  }, { withDraft: true });
}

function writeDraft(draft, id) {
  return transaction("readwrite", (store, drafts) => {
    let outcome = "saved";
    if (draft) {
      const receipt = store.getKey(id);
      receipt.onsuccess = () => {
        if (receipt.result !== undefined) {
          outcome = "already-saved";
          return;
        }
        const current = drafts.get(DRAFT_KEY);
        current.onsuccess = () => {
          if (current.result && current.result.id !== id) {
            outcome = "other-draft";
            return;
          }
          drafts.put(draft, DRAFT_KEY);
        };
      };
    } else {
      const current = drafts.get(DRAFT_KEY);
      current.onsuccess = () => {
        if (current.result?.id === id) drafts.delete(DRAFT_KEY);
      };
    }
    return () => outcome;
  }, { withDraft: true, durable: true });
}

async function catalogCache(snapshot, key = "source") {
  const db = await database;
  return new Promise((resolve, reject) => {
    const tx = db.transaction("catalog", snapshot ? "readwrite" : "readonly");
    const store = tx.objectStore("catalog");
    const request = snapshot ? store.put(snapshot, key) : store.get(key);
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error);
  });
}

function searchKey(value) {
  return String(value ?? "").normalize("NFKC").toUpperCase();
}

function excelPart({ partNumber, category, type, item, spec, unit }) {
  return { origin: "excel", partNumber, category, type, item, spec, unit };
}

function partKey(part) {
  return JSON.stringify([part.partNumber, part.category, part.type, part.item, part.spec, part.unit]);
}

function specificationLabel(part) {
  return [...new Set([part.spec, part.item, part.partNumber].filter(Boolean))].join(" · ");
}

function fillSelect(select, placeholder, options, selected) {
  select.replaceChildren(new Option(placeholder, ""), ...options.map(([value, label]) => new Option(label, value)));
  select.value = selected || "";
  if (select.selectedIndex < 0) select.selectedIndex = 0;
  select.disabled = partChoice?.origin === "known" || !options.length;
}

function renderPartSelects() {
  const choices = new Map(catalog?.choices);
  if (partChoice) choices.set(partKey(partChoice), partChoice);
  const parts = [...choices.values()];
  const options = values => [...new Set(values)].sort(partNameOrder.compare).map(value => [value, value]);
  const [category, type, key] = partPath;
  fillSelect(categorySelect, "請選大類別", options(parts.map(part => part.category)), category);
  const group = parts.filter(part => part.category === category);
  fillSelect(typeSelect, "請選部品名稱", options(group.map(part => part.type)), type);
  const specifications = group.filter(part => part.type === type)
    .map(part => [partKey(part), specificationLabel(part)])
    .sort((left, right) => partNameOrder.compare(left[1], right[1]));
  fillSelect(specificationSelect, "請選部品規格", specifications, key);
}

function setCatalog(data, cached) {
  const parts = [...data.items.map(excelPart), ...(data.manual || [])];
  catalog = {
    cached, canLink: data.canLink, choices: new Map(parts
      .filter(part => part.category && part.type && part.item)
      .map(part => [partKey(part), part])), items: data.items.map((part) => ({
      part, key: searchKey([
        part.partNumber, part.item, part.orderNo, part.lineNo, part.fabrication, part.spec, part.category, part.type,
      ].join(" ")),
    })),
  };
  $("parts-picker-status").textContent = `${catalog.choices.size} 種部品${cached ? "（本機快取）" : ""}` +
    (data.canBind === false ? "。後台尚未啟用條碼綁定，入料會先保留待同步" : "");
  renderPartSelects();
  renderCatalog();
}

function renderCatalog() {
  if (!catalog) return;
  const query = searchKey($("catalog-search").value).trim();
  const audience = $("catalog-results");
  const status = $("catalog-status");
  const origin = `${catalog.items.length} 筆採購明細${catalog.cached ? "（上次讀取）" : ""}`;
  const links = catalog.canLink ? "" : "。後台尚未啟用料件對照";
  if (!query) {
    audience.replaceChildren();
    status.textContent = origin + links;
    return;
  }
  const words = query.split(/\s+/);
  const results = catalog.items.filter(entry => words.every(word => entry.key.includes(word)));
  const fragment = document.createDocumentFragment();
  for (const { part } of results.slice(0, 12)) {
    const li = document.createElement("li");
    const choice = document.createElement("button");
    choice.type = "button";
    choice.className = "catalog-result";
    choice.disabled = !catalog.canLink || partChoice?.origin === "known";
    const label = document.createElement("strong");
    label.textContent = `${part.partNumber} · ${part.item}`;
    const detail = document.createElement("span");
    const ordered = part.orderedQuantity == null ? "" : `採購量 ${part.orderedQuantity} ${part.unit || ""}`;
    detail.textContent = [
      `採購 ${part.orderNo}／${part.lineNo}`, part.fabrication && `製番 ${part.fabrication}`,
      part.category, part.type, part.spec, ordered,
    ].filter(Boolean).join(" · ");
    choice.append(label, detail);
    choice.addEventListener("click", () => {
      if (saving || partChoice?.origin === "known" || workstationAccess()?.account !== operator) return;
      setPartChoice(excelPart(part), part);
      $("intake-catalog").open = false;
      (machine.value.trim() ? quantity : machine).focus();
      void flushDraft();
    });
    li.append(choice);
    fragment.append(li);
  }
  audience.replaceChildren(fragment);
  status.textContent = results.length
    ? `符合 ${results.length} 筆${results.length > 12 ? "，顯示前 12 筆" : ""}${links}`
    : "查無料件，請核對料件編號或採購單號";
}

async function loadCatalog(force = false) {
  if (!database || catalogLoading || (!force && catalog)) return;
  catalogLoading = true;
  const update = $("catalog-update");
  const status = $("parts-picker-status");
  update.disabled = true;
  status.textContent = "正在讀取料件資料…";
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), 18000);
  try {
    if (!force) {
      const cached = await catalogCache().catch(() => null);
      if (cached) {
        setCatalog(cached, true);
        if (!navigator.onLine || typeof cached.canBind === "boolean") return;
      }
    }
    const session = workstationAccess();
    if (session?.account !== operator) throw new Error("請先確認 DS 大福倉儲權限");
    if (!navigator.onLine) throw new Error("目前離線，還沒有可用的本機料件資料");
    const data = await session.bridge.readDafuWarehouse(operator, "catalog", {}, controller.signal);
    if (!Array.isArray(data.items) || typeof data.canLink !== "boolean") throw new Error("料件資料回應不完整");
    const copy = { items: data.items, canLink: data.canLink, canBind: data.canBind, manual: data.manual };
    setCatalog(copy, false);
    await catalogCache(copy).catch(() => {
      status.textContent = "已讀到料件資料，本機暫存未完成";
    });
  } catch (error) {
    status.textContent = (controller.signal.aborted ? "讀取料件逾時" : error.message) +
      (catalog ? "，仍可查詢目前的資料" : "，可稍後按「更新料件資料」重試");
  } finally {
    clearTimeout(deadline);
    catalogLoading = false;
    update.disabled = false;
  }
}

function setPartChoice(part, reference, legacyItem = "", path = []) {
  partChoice = part || null;
  partPath = part ? [part.category, part.type, partKey(part)] : path;
  partReference = reference ? {
    partNumber: reference.partNumber, orderNo: reference.orderNo, lineNo: reference.lineNo,
    fabrication: reference.fabrication || "", unit: reference.unit || "",
  } : null;
  item.value = part?.item || legacyItem;
  const known = part?.origin === "known";
  const selection = part ? [part.category, part.type, part.item, part.partNumber || "新部品"] : [legacyItem, partReference?.partNumber];
  if (partReference) selection.push(`採購 ${partReference.orderNo}／${partReference.lineNo}`);
  $("catalog-selection").hidden = !item.value;
  $("catalog-selected-label").textContent = selection.filter(Boolean).join(" · ");
  $("catalog-unlink").hidden = known;
  $("manual-part").hidden = known;
  $("intake-catalog").hidden = known;
  const unit = part?.unit || partReference?.unit;
  $("quantity-hint").textContent = unit ? `限正整數 · ${unit}` : "限正整數";
  renderPartSelects();
}

function showDraftMessage(message) {
  $("draft-message").textContent = message;
}

function restoreDraft(draft) {
  if (!draft) return;
  draftId = draft.id;
  barcode.value = draft.barcode;
  barcode.readOnly = draft.scanned;
  rescan.disabled = !draft.scanned;
  machine.value = draft.machine;
  quantity.value = draft.quantity;
  note.value = draft.note;
  setPartChoice(draft.partChoice, draft.partReference, draft.item, draft.partPath);
  manualFields.forEach((field, index) => { field.value = draft.manual?.[index] || ""; });
  if (draft.manual?.some(Boolean)) $("manual-part").open = true;
  showDraftMessage("已恢復上次保留的入料草稿");
}

async function flushDraft() {
  clearTimeout(draftTimer);
  if (!formReady || saving || workstationAccess()?.account !== operator) return;
  const values = { barcode: barcode.value, machine: machine.value, item: item.value, quantity: quantity.value, note: note.value };
  const manual = manualFields.map(field => field.value);
  const hasInputs = Object.values(values).some(Boolean) || partPath.some(Boolean) || manual.some(Boolean);
  if (!draftId && !hasInputs) return;
  draftId ||= crypto.randomUUID();
  const id = draftId;
  const draft = hasInputs ? { id, ...values, scanned: barcode.readOnly, partReference, partChoice, partPath, manual } : null;
  const version = ++draftVersion;
  try {
    const outcome = await writeDraft(draft, id);
    if (version !== draftVersion) return;
    if (outcome === "already-saved") {
      showDraftMessage("此草稿已儲存入料，請核對最近入料紀錄");
    } else if (outcome === "other-draft") {
      showDraftMessage("此帳號已保留另一份草稿，請回原分頁確認");
    } else {
      showDraftMessage(draft ? "草稿已保留於此裝置" : "");
    }
  } catch {
    if (version === draftVersion) showDraftMessage("草稿暫時無法保留");
  }
}

function scheduleDraft() {
  if (!formReady || saving) return;
  draftVersion += 1;
  clearTimeout(draftTimer);
  showDraftMessage("正在保留草稿…");
  draftTimer = setTimeout(flushDraft, 180);
}

function snapshot() {
  return transaction("readonly", (store) => {
    const states = store.index("byState");
    const pending = states.count("pending");
    const synced = states.count("synced");
    const errors = states.count("error");
    const recent = [];
    const request = store.index("byTime").openCursor(null, "prev");
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      recent.push(cursor.value);
      if (recent.length < 12) cursor.continue();
    };
    return () => ({ pending: pending.result, synced: synced.result, errors: errors.result, recent });
  });
}

function pendingBatch() {
  return transaction("readonly", (store) => {
    const range = IDBKeyRange.bound(["pending"], ["pending", "\uffff"]);
    const request = store.index("byStateTime").getAll(range, BATCH_SIZE);
    return () => request.result;
  });
}

function saveAcknowledgements(results) {
  return transaction("readwrite", (store) => {
    for (const result of results) {
      if (result.state === "retry") continue;
      const request = store.get(result.id);
      request.onsuccess = () => {
        const row = request.result;
        if (row?.state !== "pending") return;
        store.put({ ...row, ...result });
      };
    }
  });
}

async function rememberBindings(records, results) {
  await Promise.all(results.map(async ({ binding }, index) => {
    if (!binding) return;
    await catalogCache(binding, "barcode:" + records[index].barcode).catch(() => {});
  }));
  const manual = results.map(result => result.binding).filter(part => part?.origin === "manual");
  if (!manual.length) return;
  const source = await catalogCache().catch(() => null);
  if (!source) return;
  const parts = new Map([...(source.manual || []), ...manual].map(part => [partKey(part), part]));
  const copy = { ...source, manual: [...parts.values()] };
  await catalogCache(copy).catch(() => {});
  setCatalog(copy, catalog?.cached ?? true);
}

function taipeiDate(date) {
  const parts = Object.fromEntries(dateFormatter.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function setDate() {
  const value = taipeiDate(new Date());
  $("inbound-date").dateTime = value;
  $("inbound-date").textContent = value;
}

function setEntryMessage(message, isError = false) {
  $("entry-message").textContent = message;
  $("entry-message").dataset.error = isError;
}

function setSyncMessage(message, state = "idle") {
  const node = $("sync-message");
  if (node.textContent !== message) node.textContent = message;
  node.dataset.state = state;
}

function updateSyncMessage({ pending, synced, errors }) {
  if (!navigator.onLine) {
    setSyncMessage("目前離線，恢復連線後會補送", "waiting");
  } else if (syncing) {
    setSyncMessage("正在分批送出");
  } else if (pending && syncProblem) {
    setSyncMessage(syncProblem, "waiting");
  } else if (pending && retries) {
    setSyncMessage("暫時無法同步，稍後自動重試", "waiting");
  } else if (pending) {
    setSyncMessage("已儲存於此裝置，等待同步", "waiting");
  } else if (errors) {
    setSyncMessage("有資料需要核對，請查看入料紀錄", "error");
  } else {
    setSyncMessage(synced ? "此裝置的入料已同步" : "儲存後會自動同步");
  }
}

function renderRows(rows) {
  const fragment = document.createDocumentFragment();
  if (!rows.length) {
    const tr = document.createElement("tr");
    const cell = tr.insertCell();
    cell.className = "empty";
    cell.colSpan = 7;
    cell.textContent = "還沒有入料紀錄";
    fragment.append(tr);
  }
  for (const row of rows) {
    const tr = document.createElement("tr");
    const values = [row.barcode, row.machine, row.item, row.quantity, row.inboundDate, row.note || "—"];
    for (const value of values) tr.insertCell().textContent = value;
    const partNumber = row.binding?.partNumber || row.partChoice?.partNumber || row.partReference?.partNumber;
    if (partNumber) {
      const label = document.createElement("span");
      label.className = "field-hint";
      label.textContent = partNumber;
      tr.cells[2].append(label);
    }
    const status = tr.insertCell();
    const badge = document.createElement("span");
    badge.className = `badge ${row.state}`;
    badge.textContent = { pending: "待同步", synced: "已同步", error: "需處理" }[row.state];
    status.append(badge);
    if (row.message) {
      const error = document.createElement("span");
      error.className = "row-error";
      error.textContent = row.message;
      status.append(error);
    }
    fragment.append(tr);
  }
  $("recent-rows").replaceChildren(fragment);
}

async function refreshView() {
  const version = ++viewVersion;
  const data = await snapshot();
  if (version === viewVersion) {
    $("pending-count").textContent = data.pending;
    $("synced-count").textContent = data.synced;
    $("error-count").textContent = data.errors;
    $("error-counter").hidden = !data.errors;
    syncButton.disabled = syncing || !data.pending || !navigator.onLine;
    updateSyncMessage(data);
    renderRows(data.recent);
  }
  return data;
}

function showStorageError() {
  setSyncMessage("無法讀取此裝置的入料資料，請確認瀏覽器允許網站儲存", "error");
}

function scheduleSync(delay = 900) {
  if (syncing || syncTimer !== undefined || !navigator.onLine) return;
  syncTimer = setTimeout(() => {
    syncTimer = undefined;
    void syncQueue();
  }, delay);
}

function syncNow() {
  clearTimeout(syncTimer);
  syncTimer = undefined;
  scheduleSync(0);
}

async function postBatch(records) {
  const session = workstationAccess();
  if (!session || session.account !== operator) {
    const error = new Error("大福倉儲授權已失效");
    error.code = "DAFU_PERMISSION_DENIED";
    throw error;
  }
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), 12000);
  try {
    const payload = records.map(({ id, barcode, machine, item, quantity, note, recordedAt, partReference, partChoice }) => ({
      id, barcode, machine, item, quantity, note, recordedAt,
      partReference: partReference || undefined, partChoice: partChoice || undefined,
    }));
    const { results } = await session.bridge.saveDafuReceipts(operator, payload, controller.signal);
    const valid = Array.isArray(results) && results.length === records.length &&
      results.every((result, index) => result?.id === records[index].id && (
        (result.state === "synced" && typeof result.inboundDate === "string" && typeof result.receivedAt === "string" &&
          (!records[index].partChoice || !!result.binding?.partNumber)) ||
        (["error", "retry"].includes(result.state) && typeof result.message === "string")
      ));
    if (!valid) throw new Error("後台確認資料不完整");
    return results;
  } finally {
    clearTimeout(deadline);
  }
}

async function syncQueue() {
  if (syncing || !navigator.onLine) return;
  syncing = true;
  syncButton.disabled = true;
  setSyncMessage("正在分批送出");
  try {
    while (navigator.onLine) {
      const records = await pendingBatch();
      if (!records.length) break;
      const results = await postBatch(records);
      await saveAcknowledgements(results);
      await rememberBindings(records, results);
      const held = results.find(result => result.state === "retry");
      if (held) {
        const error = new Error(held.message);
        error.code = "DAFU_CATALOG_REVIEW";
        throw error;
      }
      retries = 0;
      syncProblem = "";
      await refreshView();
    }
  } catch (error) {
    retries += 1;
    if (error.code === "DAFU_PERMISSION_DENIED" || error.code === "DAFU_AUTH_REQUIRED") {
      syncProblem = "請回工作台確認登入及大福倉儲權限，待同步資料已保留";
    } else if (error.code === "DAFU_NOT_CONFIGURED") {
      syncProblem = "大福入料後台尚未設定，待同步資料已保留";
    } else if (error.code === "DAFU_CATALOG_REVIEW") {
      syncProblem = error.message;
    } else {
      syncProblem = "";
    }
  } finally {
    syncing = false;
    try {
      const { pending } = await refreshView();
      if (pending && !syncProblem) scheduleSync(retries ? Math.min(30000, 2000 * (2 ** (retries - 1))) : 900);
    } catch {
      showStorageError();
    }
  }
}

async function lookupBarcode(code) {
  barcodeLookup?.abort();
  if (!bindingCode.test(code)) return;
  const controller = new AbortController();
  barcodeLookup = controller;
  const status = $("barcode-match");
  status.textContent = "正在查詢條碼…";
  const active = () => barcodeLookup === controller && barcode.readOnly && barcode.value === code && !saving;
  const usePart = part => {
    if (!active()) return;
    setPartChoice({ ...part, origin: "known" });
    status.textContent = "已帶入條碼對應的部品，請確認機番與這次入料數量";
    void flushDraft();
  };
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const cached = await catalogCache(undefined, "barcode:" + code).catch(() => null);
    if (!active()) return;
    if (cached) {
      usePart(cached);
      return;
    }
    const session = workstationAccess();
    if (!navigator.onLine || session?.account !== operator) throw new Error("暫時無法查詢條碼");
    const result = await session.bridge.readDafuWarehouse(operator, "barcode", { barcode: code }, controller.signal);
    if (!active()) return;
    if (result.part) {
      usePart(result.part);
      void catalogCache(result.part, "barcode:" + code).catch(() => {});
    } else {
      status.textContent = "首次登錄此條碼，請選擇部品或手動新增";
    }
  } catch {
    if (active()) status.textContent = partChoice?.origin === "known"
      ? "已保留草稿中的條碼與部品，入料同步時會再核對"
      : "暫時無法查詢條碼，可先選料，入料同步時會核對";
  } finally {
    clearTimeout(timer);
  }
}

function clearScan() {
  barcodeLookup?.abort();
  barcodeLookup = undefined;
  barcode.readOnly = false;
  barcode.value = "";
  $("barcode-match").textContent = "";
  if (partChoice?.origin === "known") setPartChoice(null);
  rescan.disabled = true;
  barcode.focus();
}

barcode.addEventListener("keydown", (event) => {
  if (!formReady || saving || event.isComposing || barcode.readOnly || !["Enter", "Tab"].includes(event.key)) return;
  const scanned = barcode.value.trim().toUpperCase();
  if (!scanned && event.key === "Tab") return;
  event.preventDefault();
  if (!scanned) {
    setEntryMessage("請先掃描條碼", true);
    return;
  }
  if (!bindingCode.test(scanned)) {
    setEntryMessage("請掃描 DSP 加六位數字的條碼", true);
    barcode.select();
    return;
  }
  barcode.value = scanned;
  barcode.readOnly = true;
  rescan.disabled = false;
  setEntryMessage("");
  machine.focus();
  void flushDraft();
  void lookupBarcode(scanned);
});

rescan.addEventListener("click", () => {
  setEntryMessage("");
  clearScan();
  void flushDraft();
});

$("intake-catalog").addEventListener("toggle", (event) => { if (event.currentTarget.open) void loadCatalog(); });
$("show-intake").addEventListener("click", () => { void loadCatalog(); });
$("catalog-update").addEventListener("click", () => { void loadCatalog(true); });
$("catalog-search").addEventListener("input", renderCatalog);
$("catalog-search").addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.isComposing) {
    event.preventDefault();
    $("catalog-results").querySelector("button:not([disabled])")?.focus();
  }
});
$("catalog-unlink").addEventListener("click", () => {
  if (saving) return;
  setPartChoice(null);
  categorySelect.focus();
  void flushDraft();
});
for (const [index, select] of partSelects.entries()) {
  select.addEventListener("change", () => {
    if (saving || partChoice?.origin === "known") return;
    const path = partSelects.slice(0, index + 1).map(field => field.value);
    const selected = index === 2 ? catalog?.choices.get(path[2]) : null;
    setPartChoice(selected, null, "", path);
    void flushDraft();
  });
}
$("manual-use").addEventListener("click", () => {
  if (!formReady || saving || partChoice?.origin === "known") return;
  const [category, type, item, unit] = manualFields.map(field => field.value.trim());
  const missing = [category, type, item].findIndex(value => !value);
  if (missing >= 0) {
    $("manual-status").textContent = "請填寫大類別、部品名稱與部品規格";
    manualFields[missing].focus();
    return;
  }
  setPartChoice({ origin: "new", partNumber: "", category, type, item, spec: "", unit });
  $("manual-part").open = false;
  $("manual-status").textContent = "";
  setEntryMessage("已帶入新部品，儲存入料並同步後會建立部品與條碼對照");
  void flushDraft();
});
renderPartSelects();
entry.addEventListener("input", (event) => { if (event.target.id !== "catalog-search") scheduleDraft(); });
entry.addEventListener("change", (event) => { if (event.target !== barcode && event.target.id !== "catalog-search") void flushDraft(); });
window.addEventListener("pagehide", () => { void flushDraft(); });

entry.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!formReady || saving) return;
  if (!operator || workstationAccess()?.account !== operator) {
    setEntryMessage("請回 DS 工作台確認登入及大福倉儲權限", true);
    return;
  }
  if (!barcode.readOnly) {
    setEntryMessage("請掃描條碼，並以 Enter 或 Tab 確認", true);
    barcode.focus();
    return;
  }
  if (!machine.value.trim() || !item.value.trim()) {
    setEntryMessage("請填寫機番並選擇部品規格，或手動新增部品", true);
    (machine.value.trim() ? partSelects.find(select => !select.disabled && !select.value) || $("manual-part").querySelector("summary") : machine).focus();
    return;
  }
  const amount = Number(quantity.value);
  if (!Number.isInteger(amount) || amount < 1 || amount > 999999999) {
    setEntryMessage("數量須為 1 到 999999999 的整數", true);
    quantity.focus();
    return;
  }

  saving = true;
  clearTimeout(draftTimer);
  draftVersion += 1;
  save.disabled = true;
  rescan.disabled = true;
  try {
    const now = new Date();
    const row = {
      id: draftId || crypto.randomUUID(),
      barcode: barcode.value,
      machine: machine.value.trim(),
      item: item.value.trim(),
      quantity: amount,
      note: note.value.trim(),
      recordedAt: now.toISOString(),
      inboundDate: taipeiDate(now),
      state: "pending",
      partReference,
      partChoice,
    };
    const inserted = await commitEntry(row);
    draftId = "";
    entry.reset();
    setPartChoice(null);
    $("manual-part").open = false;
    $("manual-status").textContent = "";
    renderCatalog();
    clearScan();
    setDate();
    showDraftMessage("");
    setEntryMessage(inserted ? `已儲存 ${row.barcode}，可掃下一筆` : "此草稿已儲存入料，請核對最近入料紀錄");
    scheduleSync();
    void refreshView().catch(showStorageError);
  } catch {
    setEntryMessage("儲存失敗，輸入仍保留。請確認瀏覽器允許網站儲存後再試。", true);
  } finally {
    saving = false;
    save.disabled = false;
    rescan.disabled = !barcode.readOnly;
  }
});

syncButton.addEventListener("click", syncNow);
window.addEventListener("online", () => {
  if (!database) return;
  if (!$("intake-view").hidden && !catalog) void loadCatalog();
  if (barcode.readOnly) void lookupBarcode(barcode.value);
  syncNow();
});
window.addEventListener("offline", () => { if (database) void refreshView().catch(showStorageError); });
window.addEventListener("ds-iqc-session-restored", () => { if (database) syncNow(); });
document.addEventListener("visibilitychange", () => {
  if (!database) return;
  if (document.hidden) {
    void flushDraft();
    return;
  }
  setDate();
  void refreshView().then(({ pending }) => { if (pending) scheduleSync(); }).catch(showStorageError);
});

function start() {
  if (database) return;
  const session = workstationAccess();
  $("authorization-message").hidden = !!session;
  if (!session) return;
  operator = session.account;
  database = openDatabase(operator);
  setDate();
  setInterval(setDate, 30000);
  void Promise.all([readDraft(), refreshView()]).then(([draft, { pending }]) => {
    restoreDraft(draft);
    $("warehouse").hidden = false;
    formReady = true;
    save.disabled = false;
    if (!$("intake-view").hidden) void loadCatalog();
    if (barcode.readOnly) void lookupBarcode(barcode.value);
    if (!barcode.readOnly) barcode.focus({ preventScroll: true });
    if (pending) scheduleSync();
  }).catch(() => {
    $("warehouse").hidden = false;
    showStorageError();
  });
}

window.addEventListener("ds-portal-authorized", start, { once: true });
start();
