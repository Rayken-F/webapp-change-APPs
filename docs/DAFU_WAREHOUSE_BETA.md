# 大福倉儲 BETA 發布

大福程式在 `beta/dafu-warehouse`。公開的 GitHub Pages 預覽只部署 `DS-DAFU-WAREHOUSE-BETA/`，網址固定為 `https://rayken-f.github.io/webapp-change-APPs/DS-DAFU-WAREHOUSE-BETA/`。

頁面使用生成腳本內的範例機台、採購與領料資料。試填入料、部品與條碼對照保留在當前瀏覽器，由本機模擬後台回覆。自 0.6.13 起，「部品NG」補照片可另外連線個人版 OneDrive。公開程式碼不含個人資料夾設定。

## OneDrive 補照片（0.6.13）

1. 在可管理的 Microsoft Entra 目錄建立支援個人 Microsoft 帳戶的應用程式。新增單頁應用程式（SPA）重新導向 URI `https://rayken-f.github.io/webapp-change-APPs/DS-DAFU-WAREHOUSE-BETA/`。Microsoft Graph 使用委派的 `Files.Read`。不需要用戶端密碼或隱含授與。
2. 回到建立異常單的同一瀏覽器。「選單 → 異常處理台 → 異常單 → 部品NG → 補照片 → 連線設定」填入應用程式（用戶端）ID 和目標資料夾本身的完整 ID。個人版 ID 包含磁碟識別碼、驚嘆號及項目識別碼。可從該資料夾內任一照片的 `parentReference.id` 取得。
3. 按「登入 Microsoft 並偵測」，選擇有檢視權限的個人帳號。Files.Read 可以讀取個人檔案。BETA 只向 Graph 查詢指定資料夾直屬項目的中繼資料，依機番與單號篩選，不開啟原圖或變更分享權限。手動附加的資料夾連結不會變更偵測位置。
4. 同一分頁授權有效時，開「補照片」即自動查找。新增檔案後可按「重新偵測」。勾選後按「儲存連結」才會寫入瀏覽器內的異常單。「中斷連線」可清除分頁內的權杖，再編輯設定。重新載入後需重新登入。瀏覽器僅記住設定的兩個 ID 和已儲存的異常單資料。
5. 沒有可用的應用程式註冊時，可在 Graph Explorer 使用 `GET /v1.0/drives/{driveId}/items/{folderId}/children?$select=id,name,webUrl`，將「Response preview」完整 JSON 貼到「OneDrive 照片連結」欄，勾選並儲存。只比對貼上的這一頁，請勿貼上存取權杖。原本逐行貼連結也可使用。

驗收時以機番 `BETA-M02`、單號 `WH-000001` 為例，檔名 `BETA-M02_WH_000001_01.jpg` 及 `BETA-M02_WH_000001_02.jpg` 應各列一次。取消後不新增，兩張都尚未附加時勾選儲存後顯示「照片 2 張」。再查無新照片，另附的資料夾不計張數。點「查看照片」後選擇照片，以具備檢視權限的帳號核對。失敗時提供畫面錯誤文字及 Microsoft 的錯誤代號即可。

在已安裝 Playwright 的環境執行 `node tests/dafu-beta-onedrive.browser.cjs` 驗證模擬登入、分頁與候選清單流程。可用 `EDGE_EXECUTABLE` 指定 Chromium 路徑。測試不會登入真實帳號，仍需在 BETA 進行實際授權驗收。

## 更新與 HOTFIX

1. 從 `beta/dafu-warehouse` 修正模組。更新生成腳本中的 BETA 版號。
2. 執行 `node tools/build-dafu-beta.cjs` 及 `node tools/build-dafu-beta.cjs --check`。驗證搜尋 `P-DEMO-001` 或 `B-DEMO-041` 能找到 `BETA-M01`，履歷三個頁籤能切換。到入料頁掃 `DSP000123`，選鋁擠、矩形鋁擠及其中一種規格，填機番、數量後儲存。確認已同步再掃同碼，檢查部品自動帶入及數量可重新填寫。
3. 提交 BETA 分支。從最新的 `main` 開發布分支，只帶入重建後的 `DS-DAFU-WAREHOUSE-BETA/index.html`，以 PR 發布。核對 PR 只含 BETA 目錄，合併後確認 Pages 已部署、網址回應的是本次版號。
4. 已測試的正式改動另行審核。BETA 預覽不會接通正式工作台的選單、登入、入料 API 或 Sheets。

私人 Apps Script 套件在後端儲存庫的同名 BETA 分支，依工作台現有 session 驗證。要做現場測試，先依後端接線說明配對測試資料來源。

## 出貨、提貨與設備日誌驗收（0.4.2）

1. 開啟 `BETA-M01` 的機台履歷。在「更新履歷」左側按「設備出貨」，只填 P 單 `P-BETA-300`，B 單留空，按「送出設備出貨」。
2. 同一機台按「單品出貨」，勾選「跟隨設備出貨」，填單品 P 單 `P-BETA-302`。B 單可留空，或填 `B-BETA-302`。送出後兩種狀態都應為 `Ready`，履歷上應看見各自的 P 單和單品共用棧板的註記。
3. 回到機台清單按「提貨完成」，只勾設備狀態旁的核取方塊。BETA 0.4.5 起，勾選後才顯示「檢視交付」。按下後核對清單中的機番和設備／單品類別，再按「確認交付」。設備狀態應為 `Delivery`，單品為 `Ready`。回到該機台的「設備日誌」，核對兩筆備妥紀錄和一筆設備提貨完成紀錄，以及各筆操作人、時間和單號。
4. 公開 BETA 預設用範例 Manager。想試一般使用者，開啟同一路徑加 `?role=operator`，清單會隱藏提貨操作。正式工作台以後台當次驗證的 DS 角色控管提貨。

BETA 0.4.1 可從「機台清單」開啟 `BETA-M03` 驗證「流用」機型的履歷只顯示「單品出貨」和「更新履歷」；一般機型如 `BETA-M01` 仍顯示「設備出貨」。
