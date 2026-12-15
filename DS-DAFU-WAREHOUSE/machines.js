"use strict";

(function () {
  const byId = (id) => document.getElementById(id);
  const tabs = ["parts", "issues", "log"];
  const partsLabels = {
    matched: "相符", short: "短缺", over: "超收", unknown: "待核對",
    ambiguous: "明細重複待對應", unmatched: "待對應料件", unitConflict: "單位待核對",
  };
  const eventTime = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
  let account = "";
  let plan;
  let selected;
  let listRequest;
  let listScroll = 0;

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function emptyRow(body, columns, message) {
    const row = element("tr");
    const cell = element("td", message, "empty");
    cell.colSpan = columns;
    row.append(cell);
    body.replaceChildren(row);
  }

  function code(value) {
    return String(value ?? "").trim().toUpperCase();
  }

  function session() {
    if (!window.DS_PORTAL_CONTEXT?.embedded) return null;
    const bridge = window.parent.DS_PORTAL_BRIDGE;
    const context = bridge?.getSessionContext();
    const active = context?.profile?.user?.account;
    if (typeof active !== "string" || !active || !context.token ||
        context.profile.permissions?.dafu_warehouse_enabled !== true) return null;
    return { active, bridge };
  }

  async function request(action, payload, controller) {
    const access = session();
    if (access?.active !== account) throw new Error("請回 DS 工作台確認大福倉儲權限");
    if (typeof access.bridge.readDafuWarehouse !== "function") throw new Error("請重開 DS 工作台以載入機台查詢");
    const timer = setTimeout(() => controller.abort(), 18000);
    try {
      return await access.bridge.readDafuWarehouse(account, action, payload, controller.signal);
    } finally {
      clearTimeout(timer);
    }
  }

  function setView(intake) {
    if (intake) listScroll = byId("machine-resume").hidden ? window.scrollY : listScroll;
    byId("machine-browser").hidden = intake;
    byId("intake-view").hidden = !intake;
    byId("show-machines").setAttribute("aria-pressed", String(!intake));
    byId("show-intake").setAttribute("aria-pressed", String(intake));
    window.scrollTo(0, !intake && !selected ? listScroll : 0);
    if (intake && !byId("warehouse").hidden && !byId("barcode").readOnly) {
      byId("barcode").focus({ preventScroll: true });
    }
  }

  function renderMachines() {
    if (!plan) return;
    const needle = code(byId("machine-search").value);
    const candidates = plan.machines.filter((row) => {
      return code(row.machine).includes(needle) || row.orders.some(({ pallet, box }) => {
        return code(pallet).includes(needle) || code(box).includes(needle);
      });
    });
    const status = byId("machine-list-status");
    const mapping = plan.machines.some(row => row.orders.length);
    status.textContent = `顯示 ${candidates.length}／${plan.machines.length} 台${mapping ? "" : "。P／B 單對照尚未提供"}`;
    const body = byId("machine-rows");
    if (!candidates.length) {
      emptyRow(body, 4, needle ? "沒有符合的機台" : "生產計畫目前沒有機台");
      return;
    }
    const fragment = document.createDocumentFragment();
    for (const machine of candidates) {
      const row = element("tr");
      const trigger = element("button", machine.machine, "machine-link");
      trigger.type = "button";
      trigger.addEventListener("click", () => openResume(machine, trigger));
      row.insertCell().append(trigger);
      for (const value of [machine.model, machine.startDate, machine.deliveryDate]) {
        row.insertCell().textContent = value || "未填";
      }
      fragment.append(row);
    }
    body.replaceChildren(fragment);
  }

  async function loadMachines() {
    if (listRequest) return;
    const controller = new AbortController();
    listRequest = controller;
    byId("refresh-machines").disabled = true;
    byId("machine-list-status").textContent = "正在讀取生產計畫…";
    try {
      const data = await request("list", {}, controller);
      if (!Array.isArray(data.machines)) throw new Error("機台清單回應不完整");
      plan = data;
      byId("machine-project").textContent = data.project || "";
      byId("machine-project").hidden = !data.project;
      renderMachines();
    } catch (error) {
      if (!plan) emptyRow(byId("machine-rows"), 4, "尚未載入機台清單");
      byId("machine-list-status").textContent =
        (controller.signal.aborted ? "讀取逾時" : error.message) + "。請按「更新清單」重試。";
    } finally {
      byId("refresh-machines").disabled = false;
      listRequest = null;
    }
  }

  function renderOrders(orders) {
    const groups = new Map();
    for (const order of orders) {
      const key = order.pallet || "未填";
      if (!groups.has(key)) groups.set(key, new Set());
      if (order.box) groups.get(key).add(order.item ? `${order.box}（${order.item}）` : order.box);
    }
    if (!groups.size) groups.set("尚未建檔", new Set(["尚未建檔"]));
    const rows = [...groups].map(([pallet, boxes]) => {
      const row = element("div", undefined, "resume-order-row");
      row.append(element("span", pallet), element("span", [...boxes].join("、") || "尚未建檔"));
      return row;
    });
    byId("resume-order-pairs").replaceChildren(...rows);
  }

  function openResume(machine, trigger) {
    listScroll = window.scrollY;
    selected = { machine, trigger, activeTab: "parts", partsLoaded: false, logLoaded: false, before: null };
    byId("resume-machine").textContent = machine.machine;
    byId("resume-model").textContent = machine.model;
    byId("resume-start").textContent = machine.startDate || "未填";
    byId("resume-delivery").textContent = machine.deliveryDate || "未填";
    renderOrders(machine.orders);
    byId("parts-rows").replaceChildren();
    byId("machine-events").replaceChildren();
    byId("parts-status").textContent = "";
    byId("log-status").textContent = "";
    byId("log-more").hidden = true;
    byId("machine-list").hidden = true;
    byId("machine-resume").hidden = false;
    window.scrollTo(0, 0);
    byId("resume-machine").focus({ preventScroll: true });
    setTab("parts");
  }

  function backToPlan() {
    const previous = selected;
    selected = null;
    previous?.partsRequest?.abort();
    previous?.logRequest?.abort();
    byId("machine-resume").hidden = true;
    byId("machine-list").hidden = false;
    window.scrollTo(0, listScroll);
    previous?.trigger.focus({ preventScroll: true });
  }

  function setTab(tab) {
    if (!selected) return;
    selected.activeTab = tab;
    for (const key of tabs) {
      byId("tab-" + key).setAttribute("aria-selected", String(key === tab));
      byId("tab-" + key).tabIndex = key === tab ? 0 : -1;
      byId("panel-" + key).hidden = key !== tab;
    }
    byId("refresh-resume").disabled = tab === "issues";
    if (tab === "parts" && !selected.partsLoaded) void loadParts(selected);
    if (tab === "log" && !selected.logLoaded) void loadLog(selected, false);
  }

  function renderParts(data) {
    const hints = [];
    if (!data.planAvailable) hints.push("尚未提供此機台的應入清單");
    if (!data.ledgerAvailable) hints.push("入料紀錄尚未接上");
    if (data.ledgerAvailable) hints.push("已入數量以後台確認的 KEY IN 為準");
    byId("parts-status").textContent = hints.join("。") + "。";
    if (!data.parts.length) {
      emptyRow(byId("parts-rows"), 5, "目前沒有可顯示的 Parts");
      return;
    }
    const fragment = document.createDocumentFragment();
    for (const part of data.parts) {
      const row = element("tr");
      for (const value of [part.category || "—", part.item, part.expected ?? "—", part.received ?? "—"]) {
        row.insertCell().textContent = value;
      }
      if (part.partNumber) row.cells[1].append(element("div", part.partNumber, "machine-note"));
      row.insertCell().append(element("span", partsLabels[part.status] || "待核對", "parts-state " + part.status));
      fragment.append(row);
    }
    byId("parts-rows").replaceChildren(fragment);
  }

  async function loadParts(detail) {
    if (detail.partsRequest) return;
    const controller = new AbortController();
    detail.partsRequest = controller;
    byId("parts-status").textContent = "正在讀取設備 Parts 清單…";
    try {
      const data = await request("parts", { machine: detail.machine.machine }, controller);
      if (selected !== detail) return;
      if (!Array.isArray(data.parts)) throw new Error("設備 Parts 清單回應不完整");
      renderParts(data);
      detail.partsLoaded = true;
    } catch (error) {
      if (selected !== detail) return;
      const problem = controller.signal.aborted ? "讀取逾時" : error.message;
      byId("parts-status").textContent = problem + "。請按「更新履歷」重試。";
    } finally {
      detail.partsRequest = null;
    }
  }

  function logItem(event) {
    const paragraph = element("li");
    const header = element("div", undefined, "event-header");
    const inbound = event.direction === "inbound";
    const stamp = element("time", eventTime.format(new Date(event.at)));
    stamp.dateTime = event.at;
    header.append(element("strong", inbound ? "入料" : "領料"), stamp);
    paragraph.append(header);
    if (event.item || event.quantity != null) {
      paragraph.append(element("p", [event.item, event.quantity == null ? "" : `數量 ${event.quantity}`].filter(Boolean).join(" · ")));
    }
    const actor = inbound
      ? "入料 KEY IN 人員 " + (event.enteredBy || "未填")
      : "領料人 " + (event.takenBy || "未填") + " · 放行人 " + (event.releasedBy || "未填");
    paragraph.append(element("p", actor, "event-person"));
    const references = [event.partNumber, event.pallet && `P 單 ${event.pallet}`, event.box && `B 單 ${event.box}`, event.note].filter(Boolean);
    if (references.length) paragraph.append(element("p", references.join(" · "), "event-detail"));
    return paragraph;
  }

  async function loadLog(detail, append) {
    if (detail.logRequest || (append && !detail.before)) return;
    const controller = new AbortController();
    detail.logRequest = controller;
    byId("log-more").disabled = true;
    byId("log-status").textContent = "正在讀取設備日誌…";
    try {
      const data = await request("log", { machine: detail.machine.machine, before: append ? detail.before : null }, controller);
      if (selected !== detail) return;
      if (!Array.isArray(data.events)) throw new Error("設備日誌回應不完整");
      const items = data.events.map(logItem);
      if (append) byId("machine-events").append(...items);
      else byId("machine-events").replaceChildren(...items);
      const messages = [];
      if (!byId("machine-events").children.length) messages.push("目前沒有設備日誌");
      if (!data.ledgerAvailable) messages.push("入料紀錄尚未接上");
      if (!data.hasPickup) messages.push("尚無領料紀錄");
      byId("log-status").textContent = messages.length ? messages.join("。") + "。" : "時間依台灣時區顯示。";
      detail.before = data.nextBefore;
      detail.logLoaded = true;
      byId("log-more").hidden = !detail.before;
    } catch (error) {
      if (selected !== detail) return;
      const problem = controller.signal.aborted ? "讀取逾時" : error.message;
      byId("log-status").textContent = problem + (append ? "。請再按「載入更多」。" : "。請按「更新履歷」重試。");
    } finally {
      detail.logRequest = null;
      if (selected === detail) byId("log-more").disabled = false;
    }
  }

  function start() {
    const access = session();
    if (!access || account) return;
    account = access.active;
    byId("dafu-module").hidden = false;
    byId("show-machines").addEventListener("click", () => setView(false));
    byId("show-intake").addEventListener("click", () => setView(true));
    byId("machine-search").addEventListener("input", renderMachines);
    byId("refresh-machines").addEventListener("click", loadMachines);
    byId("back-to-machines").addEventListener("click", backToPlan);
    byId("refresh-resume").addEventListener("click", () => {
      if (selected?.activeTab === "parts") void loadParts(selected);
      if (selected?.activeTab === "log") void loadLog(selected, false);
    });
    byId("log-more").addEventListener("click", () => { if (selected) void loadLog(selected, true); });
    for (const tab of tabs) {
      const button = byId("tab-" + tab);
      button.addEventListener("click", () => setTab(tab));
      button.addEventListener("keydown", (event) => {
        const i = tabs.indexOf(tab);
        const step = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[event.key];
        if (step === undefined) return;
        event.preventDefault();
        const next = tabs[(step + tabs.length) % tabs.length];
        setTab(next);
        byId("tab-" + next).focus();
      });
    }
    void loadMachines();
  }

  window.addEventListener("ds-portal-authorized", start, { once: true });
  start();
})();
