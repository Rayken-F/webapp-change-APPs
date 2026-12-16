"use strict";

window.createDafuInventory = function ({ byId, element, emptyRow, request }) {
  const columns = ["category", "type", "spec", "partNumber", "item", "project", "fabrication", "tracking"];
  const pageSize = 50;
  const status = byId("inventory-status");
  const body = byId("inventory-rows");
  let items;
  let controller;
  let page = 0;

  function render() {
    if (!items) return;
    const terms = byId("inventory-search").value.trim().toUpperCase().split(/\s+/).filter(Boolean);
    const filtered = items.filter(({ search }) => terms.every(term => search.includes(term)));
    const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
    page = Math.min(page, pages - 1);
    status.textContent = "共 " + items.length + " 筆，符合 " + filtered.length + " 筆。";
    if (!filtered.length) {
      emptyRow(body, columns.length, terms.length ? "找不到符合條件的料件。" : "清冊目前沒有料件資料。");
    } else {
      const rows = filtered.slice(page * pageSize, (page + 1) * pageSize).map(({ item }) => {
        const row = element("tr");
        for (const key of columns) row.append(element("td", item[key] || "—"));
        return row;
      });
      body.replaceChildren(...rows);
    }
    byId("inventory-pagination").hidden = pages === 1;
    byId("inventory-page").textContent = "第 " + (page + 1) + "／" + pages + " 頁";
    byId("inventory-prev").disabled = page === 0;
    byId("inventory-next").disabled = page + 1 === pages;
  }

  async function load() {
    if (controller) return;
    controller = new AbortController();
    byId("inventory-refresh").disabled = true;
    status.textContent = "正在讀取庫存清冊…";
    try {
      const result = await request("inventory", {}, controller);
      if (!Array.isArray(result?.items)) throw new Error(result?.message || "庫存清冊回應格式不符");
      items = result.items.map(item => ({
        item, search: columns.map(key => String(item[key] || "")).join("\n").toUpperCase(),
      }));
      page = 0;
      render();
    } catch (error) {
      if (!items) emptyRow(body, columns.length, "庫存清冊尚未載入。");
      const problem = controller.signal.aborted ? "讀取逾時" : error.message;
      status.textContent = problem + "。請按「更新清冊」重試。";
    } finally {
      controller = null;
      byId("inventory-refresh").disabled = false;
    }
  }

  byId("inventory-search").addEventListener("input", () => {
    page = 0;
    render();
  });
  byId("inventory-refresh").addEventListener("click", load);
  byId("inventory-prev").addEventListener("click", () => {
    page = Math.max(0, page - 1);
    render();
  });
  byId("inventory-next").addEventListener("click", () => {
    page++;
    render();
  });

  return { open: () => { if (!items) void load(); } };
};
