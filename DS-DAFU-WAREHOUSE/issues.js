"use strict";

window.createDafuIssueWorkbench = function ({ byId, element, access, machines, formatTime }) {
  const { active: account, bridge } = access;
  const labels = { pending: "待審核", approved: "已核准", returned: "已退回" };
  const tabs = ["workbench", "records", "review"];
  const available = typeof bridge.listDafuIssues === "function" && typeof bridge.saveDafuIssue === "function";
  const unavailable = "此環境尚未啟用異常單提報。";
  const code = value => String(value ?? "").trim().toUpperCase();
  const markKey = "ds-dafu-issue-notices:" + JSON.stringify([account, access.user.role || ""]);
  const readKey = (notice, scope) => "read:" + scope + ":" + notice.key;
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

  function unreadIn(notice, scope, current = marks) {
    return notice.scopes.includes(scope) && !current.has(readKey(notice, scope));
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
        notice.scopes.some(scope => unreadIn(notice, scope, current)));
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

  function issueCard(record, scope) {
    const article = element("article", undefined, "issue-result");
    const header = element("div", undefined, "issue-result-head");
    const badge = element("span", labels[record.status], "issue-state");
    badge.dataset.state = record.status;
    header.append(element("strong", record.id), badge);
    const notice = snapshot.notices.find(item => item.issueId === record.id && unreadIn(item, scope));
    if (notice) {
      article.dataset.unread = "true";
      const viewed = action("未讀", async () => {
        try {
          await updateMarks(current => current.add(readKey(notice, scope)));
          renderLists();
        } catch {
          viewed.title = "無法儲存已讀狀態，請重試";
        }
      }, "text-btn");
      viewed.title = "標為已讀";
      viewed.setAttribute("aria-label", "將 " + record.id + " 標為已讀");
      header.append(viewed);
    }
    article.append(header, element("p", [record.machine, record.type, record.part, record.reference].filter(Boolean).join(" · ")),
      element("p", record.description, "issue-description"),
      element("p", [formatTime(record.at), record.reportedBy].filter(Boolean).join(" · "), "machine-note"));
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
    return article;
  }

  function renderList(id, items, empty, scope = "records") {
    const content = items.length
      ? items.map(item => issueCard(item, scope))
      : [element("p", available ? empty : unavailable, "machine-note")];
    byId(id).replaceChildren(...content);
  }

  function renderLists() {
    byId("issue-tab-review").hidden = !snapshot.canReview;
    if (!snapshot.canReview && activeTab === "review") selectTab("records");
    const notices = snapshot.notices;
    showCount("issue-nav-unread", notices.filter(notice => notice.scopes.some(scope => unreadIn(notice, scope))).length);
    for (const scope of ["records", "review"]) {
      showCount("issue-" + scope + "-unread", notices.filter(notice => unreadIn(notice, scope)).length);
    }
    renderList("issue-record-list", snapshot.items, "目前沒有異常單。");
    renderList("issue-review-list", snapshot.items.filter(item => item.status === "pending"), "目前沒有待審核的異常單。", "review");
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
      renderLists();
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
