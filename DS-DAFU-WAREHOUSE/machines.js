"use strict";

(function () {
  const byId = (id) => document.getElementById(id);
  const tabs = ["parts", "issues", "log"];
  const partsLabels = { sufficient: "充足", short: "短缺" };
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
    if (!intake && selected?.activeTab === "parts") void loadParts(selected);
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
    byId("ship-panel").open = false;
    byId("ship-form").reset();
    shipMessage("");
    selected.shipmentPending = readPendingShipment(selected);
    if (selected.shipmentPending) {
      byId("ship-panel").open = true;
      shipMessage("有一筆出貨尚未確認，請重送同一筆");
    }
    renderShipmentForm(selected);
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
    if (tab === "parts") void loadParts(selected);
    if (tab === "log" && !selected.logLoaded) void loadLog(selected, false);
  }

  function renderParts(data) {
    const hints = [];
    if (!data.planAvailable) hints.push("尚未建立此機台的 Parts 清單");
    if (!data.ledgerAvailable) hints.push("入料或出貨紀錄尚未接上");
    else if (!data.parts.every(part => Object.hasOwn(part, "available"))) hints.push("後台尚未支援庫存餘量");
    else if (data.planAvailable) {
      hints.push("剩餘庫存依已確認的入料與出貨計算，同料號各機台共用");
      if (data.parts.some(part => !part.status)) hints.push("有明細缺少需求量或庫存紀錄待核對");
    }
    byId("parts-status").textContent = hints.join("。") + "。";
    if (!data.parts.length) {
      emptyRow(byId("parts-rows"), 8, "目前沒有可顯示的 Parts");
      return;
    }
    const fragment = document.createDocumentFragment();
    for (const part of data.parts) {
      const row = element("tr");
      for (const value of [
        part.category || "—", part.item, part.partNumber || "—", part.fabrication || "—",
        part.tracking || "—", part.expected ?? "—", part.available ?? "—",
      ]) {
        row.insertCell().textContent = value;
      }
      const label = partsLabels[part.status];
      const state = row.insertCell();
      if (label) state.append(element("span", label, "parts-state " + part.status));
      else state.textContent = "—";
      fragment.append(row);
    }
    byId("parts-rows").replaceChildren(fragment);
  }

  async function loadParts(detail, refreshAfterShipment = false) {
    if (detail.partsRequest && !refreshAfterShipment) return;
    detail.partsRequest?.abort();
    const controller = new AbortController();
    detail.partsRequest = controller;
    if (!detail.partsLoaded) byId("parts-status").textContent = "正在讀取設備 Parts 清單…";
    try {
      const data = await request("parts", { machine: detail.machine.machine }, controller);
      if (selected !== detail || detail.partsRequest !== controller) return;
      if (!Array.isArray(data.parts)) throw new Error("設備 Parts 清單回應不完整");
      renderParts(data);
      detail.partsLoaded = true;
      detail.stock = data;
      renderShipmentForm(detail);
    } catch (error) {
      if (selected !== detail || detail.partsRequest !== controller) return;
      const problem = controller.signal.aborted ? "讀取逾時" : error.message;
      byId("parts-status").textContent = problem + "。請按「更新履歷」重試。";
    } finally {
      if (detail.partsRequest === controller) detail.partsRequest = null;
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
    const drawing = [event.fabrication, event.tracking].filter(Boolean).join("~");
    const references = [event.partNumber, drawing, event.pallet && `P 單 ${event.pallet}`, event.box && `B 單 ${event.box}`, event.note].filter(Boolean);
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

  function shipmentKey(detail) {
    return "ds-dafu-shipment:" + JSON.stringify([account, detail.machine.machine]);
  }

  function readPendingShipment(detail) {
    try {
      return JSON.parse(localStorage.getItem(shipmentKey(detail)));
    } catch {
      return null;
    }
  }

  function shipMessage(message, error = false) {
    const status = byId("ship-status");
    status.textContent = message;
    status.dataset.error = error;
  }

  function shipPartKey({ item, partNumber, fabrication = "", tracking = "" }) {
    return JSON.stringify([item, partNumber, fabrication, tracking]);
  }

  function renderShipmentForm(detail) {
    const pending = detail.shipmentPending;
    const panel = byId("ship-panel");
    panel.hidden = !pending && !detail.stock?.shippingEnabled;
    const select = byId("ship-part");
    const previous = pending ? shipPartKey(pending) : select.value;
    const choices = new Map((detail.stock?.parts || [])
      .filter(part => part.partNumber && part.available > 0)
      .map(part => [shipPartKey(part), part]));
    if (pending && !choices.has(previous)) choices.set(previous, pending);
    detail.shipParts = choices;
    select.replaceChildren(new Option("請選出貨部品", ""));
    for (const [key, part] of choices) {
      const drawing = [part.fabrication, part.tracking].filter(Boolean).join("~");
      const label = [part.item, part.partNumber, drawing, part.available != null && `庫存 ${part.available}`].filter(Boolean);
      select.add(new Option(label.join(" · "), key));
    }
    select.value = choices.has(previous) ? previous : "";
    const locked = !!pending || detail.shipmentSending || !choices.size;
    for (const id of ["ship-part", "ship-quantity", "ship-by"]) byId(id).disabled = locked;
    if (pending) {
      byId("ship-quantity").value = pending.quantity;
      byId("ship-by").value = pending.takenBy;
    }
    byId("ship-save").disabled = detail.shipmentSending || !choices.size;
    byId("ship-save").textContent = pending ? "重送此筆出貨" : "確認出貨";
  }

  async function submitShipment(detail, draft) {
    const key = shipmentKey(detail);
    const saved = readPendingShipment(detail);
    const pending = saved || detail.shipmentPending || draft;
    if (!pending) return;
    localStorage.setItem(key, JSON.stringify(pending));
    detail.shipmentPending = pending;
    if (selected === detail) renderShipmentForm(detail);
    if (saved && draft && saved.id !== draft.id) throw new Error("這台機器已有另一筆出貨等待確認");
    const access = session();
    if (access?.active !== account || typeof access.bridge.saveDafuShipment !== "function") {
      throw new Error("請重新登入 DS 工作台以送出出貨");
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    let result;
    try {
      result = await access.bridge.saveDafuShipment(account, pending, controller.signal);
    } finally {
      clearTimeout(timer);
    }
    if (result.state !== "error" && (result.state !== "synced" || result.id !== pending.id || !result.shippedAt)) {
      throw new Error("出貨回執不完整");
    }
    localStorage.removeItem(key);
    detail.shipmentPending = null;
    if (result.state === "synced") {
      detail.logLoaded = false;
      try { localStorage.setItem("ds-dafu-stock-update", pending.id); } catch {}
    }
    if (selected !== detail) return;
    if (result.state === "synced") byId("ship-form").reset();
    shipMessage(result.state === "synced" ? "出貨已確認，已扣除庫存" : result.message, result.state === "error");
    void loadParts(detail, true);
  }

  async function ship(event) {
    event.preventDefault();
    const detail = selected;
    if (!detail || detail.shipmentSending) return;
    let draft;
    if (!detail.shipmentPending) {
      const part = detail.shipParts.get(byId("ship-part").value);
      const quantity = Number(byId("ship-quantity").value);
      const takenBy = byId("ship-by").value.trim();
      if (!part || !takenBy || !Number.isSafeInteger(quantity) || quantity <= 0 || quantity > part.available) {
        shipMessage("請選擇部品、填寫領料人，出貨數量不可超過庫存", true);
        return;
      }
      const { item, partNumber, fabrication, tracking } = part;
      draft = { id: crypto.randomUUID(), machine: detail.machine.machine, item, partNumber, fabrication, tracking, quantity, takenBy };
    }
    detail.shipmentSending = true;
    renderShipmentForm(detail);
    shipMessage("正在等候出貨確認…");
    try {
      if (navigator.locks) await navigator.locks.request(shipmentKey(detail), () => submitShipment(detail, draft));
      else await submitShipment(detail, draft);
    } catch (error) {
      if (selected === detail) shipMessage(detail.shipmentPending
        ? (error.name === "AbortError" ? "確認逾時" : error.message) + "。這筆已保留，請按「重送此筆出貨」。"
        : "本機無法保留出貨資料，請確認瀏覽器允許儲存", true);
    } finally {
      detail.shipmentSending = false;
      if (selected === detail) renderShipmentForm(detail);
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
    byId("ship-form").addEventListener("submit", ship);
    const refreshVisibleParts = () => {
      if (!document.hidden && !byId("machine-browser").hidden && selected?.activeTab === "parts") void loadParts(selected);
    };
    document.addEventListener("visibilitychange", refreshVisibleParts);
    window.addEventListener("storage", event => { if (event.key === "ds-dafu-stock-update") refreshVisibleParts(); });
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
