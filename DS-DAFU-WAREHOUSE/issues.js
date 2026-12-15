"use strict";

window.createDafuIssueWorkbench = function ({ byId, element, access, machines, shipmentStatus, formatTime }) {
  const { active: account, bridge } = access;
  const labels = { pending: "待審核", approved: "已核准", returned: "已退回" };
  const tabs = ["workbench", "records", "review"];
  const available = typeof bridge.listDafuIssues === "function" && typeof bridge.saveDafuIssue === "function";
  const unavailable = "此環境尚未啟用異常單提報。";
  const code = value => String(value ?? "").trim().toUpperCase();
  let snapshot = { items: [], canReview: false };
  let activeTab = "workbench";
  let resumeMachine = "";
  let lookupRevision = 0;
  let reviewBusy = false;

  function message(id, text, error = false) {
    const output = byId(id);
    output.textContent = text;
    output.dataset.error = String(error);
  }

  function action(text, callback, style = "secondary-btn") {
    const button = element("button", text, style);
    button.type = "button";
    button.addEventListener("click", callback);
    return button;
  }

  function issueCard(record, reviewable = false) {
    const article = element("article", undefined, "issue-result");
    const header = element("div", undefined, "issue-result-head");
    const badge = element("span", labels[record.status], "issue-state");
    badge.dataset.state = record.status;
    header.append(element("strong", record.id), badge);
    article.append(header, element("p", [record.machine, record.type, record.part, record.reference].filter(Boolean).join(" · ")),
      element("p", record.description, "issue-description"),
      element("p", [formatTime(record.at), record.reportedBy].filter(Boolean).join(" · "), "machine-note"));
    if (record.reviewedAt) {
      article.append(element("p", [labels[record.status], formatTime(record.reviewedAt), record.reviewedBy].join(" · "), "machine-note"));
    }
    if (reviewable) {
      const actions = element("div", undefined, "issue-actions");
      const approve = action("核准", () => review(record.id, "approved"), "primary-btn");
      const sendBack = action("退回", () => review(record.id, "returned"));
      approve.disabled = sendBack.disabled = reviewBusy;
      actions.append(approve, sendBack);
      article.append(actions);
    }
    return article;
  }

  function renderList(id, items, empty, reviewable = false) {
    const content = items.length
      ? items.map(item => issueCard(item, reviewable))
      : [element("p", available ? empty : unavailable, "machine-note")];
    byId(id).replaceChildren(...content);
  }

  function renderLists() {
    byId("issue-tab-review").hidden = !snapshot.canReview;
    if (!snapshot.canReview && activeTab === "review") selectTab("records");
    renderList("issue-record-list", snapshot.items, "目前沒有異常單。");
    renderList("issue-review-list", snapshot.items.filter(item => item.status === "pending"), "目前沒有待審核的異常單。", true);
    if (resumeMachine) {
      renderList("resume-issues", snapshot.items.filter(item => code(item.machine) === code(resumeMachine)), "此機台目前沒有異常單。");
    }
  }

  async function refresh() {
    try {
      if (available) snapshot = await bridge.listDafuIssues(account);
      renderLists();
      return true;
    } catch {
      const problem = "讀取異常單失敗。請更新後重試。";
      for (const id of ["issue-record-list", "issue-review-list", "resume-issues"]) {
        byId(id).replaceChildren(element("p", problem, "machine-note"));
      }
      return false;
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

  function chooseMachine(machine, reference) {
    const field = byId("issue-machine");
    if (reference || code(field.value) !== code(machine)) byId("issue-reference").value = reference || "";
    field.value = machine;
  }

  function machineCard(machine, reference) {
    const article = element("article", undefined, "issue-result");
    const title = [machine.machine, machine.model].filter(Boolean).join(" · ");
    const statuses = "設備 " + shipmentStatus(machine, "equipment") + "　單品 " + shipmentStatus(machine, "parts");
    const orders = [...new Set(machine.orders.flatMap(order => [order.pallet, order.box]).filter(Boolean))];
    const actions = element("div", undefined, "issue-actions");
    actions.append(action("帶入提報", () => {
      chooseMachine(machine.machine, reference);
      message("issue-report-status", "");
      byId("issue-type").focus();
    }));
    article.append(element("strong", title), element("p", statuses, "machine-note"));
    if (orders.length) article.append(element("p", orders.join("、"), "machine-note"));
    article.append(actions);
    return article;
  }

  async function lookup(event) {
    event.preventDefault();
    const keyword = code(byId("issue-keyword").value);
    if (!keyword) {
      message("issue-lookup-status", "請輸入查詢關鍵字。", true);
      return;
    }
    const revision = ++lookupRevision;
    message("issue-lookup-status", "查詢中…");
    const loaded = await refresh();
    if (revision !== lookupRevision) return;

    const foundMachines = machines().filter(machine => code(machine.machine).includes(keyword) ||
      machine.orders.some(order => [order.pallet, order.box].some(value => code(value).includes(keyword))));
    const foundIssues = loaded ? snapshot.items.filter(item =>
      [item.id, item.machine, item.reference].some(value => code(value).includes(keyword))) : [];
    const cards = foundMachines.map(machine => {
      const reference = machine.orders.flatMap(order => [order.pallet, order.box]).find(value => code(value) === keyword);
      return machineCard(machine, reference);
    });
    byId("issue-lookup-results").replaceChildren(...cards, ...foundIssues.map(item => issueCard(item)));
    const matches = foundMachines.length || foundIssues.length;
    const count = foundMachines.length + " 台機台" + (available ? "、" + foundIssues.length + " 張異常單" : "");
    message("issue-lookup-status", !loaded ? "異常單暫時無法查詢。" : matches ? "找到 " + count + "。" : "沒有符合的資料。", !loaded);
  }

  async function report(event) {
    event.preventDefault();
    const submit = byId("issue-submit");
    if (submit.disabled) return;
    const form = event.currentTarget;
    const fields = Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, value.trim()]));
    const machine = machines().find(row => code(row.machine) === code(fields.machine));
    if (!machine || !fields.type || !fields.description) {
      message("issue-report-status", "請選擇異常類型、確認機番並填寫異常說明。", true);
      return;
    }
    submit.disabled = true;
    message("issue-report-status", "正在建立異常單…");
    try {
      const record = await bridge.saveDafuIssue(account, { ...fields, machine: machine.machine });
      form.reset();
      byId("issue-machine").value = machine.machine;
      message("issue-report-status", "已建立 " + record.id + "，待審核。");
      void refresh();
    } catch (error) {
      message("issue-report-status", error.message || "建立異常單失敗，請重試。", true);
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
      message("issue-review-status", id + " " + labels[status] + "。");
    } catch (error) {
      message("issue-review-status", error.message || "審核失敗，請重試。", true);
    } finally {
      reviewBusy = false;
      await refresh();
    }
  }

  byId("issue-submit").disabled = !available;
  if (!available) message("issue-report-status", unavailable);
  byId("issue-lookup").addEventListener("submit", lookup);
  byId("issue-clear").addEventListener("click", () => {
    lookupRevision++;
    byId("issue-lookup").reset();
    byId("issue-lookup-results").replaceChildren();
    message("issue-lookup-status", "");
    byId("issue-keyword").focus();
  });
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

  return {
    open(machine) {
      if (machine) {
        selectTab("workbench");
        chooseMachine(machine);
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
