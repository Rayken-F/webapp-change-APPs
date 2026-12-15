"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const moduleDir = "DS-DAFU-WAREHOUSE/";
const output = path.join(root, "DS-DAFU-WAREHOUSE-BETA", "index.html");
const version = "0.2.0";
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
        { machine: "BETA-M03", model: "範例機型 A", startDate: "2026-01-15", deliveryDate: "2026-01-29",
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
    parts: {
      [machine]: {
        ledgerAvailable: true, planAvailable: true,
        parts: [
          { category: "鋁擠", item: aluminum, partNumber: "DEMO-C001", expected: 10, received: 10, status: "matched" },
          { category: "鈑金件", item: bracket, partNumber: "DEMO-C002", expected: 4, received: 2, status: "short" },
          { category: "螺絲", item: "六角螺絲 M6", partNumber: "DEMO-C003", expected: 100, received: 120, status: "over" },
        ],
      },
    },
    log: {
      [machine]: {
        ledgerAvailable: true, hasPickup: true, nextBefore: null,
        events: [
          { id: "DEMO-OUT-1", direction: "pickup", at: "2026-01-09T05:30:00.000Z", item: aluminum,
            quantity: 4, takenBy: "範例領料人", releasedBy: "範例放行人", pallet, box },
          { id: "DEMO-IN-1", direction: "inbound", at: "2026-01-06T01:00:00.000Z", item: aluminum,
            partNumber: "DEMO-C001", quantity: 10, enteredBy: "範例倉管", note: "範例資料" },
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

  window.DS_PORTAL_CONTEXT = { embedded: true };
  window.DS_PORTAL_BRIDGE = {
    getSessionContext: () => ({
      token: "beta-ui-only",
      profile: { user: { account: "dafu-public-beta-020" }, permissions: { dafu_warehouse_enabled: true } },
    }),
    readDafuWarehouse: async (_account, action, input) => {
      if (action === "catalog") return { ...sample.catalog, canBind: true, manual: read().manual };
      if (action === "barcode") return { part: read().barcodes[input.barcode] || null };
      if (action === "list") return sample.list;
      if (action === "parts") return sample.parts[input.machine] || { parts: [], planAvailable: false, ledgerAvailable: true };
      return sample.log[input.machine] || { events: [], hasPickup: false, nextBefore: null, ledgerAvailable: true };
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
