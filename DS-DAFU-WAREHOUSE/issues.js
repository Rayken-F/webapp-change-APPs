"use strict";

function dafuOneDriveLink(value) {
  if (typeof value !== "string") return null;
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const host = url.hostname;
  const oneDrive = host === "1drv.ms" || host === "onedrive.live.com" || host.endsWith(".sharepoint.com");
  return oneDrive && url.protocol === "https:" && !url.username && !url.password && !url.port ? url.href : null;
}

function parseDafuOneDriveLinks(value) {
  const entries = Array.isArray(value) ? value : value.trim().split(/\s+/).filter(Boolean);
  const links = entries.map(link => dafuOneDriveLink(link));
  const invalid = links.indexOf(null);
  if (invalid !== -1) throw new Error("第 " + (invalid + 1) + " 個連結無效，請貼上 OneDrive 的 HTTPS 分享連結。");
  return [...new Set(links)];
}

function dafuIssueAttachments(record) {
  const validated = links => Array.isArray(links) ? links.map(dafuOneDriveLink).filter(Boolean) : [];
  const photos = new Set(validated(record.photoLinks));
  const folders = new Set(validated(record.photoFolderLinks));
  for (const link of photos) {
    const { hostname, pathname } = new URL(link);
    if ((hostname === "1drv.ms" && /^\/f\//i.test(pathname)) ||
        (hostname.endsWith(".sharepoint.com") && /^\/:f:\//i.test(pathname))) folders.add(link);
  }
  return {
    photoLinks: [...photos].filter(link => !folders.has(link)),
    photoFolderLinks: [...folders],
  };
}

window.createDafuIssueWorkbench = function ({ byId, element, access, machines, request, formatTime }) {
  const { active: account, bridge } = access;
  const labels = { pending: "待審核", approved: "已核准", returned: "已退回" };
  const tabs = ["workbench", "records", "review"];
  const available = typeof bridge.listDafuIssues === "function" && typeof bridge.saveDafuIssue === "function";
  const photoEnabled = available && typeof bridge.addDafuIssuePhotos === "function";
  const photoRemovalEnabled = available && typeof bridge.removeDafuIssuePhoto === "function";
  const unavailable = "此環境尚未啟用異常單提報。";
  const code = value => String(value ?? "").trim().toUpperCase();
  const markKey = "ds-dafu-issue-notices:" + JSON.stringify([account, access.user.role || ""]);
  const issueVersion = record => record.id + ":" + record.status;
  const readKey = (version, scope) => "read:" + scope + ":" + version;
  const deliveredKey = notice => "delivered:" + notice.key;
  let snapshot = { items: [], canReview: false, notices: [] };
  let latestRefresh;
  let hasIssueSnapshot = false;
  let marks = readMarks();
  let activeTab = "workbench";
  let resumeMachine = "";
  let reviewBusy = false;
  const partFields = ["part", "fabrication", "tracking", "item", "spec"];
  const filledByBarcode = new Map();
  const barcodeField = byId("issue-barcode");
  const referencesField = byId("issue-reference-options");
  let barcodeRequest;
  let barcodeReferences = [];
  const issueType = byId("issue-type");
  const photoField = byId("issue-photo-links");
  const photoFolderField = byId("issue-photo-folder");
  const photoDialog = byId("issue-photo-dialog");
  const addPhotoField = byId("issue-photo-add-links");
  const addPhotoFolderField = byId("issue-photo-add-folder");
  const savePhotosButton = byId("issue-photo-save");
  const cancelPhotosButton = byId("issue-photo-cancel");
  const removePhotoDialog = byId("issue-photo-remove-dialog");
  const cancelRemoval = byId("issue-photo-remove-cancel");
  const confirmRemoval = byId("issue-photo-remove-confirm");
  let pendingRemoval;

  function updatePhotoField() {
    const show = photoEnabled && issueType.value === "部品NG";
    byId("issue-photo-field").hidden = photoField.disabled = !show;
    byId("issue-photo-folder-field").hidden = photoFolderField.disabled = !show;
  }

  function openPhotoDialog(record) {
    photoDialog.dataset.issueId = record.id;
    byId("issue-photo-title").textContent = "補照片 · " + record.id;
    addPhotoField.value = "";
    addPhotoFolderField.value = "";
    message("issue-photo-status", "");
    photoDialog.showModal();
  }

  async function savePhotos(event) {
    event.preventDefault();
    if (savePhotosButton.disabled) return;
    try {
      const links = dafuIssueAttachments({
        photoLinks: parseDafuOneDriveLinks(addPhotoField.value),
        photoFolderLinks: parseDafuOneDriveLinks(addPhotoFolderField.value),
      });
      if (!links.photoLinks.length && !links.photoFolderLinks.length) throw new Error("請貼上 OneDrive 照片或資料夾連結。");
      savePhotosButton.disabled = cancelPhotosButton.disabled = true;
      message("issue-photo-status", "正在儲存連結…");
      const result = await bridge.addDafuIssuePhotos(account, { id: photoDialog.dataset.issueId, ...links });
      if (result?.addedPhotoCount === 0 && !result.addedFolderCount) {
        message("issue-photo-status", "這些連結已在異常單中。請貼上新的分享連結。", "error");
        return;
      }
      photoDialog.close();
      void refresh();
    } catch (error) {
      message("issue-photo-status", error.message || "儲存連結失敗，請重試。", "error");
    } finally {
      savePhotosButton.disabled = cancelPhotosButton.disabled = false;
    }
  }

  function openPhotoRemoval(id, photoLink, label, folder) {
    pendingRemoval = { id, photoLink };
    byId("issue-photo-remove-title").textContent = folder ? "移除資料夾連結" : "移除照片連結";
    byId("issue-photo-remove-target").textContent = id + " · " + label;
    message("issue-photo-remove-status", "");
    removePhotoDialog.showModal();
  }

  async function removePhoto(event) {
    event.preventDefault();
    if (confirmRemoval.disabled || !pendingRemoval) return;
    confirmRemoval.disabled = cancelRemoval.disabled = true;
    message("issue-photo-remove-status", "正在移除連結…");
    try {
      await bridge.removeDafuIssuePhoto(account, pendingRemoval);
      removePhotoDialog.close();
      void refresh();
    } catch (error) {
      message("issue-photo-remove-status", error.message || "移除連結失敗，請重試。", "error");
    } finally {
      confirmRemoval.disabled = cancelRemoval.disabled = false;
    }
  }

  function resetBarcodeLookup(fields = partFields) {
    barcodeRequest?.abort();
    barcodeRequest = null;
    for (const key of fields) {
      const input = byId("issue-" + key);
      if (input.value === filledByBarcode.get(key)) input.value = "";
      filledByBarcode.delete(key);
    }
    barcodeReferences = [];
    byId("issue-reference-choice").hidden = true;
    referencesField.replaceChildren();
    message("issue-barcode-status", "");
  }

  function writeBarcodeFields(values, before) {
    for (const [key, value] of Object.entries(values)) {
      const input = byId("issue-" + key);
      if (before && input.value !== before[key]) continue;
      input.value = value || "";
      filledByBarcode.set(key, input.value);
    }
  }

  async function scanIssueBarcode() {
    const barcode = code(barcodeField.value);
    if (!/^DSP[0-9]{6}$/.test(barcode)) {
      message("issue-barcode-status", "請輸入 DSP 加六碼數字。", "error");
      return;
    }
    barcodeField.value = barcode;
    barcodeRequest?.abort();
    const current = new AbortController();
    barcodeRequest = current;
    const before = Object.fromEntries(partFields.map(key => [key, byId("issue-" + key).value]));
    byId("issue-reference-choice").hidden = true;
    message("issue-barcode-status", "正在查詢條碼…");
    try {
      const result = await request("barcode", {
        barcode, machine: byId("issue-machine").value.trim(), issueDetails: true,
      }, current);
      if (barcodeRequest !== current) return;
      if (!result.part) {
        message("issue-barcode-status", "這個條碼尚未綁定料件，可手動填寫。", "error");
        return;
      }
      const { partNumber, item, spec } = result.part;
      barcodeReferences = Array.isArray(result.references) ? result.references : [];
      const common = key => {
        const values = new Set(barcodeReferences.map(ref => ref[key] || ""));
        return values.size === 1 ? values.values().next().value : "";
      };
      const fields = { part: partNumber, item, spec, fabrication: common("fabrication"), tracking: common("tracking") };
      const incoming = Object.fromEntries(Object.entries(fields).filter(([key, value]) => value || filledByBarcode.has(key)));
      writeBarcodeFields(incoming, before);
      if (barcodeReferences.length > 1) {
        const empty = element("option", "請選擇製番與追番");
        empty.value = "";
        referencesField.replaceChildren(empty, ...barcodeReferences.map((ref, index) => {
          const option = element("option", (ref.fabrication || "—") + " ／ " + (ref.tracking || "—"));
          option.value = String(index);
          return option;
        }));
        byId("issue-reference-choice").hidden = false;
        message("issue-barcode-status", "同一料件有多組製番或追番，請選擇或手動核對。");
      } else {
        message("issue-barcode-status", fields.fabrication && fields.tracking
          ? "已帶入條碼資料，可手動修正。"
          : "已帶入可用的資料，空白欄位可手動補填。");
      }
    } catch (error) {
      if (barcodeRequest === current) message("issue-barcode-status",
        (current.signal.aborted ? "條碼查詢逾時" : error.message) + "。可手動填寫。", "error");
    } finally {
      if (barcodeRequest === current) barcodeRequest = null;
    }
  }


  function message(id, text, state = "") {
    const output = byId(id);
    output.textContent = text;
    output.dataset.error = String(state === "error");
    output.dataset.success = String(state === "success");
  }

  function readMarks() {
    try {
      const stored = JSON.parse(localStorage.getItem(markKey));
      return new Set(Array.isArray(stored) ? stored : []);
    } catch {
      return new Set();
    }
  }

  function updateMarks(update) {
    const write = async () => {
      const current = readMarks();
      const size = current.size;
      await update(current);
      const latest = readMarks();
      if (current.size > size) {
        for (const mark of current) latest.add(mark);
        localStorage.setItem(markKey, JSON.stringify([...latest]));
      }
      marks = latest;
    };
    return navigator.locks ? navigator.locks.request(markKey, write) : write();
  }

  function isUnread(version, scope, current = marks) {
    return !current.has(readKey(version, scope));
  }

  function showCount(id, count) {
    const badge = byId(id);
    badge.hidden = !count;
    badge.textContent = count > 99 ? "99+" : String(count);
    badge.setAttribute("aria-label", count + " 則未讀");
  }

  function syncPermissionIcon() {
    const enabled = available && window.Notification?.permission === "granted";
    byId("warehouse-notification").hidden = !enabled;
    return enabled;
  }

  async function systemReminders() {
    if (!syncPermissionIcon() || !snapshot.notices.length) return;
    await updateMarks(async current => {
      const pending = snapshot.notices.filter(notice => !current.has(deliveredKey(notice)) &&
        notice.scopes.some(scope => isUnread(notice.key, scope, current)));
      if (!pending.length || !syncPermissionIcon()) return;
      const registration = await navigator.serviceWorker?.getRegistration("../ds-app/").catch(() => null);
      for (const notice of pending.reverse()) {
        if (!syncPermissionIcon()) break;
        const status = notice.status === "pending" && notice.scopes.includes("records") ? "已建立，待審核" : labels[notice.status];
        const options = { body: notice.issueId + " " + status, tag: "ds-dafu:" + notice.key };
        const showDirectly = () => new window.Notification("倉儲管理系統", options);
        try {
          if (registration?.active) await registration.showNotification("倉儲管理系統", options).catch(showDirectly);
          else showDirectly();
          current.add(deliveredKey(notice));
        } catch {
          // Browser notifications may be unavailable on this device; keep the in-app reminder.
        }
      }
    }).catch(() => {});
  }

  function action(text, callback, style = "secondary-btn") {
    const button = element("button", text, style);
    button.type = "button";
    button.addEventListener("click", callback);
    return button;
  }

  function renderReadStatus(card) {
    const { issueId, issueVersion: version, scope } = card.dataset;
    const unread = isUnread(version, scope);
    if (card.dataset.unread === String(unread)) return;
    card.dataset.unread = String(unread);

    const badge = card.querySelector(".issue-read-state");
    badge.textContent = unread ? "未讀" : "已讀";
    badge.title = unread ? "點選此卡標為已讀" : "已讀";
    badge.setAttribute("aria-label", unread ? "將 " + issueId + " 標為已讀" : issueId + " 已讀");
    badge.setAttribute("aria-disabled", String(!unread));
    badge.tabIndex = unread ? 0 : -1;
  }

  function photoActions(record) {
    const { photoLinks: links, photoFolderLinks: folders } = dafuIssueAttachments(record);
    const actions = element("div", undefined, "issue-actions issue-photo-actions");
    actions.append(element("span", "照片 " + links.length + " 張", "machine-note issue-photo-count"));
    const photoLink = (url, label) => {
      const link = element("a", label, "text-btn");
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      return link;
    };
    const appendRemoval = (container, url, label, folder = false) => {
      if (!photoRemovalEnabled) return;
      const button = action("移除連結", () => openPhotoRemoval(record.id, url, label, folder));
      button.setAttribute("aria-label", "移除連結 · " + label);
      container.append(button);
    };
    if (links.length === 1) {
      actions.append(photoLink(links[0], "查看照片"));
      appendRemoval(actions, links[0], "照片 1");
    } else if (links.length > 1) {
      const details = element("details");
      const list = element("ul");
      links.forEach((url, index) => {
        const item = element("li");
        const label = "照片 " + (index + 1);
        item.append(photoLink(url, label));
        appendRemoval(item, url, label);
        list.append(item);
      });
      details.append(element("summary", "查看照片"), list);
      actions.append(details);
    }
    folders.forEach((url, index) => {
      const label = folders.length === 1 ? "資料夾" : "資料夾 " + (index + 1);
      actions.append(photoLink(url, "開啟" + label));
      appendRemoval(actions, url, label, true);
    });
    if (photoEnabled) actions.append(action("補照片", () => openPhotoDialog(record)));
    return actions;
  }

  function issueCard(record, scope) {
    const article = element("article", undefined, "issue-result");
    const version = issueVersion(record);
    Object.assign(article.dataset, { issueId: record.id, issueVersion: version, scope });

    const header = element("div", undefined, "issue-result-head");
    const identity = element("div", undefined, "issue-identity");
    const meta = [record.type, record.reportedBy, formatTime(record.at)].filter(Boolean).join(" · ");
    identity.append(element("h3", record.id, "issue-id"), element("p", meta, "machine-note"));

    const status = element("span", labels[record.status], "issue-state");
    status.dataset.state = record.status;
    const read = element("button", undefined, "issue-read-state");
    read.type = "button";
    const badges = element("div", undefined, "issue-badges");
    badges.append(status, read);
    header.append(identity, badges);

    const description = element("div", undefined, "issue-description");
    description.append(element("span", "異常說明", "machine-note"), element("p", record.description));
    const facts = element("dl", undefined, "issue-facts");
    const details = [
      ["機番", record.machine], ["條碼", record.barcode], ["料件編號", record.part],
      ["JOB NO.", record.fabrication], ["追番", record.tracking], ["品項", record.item], ["規格", record.spec],
    ];
    if (record.reference) details.push(["P 單或 B 單", record.reference]);
    for (const [label, value] of details) {
      if (!value) continue;
      const field = element("div");
      field.append(element("dt", label), element("dd", value));
      facts.append(field);
    }
    article.append(header, description, facts);
    if (record.type === "部品NG") article.append(photoActions(record));
    if (record.reviewedAt) {
      article.append(element("p", [labels[record.status], formatTime(record.reviewedAt), record.reviewedBy].join(" · "), "machine-note"));
    }
    if (scope === "review") {
      const actions = element("div", undefined, "issue-actions");
      const approve = action("核准", () => review(record.id, "approved"), "primary-btn");
      const sendBack = action("退回", () => review(record.id, "returned"));
      approve.disabled = sendBack.disabled = reviewBusy;
      actions.append(approve, sendBack);
      article.append(actions);
    }
    renderReadStatus(article);
    article.addEventListener("click", async event => {
      if (event.target.closest(".issue-actions") || !isUnread(version, scope)) return;
      try {
        await updateMarks(current => current.add(readKey(version, scope)));
        updateReadStates();
      } catch {
        read.title = "無法儲存已讀狀態，請重試";
      }
    });
    return article;
  }

  function renderList(id, items, empty, scope = "records") {
    const content = items.length
      ? items.map(item => issueCard(item, scope))
      : [element("p", available ? empty : unavailable, "machine-note")];
    byId(id).replaceChildren(...content);
  }

  function reviews() {
    return snapshot.canReview ? snapshot.items.filter(item => item.status === "pending") : [];
  }

  function renderUnreadCounts() {
    const records = snapshot.items.map(issueVersion).filter(key => isUnread(key, "records"));
    const review = reviews().map(issueVersion).filter(key => isUnread(key, "review"));
    const count = new Set([...records, ...review]).size;
    showCount("issue-nav-unread", count);
    showCount("warehouse-menu-unread", count);
    showCount("issue-records-unread", records.length);
    showCount("issue-review-unread", review.length);
  }

  function updateReadStates() {
    renderUnreadCounts();
    byId("dafu-module").querySelectorAll(".issue-result").forEach(renderReadStatus);
  }

  function renderLists() {
    byId("issue-tab-review").hidden = !snapshot.canReview;
    if (!snapshot.canReview && activeTab === "review") selectTab("records");
    renderUnreadCounts();
    renderList("issue-record-list", snapshot.items, "目前沒有異常單。");
    renderList("issue-review-list", reviews(), "目前沒有待審核的異常單。", "review");
    if (resumeMachine) {
      renderList("resume-issues", snapshot.items.filter(item => code(item.machine) === code(resumeMachine)), "此機台目前沒有異常單。");
    }
  }

  function refresh() {
    if (!available) {
      renderLists();
      return Promise.resolve(false);
    }
    const request = Promise.resolve().then(async () => {
      try {
        const { items, canReview, notices = [] } = await bridge.listDafuIssues(account);
        if (request !== latestRefresh) return latestRefresh;
        snapshot = { items, canReview, notices };
        renderLists();
        hasIssueSnapshot = true;
        void systemReminders();
        return true;
      } catch {
        if (request !== latestRefresh) return latestRefresh;
        if (!hasIssueSnapshot) {
          const problem = "讀取異常單失敗。請更新後重試。";
          for (const id of ["issue-record-list", "issue-review-list", "resume-issues"]) {
            byId(id).replaceChildren(element("p", problem, "machine-note"));
          }
        }
        return false;
      }
    });
    latestRefresh = request;
    return request;
  }

  async function refreshFromButton(button) {
    const scope = button.dataset.scope;
    const statusId = "issue-" + scope + "-refresh-status";
    button.disabled = true;
    button.textContent = "更新中…";
    button.setAttribute("aria-busy", "true");
    message(statusId, "正在更新異常單…");
    try {
      if (!(await refresh())) {
        message(statusId, "更新失敗，請再試一次。", "error");
        return;
      }
      const records = scope === "review" ? reviews() : snapshot.items;
      const photos = records.reduce((count, record) => count + dafuIssueAttachments(record).photoLinks.length, 0);
      const time = formatTime(new Date()).slice(-8);
      message(statusId, "已更新 " + time + " · " + records.length + " 筆異常單 · 已附 " + photos + " 張照片", "success");
    } finally {
      button.disabled = false;
      button.textContent = "更新";
      button.removeAttribute("aria-busy");
    }
  }

  function selectTab(tab) {
    if (tab === "review" && !snapshot.canReview) return;
    activeTab = tab;
    for (const key of tabs) {
      const active = key === tab;
      const button = byId("issue-tab-" + key);
      button.tabIndex = active ? 0 : -1;
      button.setAttribute("aria-selected", String(active));
      byId("issue-" + key).hidden = !active;
    }
  }

  async function report(event) {
    event.preventDefault();
    const submit = byId("issue-submit");
    if (submit.disabled) return;
    const form = event.currentTarget;
    const fields = Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, value.trim()]));
    const machine = machines().find(row => code(row.machine) === code(fields.machine));
    if (!machine || !["部品NG", "其他"].includes(fields.type) || !fields.description) {
      message("issue-report-status", "請選擇異常類型、確認機番並填寫異常說明。", "error");
      return;
    }
    if (fields.barcode && !/^DSP[0-9]{6}$/i.test(fields.barcode)) {
      message("issue-report-status", "條碼請輸入 DSP 加六碼數字，或留空。", "error");
      return;
    }
    barcodeRequest?.abort();
    barcodeRequest = null;
    submit.disabled = true;
    message("issue-report-status", "正在建立異常單…");
    try {
      if (photoEnabled && fields.type === "部品NG") {
        Object.assign(fields, dafuIssueAttachments({
          photoLinks: parseDafuOneDriveLinks(photoField.value),
          photoFolderLinks: parseDafuOneDriveLinks(photoFolderField.value),
        }));
      }
      const record = await bridge.saveDafuIssue(account, { ...fields, barcode: code(fields.barcode), machine: machine.machine });
      form.reset();
      updatePhotoField();
      resetBarcodeLookup();
      byId("issue-machine").value = machine.machine;
      message("issue-report-status", "已建立 " + record.id + "，待審核。", "success");
      void refresh();
    } catch (error) {
      message("issue-report-status", error.message || "建立異常單失敗，請重試。", "error");
    } finally {
      submit.disabled = false;
    }
  }

  async function review(id, status) {
    if (!snapshot.canReview || reviewBusy) return;
    reviewBusy = true;
    renderLists();
    try {
      await bridge.reviewDafuIssue(account, { id, status });
      message("issue-review-status", id + " " + labels[status] + "。", "success");
    } catch (error) {
      message("issue-review-status", error.message || "審核失敗，請重試。", "error");
    } finally {
      reviewBusy = false;
      await refresh();
    }
  }

  byId("issue-submit").disabled = !available;
  if (!available) message("issue-report-status", unavailable);
  byId("issue-report").addEventListener("submit", report);
  byId("issue-photo-form").addEventListener("submit", savePhotos);
  cancelPhotosButton.addEventListener("click", () => photoDialog.close());
  photoDialog.addEventListener("cancel", event => {
    if (savePhotosButton.disabled) event.preventDefault();
  });
  byId("issue-photo-remove-form").addEventListener("submit", removePhoto);
  cancelRemoval.addEventListener("click", () => removePhotoDialog.close());
  removePhotoDialog.addEventListener("cancel", event => {
    if (confirmRemoval.disabled) event.preventDefault();
  });
  issueType.addEventListener("change", updatePhotoField);
  updatePhotoField();
  byId("issue-scan").addEventListener("click", scanIssueBarcode);
  barcodeField.addEventListener("input", () => resetBarcodeLookup());
  barcodeField.addEventListener("keydown", event => {
    if (event.isComposing || !["Enter", "Tab"].includes(event.key) || (event.key === "Tab" && !barcodeField.value.trim())) return;
    event.preventDefault();
    byId("issue-part").focus();
    void scanIssueBarcode();
  });
  byId("issue-machine").addEventListener("input", () => resetBarcodeLookup(["fabrication", "tracking"]));
  referencesField.addEventListener("change", () => {
    if (referencesField.value !== "") writeBarcodeFields(barcodeReferences[Number(referencesField.value)]);
  });
  for (const tab of tabs) {
    const button = byId("issue-tab-" + tab);
    button.addEventListener("click", () => {
      selectTab(tab);
      if (tab !== "workbench") void refresh();
    });
    button.addEventListener("keydown", event => {
      const visible = tabs.filter(key => !byId("issue-tab-" + key).hidden);
      const index = visible.indexOf(tab);
      const target = {
        ArrowLeft: (index + visible.length - 1) % visible.length, ArrowRight: (index + 1) % visible.length,
        Home: 0, End: visible.length - 1,
      }[event.key];
      if (target === undefined) return;
      event.preventDefault();
      selectTab(visible[target]);
      byId("issue-tab-" + visible[target]).focus();
      if (visible[target] !== "workbench") void refresh();
    });
  }
  for (const button of byId("issue-view").querySelectorAll(".issue-refresh")) {
    button.disabled = !available;
    button.addEventListener("click", () => refreshFromButton(button));
  }

  syncPermissionIcon();
  if (available) {
    bridge.onDafuIssuesChanged?.(refresh);
    window.addEventListener("storage", event => {
      if (event.key !== markKey) return;
      marks = readMarks();
      updateReadStates();
    });
    window.addEventListener("focus", refresh);
    navigator.permissions?.query({ name: "notifications" }).then(permission => {
      permission.addEventListener("change", systemReminders);
      void systemReminders();
    }).catch(() => {});
    void refresh();
  }

  return {
    open(machine) {
      if (machine) {
        selectTab("workbench");
        const field = byId("issue-machine");
        if (code(field.value) !== code(machine)) resetBarcodeLookup(["fabrication", "tracking"]);
        field.value = machine;
        byId("issue-type").focus();
      }
      void refresh();
    },
    updateMachines() {
      byId("issue-machines").replaceChildren(...machines().map(machine => {
        const option = element("option");
        option.value = machine.machine;
        return option;
      }));
    },
    showResume(machine) {
      resumeMachine = machine;
      renderLists();
      void refresh();
    },
  };
};
