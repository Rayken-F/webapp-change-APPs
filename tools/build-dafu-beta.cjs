"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const moduleDir = "DS-DAFU-WAREHOUSE/";
const output = path.join(root, "DS-DAFU-WAREHOUSE-BETA", "index.html");
const version = "0.1.0";
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

function sampleData() {
  const machine = "BETA-M01";
  const pallet = "P-DEMO-001";
  const box = "B-DEMO-041";
  const aluminum = "鋁擠 30×60";
  const bracket = "鈑金支架 A";
  const item = (orderNo, lineNo, partNumber, name, category, orderedQuantity) => ({
    orderNo, lineNo, partNumber, item: name, category, orderedQuantity, fabrication: "DEMO-製番-01",
    type: "", spec: "", unit: "PCS",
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
        item("PO-DEMO-001", "01", "DEMO-C001", aluminum, "鋁擠", 10),
        item("PO-DEMO-002", "04", "DEMO-C001", aluminum, "鋁擠", 5),
        item("PO-DEMO-001", "02", "DEMO-C002", bracket, "鈑金件", 4),
        item("PO-DEMO-002", "05", "DEMO-C003", "六角螺絲 M6", "螺絲", 120),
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

function render() {
  const data = JSON.stringify(sampleData()).replace(/</g, "\\u003c");
  const stripLinks = /^\s*<(?:script|link)\b.*$/gm;
  const bridge = "window.parent.DS_PORTAL_BRIDGE";
  const local = (source) => {
    assert(source.includes(bridge), "Expected the standard Dafu Workstation bridge");
    return source.replaceAll(bridge, "window.DS_PORTAL_BRIDGE");
  };
  const app = local(read(moduleDir + "app.js"));
  const start = /\nstart\(\);\s*$/;
  assert(start.test(app), "Expected to install the BETA storage adapter before intake startup");
  const setup = `
    const betaData = ${data};
    window.DS_PORTAL_CONTEXT = { embedded: true };
    window.DS_PORTAL_BRIDGE = {
      getSessionContext: () => ({ token: "beta-ui-only", profile: { user: { account: "dafu-public-beta" }, permissions: { dafu_warehouse_enabled: true } } }),
      readDafuWarehouse: async (_account, action, input) => {
        if (action === "list" || action === "catalog") return betaData[action];
        if (action === "parts") return betaData.parts[input.machine] || { parts: [], planAvailable: false, ledgerAvailable: true };
        return betaData.log[input.machine] || { events: [], hasPickup: false, nextBefore: null, ledgerAvailable: true };
      },
    };
    const notifyPreview = (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      const message = document.getElementById("entry-message");
      message.textContent = "BETA 試填完成。這筆入料未提交。";
      message.dataset.error = "false";
    };
    document.getElementById("entry-form").addEventListener("submit", notifyPreview, true);
    const previewSave = document.getElementById("save");
    previewSave.type = "button";
    previewSave.addEventListener("click", notifyPreview, true);
  `;
  const adapter = `
    openDatabase = async () => null;
    readDraft = async () => null;
    snapshot = async () => ({ pending: 0, synced: 0, errors: 0, recent: [] });
    pendingBatch = async () => [];
    flushDraft = async () => {};
    scheduleDraft = () => {};
    updateSyncMessage = () => setSyncMessage("BETA 範例模式，試填不會提交入料");
    loadCatalog = async () => {
      if (!catalog) setCatalog(betaData.catalog, false);
      else renderCatalog();
    };
    start();
  `;
  const script = [setup.trim(), app.replace(start, ""), adapter.trim(), local(read(moduleDir + "machines.js"))]
    .join("\n").replace(/<\/script/gi, "<\\/script");
  const css = [read("ds-app/app.css"), read(moduleDir + "style.css"), read(moduleDir + "machines.css"),
    ".beta-banner{display:flex;justify-content:space-between;gap:8px;align-items:center;max-width:980px;margin:0 auto;padding:12px 16px;background:#121f53}.beta-banner span{color:#c6d0ef;font-size:.84rem}"].join("\n");
  return read(moduleDir + "index.html").replace(stripLinks, "")
    .replace(/<title>.*?<\/title>/, `<title>大福倉儲 BETA ${version}</title>`)
    .replace("</head>", () => '<meta name="robots" content="noindex">\n<style>\n' + css + "\n</style>\n</head>")
    .replace("<body>", () => `<body>\n<header class="beta-banner"><strong>大福倉儲 BETA ${version}</strong><span>範例資料 · 只供試填</span></header>`)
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
