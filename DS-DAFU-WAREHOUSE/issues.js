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

function dafuPhotoName(name) {
  return typeof name === "string" && /\.(?:jpe?g|png|webp|heic|heif|bmp|gif|tiff?|avif)$/i.test(name);
}

function dafuMatchesPhoto(name, machine, id) {
  if (!dafuPhotoName(name)) return false;
  const stem = name.slice(0, name.lastIndexOf(".")).toUpperCase();
  const prefix = machine.trim().toUpperCase() + "_";
  const ticket = id.trim().toUpperCase();
  return [ticket, ticket.replace(/^WH-/, "WH_")].some(key =>
    stem === prefix + key || stem.startsWith(prefix + key + "_"));
}

// Graph can return a new webUrl for an existing file. Older manually pasted
// OneDrive links can also contain the item ID directly in their query string.
function dafuPhotoKey(link, id) {
  const url = new URL(link);
  if (!id && url.hostname === "onedrive.live.com") {
    const value = url.searchParams.get("id") || url.searchParams.get("resid");
    if (/^[\da-f]{16}!(?:s[\da-f]{32}|\d+)$/i.test(value)) id = value;
  }
  return id ? "item:" + id.toUpperCase() : link;
}

function dafuLocalKey({ folderId, name }) {
  return "sync:" + folderId + "/" + name.toUpperCase();
}

