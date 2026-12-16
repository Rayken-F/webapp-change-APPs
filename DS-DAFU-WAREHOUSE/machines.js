"use strict";

(function () {
  const byId = (id) => document.getElementById(id);
  const tabs = ["parts", "issues", "log"];
  const views = { machines: "machine-browser", intake: "intake-view", issues: "issue-view", inventory: "inventory-view" };
  const partsLabels = { sufficient: "充足", short: "短缺" };
  const dispatchLabels = { equipment: "設備出貨", parts: "單品出貨" };
  const pickupSelection = new Map();
  const eventTime = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  });
  let account = "";
  let plan;
  let selected;
  let listRequest;
  let listScroll = 0;
  let activeView = "machines";
  let issueWorkbench;
  let inventoryView;
  let pickupMode = false;
  let pickupPending;
  let pickupSending = false;
  let pickupReview;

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
    return { active, bridge, user: context.profile.user };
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

  function setView(view, machine) {
    if (activeView === "machines" && view !== "machines" && !selected) listScroll = window.scrollY;
    activeView = view;
    for (const [key, id] of Object.entries(views)) {
      byId(id).hidden = key !== view;
      byId("show-" + key).setAttribute("aria-pressed", String(key === view));
    }
    window.scrollTo(0, view === "machines" && !selected ? listScroll : 0);
    if (view === "intake" && !byId("warehouse").hidden && !byId("barcode").readOnly) {
      byId("barcode").focus({ preventScroll: true });
    }
    if (view === "issues") {
      issueWorkbench.open(machine);
      void loadMachines();
    }
    if (view === "inventory") inventoryView.open();
    if (view === "machines") {
      if (selected?.activeTab === "parts") void loadParts(selected);
      if (selected?.activeTab === "log") void loadLog(selected, false);
      if (selected?.activeTab === "issues") issueWorkbench.showResume(selected.machine.machine);
      if (!selected) void loadMachines();
    }
  }

  function isReuseModel(model) {
    return code(model) === "流用";
  }

  function renderMachineModel(target, model) {
    target.textContent = model || "未填";
    target.classList.toggle("machine-model-reused", isReuseModel(model));
  }

  function shipmentStatus(row, kind) {
    if (kind === "equipment" && isReuseModel(row.model)) return "None";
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
    byId("pickup-switch").hidden = !manager;
    byId("pickup-hint").hidden = !pickupMode || !!pickupPending || pickupSending;
    byId("complete-pickup").disabled = pickupSending || !!pickupPending;
    byId("complete-pickup").setAttribute("aria-pressed", String(manager && pickupMode));
    byId("pickup-status").hidden = !manager;
    if (!manager && byId("pickup-review").open) byId("pickup-review").close();
    const visible = new Map(candidates.map(row => [row.machine, row]));
    for (const [key, entry] of pickupSelection) {
      const row = visible.get(entry.machine);
      if (!row || shipmentStatus(row, entry.kind) !== "Ready" || row.shipping?.[entry.kind]?.revision !== entry.revision) {
        pickupSelection.delete(key);
      }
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
      renderMachineModel(row.insertCell(), machine.model);
      for (const value of [machine.startDate, machine.deliveryDate]) {
        row.insertCell().textContent = value || "未填";
      }
      for (const kind of Object.keys(dispatchLabels)) {
        const cell = row.insertCell();
        cell.className = "machine-status-cell";
        const state = shipmentStatus(machine, kind);
        if (manager && pickupMode && state !== "None") {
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
      issueWorkbench.updateMachines();
      byId("machine-project").textContent = data.project || "";
      byId("machine-project").hidden = !data.project;
      renderMachines();
      const refreshed = data.machines.find(row => row.machine === selected?.machine.machine);
      if (refreshed) {
        selected.machine = refreshed;
        renderMachineModel(byId("resume-model"), refreshed.model);
        renderOrders(refreshed.orders);
        if (selected.shipmentRefreshNeeded && !selected.shipmentPending) {
          selected.shipmentRefreshNeeded = false;
          if (!byId("ship-panel").hidden) fillShipment(selected);
        }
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
    const groups = { equipment: new Map(), parts: new Map() };
    for (const order of orders) {
      const kind = order.kind === "parts" ? "parts" : "equipment";
      const pallets = groups[kind];
      const key = order.pallet || "未填";
      if (!pallets.has(key)) pallets.set(key, { shared: false, boxes: new Set() });
      const group = pallets.get(key);
      group.shared ||= kind === "parts" && order.shared === true;
      if (order.box) {
        group.boxes.add(order.item ? `${order.box}（${order.item}）` : order.box);
      }
    }
    for (const [kind, pallets] of Object.entries(groups)) {
      const hasBoxes = [...pallets.values()].some(row => row.boxes.size > 0);
      byId(`resume-${kind}-order-group`).dataset.hasBoxes = String(hasBoxes);
      byId(`resume-${kind}-box-heading`).hidden = !hasBoxes;
      const rows = [...pallets].map(([pallet, { shared, boxes }]) => {
        const row = element("div", undefined, "resume-order-row");
        row.append(element("span", shared ? `${pallet}（跟隨設備出貨）` : pallet));
        if (hasBoxes) row.append(element("span", [...boxes].join("、") || "—"));
        return row;
      });
      if (!rows.length) rows.push(element("p", "尚未建檔", "machine-note"));
      byId(`resume-${kind}-orders`).replaceChildren(...rows);
    }
  }

  function openResume(machine) {
    listScroll = window.scrollY;
    selected = { machine, activeTab: "parts", partsLoaded: false, before: null };
    byId("resume-machine").textContent = machine.machine;
    renderMachineModel(byId("resume-model"), machine.model);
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
    if (tab === "issues") issueWorkbench.showResume(selected.machine.machine);
    if (tab === "log") void loadLog(selected, false);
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
    if (event.direction === "issue") {
      header.append(element("strong", event.issueAction + " · " + event.issueId), stamp);
      paragraph.append(header, element("p", event.issueType, "event-detail"), element("p", event.actor, "event-person"));
      return paragraph;
    }
    const dispatchLabel = dispatchLabels[event.kind];
    const dispatchTitles = {
      prepare: dispatchLabel + "備妥（Ready）", complete: dispatchLabel + "提貨完成（Delivery）",
      update: "變更" + dispatchLabel, cancel: "取消" + dispatchLabel,
    };
    const title = dispatchTitles[event.direction] || (inbound ? "入料" : "領料");
    header.append(element("strong", title), stamp);
    paragraph.append(header);
    if (event.item || event.quantity != null) {
      paragraph.append(element("p", [event.item, event.quantity == null ? "" : `數量 ${event.quantity} ${event.unit || ""}`.trim()].filter(Boolean).join(" · ")));
    }
    const actor = event.direction === "complete" ? "確認人 " + event.releasedBy :
      dispatchLabel ? "登錄人 " + event.releasedBy + (event.takenBy ? " · 領料人 " + event.takenBy : "") : inbound
      ? "入料 KEY IN 人員 " + (event.enteredBy || "未填")
      : "領料人 " + (event.takenBy || "未填") + " · 放行人 " + (event.releasedBy || "未填");
    paragraph.append(element("p", actor, "event-person"));
    const drawing = [event.fabrication, event.tracking].filter(Boolean).join("~");
    const references = [event.partNumber, drawing, event.barcode && `條碼 ${event.barcode}`,
      event.purchaseOrder && `採購單 ${event.purchaseOrder}${event.purchaseLine ? `／${event.purchaseLine}` : ""}`, event.note].filter(Boolean);
    if (references.length) paragraph.append(element("p", references.join(" · "), "event-detail"));
    if (inbound && event.confirmedAt && event.confirmedAt !== event.at) {
      paragraph.append(element("p", "後台確認時間 " + eventTime.format(new Date(event.confirmedAt)), "event-detail"));
    }
    if (event.direction === "update" && event.previousPallet !== event.pallet) {
      paragraph.append(element("p", "原 P 單 " + event.previousPallet, "event-detail"));
    }
    const orders = event.orders || (event.pallet || event.box || event.shared ? [event] : []);
    const groups = new Map();
    for (const { pallet, box, shared } of orders) {
      const key = JSON.stringify([pallet, !!shared]);
      if (!groups.has(key)) groups.set(key, { pallet, shared, boxes: new Set() });
      if (box) box.split("\n").forEach(value => groups.get(key).boxes.add(value));
    }
    for (const { pallet, shared, boxes } of groups.values()) {
      const words = [pallet && `P 單 ${pallet}`, boxes.size && `B 單 ${[...boxes].join("、")}`, shared && "跟隨設備出貨"].filter(Boolean);
      if (words.length) paragraph.append(element("p", words.join(" · "), "event-detail"));
    }
    return paragraph;
  }

  async function loadLog(detail, append, force = false) {
    if ((detail.logRequest && !force) || (append && !detail.before)) return;
    detail.logRequest?.abort();
    const controller = new AbortController();
    detail.logRequest = controller;
    byId("log-more").disabled = true;
    byId("log-status").textContent = "正在讀取設備日誌…";
    try {
      const data = await request("log", { machine: detail.machine.machine, before: append ? detail.before : null }, controller);
      if (selected !== detail || detail.logRequest !== controller) return;
      if (!Array.isArray(data.events)) throw new Error("設備日誌回應不完整");
      const items = data.events.map(logItem);
      if (append) byId("machine-events").append(...items);
      else byId("machine-events").replaceChildren(...items);
      const messages = [];
      if (!byId("machine-events").children.length) messages.push("目前沒有設備日誌");
      if (!data.ledgerAvailable) messages.push("入料紀錄尚未接上");
      byId("log-status").textContent = messages.length ? messages.join("。") + "。" : "時間依台灣時區顯示。";
      detail.before = data.nextBefore;
      byId("log-more").hidden = !detail.before;
    } catch (error) {
      if (selected !== detail || detail.logRequest !== controller) return;
      const problem = controller.signal.aborted ? "讀取逾時" : error.message;
      byId("log-status").textContent = problem + (append ? "。請再按「載入更多」。" : "。請按「更新履歷」重試。");
    } finally {
      if (detail.logRequest === controller) {
        detail.logRequest = null;
        if (selected === detail) byId("log-more").disabled = false;
      }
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

  function openShipment(kind) {
    const detail = selected;
    if (!detail) return;
    detail.shipKind = detail.shipmentPending?.kind || (detail.shipmentPending ? "parts" : kind);
    fillShipment(detail);
    byId("ship-panel").hidden = false;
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

  function fillShipment(detail) {
    byId("ship-form").reset();
    detail.shipEdit = null;
    const kind = detail.shipKind;
    const lane = detail.machine.shipping?.[kind];
    if (detail.shipmentPending || lane?.status !== "Ready" || !lane.orders?.length) return;
    const pallets = [...new Set(lane.orders.map(order => order.pallet))];
    const picker = byId("ship-existing");
    picker.replaceChildren(...pallets.map(pallet => {
      const option = element("option", pallet);
      option.value = pallet;
      return option;
    }));
    picker.value = pallets.at(-1);
    detail.shipEdit = { revision: lane.revision, pallets, previousPallet: picker.value };
    selectShipment(detail);
  }

  function selectShipment(detail) {
    const edit = detail?.shipEdit;
    if (!edit || detail.machine.shipping?.[detail.shipKind]?.revision !== edit.revision) return;
    edit.previousPallet = byId("ship-existing").value;
    const orders = detail.machine.shipping[detail.shipKind].orders.filter(order => order.pallet === edit.previousPallet);
    byId("ship-pallet").value = edit.previousPallet;
    byId("ship-boxes").value = [...new Set(orders.map(order => order.box).filter(Boolean))].join("、");
    byId("ship-shared").checked = orders.some(order => order.shared);
  }

  function shipmentFormStale(detail) {
    return detail.shipEdit
      ? detail.machine.shipping?.[detail.shipKind]?.revision !== detail.shipEdit.revision
      : shipmentStatus(detail.machine, detail.shipKind) !== "Processing";
  }

  function renderShipmentForm(detail) {
    const pending = detail.shipmentPending;
    const kind = detail.shipKind;
    const reuse = shipmentStatus(detail.machine, "equipment") === "None";
    const panel = byId("ship-panel");
    if (reuse && kind === "equipment" && !pending) panel.hidden = true;
    const open = !panel.hidden;
    for (const lane of Object.keys(dispatchLabels)) {
      const button = byId("ship-" + lane);
      const state = shipmentStatus(detail.machine, lane);
      const editing = state === "Ready";
      button.hidden = reuse && lane === "equipment";
      button.textContent = (editing ? "變更" : "") + dispatchLabels[lane];
      button.disabled = button.hidden || (pending ? lane !== (pending.kind || "parts") :
        !plan?.dispatchAvailable || detail.shipmentRefreshNeeded || state === "Delivery" ||
        (editing && (!plan.dispatchChangesAvailable || !detail.machine.shipping[lane].orders?.length)));
      button.setAttribute("aria-expanded", String(!button.hidden && open && kind === lane));
    }
    if (!open) return;
    const edit = detail.shipEdit;
    const pendingCancel = pending?.action === "cancel";
    const editing = !!edit || pending?.action === "update" || pendingCancel;
    byId("ship-title").textContent = (editing ? "變更" : "") + dispatchLabels[kind];
    const oldPending = pending && !pending.action;
    const stale = !pending && !detail.shipmentRefreshNeeded && shipmentFormStale(detail);
    const locked = !!pending || detail.shipmentSending || detail.shipmentRefreshNeeded || stale;
    const shared = byId("ship-shared");
    const pallet = byId("ship-pallet");
    const boxes = byId("ship-boxes");
    if (pending?.action) {
      shared.checked = !!pending.shared;
      pallet.value = pending.pallet || pending.previousPallet || "";
      boxes.value = (pending.boxes || []).join("、");
    }
    byId("ship-existing-label").hidden = !(edit?.pallets.length > 1) || !!pending;
    byId("ship-existing").disabled = locked;
    byId("ship-shared-label").hidden = kind !== "parts" || !!oldPending || pendingCancel;
    byId("ship-shared-note").hidden = !shared.checked;
    shared.disabled = locked || kind !== "parts";
    pallet.parentElement.hidden = !!oldPending;
    boxes.parentElement.hidden = !!oldPending || pendingCancel;
    pallet.disabled = locked;
    boxes.disabled = locked;
    byId("ship-stale").hidden = !stale;

    const stock = oldPending ? pending : pending?.stock;
    const pendingStock = byId("ship-pending-stock");
    pendingStock.hidden = !stock;
    pendingStock.textContent = stock ? `先前待確認的出貨 · ${stock.item} · 數量 ${stock.quantity} · 領料人 ${stock.takenBy}` : "";
    byId("ship-save").disabled = detail.shipmentSending || (!pending && (locked || !plan?.dispatchAvailable));
    byId("ship-save").textContent = pendingCancel ? "重送取消出貨" : pending ? "重送此筆出貨" :
      edit ? "儲存變更" : "送出" + dispatchLabels[kind];
    byId("ship-cancel").hidden = !edit || !!pending;
    byId("ship-cancel").disabled = locked || !plan?.dispatchChangesAvailable;
  }

  function reviewShipmentCancellation() {
    const detail = selected;
    if (!detail?.shipEdit || byId("ship-cancel").disabled) return;
    const { previousPallet, revision } = detail.shipEdit;
    detail.shipCancelDraft = {
      id: crypto.randomUUID(), action: "cancel", machine: detail.machine.machine,
      kind: detail.shipKind, previousPallet, revision,
    };
    byId("ship-cancel-title").textContent = "取消" + dispatchLabels[detail.shipKind];
    byId("ship-cancel-note").textContent = `${detail.machine.machine} · P 單 ${previousPallet}。確認後會移除此 P 單的出貨登記。`;
    byId("ship-cancel-review").showModal();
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
    if (!detail || byId("ship-save").disabled) return;
    let draft = detail.shipmentPending;
    if (!draft) {
      const kind = detail.shipKind;
      const shared = kind === "parts" && byId("ship-shared").checked;
      const pallet = byId("ship-pallet").value.trim();
      const boxes = byId("ship-boxes").value.trim().split(/[\s,，、;；]+/).filter(Boolean);
      const validOrder = value => /^[A-Za-z0-9][A-Za-z0-9_.\/-]{0,79}$/.test(value);
      if (!validOrder(pallet)) {
        shipMessage("請輸入有效的 P 單", true);
        return;
      }
      if (boxes.length > 30 || boxes.some(box => !validOrder(box))) {
        shipMessage("B 單可選填，最多 30 張，請核對單號格式", true);
        return;
      }
      const edit = detail.shipEdit;
      draft = {
        id: crypto.randomUUID(), action: edit ? "update" : "prepare",
        machine: detail.machine.machine, kind, shared, pallet, boxes,
      };
      if (edit) Object.assign(draft, { previousPallet: edit.previousPallet, revision: edit.revision });
    }
    await saveShipment(detail, draft);
  }

  async function saveShipment(detail, draft) {
    detail.shipmentSending = true;
    renderShipmentForm(detail);
    shipMessage("正在等候出貨確認…");
    try {
      const result = await sendStored(shipmentKey(detail), draft, pending => {
        detail.shipmentPending = pending;
        if (selected === detail && pending) renderShipmentForm(detail);
      });
      const synced = result.state === "synced";
      if (selected === detail) {
        if (synced) detail.shipmentRefreshNeeded = true;
        const label = dispatchLabels[draft.kind];
        const messages = {
          prepare: label + "已備妥（Ready）",
          update: label + "已更新",
          cancel: "已取消" + label + "，已移除 P 單 " + draft.previousPallet,
        };
        shipMessage(synced ? messages[draft.action] || "出貨已確認，已扣除庫存" : result.message, !synced);
        if (detail.activeTab === "log" && synced) void loadLog(detail, false, true);
        if (detail.activeTab === "parts" && (draft.stock || !draft.action)) void loadParts(detail, true);
      }
      await loadMachines(true);
      if (selected === detail && detail.shipmentRefreshNeeded) {
        shipMessage("作業已確認。請按「更新履歷」重新載入出貨狀態。", true);
      }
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

  function pickupItems() {
    return pickupPending?.selections ?? [...pickupSelection.values()];
  }

  function renderPickupCount() {
    const count = pickupItems().length;
    byId("pickup-actions").hidden = !plan?.canCompletePickup || !pickupMode || !count;
    byId("pickup-selection").textContent = `已選 ${count} 項`;
    byId("review-pickup").disabled = pickupSending;
    byId("review-pickup").textContent = pickupPending ? "檢視待確認項目" : "檢視交付";
  }

  function togglePickup() {
    if (!plan?.canCompletePickup || pickupPending || pickupSending) return;
    pickupMode = !pickupMode;
    if (!pickupMode) pickupSelection.clear();
    pickupMessage("");
    renderMachines();
  }

  function reviewPickup() {
    const dialog = byId("pickup-review");
    const items = pickupItems();
    if (!plan?.canCompletePickup || !pickupMode || pickupSending || !items.length || dialog.open) return;

    pickupReview = pickupPending || { id: crypto.randomUUID(), action: "complete", selections: items };
    byId("pickup-review-title").textContent = `確認交付（${items.length} 項）`;
    byId("pickup-review-note").textContent = pickupPending
      ? "請核對上次待確認的項目，再重送同一筆交付。"
      : "請核對機番及出貨類別。確認後會將下列項目標記為 Delivery。";
    byId("pickup-review-list").replaceChildren(...items.map(({ machine, kind }) => {
      const row = element("li");
      row.append(element("strong", machine), element("span", dispatchLabels[kind], "pickup-review-kind"));
      return row;
    }));
    byId("cancel-pickup-review").textContent = pickupPending ? "返回" : "返回調整";
    byId("confirm-pickup").textContent = pickupPending ? "重送提貨確認" : "確認交付";
    dialog.showModal();
  }

  async function completePickup() {
    const dialog = byId("pickup-review");
    if (!plan?.canCompletePickup || pickupSending || !dialog.open || !pickupReview) return;
    const draft = pickupReview;
    dialog.close();
    if ((pickupPending && pickupPending.id !== draft.id) || JSON.stringify(pickupItems()) !== JSON.stringify(draft.selections)) {
      pickupMessage("勾選的項目已更新，請重新檢視交付清單。", true);
      return;
    }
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
      const counts = Object.entries(dispatchLabels).map(([kind, label]) => {
        const count = draft.selections.filter(row => row.kind === kind).length;
        return count ? `${label} ${count} 項` : "";
      }).filter(Boolean);
      pickupMessage(result.state === "synced"
        ? `已確認 ${draft.selections.length} 項交付（${counts.join("、")}）`
        : result.message, result.state === "error");
      await loadMachines(true);
    } catch (error) {
      pickupMessage(pickupPending ? (error.name === "AbortError" ? "確認逾時" : error.message) + "。可檢視原項目再重送。"
        : "本機無法保留提貨資料，請確認瀏覽器允許儲存", true);
    } finally {
      pickupSending = false;
      renderMachines();
      if (!byId("machine-list").hidden && !byId("machine-browser").hidden) {
        const target = pickupPending ? byId("review-pickup") : byId("complete-pickup");
        target.focus({ preventScroll: true });
      }
    }
  }

  function start() {
    const access = session();
    if (!access || account) return;
    account = access.active;
    issueWorkbench = window.createDafuIssueWorkbench({
      byId, element, access, request, machines: () => plan?.machines || [],
      formatTime: at => eventTime.format(new Date(at)),
    });
    inventoryView = window.createDafuInventory({ byId, element, emptyRow, request });
    const label = byId("warehouse-user");
    const { user } = access;
    label.textContent = [user.displayName || user.display_name || account, user.role].filter(Boolean).join(" ｜ ");
    label.hidden = false;
    pickupPending = readSaved(pickupKey());
    pickupMode = !!pickupPending;
    if (pickupPending) pickupMessage("有一筆提貨作業尚未確認，可檢視原項目再重送");
    byId("dafu-module").hidden = false;
    const menu = byId("warehouse-menu");
    const sidebar = byId("warehouse-sidebar");
    menu.addEventListener("click", () => {
      if (sidebar.open) return;
      sidebar.showModal();
      menu.setAttribute("aria-expanded", "true");
      byId("show-" + activeView).focus();
    });
    byId("warehouse-sidebar-close").addEventListener("click", () => sidebar.close());
    sidebar.addEventListener("close", () => menu.setAttribute("aria-expanded", String(sidebar.open)));
    sidebar.addEventListener("click", event => {
      if (event.target !== sidebar) return;
      const { left, right, top, bottom } = sidebar.getBoundingClientRect();
      if (event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom) sidebar.close();
    });
    for (const view of Object.keys(views)) {
      byId("show-" + view).addEventListener("click", () => {
        sidebar.close();
        setView(view);
      });
    }
    byId("report-from-resume").addEventListener("click", () => {
      if (selected) setView("issues", selected.machine.machine);
    });
    byId("machine-search").addEventListener("input", renderMachines);
    byId("refresh-machines").addEventListener("click", loadMachines);
    byId("back-to-machines").addEventListener("click", backToPlan);
    byId("ship-form").addEventListener("submit", ship);
    byId("ship-existing").addEventListener("change", () => {
      selectShipment(selected);
      shipMessage("");
      renderShipmentForm(selected);
    });
    byId("ship-cancel").addEventListener("click", reviewShipmentCancellation);
    byId("ship-cancel-back").addEventListener("click", () => byId("ship-cancel-review").close());
    byId("ship-cancel-confirm").addEventListener("click", () => {
      const detail = selected;
      const draft = detail?.shipCancelDraft;
      const dialog = byId("ship-cancel-review");
      if (!dialog.open || !draft) return;
      dialog.close();
      if (byId("ship-cancel").disabled) return;
      void saveShipment(detail, draft);
    });
    for (const kind of Object.keys(dispatchLabels)) byId("ship-" + kind).addEventListener("click", () => openShipment(kind));
    byId("ship-close").addEventListener("click", closeShipment);
    byId("ship-shared").addEventListener("change", () => {
      if (!selected) return;
      shipMessage("");
      renderShipmentForm(selected);
    });
    byId("complete-pickup").addEventListener("click", togglePickup);
    byId("review-pickup").addEventListener("click", reviewPickup);
    byId("cancel-pickup-review").addEventListener("click", () => byId("pickup-review").close());
    byId("pickup-review").addEventListener("close", () => {
      if (!byId("pickup-review").open) pickupReview = null;
    });
    byId("confirm-pickup").addEventListener("click", completePickup);
    const refreshVisibleMachine = () => {
      if (document.hidden || byId("machine-browser").hidden) return;
      if (selected?.activeTab === "parts") void loadParts(selected);
      if (selected?.activeTab === "log") void loadLog(selected, false);
      if (selected?.activeTab === "issues") issueWorkbench.showResume(selected.machine.machine);
      void loadMachines();
    };
    document.addEventListener("visibilitychange", refreshVisibleMachine);
    window.addEventListener("storage", event => { if (event.key === "ds-dafu-stock-update") refreshVisibleMachine(); });
    byId("refresh-resume").addEventListener("click", () => {
      void loadMachines(true);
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
