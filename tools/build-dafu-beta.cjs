"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const moduleDir = "DS-DAFU-WAREHOUSE/";
const output = path.join(root, "DS-DAFU-WAREHOUSE-BETA", "index.html");
const version = "0.7.5";
const uiRevision = 2;
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

function sampleData() {
  const machine = "BETA-M01";
  const pallet = "P-DEMO-001";
  const box = "B-DEMO-041";
  const aluminum = "鋁擠 30×60";
  const bracket = "鈑金支架 A";
  const item = (orderNo, lineNo, partNumber, name, category, type, spec, orderedQuantity) => ({
    orderNo, lineNo, partNumber, item: name, category, orderedQuantity, fabrication: "DEMO-製番-01",
    type, spec, unit: "PCS",
  });
  const catalogItems = [
    item("PO-DEMO-001", "01", "DEMO-C001", aluminum, "鋁擠", "矩形鋁擠", "30×60", 10),
    item("PO-DEMO-002", "04", "DEMO-C001", aluminum, "鋁擠", "矩形鋁擠", "30×60", 5),
    item("PO-DEMO-001", "02", "DEMO-C002", bracket, "鈑金件", "支架", "A", 4),
    item("PO-DEMO-002", "05", "DEMO-C003", "六角螺絲 M6", "螺絲", "六角螺絲", "M6", 120),
    item("PO-DEMO-002", "06", "DEMO-C004", "鋁擠 40×80", "鋁擠", "矩形鋁擠", "40×80", 12),
  ];
  const trackingByPart = { "DEMO-C001": "0291", "DEMO-C002": "0292" };
  const inventory = catalogItems.map(({ category, type, spec, partNumber, item, fabrication }) => ({
    category, type, spec, partNumber, item, fabrication, project: "範例專案", tracking: trackingByPart[partNumber] || "",
  }));
  return {
    inventory,
    list: {
      project: "大福倉儲範例專案",
      machines: [
        { machine, model: "範例機型 A", startDate: "2026-01-05", deliveryDate: "2026-01-16",
          orders: [{ pallet, box, item: aluminum }, { pallet, box: "B-DEMO-042", item: bracket }] },
        { machine: "BETA-M02", model: "範例機型 B", startDate: "2026-01-07", deliveryDate: "2026-01-20",
          orders: [] },
        { machine: "BETA-M03", model: "流用", startDate: "2026-01-15", deliveryDate: "2026-01-29",
          orders: [] },
      ],
    },
    catalog: { canLink: true, items: catalogItems },
    initialStock: { "DEMO-C001": 10, "DEMO-C002": 2, "DEMO-C003": 120 },
    parts: {
      [machine]: [
        { category: "鋁擠", item: aluminum, partNumber: "DEMO-C001", fabrication: "JOB-DEMO-01", tracking: "0291", expected: 10 },
        { category: "鈑金件", item: bracket, partNumber: "DEMO-C002", fabrication: "JOB-DEMO-01", tracking: "0292", expected: 4 },
        { category: "螺絲", item: "六角螺絲 M6", partNumber: "DEMO-C003", fabrication: "", tracking: "", expected: 100 },
      ],
      "BETA-M02": [
        { category: "鋁擠", item: aluminum, partNumber: "DEMO-C001", fabrication: "JOB-DEMO-02", tracking: "0293", expected: 8 },
      ],
    },
    log: {
      [machine]: {
        ledgerAvailable: true, hasPickup: true, nextBefore: null,
        events: [
          { id: "DEMO-OUT-1", direction: "pickup", at: "2026-01-09T05:30:00.000Z", item: aluminum,
            quantity: 4, takenBy: "範例領料人", releasedBy: "範例放行人", partNumber: "DEMO-C001", pallet, box },
          { id: "DEMO-IN-1", direction: "inbound", at: "2026-01-06T01:00:00.000Z", item: aluminum,
            partNumber: "DEMO-C001", quantity: 14, enteredBy: "範例倉管", note: "範例資料" },
        ],
      },
    },
  };
}

