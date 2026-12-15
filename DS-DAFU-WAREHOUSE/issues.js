"use strict";

window.createDafuIssueWorkbench = function ({ byId, element, access, machines, formatTime }) {
  const { active: account, bridge } = access;
  const labels = { pending: "待審核", approved: "已核准", returned: "已退回" };
  const tabs = ["workbench", "records", "review"];
  const available = typeof bridge.listDafuIssues === "function" && typeof bridge.saveDafuIssue === "function";
  const unavailable = "此環境尚未啟用異常單提報。";
  const code = value => String(value ?? "").trim().toUpperCase();
  const markKey = "ds-dafu-issue-notices:" + JSON.stringify([account, access.user.role || ""]);
  const issueVersion = record => record.id + ":" + record.status;
  const readKey = (version, scope) => "read:" + scope + ":" + version;
  const deliveredKey = notice => "delivered:" + notice.key;
  let snapshot = { items: [], canReview: false, notices: [] };
  let marks = readMarks();
  let activeTab = "workbench";
  let resumeMachine = "";
  let reviewBusy = false;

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
    for (const [label, value] of [["機番", record.machine], ["料件編號", record.part], ["P 單或 B 單", record.reference]]) {
      if (!value) continue;
      const field = element("div");
      field.append(element("dt", label), element("dd", value));
      facts.append(field);
    }
    article.append(header, description, facts);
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
    showCount("issue-nav-unread", new Set([...records, ...review]).size);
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

  async function refresh() {
    try {
      if (available) {
        const { items, canReview, notices = [] } = await bridge.listDafuIssues(account);
        snapshot = { items, canReview, notices };
      }
      renderLists();
      void systemReminders();
    } catch {
      const problem = "讀取異常單失敗。請更新後重試。";
      for (const id of ["issue-record-list", "issue-review-list", "resume-issues"]) {
        byId(id).replaceChildren(element("p", problem, "machine-note"));
      }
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
    if (!machine || !fields.type || !fields.description) {
      message("issue-report-status", "請選擇異常類型、確認機番並填寫異常說明。", "error");
      return;
    }
    submit.disabled = true;
    message("issue-report-status", "正在建立異常單…");
    try {
      const record = await bridge.saveDafuIssue(account, { ...fields, machine: machine.machine });
      form.reset();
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
    button.addEventListener("click", refresh);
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
        if (code(field.value) !== code(machine)) byId("issue-reference").value = "";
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
