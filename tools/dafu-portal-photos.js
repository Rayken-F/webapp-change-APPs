// Injected only into the DS test workbench. Reuse its gallery, never a OneDrive browser URL.
  function renderPortalScan(scan) {
    if (!scan) return;
    listSync.hidden = false;
    byId("issue-list-source").textContent = "OneDrive · test（手動掃描）";
    byId("issue-cloud-manual").hidden = false;
    const last = scan.at ? "上次成功掃描 " + formatTime(scan.at) + " · 讀到 " + scan.total +
      " 張，符合部品NG單 " + scan.matched + " 張。" : "";
    const notice = scan.failed ? "掃描未完成，暫停預覽。 " :
      scan.pending ? "掃描中，完成後請按「更新」。 " : "";
    const status = byId("issue-list-scan");
    status.textContent = notice + last || "尚未掃描。首次手動掃描後會顯示張數。";
    status.dataset.error = String(scan.failed);
  }

  function portalPhotoControl(record) {
    const count = record.photoCount;
    const name = record.machine + "_" + record.id.replace("-", "_") + "_01.jpg";
    const scan = snapshot.scan;
    const label = element("span", "", "issue-photo-count");
    if (!Number.isSafeInteger(count)) {
      label.textContent = "尚未掃描這張單 · 檔名範例 " + name;
      return label;
    }
    if (scan?.pending || scan?.failed) {
      label.textContent = "上次照片 " + count + " 張 · " + (scan.pending ? "掃描中" : "掃描未完成");
      return label;
    }
    label.textContent = "雲端照片 " + count + " 張";
    if (!record.previewCount) {
      label.textContent += count ? " · 本次無可用預覽" : " · 檔名範例 " + name;
      return label;
    }
    const button = action("", () => openPortalPhotos(record), "secondary-btn issue-cloud-open");
    button.append(label, element("span", "查看 ›"));
    button.setAttribute("aria-haspopup", "dialog");
    button.setAttribute("aria-label", "查看 " + record.id + " 的" + label.textContent);
    return button;
  }

  async function openPortalPhotos(record) {
    if (cloudDialog.open) return;
    closeCloudPhotos();
    const request = new AbortController();
    cloudRequest = request;
    const key = record.id + " · " + record.machine;
    byId("issue-cloud-title").textContent = "雲端照片 · " + record.photoCount + " 張";
    byId("issue-cloud-caption").textContent = key;
    message("issue-cloud-status", "正在讀取預覽圖…");
    cloudDialog.showModal();
    try {
      const {images} = await bridge.previewDafuIssue(account, record.id, record.photoAt);
      if (cloudRequest !== request || !cloudDialog.open) return;
      if (!Array.isArray(images) || images.length !== record.previewCount || images.length > 12 ||
          !images.every(s => typeof s === "string" && s.length <= 160000 && s.length % 4 === 0 &&
            /^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(s))) throw Error("無法讀取預覽圖，請關閉後按「更新」。");
      showCloudGallery(images.map(s => "data:image/jpeg;base64," + s), record.photoCount, key);
    } catch (error) {
      if (cloudRequest === request && cloudDialog.open) message("issue-cloud-status", error.message, "error");
    }
  }
  byId("issue-cloud-close").addEventListener("click", closeCloudPhotos);
  window.addEventListener("pagehide", closeCloudPhotos);
  cloudDialog.addEventListener("close", () => { if (!cloudDialog.open) closeCloudPhotos(); });