function installDemo(sample, frontVersion) {
  // The Pages preview uses its own browser storage. It has no production endpoints.
  const storageKey = "ds-dafu-public-beta:0.2:demo-ledger";
  const issueUpdateKey = storageKey + ":issue-update";
  const read = () => JSON.parse(localStorage.getItem(storageKey)) || { receipts: {}, barcodes: {}, manual: [] };
  const choiceKey = ({ partNumber, category, type, item, spec, unit }) =>
    JSON.stringify([partNumber, category, type, item, spec, unit]);
  const descriptionKey = ({ category, type, item, unit }) => JSON.stringify([category, type, item, unit]);
  const excel = sample.catalog.items.map(({ partNumber, category, type, item, spec, unit }) =>
    ({ origin: "excel", partNumber, category, type, item, spec, unit }));
  const shipments = ledger => Object.values(ledger.shipments || {});
  const dispatches = ledger => Object.values(ledger.dispatches || {}).flatMap(operation => operation.events);
  const writeLedger = (write) => navigator.locks ? navigator.locks.request(storageKey, write) : write();
  const saveIssueLedger = ledger => {
    localStorage.setItem(storageKey, JSON.stringify(ledger));
    try { localStorage.setItem(issueUpdateKey, crypto.randomUUID()); } catch {}
  };
  const orderCode = value => String(value ?? "").trim().toUpperCase();
  const manager = new URLSearchParams(location.search).get("role") !== "operator";
  const displayName = manager ? "範例主管" : "範例倉管";

  // The desktop header can wrap when the viewport or version badge changes.
  const issueTabs = document.querySelector("#issue-view .issue-tabs");
  const header = document.querySelector(".warehouse-header-wrap");
  if (window.ResizeObserver) {
    const sizes = new ResizeObserver(() => {
      const style = issueTabs.parentElement.style;
      style.setProperty("--warehouse-height", header.getBoundingClientRect().height + "px");
      if (issueTabs.offsetHeight) style.setProperty("--issue-tabs-height", issueTabs.getBoundingClientRect().height + "px");
    });
    sizes.observe(header);
    sizes.observe(issueTabs);
  }
  function alignIssuePanel(event) {
    if (event.type === "keydown" && !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    if (!event.target.closest('[role="tab"]') ||
        issueTabs.getBoundingClientRect().top > parseFloat(getComputedStyle(issueTabs).top) + 1) return;
    const selected = issueTabs.querySelector('[aria-selected="true"]');
    document.getElementById(selected.getAttribute("aria-controls")).scrollIntoView({block:"start"});
  }
  issueTabs.addEventListener("click", alignIssuePanel);
  issueTabs.addEventListener("keydown", alignIssuePanel);

  function applyDispatch(lane, entry) {
    const { action, previousPallet, pallet, shared, kind } = entry;
    if (action === "update" || action === "cancel") {
      lane.orders = lane.orders.filter(order => order.pallet !== previousPallet);
      if (action === "cancel" || pallet !== previousPallet) lane.removedPallets.add(previousPallet);
    }
    if (action === "prepare" || action === "update") {
      if (action === "update") lane.updatedPallets.add(pallet);
      lane.removedPallets.delete(pallet);
      const boxes = entry.boxes.length ? entry.boxes : [""];
      lane.orders.push(...boxes.map(box => ({ pallet, box, item: entry.stock?.item, kind, shared })));
    }
    lane.revision = entry.revision;
    lane.status = action === "complete" ? "Delivery" : lane.orders.length ? "Ready" : "Processing";
  }

  function emptyLane() {
    return { orders: [], removedPallets: new Set(), updatedPallets: new Set() };
  }

  function currentShipping(ledger, machine) {
    const shipping = {};
    for (const entry of dispatches(ledger)) {
      if (entry.machine === machine) applyDispatch(shipping[entry.kind] ||= emptyLane(), entry);
    }
    return shipping;
  }

  function dispatchOrderSummary(orders) {
    const groups = new Map();
    for (const { pallet, box, shared } of orders) {
      const key = JSON.stringify([pallet, shared]);
      if (!groups.has(key)) groups.set(key, { pallet, shared, boxes: [] });
      if (box) groups.get(key).boxes.push(box);
    }
    return [...groups.values()].map(({ pallet, shared, boxes }) => ({ pallet, shared, box: boxes.join("\n") }));
  }

  function palletInUse(ledger, pallet, machine, kind, previousPallet) {
    return sample.list.machines.some(row => {
      const ownMachine = row.machine === machine;
      const lanes = currentShipping(ledger, row.machine);
      const active = Object.entries(lanes).some(([laneKind, lane]) => {
        if (ownMachine && laneKind === kind && pallet === previousPallet) return false;
        return lane.orders.some(order => order.pallet === pallet);
      });
      return active || (!(ownMachine && kind === "equipment") && !lanes.equipment?.removedPallets.has(pallet) &&
        row.orders.some(order => orderCode(order.pallet) === pallet));
    });
  }
  const inbound = ledger => Object.values(ledger.receipts).map(({ fingerprint, ack }) => ({
    ...JSON.parse(fingerprint), partNumber: ack.binding.partNumber, unit: ack.binding.unit, confirmedAt: ack.receivedAt,
  }));
  function stock(ledger, machine) {
    const balances = new Map(Object.entries(sample.initialStock));
    for (const row of inbound(ledger)) balances.set(row.partNumber, (balances.get(row.partNumber) || 0) + row.quantity);
    for (const row of shipments(ledger)) balances.set(row.partNumber, (balances.get(row.partNumber) || 0) - row.quantity);
    for (const { stock } of dispatches(ledger)) {
      if (stock) balances.set(stock.partNumber, (balances.get(stock.partNumber) || 0) - stock.quantity);
    }
    const parts = (sample.parts[machine] || []).map(part => {
      const available = balances.get(part.partNumber) || 0;
      return { ...part, available, status: available >= part.expected ? "sufficient" : "short" };
    });
    return { parts, ledgerAvailable: true, planAvailable: !!parts.length, shippingEnabled: !!parts.length };
  }

  function showVersion(status, serverVersion) {
    const label = document.getElementById("warehouse-backend");
    const badge = document.getElementById("warehouse-compatibility");
    const match = serverVersion === frontVersion;
    label.textContent = "後端 " + (serverVersion || status);
    badge.hidden = !serverVersion;
    badge.textContent = serverVersion ? (match ? "✓ 一致" : "不一致") : "";
    badge.dataset.match = String(match);
  }

  const syncFolder = createDafuSyncFolder(read, writeLedger);
  window.DS_PORTAL_CONTEXT = { embedded: true };
  window.DS_PORTAL_BRIDGE = {
    syncFolder,
    ...createDafuBetaOneDrive(),
    photoIndex: createDafuPhotoIndex(frontVersion, showVersion),
    getSessionContext: () => ({
      token: "beta-ui-only",
      profile: { user: { account: "dafu-public-beta-020", displayName, role: manager ? "Manager" : "Operator" },
        permissions: { dafu_warehouse_enabled: true } },
    }),
    listDafuIssues: async () => {
      const items = [...(read().issues || [])].reverse();
      const notices = [];
      for (const item of items) {
        if (!item.notice) continue;
        const scopes = [];
        if (item.reportedBy === displayName) scopes.push("records");
        if (manager && item.status === "pending") scopes.push("review");
        if (scopes.length) notices.push({
          key: item.id + ":" + item.status, issueId: item.id, status: item.status, scopes,
        });
      }
      return { items, canReview: manager, notices };
    },
    onDafuIssuesChanged: callback => window.addEventListener("storage", event => {
      if (event.key === issueUpdateKey) callback();
    }),
    saveDafuIssue: (_account, fields) => writeLedger(() => {
      const ledger = read();
      const items = ledger.issues ||= [];
      if (!sample.list.machines.some(machine => machine.machine === fields.machine) || !["部品NG", "其他"].includes(fields.type) || !fields.description?.trim()) {
        throw new Error("請確認機番、異常類型與說明。");
      }
      const { photoLinks = [], photoFolderLinks = [], ...issue } = fields;
      const attachments = issue.type === "部品NG" ? dafuIssueAttachments({
        photoLinks: parseDafuOneDriveLinks(photoLinks),
        photoFolderLinks: parseDafuOneDriveLinks(photoFolderLinks),
      }) : {};
      const record = {
        ...issue, ...attachments, id: "WH-" + String(items.length + 1).padStart(6, "0"),
        status: "pending", reportedBy: displayName, at: new Date().toISOString(), notice: true,
      };
      items.push(record);
      saveIssueLedger(ledger);
      return record;
    }),
    addDafuIssuePhotos: (_account, { id, photoLinks = [], photoFolderLinks = [], photoIds = {}, localPhotos = [] }) => writeLedger(async () => {
      const current = localPhotos.length ? await syncFolder?.active() : null;
      const ledger = read();
      const record = ledger.issues?.find(item => item.id === id);
      if (record?.type !== "部品NG") throw new Error("找不到要補連結的部品NG異常單。");
      const stored = dafuIssueAttachments(record);
      // Recheck IDs inside the ledger lock, including changes from other tabs.
      const ids = { ...record.photoIds };
      const seen = new Set(stored.photoLinks.map(link => dafuPhotoKey(link, ids[link])));
      const additions = parseDafuOneDriveLinks(photoLinks).filter(link => {
        const key = dafuPhotoKey(link, photoIds[link]);
        if (stored.photoLinks.includes(link) || seen.has(key)) return false;
        seen.add(key);
        if (photoIds[link]) ids[link] = photoIds[link];
        return true;
      });
      const next = dafuIssueAttachments({
        photoLinks: [...stored.photoLinks, ...additions],
        photoFolderLinks: [...stored.photoFolderLinks, ...parseDafuOneDriveLinks(photoFolderLinks)],
      });
      const saved = dafuLocalPhotos(record);
      const localKeys = new Set(saved.map(dafuLocalKey));
      const fresh = [];
      for (const { folderId, name } of localPhotos) {
        if (!current || current.id !== folderId || !dafuMatchesPhoto(name, record.machine, id) || /[\\/]/.test(name)) {
          throw new Error("同步資料夾或檔名已變更，請關閉後再開啟「補照片」。");
        }
        const key = dafuLocalKey({ folderId, name });
        if (localKeys.has(key)) continue;
        localKeys.add(key);
        fresh.push({ folderId, name });
      }
      if (fresh.length) record.localPhotos = [...saved, ...fresh];
      const addedPhotoCount = fresh.length + next.photoLinks.filter(link => !stored.photoLinks.includes(link)).length;
      const addedFolderCount = next.photoFolderLinks.length - stored.photoFolderLinks.length;
      if (addedPhotoCount || addedFolderCount) {
        Object.assign(record, next);
        if (Object.keys(ids).length) record.photoIds = Object.fromEntries(
          next.photoLinks.filter(link => ids[link]).map(link => [link, ids[link]]));
        const update = { by: displayName, at: new Date().toISOString() };
        const history = record.photoUpdates ||= [];
        if (addedPhotoCount) history.push({ ...update, count: addedPhotoCount });
        if (addedFolderCount) history.push({ ...update, action: "add-folder", count: addedFolderCount });
        saveIssueLedger(ledger);
      }
      return { ...record, addedPhotoCount, addedFolderCount };
    }),
    removeDafuIssuePhoto: (_account, { id, photoLink, localPhoto }) => writeLedger(() => {
      const ledger = read();
      const record = ledger.issues?.find(item => item.id === id);
      if (record?.type !== "部品NG") throw new Error("找不到這筆部品NG異常單。");
      let folder = false;
      if (localPhoto) {
        const saved = dafuLocalPhotos(record);
        const remaining = saved.filter(photo => dafuLocalKey(photo) !== dafuLocalKey(localPhoto));
        if (remaining.length === saved.length) return record;
        record.localPhotos = remaining;
      } else {
        const [link] = parseDafuOneDriveLinks([photoLink]);
        const attachments = dafuIssueAttachments(record);
        folder = attachments.photoFolderLinks.includes(link);
        const key = folder ? "photoFolderLinks" : "photoLinks";
        if (!attachments[key].includes(link)) return record;
        attachments[key] = attachments[key].filter(value => value !== link);
        Object.assign(record, attachments);
        if (record.photoIds) delete record.photoIds[link];
      }
      (record.photoUpdates ||= []).push({
        action: folder ? "remove-folder" : "remove", count: 1, by: displayName, at: new Date().toISOString(),
      });
      saveIssueLedger(ledger);
      return record;
    }),
    reviewDafuIssue: (_account, { id, status }) => writeLedger(() => {
      if (!manager) throw new Error("只有 Manager 可以審核。");
      const ledger = read();
      const record = ledger.issues?.find(item => item.id === id);
      if (record?.status !== "pending" || !["approved", "returned"].includes(status)) {
        throw new Error("異常單狀態已更新，請重新整理。");
      }
      Object.assign(record, { status, reviewedBy: displayName, reviewedAt: new Date().toISOString(), notice: true });
      saveIssueLedger(ledger);
    }),
    readDafuWarehouse: async (_account, action, input) => {
      if (action === "catalog") return { ...sample.catalog, canBind: true, manual: read().manual };
      if (action === "inventory") return { items: sample.inventory };
      if (action === "barcode") {
        const example = input.issueDetails && input.barcode === "DSP900001" ? excel[0] : null;
        const part = read().barcodes[input.barcode] || example;
        const response = { part: part || null };
        if (input.issueDetails && part) {
          const sources = (sample.parts[orderCode(input.machine)] || []).filter(row =>
            row.partNumber === part.partNumber && (row.fabrication || row.tracking));
          const rows = sources.length ? sources : sample.inventory.filter(row => row.partNumber === part.partNumber);
          const references = rows.filter(row => row.fabrication || row.tracking)
            .map(({ fabrication = "", tracking = "" }) => ({ fabrication, tracking }));
          response.references = [...new Map(references.map(ref => [JSON.stringify(ref), ref])).values()];
        }
        return response;
      }
      const ledger = read();
      if (action === "list") return {
        ...sample.list, dispatchAvailable: true, dispatchChangesAvailable: true, canCompletePickup: manager,
        machines: sample.list.machines.map(row => {
          const lanes = currentShipping(ledger, row.machine);
          const equipment = lanes.equipment;
          const shipping = Object.fromEntries(Object.entries(lanes).map(([kind, { orders, status, revision }]) =>
            [kind, { orders, status, revision }]));
          const prepared = Object.values(shipping).flatMap(lane => lane.orders);
          const orders = row.orders.filter(order => {
            const pallet = orderCode(order.pallet);
            return !equipment?.removedPallets.has(pallet) && !equipment?.updatedPallets.has(pallet) &&
              !equipment?.orders.some(saved => saved.pallet === pallet && saved.box === orderCode(order.box));
          });
          return { ...row, shipping, orders: [...orders, ...prepared] };
        }),
      };
      if (action === "parts") return stock(ledger, input.machine);
      const received = inbound(ledger).filter(row => row.machine.toUpperCase() === input.machine.toUpperCase())
        .map(row => ({ ...row, at: row.recordedAt, direction: "inbound", enteredBy: "範例倉管",
          purchaseOrder: row.partReference?.orderNo, purchaseLine: row.partReference?.lineNo,
          fabrication: row.partReference?.fabrication,
        }));
      const sent = shipments(ledger).filter(row => row.machine === input.machine)
        .map(row => ({ ...row, at: row.shippedAt, direction: "pickup", releasedBy: "範例倉管" }));
      const dispatchLanes = {};
      const prepared = dispatches(ledger).filter(row => row.machine === input.machine).map(row => {
        const lane = dispatchLanes[row.kind] ||= emptyLane();
        applyDispatch(lane, row);
        return { ...row.stock, ...row, direction: row.action, box: row.boxes?.join("\n"),
          releasedBy: row.action === "complete" ? "範例 Manager" : "範例倉管",
          orders: row.action === "complete" ? dispatchOrderSummary(lane.orders) : undefined,
        };
      });
      const issueEvents = (ledger.issues || []).filter(item => item.machine === input.machine).flatMap(item => {
        const detail = { direction: "issue", issueId: item.id, issueType: item.type };
        const events = [{ ...detail, id: item.id + ":report", issueAction: "提報異常", actor: item.reportedBy, at: item.at }];
        if (item.reviewedAt) {
          events.push({
            ...detail, id: item.id + ":review", issueAction: item.status === "approved" ? "核准異常" : "退回異常",
            actor: item.reviewedBy, at: item.reviewedAt,
          });
        }
        const actions = { remove: "移除照片連結", "add-folder": "附上資料夾連結", "remove-folder": "移除資料夾連結" };
        for (const [index, update] of (item.photoUpdates || []).entries()) {
          events.push({
            ...detail, id: item.id + ":photos:" + index,
            issueAction: actions[update.action] || "補照片 " + update.count + " 張",
            actor: update.by, at: update.at,
          });
        }
        return events;
      });
      const events = [...received, ...sent, ...prepared, ...issueEvents, ...(sample.log[input.machine]?.events || [])]
        .sort((a, b) => b.at.localeCompare(a.at));
      return {
        events, hasPickup: events.some(row => !["inbound", "issue"].includes(row.direction)),
        nextBefore: null, ledgerAvailable: true,
      };
    },
    saveDafuDispatch: (_account, change) => writeLedger(() => {
      if (change.action === "complete" && !manager) throw new Error("只有 Manager 可確認提貨完成");
      const ledger = read();
      ledger.dispatches ||= {};
      const fail = message => ({ state: "error", message });
      const fingerprint = JSON.stringify(change);
      const prior = ledger.dispatches[change.id];
      if (prior) return prior.fingerprint === fingerprint ? prior.ack : fail("出貨作業編號與既有資料衝突");
      const at = new Date().toISOString();
      let events;
      if (change.action === "complete") {
        const targets = new Set(change.selections?.map(({machine, kind}) => JSON.stringify([machine, kind])));
        if (!change.selections?.length || targets.size !== change.selections.length || change.selections.some(row => {
          const lane = currentShipping(ledger, row.machine)[row.kind];
          return lane?.status !== "Ready" || lane.revision !== row.revision;
        })) return fail("選取的出貨狀態已更新，請重新勾選");
        events = change.selections.map((row, index) => ({
          ...row, action: "complete", at, revision: change.id + ":" + index,
        }));
      } else {
        const { action, machine, kind, pallet, boxes = [], shared, stock: item, revision } = change;
        const validOrder = value => typeof value === "string" && /^[A-Z0-9][A-Z0-9_.\/-]{0,79}$/i.test(value.trim());
        const edit = action === "update" || action === "cancel";
        if ((!edit && action !== "prepare") || !sample.list.machines.some(row => row.machine === machine) ||
            !["equipment", "parts"].includes(kind) || (shared === true && kind !== "parts") ||
            (edit && !validOrder(change.previousPallet)) || (action !== "cancel" &&
              (!validOrder(pallet) || !Array.isArray(boxes) || boxes.length > 30 || boxes.some(box => !validOrder(box))))) {
          return fail("請核對機番與 P／B 單");
        }
        const previousPallet = edit ? orderCode(change.previousPallet) : "";
        const normalizedPallet = action === "cancel" ? previousPallet : orderCode(pallet);
        const normalizedBoxes = action === "cancel" ? [] : boxes.map(orderCode);
        if (new Set(normalizedBoxes).size !== normalizedBoxes.length) return fail("B 單輸入重複");
        const lane = currentShipping(ledger, machine)[kind];
        if (lane?.status === "Delivery") return fail("此類出貨已確認提貨完成");
        const previous = lane?.orders.filter(order => order.pallet === previousPallet) || [];
        if (edit && (lane?.status !== "Ready" || lane.revision !== revision || !previous.length)) {
          return fail("出貨資料已更新，請重新開啟出貨表單");
        }
        if (action === "cancel") {
          normalizedBoxes.push(...previous.map(order => order.box).filter(Boolean));
        } else if (palletInUse(ledger, normalizedPallet, machine, kind, previousPallet)) {
          return fail("此 P 單已登錄，請使用不同的 P 單號");
        }
        if (!edit && item) {
          const part = stock(ledger, machine).parts.find(row => row.partNumber === item.partNumber && row.item === item.item &&
            row.fabrication === item.fabrication && row.tracking === item.tracking);
          if (!part || !item.takenBy?.trim() || !Number.isSafeInteger(item.quantity) || item.quantity <= 0 || item.quantity > part.available) {
            return fail("部品或出貨數量不符，請核對庫存");
          }
        }
        events = [{
          action, machine, kind, id: change.id, pallet: normalizedPallet, boxes: normalizedBoxes, at, revision: change.id,
          previousPallet, shared: action === "cancel" ? previous.some(order => order.shared) : shared,
          stock: edit ? undefined : item,
        }];
      }
      const ack = { state: "synced", id: change.id, shippedAt: at };
      ledger.dispatches[change.id] = { fingerprint, events, ack };
      localStorage.setItem(storageKey, JSON.stringify(ledger));
      return ack;
    }),
    saveDafuShipment: (_account, order) => writeLedger(() => {
      const ledger = read();
      ledger.shipments ||= {};
      const fail = message => ({ state: "error", message });
      const fingerprint = JSON.stringify(order);
      const prior = ledger.shipments[order.id];
      if (prior) return prior.fingerprint === fingerprint ? prior.ack : fail("出貨編號與既有資料衝突");
      const part = stock(ledger, order.machine).parts.find(row => row.partNumber === order.partNumber &&
        row.item === order.item && row.fabrication === order.fabrication && row.tracking === order.tracking);
      if (!part) return fail("查無這筆部品");
      if (!order.takenBy?.trim() || !Number.isSafeInteger(order.quantity) || order.quantity <= 0 || order.quantity > part.available) {
        return fail("請核對領料人與出貨數量");
      }
      const shippedAt = new Date().toISOString();
      const ack = { id: order.id, state: "synced", shippedAt };
      ledger.shipments[order.id] = { ...order, shippedAt, fingerprint, ack };
      localStorage.setItem(storageKey, JSON.stringify(ledger));
      return ack;
    }),
    saveDafuReceipts: (_account, records) => writeLedger(() => {
      const ledger = read();
      const results = records.map(record => {
        const { id, barcode, partChoice } = record;
        const fail = message => ({ id, state: "error", message });
        const fingerprint = JSON.stringify(record);
        const prior = ledger.receipts[id];
        if (prior) return prior.fingerprint === fingerprint ? prior.ack : fail("入料編號與既有資料衝突");
        if (!/^DSP[0-9]{6}$/.test(barcode) || !partChoice) return fail("請掃描有效條碼並選擇部品");
        const current = ledger.barcodes[barcode];
        const newPart = partChoice.origin === "new";
        const options = newPart ? ledger.manual : [...excel, ...ledger.manual];
        const part = options.find(option => newPart
          ? descriptionKey(option) === descriptionKey(partChoice) : choiceKey(option) === choiceKey(partChoice));
        if (current && (!part || choiceKey(current) !== choiceKey(part))) return fail("此條碼已綁定其他部品");
        if (partChoice.origin === "known" && !current) return fail("找不到此條碼的部品");
        let binding = current || part;
        if (!binding && newPart) {
          if (excel.some(option => descriptionKey(option) === descriptionKey(partChoice))) {
            return fail("相同部品已在選單中，請從三層選單選取");
          }
          binding = { ...partChoice, origin: "manual", partNumber: "BETA-M-" + (ledger.manual.length + 1) };
          ledger.manual.push(binding);
        }
        if (!binding) return fail("找不到選取的部品，請更新料件資料");
        ledger.barcodes[barcode] = binding;
        const inboundDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Taipei" }).format(new Date(record.recordedAt));
        const ack = { id, state: "synced", inboundDate, receivedAt: new Date().toISOString(), binding };
        ledger.receipts[id] = { fingerprint, ack };
        return ack;
      });
      localStorage.setItem(storageKey, JSON.stringify(ledger));
      return { results };
    }),
  };
}

function render(dataForPreview = sampleData(), previewNote = "範例資料 · 試填只存於此瀏覽器") {
  const data = JSON.stringify(dataForPreview).replace(/</g, "\\u003c");
  const stripLinks = /^\s*<(?:script|link)\b.*$/gm;
  const bridge = "window.parent.DS_PORTAL_BRIDGE";
  const local = (source) => {
    assert(source.includes(bridge), "Expected the standard Dafu Workstation bridge");
    return source.replaceAll(bridge, "window.DS_PORTAL_BRIDGE");
  };
  const script = ["(() => {", read("tools/dafu-beta-onedrive.js"), read("tools/dafu-beta-photo-index.js"), "if (finishDafuPhotoLogin()) return;",
    `(${installDemo.toString()})(${data}, ${JSON.stringify(version)});`,
    local(read(moduleDir + "app.js")), read(moduleDir + "issues.js"), read(moduleDir + "inventory.js"),
    local(read(moduleDir + "machines.js")), "})();"]
    .join("\n").replace(/<\/script/gi, "<\\/script");
  const css = [read("ds-app/app.css"), read(moduleDir + "style.css"), read(moduleDir + "machines.css"),
    read(moduleDir + "issues.css"), read(moduleDir + "glass.css"), read("tools/dafu-beta-version.css")].join("\n");
  return read(moduleDir + "index.html").replace(stripLinks, "")
    .replace(/<title>.*?<\/title>/, '<title>倉儲管理系統 BETA ' + version + ' · UI ' + uiRevision + '</title>')
    .replace("</head>", () => '<meta name="robots" content="noindex">\n<style>\n' + css + "\n</style>\n</head>")
    .replace('</h1>', ' <small class="beta-tag">BETA</small></h1>')
    .replace('<span class="warehouse-pill" id="warehouse-version" hidden></span>',
      `<span id="warehouse-version" role="status" aria-atomic="true">
            <span>前端 ${version}</span>
            <span id="warehouse-backend">後端 未配對</span>
            <span id="warehouse-compatibility" hidden></span>
          </span>`)
    .replace('id="warehouse-preview-note" class="machine-note" hidden></p>',
      () => 'id="warehouse-preview-note" class="machine-note">' + previewNote + '</p>')
    .replace("儲存後即可掃下一筆。斷線時資料留在此裝置，頁面開啟後會自動補送。",
      "試填使用瀏覽器內的範例後台。顯示已同步後，可重掃同一條碼試用。")
    .replace("</body>", () => "<script>\n" + script + "\n</script>\n</body>");
}

if (require.main === module) {
  const built = render();
  if (process.argv.includes("--check")) {
    assert.equal(fs.readFileSync(output, "utf8"), built, "Run node tools/build-dafu-beta.cjs to regenerate the BETA page");
  } else {
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(output, built);
  }
  console.log(`Dafu BETA ${version} ${process.argv.includes("--check") ? "verified" : "built"}`);
}

module.exports = { render, sampleData };
