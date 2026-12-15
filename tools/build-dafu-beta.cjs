"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const moduleDir = "DS-DAFU-WAREHOUSE/";
const output = path.join(root, "DS-DAFU-WAREHOUSE-BETA", "index.html");
const version = "0.4.10";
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
  return {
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
    catalog: {
      canLink: true,
      items: [
        item("PO-DEMO-001", "01", "DEMO-C001", aluminum, "鋁擠", "矩形鋁擠", "30×60", 10),
        item("PO-DEMO-002", "04", "DEMO-C001", aluminum, "鋁擠", "矩形鋁擠", "30×60", 5),
        item("PO-DEMO-001", "02", "DEMO-C002", bracket, "鈑金件", "支架", "A", 4),
        item("PO-DEMO-002", "05", "DEMO-C003", "六角螺絲 M6", "螺絲", "六角螺絲", "M6", 120),
        item("PO-DEMO-002", "06", "DEMO-C004", "鋁擠 40×80", "鋁擠", "矩形鋁擠", "40×80", 12),
      ],
    },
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

function installDemo(sample) {
  // The Pages preview uses its own browser storage. It has no production endpoints.
  const storageKey = "ds-dafu-public-beta:0.2:demo-ledger";
  const read = () => JSON.parse(localStorage.getItem(storageKey)) || { receipts: {}, barcodes: {}, manual: [] };
  const choiceKey = ({ partNumber, category, type, item, spec, unit }) =>
    JSON.stringify([partNumber, category, type, item, spec, unit]);
  const descriptionKey = ({ category, type, item, unit }) => JSON.stringify([category, type, item, unit]);
  const excel = sample.catalog.items.map(({ partNumber, category, type, item, spec, unit }) =>
    ({ origin: "excel", partNumber, category, type, item, spec, unit }));
  const shipments = ledger => Object.values(ledger.shipments || {});
  const dispatches = ledger => Object.values(ledger.dispatches || {}).flatMap(operation => operation.events);
  const manager = new URLSearchParams(location.search).get("role") !== "operator";
  function currentShipping(ledger, machine) {
    const shipping = {};
    for (const entry of dispatches(ledger).filter(row => row.machine === machine)) {
      const lane = shipping[entry.kind] ||= { orders: [] };
      if (entry.action === "prepare") {
        const boxes = entry.boxes.length ? entry.boxes : [""];
        lane.orders.push(...boxes.map(box => ({
          pallet: entry.pallet, box, item: entry.stock?.item, kind: entry.kind, shared: entry.shared,
        })));
      }
      lane.revision = entry.revision;
      lane.status = entry.action === "prepare" ? "Ready" : "Delivery";
    }
    return shipping;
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

  window.DS_PORTAL_CONTEXT = { embedded: true };
  window.DS_PORTAL_BRIDGE = {
    getSessionContext: () => ({
      token: "beta-ui-only",
      profile: { user: { account: "dafu-public-beta-020", role: manager ? "Manager" : "Operator" },
        permissions: { dafu_warehouse_enabled: true } },
    }),
    readDafuWarehouse: async (_account, action, input) => {
      if (action === "catalog") return { ...sample.catalog, canBind: true, manual: read().manual };
      if (action === "barcode") return { part: read().barcodes[input.barcode] || null };
      const ledger = read();
      if (action === "list") return {
        ...sample.list, dispatchAvailable: true, canCompletePickup: manager,
        machines: sample.list.machines.map(row => {
          const shipping = currentShipping(ledger, row.machine);
          const prepared = Object.values(shipping).flatMap(lane => lane.orders);
          const orders = row.orders.filter(order => !shipping.equipment?.orders.some(saved => saved.pallet === order.pallet && saved.box === order.box));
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
      const dispatchOrders = new Map();
      const prepared = dispatches(ledger).filter(row => row.machine === input.machine).map(row => {
        const box = row.boxes?.join("\n");
        if (row.action === "prepare") {
          if (!dispatchOrders.has(row.kind)) dispatchOrders.set(row.kind, []);
          dispatchOrders.get(row.kind).push({ pallet: row.pallet, box, shared: row.shared });
        }
        return { ...row.stock, ...row, direction: row.action, box,
          releasedBy: row.action === "complete" ? "範例 Manager" : "範例倉管",
          orders: row.action === "complete" ? (dispatchOrders.get(row.kind) || []).slice() : undefined,
        };
      });
      const events = [...received, ...sent, ...prepared, ...(sample.log[input.machine]?.events || [])].sort((a, b) => b.at.localeCompare(a.at));
      return { events, hasPickup: events.some(row => row.direction !== "inbound"), nextBefore: null, ledgerAvailable: true };
    },
    saveDafuDispatch: async (_account, change) => {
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
        if (!change.selections?.length || change.selections.some(row => {
          const lane = currentShipping(ledger, row.machine)[row.kind];
          return lane?.status !== "Ready" || lane.revision !== row.revision;
        })) return fail("選取的出貨狀態已更新，請重新勾選");
        events = change.selections.map((row, index) => ({
          ...row, action: "complete", at, revision: change.id + ":" + index,
        }));
      } else {
        const { machine, kind, pallet, boxes = [], shared, stock: item } = change;
        if (change.action !== "prepare" || !sample.list.machines.some(row => row.machine === machine) ||
            !["equipment", "parts"].includes(kind) || typeof pallet !== "string" || !/^[A-Z0-9][A-Z0-9_.\/-]{0,79}$/i.test(pallet) ||
            (shared === true && kind !== "parts") || !Array.isArray(boxes) || boxes.length > 30 ||
            boxes.some(box => typeof box !== "string" || !/^[A-Z0-9][A-Z0-9_.\/-]{0,79}$/i.test(box))) {
          return fail("請核對機番與 P／B 單");
        }
        const normalizedPallet = pallet.toUpperCase();
        const normalizedBoxes = boxes.map(box => box.toUpperCase());
        if (new Set(normalizedBoxes).size !== normalizedBoxes.length) return fail("B 單輸入重複");
        const shipping = currentShipping(ledger, machine);
        const lane = shipping[kind];
        if (lane?.status === "Delivery") return fail("此類出貨已確認提貨完成");
        const otherLane = shipping[kind === "parts" ? "equipment" : "parts"];
        if (otherLane?.orders.some(order => order.pallet === normalizedPallet)) {
          return fail("設備與單品須分別填寫各自的 P 單");
        }
        if (lane?.orders.some(order => order.pallet === normalizedPallet && (!boxes.length || normalizedBoxes.includes(order.box)))) {
          return fail("此 P／B 單已登錄");
        }
        if (item) {
          const part = stock(ledger, machine).parts.find(row => row.partNumber === item.partNumber && row.item === item.item &&
            row.fabrication === item.fabrication && row.tracking === item.tracking);
          if (!part || !item.takenBy?.trim() || !Number.isSafeInteger(item.quantity) || item.quantity <= 0 || item.quantity > part.available) {
            return fail("部品或出貨數量不符，請核對庫存");
          }
        }
        events = [{ ...change, pallet: normalizedPallet, boxes: normalizedBoxes, at, revision: change.id }];
      }
      const ack = { state: "synced", id: change.id, shippedAt: at };
      ledger.dispatches[change.id] = { fingerprint, events, ack };
      localStorage.setItem(storageKey, JSON.stringify(ledger));
      return ack;
    },
    saveDafuShipment: async (_account, order) => {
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
    },
    saveDafuReceipts: async (_account, records) => {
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
    },
  };
}

function render() {
  const data = JSON.stringify(sampleData()).replace(/</g, "\\u003c");
  const stripLinks = /^\s*<(?:script|link)\b.*$/gm;
  const bridge = "window.parent.DS_PORTAL_BRIDGE";
  const local = (source) => {
    assert(source.includes(bridge), "Expected the standard Dafu Workstation bridge");
    return source.replaceAll(bridge, "window.DS_PORTAL_BRIDGE");
  };
  const script = ["'use strict';", `(${installDemo.toString()})(${data});`,
    local(read(moduleDir + "app.js")), local(read(moduleDir + "machines.js"))]
    .join("\n").replace(/<\/script/gi, "<\\/script");
  const css = [read("ds-app/app.css"), read(moduleDir + "style.css"), read(moduleDir + "machines.css"),
    ".beta-banner{display:flex;justify-content:space-between;gap:8px;align-items:center;max-width:980px;margin:0 auto;padding:12px 16px;background:#121f53}.beta-banner span{color:#c6d0ef;font-size:.84rem}"].join("\n");
  return read(moduleDir + "index.html").replace(stripLinks, "")
    .replace(/<title>.*?<\/title>/, `<title>大福倉儲 BETA ${version}</title>`)
    .replace("</head>", () => '<meta name="robots" content="noindex">\n<style>\n' + css + "\n</style>\n</head>")
    .replace("<body>", () => `<body>\n<header class="beta-banner"><strong>大福倉儲 BETA ${version}</strong><span>範例資料 · 試填只存於此瀏覽器</span></header>`)
    .replace("儲存後即可掃下一筆。斷線時資料留在此裝置，頁面開啟後會自動補送。",
      "試填使用瀏覽器內的範例後台。顯示已同步後，可重掃同一條碼試用。")
    .replace("</body>", () => "<script>\n" + script + "\n</script>\n</body>");
}

const built = render();
if (process.argv.includes("--check")) {
  assert.equal(fs.readFileSync(output, "utf8"), built, "Run node tools/build-dafu-beta.cjs to regenerate the BETA page");
} else {
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, built);
}
console.log(`Dafu BETA ${version} ${process.argv.includes("--check") ? "verified" : "built"}`);