function dafuLocalPhotos(record) {
  if (!Array.isArray(record.localPhotos)) return [];
  return record.localPhotos.filter(photo => typeof photo?.folderId === "string" &&
    dafuMatchesPhoto(photo.name, record.machine, record.id) && !/[\\/]/.test(photo.name));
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
  const photoDetectionEnabled = photoEnabled && typeof bridge.findDafuIssuePhotos === "function";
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
  const detectPhotosButton = byId("issue-photo-detect");
  const photoCandidates = byId("issue-photo-candidates");
  const sync = bridge.syncFolder;
  const pickFolder = byId("issue-sync-pick");
  const scanFolder = byId("issue-sync-refresh");
  const stopFolder = byId("issue-sync-stop");
  const preview = byId("issue-sync-preview");
  const previewImage = byId("issue-sync-image");
  let syncFolder, previewRequest, imageUrl;
  const drive = bridge.oneDrive;
  const driveSettings = byId("issue-drive-settings");
  const driveClient = byId("issue-drive-client");
  const driveFolder = byId("issue-drive-folder");
  const disconnectButton = byId("issue-drive-disconnect");
  const detectionStatus = "issue-photo-detection-status";
  const listSync = byId("issue-list-sync");
  const listPick = byId("issue-list-pick");
  const listAllow = byId("issue-list-allow");
  const listStop = byId("issue-list-stop");
  let listFolder, listLookup, sourceChanged = false;
  const shared = bridge.photoIndex;
  const originalPreviewNote = byId("warehouse-preview-note")?.textContent;
  const pairForm = byId("issue-cloud-pair");
  const forget = byId("issue-cloud-forget");
  const cloudDialog = byId("issue-cloud-photos");
  const cloudLinks = byId("issue-cloud-links");
  const gallery = byId("issue-cloud-gallery");
  let cloudRequest;
  let sharedIndex, sharedActive = !!shared?.role();
  let detectedPhotos = new Map();
  let scannedCount = 0;
  let photoRecord;
  let photoSearch;
  const removePhotoDialog = byId("issue-photo-remove-dialog");
  const cancelRemoval = byId("issue-photo-remove-cancel");
  const confirmRemoval = byId("issue-photo-remove-confirm");
  let pendingRemoval;

  function updatePhotoField() {
    const show = photoEnabled && issueType.value === "部品NG";
    byId("issue-photo-field").hidden = photoField.disabled = !show;
    byId("issue-photo-folder-field").hidden = photoFolderField.disabled = !show;
  }

  function updateDriveControls() {
    const connected = drive?.connected();
    byId("issue-sync-controls").hidden = !sync || connected;
    byId("issue-sync-note").textContent = syncFolder
      ? "同步資料夾 · " + syncFolder.handle.name + "　照片僅限此電腦查看。"
      : "選取 OneDrive 同步資料夾。只比對檔名，查看時才讀取原圖。";
    pickFolder.textContent = syncFolder ? "更換資料夾" : "選擇同步資料夾";
    pickFolder.className = syncFolder ? "secondary-btn" : "primary-btn";
    pickFolder.disabled = scanFolder.disabled = stopFolder.disabled = !!photoSearch || savePhotosButton.disabled;
    scanFolder.hidden = stopFolder.hidden = !syncFolder;
    driveSettings.hidden = !drive || connected || !!syncFolder;
    disconnectButton.hidden = !connected;
    detectPhotosButton.hidden = !!syncFolder || !!(sync && drive && !connected && !driveSettings.open);
    detectPhotosButton.textContent = drive && !connected ? "登入 Microsoft 並偵測" : "重新偵測";
    detectPhotosButton.disabled = driveClient.disabled = driveFolder.disabled = !!photoSearch || savePhotosButton.disabled;
    savePhotosButton.textContent = syncFolder ? "確認附加" : "儲存連結";
  }

  function stopPhotoSearch() {
    photoSearch?.abort();
    photoSearch = null;
    photoCandidates.replaceChildren();
  }

  function openPhotoDialog(record) {
    stopPhotoSearch();
    syncFolder = null;
    photoRecord = record;
    byId("issue-photo-title").textContent = "補照片 · " + record.id;
    addPhotoField.value = "";
    addPhotoFolderField.value = "";
    message("issue-photo-status", "");
    if (photoDetectionEnabled) {
      if (drive && !drive.connected()) {
        const settings = drive.settings();
        driveClient.value = settings.clientId;
        driveFolder.value = settings.folderId;
        driveSettings.open = false;
        message(detectionStatus, sync ? "" : "同步資料夾需使用電腦版 Chrome 或 Edge。也可使用雲端連線或手動貼連結。");
      }
      updateDriveControls();
    }
    addPhotoField.autofocus = !sync || !!drive?.connected();
    pickFolder.autofocus = !addPhotoField.autofocus;
    photoDialog.showModal();
    if (photoDetectionEnabled && (!drive || drive.connected())) void detectPhotos();
    else if (photoDetectionEnabled && sync) void scanSyncFolder("auto");
  }

  function selectionKeys() {
    return new Set(selectedPhotos().map(input => input.dataset.key));
  }

  async function scanSyncFolder(mode) {
    if (!photoDialog.open || photoSearch || savePhotosButton.disabled) return;
    const lookup = new AbortController();
    photoSearch = lookup;
    const current = () => photoSearch === lookup && photoDialog.open;
    const prior = selectionKeys();
    updateDriveControls();
    try {
      let folder = syncFolder;
      if (mode === "auto") folder = await sync.active();
      if (mode === "refresh") sourceChanged = true;
      if (mode === "pick" || mode === "stop") {
        folder = await sync.choose(lookup.signal, mode === "stop");
        sourceChanged = true;
      }
      if (!current()) return;
      photoCandidates.replaceChildren();
      syncFolder = folder;
      scanFolder.textContent = "重新偵測";
      if (!folder) {
        message(detectionStatus, mode === "stop" ? "已停止自動偵測，已附加的照片仍可查看。" : "");
        return;
      }
      driveSettings.open = false;
      updateDriveControls();
      message(detectionStatus, "正在比對 " + photoRecord.machine + " · " + photoRecord.id + " 的檔名…");
      const files = await sync.list(folder, photoRecord, lookup.signal, mode === "refresh");
      if (!current()) return;
      if (!files) {
        scanFolder.textContent = "允許讀取並偵測";
        message(detectionStatus, "請允許瀏覽器讀取「" + folder.handle.name + "」，或重新選擇同步資料夾。");
        return;
      }
      showPhotoCandidates(files, prior);
    } catch (error) {
      if (!current() || error.name === "AbortError") return;
      const reason = error.name === "NotFoundError" ? "找不到原資料夾，請重新選擇。"
        : error.name === "NotAllowedError" ? "未取得讀取權限，請重新選擇並允許讀取。"
        : "無法讀取同步資料夾，請確認瀏覽器允許存取資料夾和儲存網站資料。";
      message(detectionStatus, reason, "error");
    } finally {
      if (photoSearch === lookup) {
        photoSearch = null;
        updateDriveControls();
      }
    }
  }

  async function detectPhotos() {
    if (!photoDialog.open || photoSearch || savePhotosButton.disabled) return;
    const { machine, id } = photoRecord;
    const { photoFolderLinks } = dafuIssueAttachments(photoRecord);
    const priorSelection = selectionKeys();
    photoCandidates.replaceChildren();
    const lookup = new AbortController();
    photoSearch = lookup;
    let timeout;
    const isCurrent = () => photoSearch === lookup && photoDialog.open;
    updateDriveControls();
    try {
      if (drive && !drive.connected()) {
        const clientId = driveClient.value.trim();
        const folderId = driveFolder.value.trim();
        if (!clientId || !folderId) {
          driveSettings.open = true;
          message(detectionStatus, "請填入用戶端 ID 和資料夾 ID，再按登入。");
          return;
        }
        driveSettings.open = true;
        message(detectionStatus, "請在 Microsoft 視窗選擇有資料夾檢視權限的個人帳號。");
        timeout = setTimeout(() => lookup.abort(), 180000);
        await drive.connect({ clientId, folderId }, lookup.signal);
        sourceChanged = true;
        clearTimeout(timeout);
        if (!isCurrent()) return;
        driveSettings.open = false;
        updateDriveControls();
      }
      timeout = setTimeout(() => lookup.abort(), 30000);
      message(detectionStatus, "正在查找 " + machine + " · " + id + " 的照片…");
      const files = await bridge.findDafuIssuePhotos(account, { machine, id, photoFolderLinks }, lookup.signal);
      if (!isCurrent()) return;
      lookup.signal.throwIfAborted();
      showPhotoCandidates(files, priorSelection);
    } catch (error) {
      if (!isCurrent()) return;
      if (drive && !drive.connected() && detectedPhotos.size) sourceChanged = true;
      const reason = lookup.signal.aborted ? "連線逾時，請重試。"
        : error instanceof TypeError || error instanceof SyntaxError ? "連線失敗，請檢查網路和 SPA 設定。" : error.message;
      message(detectionStatus, reason + " 仍可手動貼連結。", "error");
    } finally {
      clearTimeout(timeout);
      if (photoSearch === lookup) {
        photoSearch = null;
        updateDriveControls();
      }
    }
  }

  function showPhotoCandidates(files, priorSelection, source = "") {
    const { machine, id } = photoRecord;
    const { photoLinks, photoFolderLinks } = dafuIssueAttachments(photoRecord);
    const known = new Set([...photoLinks, ...photoFolderLinks]);
    const keys = new Set([...known].map(link => dafuPhotoKey(link, photoRecord.photoIds?.[link])));
    for (const photo of dafuLocalPhotos(photoRecord)) keys.add(dafuLocalKey(photo));
    const candidates = [];
    for (const file of files) {
      if (!dafuMatchesPhoto(file.name, machine, id)) continue;
      const local = file.folderId && file.folderId === syncFolder?.id && !file.webUrl;
      const link = local ? null : dafuOneDriveLink(file.webUrl);
      if (!local && (!link || known.has(link))) continue;
      const key = local ? dafuLocalKey(file) : dafuPhotoKey(link, file.id);
      if (keys.has(key)) continue;
      keys.add(key);
      if (link) known.add(link);
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.dataset.key = key;
      checkbox.value = local ? file.name : link;
      if (local) checkbox.dataset.folder = file.folderId;
      if (file.id) checkbox.dataset.id = file.id;
      checkbox.checked = priorSelection.has(key);
      const label = element("label");
      label.append(checkbox, element("span", file.name));
      candidates.push(label);
    }
    photoCandidates.replaceChildren(...candidates);
    message(detectionStatus, source + (candidates.length
      ? "找到 " + candidates.length + " 張新照片。勾選後按「" + savePhotosButton.textContent + "」。"
      : machine + " · " + id + " 目前沒有符合的新照片。"));
  }

  // Let an operator without an Entra app paste the response from the same
  // Graph folder query. Never persist the response or request an access token.
  function pastePhotoList(event) {
    const text = event.clipboardData?.getData("text/plain")?.trim();
    if (!text?.startsWith("{")) return;
    event.preventDefault();
    if (savePhotosButton.disabled) return;
    stopPhotoSearch();
    updateDriveControls();
    try {
      const page = JSON.parse(text);
      const context = page["@odata.context"];
      if (!Array.isArray(page.value) || typeof context !== "string" ||
          !context.startsWith("https://graph.microsoft.com/v1.0/$metadata#drives(") ||
          !context.includes("/children(")) throw new Error();
      const files = page.value.filter(item => {
        if (!item?.id || typeof item.id !== "string" || item.folder || !dafuOneDriveLink(item.webUrl)) return false;
        const url = new URL(item.webUrl);
        return url.hostname === "onedrive.live.com" && url.searchParams.get("id") === item.id;
      });
      const source = page["@odata.nextLink"] ? "已讀取貼上的這一頁，還有下一頁。" : "貼上清單 · ";
      driveSettings.open = false;
      showPhotoCandidates(files, new Set(), source);
    } catch {
      message(detectionStatus, "請貼上 Graph Explorer 的資料夾查詢結果，包含 id、name 和 webUrl。", "error");
    }
  }

  function selectedPhotos() {
    return [...photoCandidates.querySelectorAll("input:checked")];
  }

  async function savePhotos(event) {
    event.preventDefault();
    if (savePhotosButton.disabled) return;
    try {
      const selected = selectedPhotos();
      const localPhotos = selected.filter(input => input.dataset.folder)
        .map(input => ({ folderId: input.dataset.folder, name: input.value }));
      const links = dafuIssueAttachments({
        photoLinks: [...selected.filter(input => !input.dataset.folder).map(input => input.value), ...parseDafuOneDriveLinks(addPhotoField.value)],
        photoFolderLinks: parseDafuOneDriveLinks(addPhotoFolderField.value),
      });
      if (!localPhotos.length && !links.photoLinks.length && !links.photoFolderLinks.length) {
        throw new Error(photoCandidates.childElementCount
          ? "請勾選要附加的照片，或貼上 OneDrive 連結。"
          : sync && !drive?.connected() ? "請先偵測並勾選照片，或貼上 OneDrive 連結。" : "請貼上 OneDrive 照片或資料夾連結。");
      }
      savePhotosButton.disabled = cancelPhotosButton.disabled = true;
      if (photoDetectionEnabled) updateDriveControls();
      message("issue-photo-status", "正在儲存…");
      const photoIds = Object.fromEntries(selected.filter(input => input.dataset.id)
        .map(input => [input.value, input.dataset.id]));
      const result = await bridge.addDafuIssuePhotos(account, {
        id: photoRecord.id, ...links, ...(Object.keys(photoIds).length ? { photoIds } : {}),
        ...(localPhotos.length ? { localPhotos } : {}),
      });
      if (result?.addedPhotoCount === 0 && !result.addedFolderCount) {
        message("issue-photo-status", "這些照片或連結已在異常單中。", "error");
        return;
      }
      photoDialog.close();
      void refresh();
    } catch (error) {
      message("issue-photo-status", error.message || "儲存連結失敗，請重試。", "error");
    } finally {
      savePhotosButton.disabled = cancelPhotosButton.disabled = false;
      if (photoDetectionEnabled) updateDriveControls();
    }
  }

  function openPhotoRemoval(id, photoLink, label, folder) {
    pendingRemoval = typeof photoLink === "string" ? { id, photoLink } : { id, localPhoto: photoLink };
    byId("issue-photo-remove-note").textContent = !folder && detectedPhotos.has(id)
      ? "只會移除手動附加的紀錄，OneDrive 原檔會保留。符合檔名規則的照片仍會自動顯示。"
      : "此連結將從異常單移除，OneDrive 原檔會保留。";
    byId("issue-photo-remove-title").textContent = folder ? "移除資料夾連結" : "移除照片連結";
    byId("issue-photo-remove-target").textContent = id + " · " + (pendingRemoval.localPhoto?.name || label);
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

  function closePreview() {
    previewRequest?.abort();
    previewRequest = null;
    previewImage.hidden = true;
    previewImage.removeAttribute("src");
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    imageUrl = null;
  }

  async function previewLocalPhoto(photo) {
    closePreview();
    const lookup = new AbortController();
    previewRequest = lookup;
    byId("issue-sync-name").textContent = photo.name;
    previewImage.alt = photo.name;
    preview.showModal();
    message("issue-sync-status", "正在讀取照片，僅限線上的檔案需要網路連線…");
    try {
      if (!sync) throw new Error("請使用選擇同步資料夾時的電腦和瀏覽器。");
      const file = await sync.open(photo, lookup.signal);
      if (previewRequest !== lookup || !preview.open) return;
      imageUrl = URL.createObjectURL(file);
      previewImage.src = imageUrl;
      await previewImage.decode();
      if (previewRequest !== lookup || !preview.open) return;
      previewImage.hidden = false;
      message("issue-sync-status", "");
    } catch (error) {
      if (previewRequest !== lookup || !preview.open) return;
      const reason = error.name === "NotFoundError" ? "找不到原照片，請確認檔名或資料夾是否已變更。"
        : error.name === "EncodingError" ? "瀏覽器無法顯示此照片，請從檔案總管開啟。"
        : error.name === "Error" ? error.message : "讀取失敗，請確認 OneDrive 已同步、網路正常且允許讀取。";
      message("issue-sync-status", reason, "error");
    }
  }

  // Scanning never writes to the issue ledger. Each pass replaces the
  // previous results so a renamed or removed file stops matching on refresh.
  function indexListPhotos(files) {
    const records = new Map(snapshot.items.filter(record => record.type === "部品NG")
      .map(record => [code(record.id), record]));
    const matches = new Map();
    const seen = new Set();
    let matched = 0;
    for (const file of files) {
      const key = file.folderId ? dafuLocalKey(file) : dafuPhotoKey(file.webUrl, file.id);
      if (seen.has(key)) continue;
      seen.add(key);
      const ticket = /_WH[-_](\d+)(?=_|\.)/i.exec(file.name);
      if (!ticket) continue;
      const record = records.get("WH-" + ticket[1]);
      if (!record || !dafuMatchesPhoto(file.name, record.machine, record.id)) continue;
      if (!matches.has(record.id)) matches.set(record.id, []);
      matches.get(record.id).push(file);
      matched++;
    }
    detectedPhotos = matches;
    scannedCount = seen.size;
    return matched;
  }

  function displayPhotos(record) {
    const { photoLinks } = dafuIssueAttachments(record);
    const saved = dafuLocalPhotos(record);
    const keys = new Set([
      ...photoLinks.map(link => dafuPhotoKey(link, record.photoIds?.[link])),
      ...saved.map(dafuLocalKey),
    ]);
    const automatic = [];
    for (const file of sharedActive ? [] : detectedPhotos.get(record.id) || []) {
      const key = file.folderId ? dafuLocalKey(file) : dafuPhotoKey(file.webUrl, file.id);
      if (keys.has(key) || photoLinks.includes(file.webUrl)) continue;
      automatic.push(file.folderId ? file : file.webUrl);
    }
    return { links: [...photoLinks, ...saved, ...automatic], savedCount: photoLinks.length + saved.length };
  }

  function updatePairControls() {
    if (!shared) return;
    const role = shared.role();
    byId("issue-cloud-test").hidden = false;
    byId("warehouse-preview-note").textContent = role === "report" ? "範例資料 · 共用異常單內容及照片預覽"
      : role === "view" ? "範例資料 · 共用單據與照片唯讀，試填留在本機" : originalPreviewNote;
    byId("issue-cloud-manual").hidden = !role;
    pairForm.hidden = !!role;
    forget.hidden = !role;
    byId("issue-cloud-settings").querySelector("summary").textContent = "OneDrive 雲端測試 · " +
      (role === "report" ? "登記裝置" : role === "view" ? "檢視裝置" : "裝置配對");
  }

  function renderSharedRows() {
    if (!shared) return;
    const other = byId("issue-cloud-other");
    other.replaceChildren();
    other.hidden = true;
    if (!sharedActive || !sharedIndex) return;
    const viewer = shared.role() === "view";
    const shown = new Set(viewer ? [] : snapshot.items.map(shared.key));
    for (const record of sharedIndex.reports) {
      const key = shared.key(record);
      if (shown.has(key)) continue;
      shown.add(key);
      if (other.hidden) {
        other.hidden = false;
        other.append(element("strong", "共用異常單 · 唯讀"));
      }
      other.append(issueCard(record, "cloud"));
    }
    for (const key of sharedIndex.counts.keys()) {
      if (shown.has(key)) continue;
      if (other.hidden) {
        other.hidden = false;
        other.append(element("strong", "共用異常單"));
      }
      const [machine, id] = key.split("/");
      const row = element("div", undefined, "issue-cloud-row");
      row.append(element("span", id + " · " + machine), sharedPhotoControl(key),
        element("small", "待登記電腦同步單據內容", "machine-note"));
      other.append(row);
    }
    if (viewer && !other.hidden && snapshot.items.length) other.append(element("strong", "本機試填單"));
  }

  function sharedCount(count) {
    if (count === undefined) return sharedIndex ? "尚未登記這張單" : "雲端張數待確認";
    if (count === null) return "尚無掃描結果";
    return (sharedIndex.failed || sharedIndex.capped || sharedIndex.pending ? "上次" : "雲端") + "照片 " + count + " 張";
  }

  function sharedPhotoControl(key) {
    const count = sharedIndex?.counts.get(key);
    const label = element("span", sharedCount(count), "issue-photo-count");
    if (!sharedIndex?.openable.has(key)) return label;
    const button = action("", () => openCloudPhotos(key), "secondary-btn issue-cloud-open");
    button.append(label, element("span", sharedIndex.previews.has(key) ? "查看 ›" : "原圖 ↗"));
    button.setAttribute("aria-haspopup", "dialog");
    button.setAttribute("aria-label", "查看 " + key + " 的" + label.textContent);
    return button;
  }

  function closeCloudPhotos() {
    cloudRequest?.abort();
    cloudRequest = null;
    gallery.replaceChildren();
    gallery.hidden = true;
    cloudDialog.classList.remove("has-preview");
    cloudDialog.onkeydown = null;
    cloudLinks.replaceChildren();
    if (cloudDialog.open) cloudDialog.close();
  }

  function showCloudGallery(images, count, key) {
    let index = 0, start, zoomed = false;
    const stage = element("div", undefined, "issue-cloud-stage");
    const image = element("img");
    const step = element("span", "", "issue-cloud-position");
    step.setAttribute("aria-live", "polite");
    const prev = action("上一張", () => go(index - 1));
    const next = action("下一張", () => go(index + 1));
    const zoom = action("放大", () => scale(!zoomed));
    function scale(value) {
      zoomed = value;
      stage.classList.toggle("zoomed", value);
      zoom.textContent = value ? "還原" : "放大";
      zoom.setAttribute("aria-pressed", String(value));
      stage.scrollTop = stage.scrollLeft = 0;
    }
    function go(i) {
      if (i < 0 || i >= images.length) return;
      index = i;
      scale(false);
      prev.disabled = index === 0;
      next.disabled = index === images.length - 1;
      step.textContent = (index + 1) + " / " + images.length;
      image.alt = key + " 照片 " + (index + 1);
      image.src = images[index];
    }
    image.onerror = () => message("issue-cloud-status", "預覽圖無法顯示，請關閉後按更新。", "error");
    stage.append(image);
    stage.addEventListener("touchstart", event => {
      start = !zoomed && event.touches.length === 1 ? event.touches[0] : null;
    }, { passive:true });
    stage.addEventListener("touchend", event => {
      if (!start || zoomed || event.touches.length) return;
      const dx = event.changedTouches[0].clientX - start.clientX;
      const dy = event.changedTouches[0].clientY - start.clientY;
      start = null;
      if (Math.abs(dx) > Math.max(40, Math.abs(dy))) go(index + (dx < 0 ? 1 : -1));
    }, { passive:true });
    cloudDialog.onkeydown = event => {
      if (!zoomed && ["ArrowLeft","ArrowRight"].includes(event.key)) {
        event.preventDefault();
        go(index + (event.key === "ArrowRight" ? 1 : -1));
      }
    };
    const controls = element("div", undefined, "issue-cloud-controls");
    controls.append(prev, step, next, zoom);
    gallery.replaceChildren(stage,controls);
    gallery.hidden = false;
    cloudDialog.classList.add("has-preview");
    message("issue-cloud-status", images.length < count ? "本次只產生前 " + images.length + " 張預覽圖。" :
      (count > 1 ? "左右滑動可切換照片，放大後可拖曳查看。" : "放大後可拖曳查看。"));
    go(0);
  }

  async function openCloudPhotos(key, original = false) {
    const snapshot = sharedIndex;
    if (!snapshot?.openable.has(key) || (cloudDialog.open && !original)) return;
    const [machine, id] = key.split("/");
    const count = snapshot.counts.get(key);
    const request = new AbortController();
    cloudRequest = request;
    byId("issue-cloud-title").textContent = "雲端照片 · " + count + " 張";
    byId("issue-cloud-caption").textContent = id + " · " + machine;
    message("issue-cloud-status", "正在讀取照片清單…");
    if (!cloudDialog.open) cloudDialog.showModal();
    const timer = setTimeout(() => request.abort(), 30000);
    try {
      if (!original && snapshot.previews.has(key)) {
        const images = await shared.preview(key, snapshot.at, snapshot.previews.get(key), request.signal);
        if (cloudRequest !== request || sharedIndex !== snapshot || !cloudDialog.open) return;
        showCloudGallery(images, count, key);
        const full = action("用 OneDrive 開原圖（可能需登入）", () => {
          full.remove();
          void openCloudPhotos(key, true);
        }, "text-btn");
        gallery.append(full);
        return;
      }
      const urls = await shared.photos(key, snapshot.at, count, request.signal);
      if (cloudRequest !== request || sharedIndex !== snapshot || !cloudDialog.open) return;
      message("issue-cloud-status", (original ? "" : "本次掃描未提供預覽。") + "開啟 OneDrive 原圖可能需要登入。");
      // Native links keep the second tap a user gesture, including on iOS.
      let offset = 0;
      function showMore() {
        more.remove();
        const end = Math.min(offset + 30, urls.length);
        while (offset < end) {
          const link = element("a", "照片 " + String(offset + 1).padStart(2, "0"));
          link.href = urls[offset++];
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.append(element("span", "OneDrive ↗"));
          cloudLinks.append(link);
        }
        if (offset < urls.length) cloudLinks.append(more);
      }
      const more = action("顯示更多照片", showMore);
      showMore();
    } catch (error) {
      if (cloudRequest === request) {
        message("issue-cloud-status", request.signal.aborted ? "讀取逾時，請關閉後再試。" : error.message, "error");
      }
    } finally {
      clearTimeout(timer);
    }
  }

  async function scanSharedPhotos(signal, mode) {
    indexListPhotos([]);
    sharedIndex = null;
    renderLists();
    message("issue-list-scan", "正在查詢 OneDrive test 的共用張數…");
    const data = await shared.read(snapshot.items, signal, mode === "refresh");
    signal.throwIfAborted();
    sharedIndex = data;
    const summary = data.at ? "上次成功掃描 " + formatTime(data.at) +
      " · 讀到 " + data.total + " 張，符合已登記異常單 " + data.matched + " 張。" +
      (data.total && !data.matched ? "請核對機番和單號。" : "") : "尚無成功掃描紀錄。";
    const state = data.capped ? "今天已達測試上限，明天再試。" : data.pending ? "雲端掃描中，請稍後按更新。"
      : data.failed ? "雲端掃描未完成。" : "";
    const hint = data.legacy ? "等待測試後端更新為 0.7.3，暫時只同步張數。" :
      data.reports.length ? "異常單 " + data.reports.length + " 筆，最後變更 " + formatTime(data.syncedAt) + "。" :
      (shared.role() === "report" ? "這台電腦沒有測試單可登記。" : "請在原登記電腦的異常單清單按「更新」。");
    const missing = !state && Array.from(data.counts).some(([key, count]) => count > 0 && !data.openable.has(key));
    message("issue-list-scan", state + summary + hint + (missing ? "部分照片連結尚未同步，目前僅顯示張數。" : ""),
      data.failed || data.capped || !data.at ? "error" : "");
  }

  async function scanListPhotos(mode = "auto") {
    if (!photoDetectionEnabled || (!sync?.listPhotos && !drive?.listPhotos)) return;
    if (shared) closeCloudPhotos();
    listLookup?.abort();
    const lookup = new AbortController();
    listLookup = lookup;
    const { signal } = lookup;
    updatePairControls();
    sharedActive = !!shared?.role();
    sharedIndex = null;
    const cloud = drive?.connected() && !!drive.listPhotos;
    const status = "issue-list-scan";
    const previous = byId(status).textContent;
    const previousError = byId(status).dataset.error === "true";
    listSync.hidden = false;
    listAllow.disabled = listPick.disabled = listStop.disabled = true;
    listSync.setAttribute("aria-busy", "true");
    let needsPermission = false;
    let timer;
    try {
      if (sharedActive) {
        listFolder = null;
        timer = setTimeout(() => lookup.abort(), 30000);
        await scanSharedPhotos(signal, mode);
        return;
      }
      let folder;
      if (!cloud && sync) {
        if (mode === "pick" || mode === "stop") folder = await sync.choose(signal, mode === "stop");
        else folder = mode === "allow" ? listFolder : await sync.active();
      }
      if (signal.aborted) return;
      listFolder = folder;
      if (!cloud && !folder) {
        indexListPhotos([]);
        message(status, !sync ? "自動讀取同步資料夾請使用電腦版 Chrome 或 Edge。"
          : mode === "stop" ? "已停止偵測。手動附加的照片仍會保留。"
          : "選擇電腦上的照片資料夾，開啟清單或按「更新」時會自動比對檔名。");
        return;
      }
      message(status, "正在比對照片檔名…");
      timer = setTimeout(() => lookup.abort(), 30000);
      const files = cloud ? await drive.listPhotos(signal) : await sync.listPhotos(folder, signal, mode === "allow");
      signal.throwIfAborted();
      if (!files) {
        indexListPhotos([]);
        needsPermission = true;
        message(status, "尚未取得資料夾讀取權限，目前只列出手動附加的照片。", "error");
        return;
      }
      const matched = indexListPhotos(files);
      message(status, "讀到 " + scannedCount + " 張照片，符合異常單 " + matched + " 張。" +
        (scannedCount && !matched ? "請核對機番和單號。" : ""));
    } catch (error) {
      if (listLookup !== lookup) return;
      if (mode === "pick" && error.name === "AbortError" && !signal.aborted) {
        needsPermission = !listAllow.hidden;
        message(status, previous, previousError ? "error" : "");
        return;
      }
      indexListPhotos([]);
      if (sharedActive) {
        sharedIndex = null;
        message(status, signal.aborted ? "雲端回覆逾時，請按「更新」重試。" : error.message, "error");
        return;
      }
      needsPermission = !!listFolder && error.name === "NotAllowedError";
      const reason = signal.aborted ? "照片偵測逾時，請按「更新」重試。"
        : cloud && error.name === "Error" ? error.message
        : error.name === "NotFoundError" ? "找不到原資料夾，請重新選擇。"
        : "照片偵測失敗，請檢查讀取權限和同步狀態。";
      message(status, reason + " 目前只列出手動附加的照片。", "error");
    } finally {
      clearTimeout(timer);
      if (listLookup === lookup) {
        listLookup = null;
        listSync.removeAttribute("aria-busy");
        const online = drive?.connected();
        byId("issue-list-source").textContent = sharedActive ? "OneDrive · test 共用張數（手動掃描）" : online ? "OneDrive 雲端照片"
          : listFolder ? "OneDrive · " + listFolder.handle.name : "OneDrive 照片";
        listAllow.hidden = !needsPermission;
        listPick.hidden = sharedActive || !sync || !!online;
        listPick.textContent = listFolder ? "更換資料夾" : "選擇同步資料夾";
        listStop.hidden = !listFolder;
        listAllow.disabled = listPick.disabled = listStop.disabled = false;
        for (const id of ["issue-records-refresh-status", "issue-review-refresh-status"]) message(id, "");
        renderLists();
      }
    }
  }

  function photoActions(record) {
    const { photoFolderLinks: folders } = dafuIssueAttachments(record);
    const { links, savedCount } = displayPhotos(record);
    const actions = element("div", undefined, "issue-actions issue-photo-actions");
    const draft = sharedActive && shared.role() === "view";
    if (draft) {
      actions.append(element("span", "本機附件 " + savedCount + " 筆", "machine-note"));
    } else if (sharedActive) {
      actions.append(sharedPhotoControl(shared.key(record)));
      if (savedCount) actions.append(element("span", "另有本機附件紀錄 " + savedCount + " 筆（可能重疊）", "machine-note"));
    } else {
      actions.append(element("span", "照片 " + links.length + " 張", "machine-note issue-photo-count"));
    }
    if (links.length > savedCount) {
      const note = savedCount ? "含自動偵測 " + (links.length - savedCount) + " 張" : "自動偵測";
      actions.append(element("span", note, "issue-photo-auto"));
    }
    const photoLink = (url, label) => {
      if (typeof url !== "string") {
        const view = action(label + "（本機）", () => previewLocalPhoto(url), "text-btn");
        view.title = url.name;
        return view;
      }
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
      if (savedCount) appendRemoval(actions, links[0], "照片 1");
    } else if (links.length > 1) {
      const details = element("details");
      const list = element("ul");
      links.forEach((url, index) => {
        const item = element("li");
        const label = "照片 " + (index + 1);
        item.append(photoLink(url, label));
        if (index < savedCount) appendRemoval(item, url, label);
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
    if (sharedActive && !draft && sharedIndex?.total && !sharedIndex.failed && !sharedIndex.pending && !sharedIndex.capped &&
        sharedIndex.counts.get(shared.key(record)) === 0) {
      const example = record.machine + "_" + record.id.replace(/^WH-/, "WH_") + "_01.jpg";
      actions.append(element("span", "請核對 test 內的檔名，例如 " + example, "machine-note issue-photo-hint"));
    }
    if (!sharedActive && scannedCount && !detectedPhotos.has(record.id)) {
      const example = record.machine + "_" + record.id.replace(/^WH-/, "WH_") + "_01.jpg";
      actions.append(element("span", "未找到符合這張單的檔名。範例 " + example, "machine-note issue-photo-hint"));
    }
    return actions;
  }

  function issueCard(record, scope) {
    const article = element("article", undefined, "issue-result");
    const cloudOnly = scope === "cloud";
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
    badges.append(status);
    if (!cloudOnly) badges.append(read);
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
    if (record.type === "部品NG") article.append(cloudOnly ? sharedPhotoControl(shared.key(record)) : photoActions(record));
    if (record.reviewedAt) {
      article.append(element("p", [labels[record.status], formatTime(record.reviewedAt), record.reviewedBy].join(" · "), "machine-note"));
    }
    if (cloudOnly) return article;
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
    byId("dafu-module").querySelectorAll(".issue-result:not([data-scope=cloud])").forEach(renderReadStatus);
  }

  function renderLists() {
    byId("issue-tab-review").hidden = !snapshot.canReview;
    if (!snapshot.canReview && activeTab === "review") selectTab("records");
    renderUnreadCounts();
    renderSharedRows();
    if (sharedActive && !snapshot.items.length && !byId("issue-cloud-other").hidden) {
      byId("issue-record-list").replaceChildren();
    } else {
      renderList("issue-record-list", snapshot.items, sharedActive ? "這台裝置沒有本機異常單。" : "目前沒有異常單。");
    }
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

  async function refreshIssueList(mode = "auto") {
    const ok = await refresh();
    if (ok && activeTab !== "workbench" && !byId("issue-view").hidden) await scanListPhotos(mode);
    return ok;
  }

  async function refreshFromButton(button) {
    const scope = button.dataset.scope;
    const statusId = "issue-" + scope + "-refresh-status";
    button.disabled = true;
    button.textContent = "更新中…";
    button.setAttribute("aria-busy", "true");
    message(statusId, "正在更新異常單…");
    try {
      if (!(await refreshIssueList("refresh"))) {
        message(statusId, "更新失敗，請再試一次。", "error");
        return;
      }
      if (sharedActive) {
        const error = byId("issue-list-scan").dataset.error === "true";
        message(statusId, scope === "review" || error ? byId("issue-list-scan").textContent : "", error ? "error" : "");
        return;
      }
      const records = scope === "review" ? reviews() : snapshot.items;
      const photos = records.reduce((count, record) =>
        count + (record.type === "部品NG" ? displayPhotos(record).links.length : 0), 0);
      const time = formatTime(new Date()).slice(-8);
      const incomplete = byId("issue-list-scan").dataset.error === "true";
      const summary = incomplete ? "偵測未完成，手動附加 " : "共 ";
      message(statusId, "已更新 " + time + " · " + records.length + " 筆異常單 · " + summary + photos + " 張照片",
        incomplete ? "error" : "success");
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
      if (shared?.role() === "report") void refreshIssueListAfterEdit("issue-report-status");
      else void refresh();
    } catch (error) {
      message("issue-report-status", error.message || "建立異常單失敗，請重試。", "error");
    } finally {
      submit.disabled = false;
    }
  }

  async function refreshIssueListAfterEdit(statusId) {
    const ok = await refresh();
    if (shared?.role() !== "report") return;
    if (ok) await scanListPhotos();
    if (!ok || !sharedIndex) {
      message(statusId, byId(statusId).textContent + " 請到異常單按「更新」確認同步。");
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
      await refreshIssueListAfterEdit("issue-review-status");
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
  photoDialog.addEventListener("close", () => {
    if (photoDialog.open) return;
    stopPhotoSearch();
    if (sourceChanged) {
      sourceChanged = false;
      void refreshIssueList();
    }
  });
  if (shared) {
    updatePairControls();
    byId("issue-cloud-close").addEventListener("click", closeCloudPhotos);
    window.addEventListener("pagehide", closeCloudPhotos);
    cloudDialog.addEventListener("close", () => { if (!cloudDialog.open) closeCloudPhotos(); });
    pairForm.addEventListener("submit", async event => {
      event.preventDefault();
      const input = byId("issue-cloud-code");
      const submit = pairForm.querySelector("button");
      if (submit.disabled) return;
      submit.disabled = true;
      const code = input.value.trim();
      input.value = "";
      message("issue-cloud-note", "正在配對…");
      try {
        await shared.pair(code, AbortSignal.timeout(30000));
        byId("issue-cloud-settings").open = false;
        message("issue-cloud-note", "");
        await refreshIssueList();
      } catch (error) {
        message("issue-cloud-note", error.name === "TimeoutError" ? "配對逾時，請確認連線。" : error.message, "error");
      } finally { submit.disabled = false; }
    });
    forget.addEventListener("click", () => {
      closeCloudPhotos();
      shared.forget();
      byId("issue-cloud-settings").open = false;
      void refreshIssueList();
    });
    window.addEventListener("storage", event => {
      if (!shared.changed(event)) return;
      closeCloudPhotos();
      listLookup?.abort();
      sharedIndex = null;
      sharedActive = !!shared.role();
      updatePairControls();
      renderLists();
      void refreshIssueList();
    });
  }
  byId("issue-photo-detection").hidden = !photoDetectionEnabled;
  if (photoDetectionEnabled) {
    addPhotoField.rows = 2;
    addPhotoField.addEventListener("paste", pastePhotoList);
    byId("issue-photo-add-hint").textContent = "手動補充時每行一個連結，也可貼上 Graph Explorer 的資料夾查詢結果。";
    if (sync) {
      listPick.addEventListener("click", () => scanListPhotos("pick"));
      listAllow.addEventListener("click", () => scanListPhotos("allow"));
      listStop.addEventListener("click", () => scanListPhotos("stop"));
      pickFolder.addEventListener("click", () => scanSyncFolder("pick"));
      scanFolder.addEventListener("click", () => scanSyncFolder("refresh"));
      stopFolder.addEventListener("click", () => scanSyncFolder("stop"));
      driveSettings.addEventListener("toggle", updateDriveControls);
    }
  }
  preview.addEventListener("close", () => { if (!preview.open) closePreview(); });
  detectPhotosButton.addEventListener("click", detectPhotos);
  disconnectButton.addEventListener("click", () => {
    stopPhotoSearch();
    drive.disconnect();
    sourceChanged = true;
    updateDriveControls();
    message(detectionStatus, "此分頁已中斷連線。可展開設定更換資料夾，或重新登入。");
  });
  driveSettings.addEventListener("keydown", event => {
    if (event.key === "Enter" && event.target.tagName === "INPUT" && !event.isComposing) {
      event.preventDefault();
      void detectPhotos();
    }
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
      if (tab !== "workbench") void refreshIssueList();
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
      if (visible[target] !== "workbench") void refreshIssueList();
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
      void refreshIssueList();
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
