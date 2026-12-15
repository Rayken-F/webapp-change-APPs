"use strict";

(function () {
  const byId = (id) => document.getElementById(id);
  const tabs = ["parts", "issues", "log"];
  const partsLabels = { sufficient: "充足", short: "短缺" };
  const dispatchLabels = { equipment: "設備出貨", parts: "單品出貨" };
  const pickupSelection = new Map();
  const eventTime = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
  let account = "";
  let plan;
  let selected;
  let listRequest;
  let listScroll = 0;
  let pickupMode = false;
  let pickupPending;
  let pickupSending = false;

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
    if (!intake && !selected) void loadMachines();
  }

  function shipmentStatus(row, kind) {
    return row.shipping?.[kind]?.status || "Processing";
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
    const manager = plan.canCompletePickup === true;
    byId("complete-pickup").hidden = !manager;
    byId("complete-pickup").disabled = pickupSending || !!pickupPending;
    byId("complete-pickup").setAttribute("aria-pressed", String(manager && pickupMode));
    byId("pickup-actions").hidden = !manager || !pickupMode;
    byId("pickup-status").hidden = !manager;
    const visible = new Map(candidates.map(row => [row.machine, row.shipping]));
    for (const [key, entry] of pickupSelection) {
      const lane = visible.get(entry.machine)?.[entry.kind];
      if (lane?.status !== "Ready" || lane.revision !== entry.revision) pickupSelection.delete(key);
    }
    renderPickupCount();
    if (!candidates.length) {
      emptyRow(body, 6, needle ? "沒有符合的機台" : "生產計畫目前沒有機台");
      return;
    }
    const fragment = document.createDocumentFragment();
    for (const machine of candidates) {
      const row = element("tr");
      const trigger = element("button", machine.machine, "machine-link");
      trigger.type = "button";
      trigger.dataset.machine = machine.machine;
      trigger.addEventListener("click", () => openResume(machine));
      row.insertCell().append(trigger);
      for (const value of [machine.model, machine.startDate, machine.deliveryDate]) {
        row.insertCell().textContent = value || "未填";
      }
      for (const kind of Object.keys(dispatchLabels)) {
        const cell = row.insertCell();
        cell.className = "machine-status-cell";
        const state = shipmentStatus(machine, kind);
        if (manager && pickupMode) {
          const box = element("input");
          box.type = "checkbox";
          box.setAttribute("aria-label", machine.machine + " " + dispatchLabels[kind] + " 提貨完成");
          const key = JSON.stringify([machine.machine, kind]);
          box.disabled = state !== "Ready" || pickupSending || !!pickupPending;
          box.checked = pickupPending?.selections?.some(row => code(row.machine) === code(machine.machine) && row.kind === kind)
            || pickupSelection.has(key);
          box.addEventListener("change", () => {
            if (box.checked) pickupSelection.set(key, { machine: machine.machine, kind, revision: machine.shipping[kind].revision });
            else pickupSelection.delete(key);
            renderPickupCount();
          });
          const label = element("label", undefined, "machine-check");
          label.append(box, element("span", state, "machine-status " + state.toLowerCase()));
          cell.append(label);
        } else {
          cell.append(element("span", state, "machine-status " + state.toLowerCase()));
        }
      }
      fragment.append(row);
    }
    body.replaceChildren(fragment);
  }

  async function loadMachines(force = false) {
    if (listRequest && force !== true) return;
    listRequest?.abort();
    const controller = new AbortController();
    listRequest = controller;
    byId("refresh-machines").disabled = true;
    byId("machine-list-status").textContent = "正在讀取生產計畫…";
    try {
      const data = await request("list", {}, controller);
      if (listRequest !== controller) return;
      if (!Array.isArray(data.machines)) throw new Error("機台清單回應不完整");
      plan = data;
      byId("machine-project").textContent = data.project || "";
      byId("machine-project").hidden = !data.project;
      renderMachines();
      const refreshed = data.machines.find(row => row.machine === selected?.machine.machine);
      if (refreshed) {
        selected.machine = refreshed;
        byId("resume-model").textContent = refreshed.model || "未填";
        renderOrders(refreshed.orders);
        renderShipmentForm(selected);
      }
    } catch (error) {
      if (listRequest !== controller) return;
      if (!plan) emptyRow(byId("machine-rows"), 6, "尚未載入機台清單");
      byId("machine-list-status").textContent =
        (controller.signal.aborted ? "讀取逾時" : error.message) + "。請按「更新清單」重試。";
    } finally {
      if (listRequest === controller) {
        byId("refresh-machines").disabled = false;
        listRequest = null;
      }
    }
  }

  function renderOrders(orders) {
    const groups = new Map();
    for (const order of orders) {
      const key = order.pallet || "未填";
      if (!groups.has(key)) groups.set(key, new Set());
      if (order.box) {
        const details = [dispatchLabels[order.kind], order.shared && "跟隨設備", order.item].filter(Boolean);
        groups.get(key).add(details.length ? `${order.box}（${details.join("・")}）` : order.box);
      }
    }
    if (!groups.size) groups.set("尚未建檔", new Set(["尚未建檔"]));
    const rows = [...groups].map(([pallet, boxes]) => {
      const row = element("div", undefined, "resume-order-row");
      row.append(element("span", pallet), element("span", [...boxes].join("、") || "尚未建檔"));
      return row;
    });
    byId("resume-order-pairs").replaceChildren(...rows);
  }

  function openResume(machine) {
    listScroll = window.scrollY;
    selected = { machine, activeTab: "parts", partsLoaded: false, logLoaded: false, before: null };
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
    byId("ship-panel").hidden = true;
    byId("ship-form").reset();
    shipMessage("");
    selected.shipmentPending = readPendingShipment(selected);
    if (selected.shipmentPending) {
      openShipment(selected.shipmentPending.kind || "parts");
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
    if (plan) renderMachines();
    window.scrollTo(0, listScroll);
    if (previous) {
      const trigger = Array.from(byId("machine-rows").querySelectorAll(".machine-link"))
        .find(button => button.dataset.machine === previous.machine.machine);
      (trigger || byId("machine-search")).focus({ preventScroll: true });
    }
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
    const dispatchLabel = dispatchLabels[event.kind];
    const title = event.direction === "prepare" ? dispatchLabel + "備妥" :
      event.direction === "complete" ? dispatchLabel + "提貨完成" : inbound ? "入料" : "領料";
    header.append(element("strong", title), stamp);
    paragraph.append(header);
    if (event.item || event.quantity != null) {
      paragraph.append(element("p", [event.item, event.quantity == null ? "" : `數量 ${event.quantity}`].filter(Boolean).join(" · ")));
    }
    const actor = event.direction === "complete" ? "確認人 " + event.releasedBy :
      event.direction === "prepare" ? "登錄人 " + event.releasedBy + (event.takenBy ? " · 領料人 " + event.takenBy : "") : inbound
      ? "入料 KEY IN 人員 " + (event.enteredBy || "未填")
      : "領料人 " + (event.takenBy || "未填") + " · 放行人 " + (event.releasedBy || "未填");
    paragraph.append(element("p", actor, "event-person"));
    const drawing = [event.fabrication, event.tracking].filter(Boolean).join("~");
    const references = [event.partNumber, drawing, event.pallet && `P 單 ${event.pallet}`,
      event.box && `B 單 ${event.box.replaceAll("\n", "、")}`, event.shared && "跟隨設備出貨", event.note].filter(Boolean);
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

  function readSaved(key) {
    try {
      return JSON.parse(localStorage.getItem(key));
    } catch {
      return null;
    }
  }

  function readPendingShipment(detail) {
    return readSaved(shipmentKey(detail));
  }

  function shipMessage(message, error = false) {
    const status = byId("ship-status");
    status.textContent = message;
    status.dataset.error = error;
  }

  function pickupMessage(message, error = false) {
    const status = byId("pickup-status");
    status.textContent = message;
    status.dataset.error = error;
  }

  function shipPartKey({ item, partNumber, fabrication = "", tracking = "" }) {
    return JSON.stringify([item, partNumber, fabrication, tracking]);
  }

  function openShipment(kind) {
    const detail = selected;
    if (!detail) return;
    detail.shipKind = detail.shipmentPending?.kind || (detail.shipmentPending ? "parts" : kind);
    byId("ship-form").reset();
    byId("ship-panel").hidden = false;
    byId("ship-stock-fields").open = !!detail.shipmentPending?.stock || (detail.shipmentPending && !detail.shipmentPending.action);
    shipMessage("");
    renderShipmentForm(detail);
    const target = detail.shipmentPending ? byId("ship-save") : byId("ship-pallet");
    target.focus();
  }

  function closeShipment() {
    if (!selected) return;
    byId("ship-panel").hidden = true;
    renderShipmentForm(selected);
    byId("ship-" + selected.shipKind).focus();
  }

  function renderShipmentForm(detail) {
    const pending = detail.shipmentPending;
    const kind = detail.shipKind;
    const reuse = code(detail.machine.model) === "流用";
    const panel = byId("ship-panel");
    if (reuse && kind === "equipment" && !pending) panel.hidden = true;
    const open = !panel.hidden;
    for (const lane of Object.keys(dispatchLabels)) {
      const button = byId("ship-" + lane);
      const pendingKind = pending?.kind || "parts";
      button.hidden = reuse && lane === "equipment";
      button.disabled = button.hidden || (pending ? lane !== pendingKind : !plan?.dispatchAvailable || shipmentStatus(detail.machine, lane) === "Delivery");
      button.setAttribute("aria-expanded", String(!button.hidden && open && kind === lane));
    }
    if (!open) return;
    byId("ship-title").textContent = dispatchLabels[kind];
    const oldPending = pending && !pending.action;
    const locked = !!pending || detail.shipmentSending;
    const shared = byId("ship-shared");
    const pallet = byId("ship-pallet");
    const equipmentPallet = byId("ship-equipment-pallet");
    const boxes = byId("ship-boxes");
    const equipment = detail.machine.shipping?.equipment;
    const pallets = equipment?.status === "Ready" ? [...new Set(equipment.orders.map(order => order.pallet))] : [];
    if (pending?.shared && !pallets.includes(pending.pallet)) pallets.push(pending.pallet);
    const previousPallet = pending?.shared ? pending.pallet : equipmentPallet.value;
    equipmentPallet.replaceChildren(new Option("選擇設備 P 單", ""), ...pallets.map(value => new Option(value,value)));
    equipmentPallet.value = pallets.includes(previousPallet) ? previousPallet : "";
    if (pending?.action) {
      shared.checked = pending.shared;
      pallet.value = pending.pallet;
      boxes.value = pending.boxes.join("、");
    }
    byId("ship-shared-label").hidden = kind !== "parts" || !!oldPending;
    const usesEquipment = kind === "parts" && shared.checked;
    shared.disabled = locked || kind !== "parts";
    pallet.parentElement.hidden = usesEquipment || !!oldPending;
    pallet.disabled = locked || usesEquipment;
    byId("ship-equipment-pallet-wrap").hidden = !usesEquipment;
    equipmentPallet.disabled = locked || !usesEquipment;
    boxes.parentElement.hidden = !!oldPending;
    boxes.disabled = locked;

    const stock = oldPending ? pending : pending?.stock;
    const select = byId("ship-part");
    const previous = stock ? shipPartKey(stock) : select.value;
    const choices = new Map((detail.stock?.parts || [])
      .filter(part => part.partNumber && part.available > 0)
      .map(part => [shipPartKey(part), part]));
    if (stock && !choices.has(previous)) choices.set(previous, stock);
    detail.shipParts = choices;
    select.replaceChildren(new Option("請選部品", ""));
    for (const [key, part] of choices) {
      const drawing = [part.fabrication, part.tracking].filter(Boolean).join("~");
      const label = [part.item, part.partNumber, drawing, part.available != null && `庫存 ${part.available}`].filter(Boolean);
      select.add(new Option(label.join(" · "), key));
    }
    select.value = choices.has(previous) ? previous : "";
    const hasStockPart = !!select.value;
    select.disabled = locked || !choices.size;
    for (const id of ["ship-quantity", "ship-by"]) {
      byId(id).disabled = locked || !hasStockPart;
      byId(id).required = hasStockPart;
    }
    if (stock) {
      byId("ship-quantity").value = stock.quantity;
      byId("ship-by").value = stock.takenBy;
    }
    byId("ship-save").disabled = detail.shipmentSending || (!pending && (!plan?.dispatchAvailable ||
      shipmentStatus(detail.machine, kind) === "Delivery" || (usesEquipment && !pallets.length)));
    byId("ship-save").textContent = pending ? "重送此筆出貨" : "送出" + dispatchLabels[kind];
    if (!pending && usesEquipment && !pallets.length) shipMessage("請先送出設備出貨，才可沿用設備 P 單");
  }

  async function sendStored(key, payload, onPending) {
    const execute = async () => {
      const existing = readSaved(key);
      const work = existing || payload;
      localStorage.setItem(key, JSON.stringify(work));
      onPending(work);
      if (existing && payload.id !== existing.id) throw new Error("此裝置另有一筆作業尚未確認");
      const access = session();
      if (access?.active !== account) throw new Error("請重新登入 DS 工作台");
      const method = work.action ? "saveDafuDispatch" : "saveDafuShipment";
      if (typeof access.bridge[method] !== "function") throw new Error("請重開新版 DS 工作台");
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      let result;
      try {
        result = await access.bridge[method](account, work, controller.signal);
      } finally {
        clearTimeout(timer);
      }
      if (result.state !== "error" && (result.state !== "synced" || result.id !== work.id || !result.shippedAt)) {
        throw new Error("出貨回執不完整");
      }
      localStorage.removeItem(key);
      onPending(null);
      if (result.state === "synced") {
        try { localStorage.setItem("ds-dafu-stock-update", work.id); } catch {}
      }
      return result;
    };
    return navigator.locks ? navigator.locks.request(key, execute) : execute();
  }

  async function ship(event) {
    event.preventDefault();
    const detail = selected;
    if (!detail || detail.shipmentSending) return;
    let draft = detail.shipmentPending;
    if (!draft) {
      const kind = detail.shipKind;
      const shared = kind === "parts" && byId("ship-shared").checked;
      const pallet = byId(shared ? "ship-equipment-pallet" : "ship-pallet").value.trim();
      const boxes = byId("ship-boxes").value.trim().split(/[\s,，、;；]+/).filter(Boolean);
      const validOrder = value => /^[A-Za-z0-9][A-Za-z0-9_.\/-]{0,79}$/.test(value);
      if (!validOrder(pallet) || !boxes.length || boxes.length > 30 || boxes.some(box => !validOrder(box))) {
        shipMessage("請輸入有效的 P 單和 1 至 30 張 B 單", true);
        return;
      }
      const part = detail.shipParts.get(byId("ship-part").value);
      let stock = null;
      if (part) {
        const quantity = Number(byId("ship-quantity").value);
        const takenBy = byId("ship-by").value.trim();
        if (!takenBy || !Number.isSafeInteger(quantity) || quantity <= 0 || quantity > part.available) {
          shipMessage("請填寫領料人，出貨數量不可超過庫存", true);
          return;
        }
        const { item, partNumber, fabrication, tracking } = part;
        stock = { item, partNumber, fabrication, tracking, quantity, takenBy };
      }
      draft = { id: crypto.randomUUID(), action: "prepare", machine: detail.machine.machine, kind, shared, pallet, boxes, stock };
    }
    detail.shipmentSending = true;
    renderShipmentForm(detail);
    shipMessage("正在等候出貨確認…");
    try {
      const result = await sendStored(shipmentKey(detail), draft, pending => {
        detail.shipmentPending = pending;
        if (selected === detail) renderShipmentForm(detail);
      });
      if (result.state === "synced") detail.logLoaded = false;
      if (selected === detail) {
        if (result.state === "synced") {
          byId("ship-form").reset();
          byId("ship-stock-fields").open = false;
        }
        shipMessage(result.state === "error" ? result.message : draft.action
          ? dispatchLabels[draft.kind] + "已備妥（Ready）" : "出貨已確認，已扣除庫存", result.state === "error");
        if (detail.activeTab === "log") void loadLog(detail, false);
        if (detail.activeTab === "parts" || draft.stock) void loadParts(detail, true);
      }
      void loadMachines(true);
    } catch (error) {
      if (selected === detail) shipMessage(detail.shipmentPending
        ? (error.name === "AbortError" ? "確認逾時" : error.message) + "。請重送此筆出貨。"
        : "本機無法保留出貨資料，請確認瀏覽器允許儲存", true);
    } finally {
      detail.shipmentSending = false;
      if (selected === detail) renderShipmentForm(detail);
    }
  }

  function pickupKey() {
    return "ds-dafu-pickup:" + account;
  }

  function renderPickupCount() {
    const count = pickupPending?.selections?.length || pickupSelection.size;
    byId("pickup-selection").textContent = `已選 ${count} 項`;
    byId("confirm-pickup").disabled = pickupSending || !count;
    byId("confirm-pickup").textContent = pickupPending ? "重送提貨確認" : "確認交付";
  }

  function togglePickup() {
    if (!plan?.canCompletePickup || pickupPending || pickupSending) return;
    pickupMode = !pickupMode;
    if (!pickupMode) pickupSelection.clear();
    pickupMessage("");
    renderMachines();
  }

  async function completePickup() {
    if (!plan?.canCompletePickup || pickupSending || (!pickupPending && !pickupSelection.size)) return;
    const draft = pickupPending || { id: crypto.randomUUID(), action: "complete", selections: [...pickupSelection.values()] };
    pickupSending = true;
    renderMachines();
    pickupMessage("正在確認已勾選的交付項目…");
    try {
      const result = await sendStored(pickupKey(), draft, pending => {
        pickupPending = pending;
        renderMachines();
      });
      pickupSelection.clear();
      if (result.state === "synced") pickupMode = false;
      pickupMessage(result.state === "synced" ? `已確認 ${draft.selections.length} 項交付（Delivery）` : result.message, result.state === "error");
      await loadMachines(true);
    } catch (error) {
      pickupMessage(pickupPending ? (error.name === "AbortError" ? "確認逾時" : error.message) + "。請重送提貨確認。"
        : "本機無法保留提貨資料，請確認瀏覽器允許儲存", true);
    } finally {
      pickupSending = false;
      renderMachines();
    }
  }

  function start() {
    const access = session();
    if (!access || account) return;
    account = access.active;
    pickupPending = readSaved(pickupKey());
    pickupMode = !!pickupPending;
    if (pickupPending) pickupMessage("有一筆提貨作業尚未確認，請重送提貨確認");
    byId("dafu-module").hidden = false;
    byId("show-machines").addEventListener("click", () => setView(false));
    byId("show-intake").addEventListener("click", () => setView(true));
    byId("machine-search").addEventListener("input", renderMachines);
    byId("refresh-machines").addEventListener("click", loadMachines);
    byId("back-to-machines").addEventListener("click", backToPlan);
    byId("ship-form").addEventListener("submit", ship);
    for (const kind of Object.keys(dispatchLabels)) byId("ship-" + kind).addEventListener("click", () => openShipment(kind));
    byId("ship-close").addEventListener("click", closeShipment);
    for (const id of ["ship-shared", "ship-part"]) byId(id).addEventListener("change", () => {
      if (!selected) return;
      shipMessage("");
      renderShipmentForm(selected);
    });
    byId("complete-pickup").addEventListener("click", togglePickup);
    byId("confirm-pickup").addEventListener("click", completePickup);
    const refreshVisibleParts = () => {
      if (document.hidden || byId("machine-browser").hidden) return;
      if (selected?.activeTab === "parts") void loadParts(selected);
      void loadMachines();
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
