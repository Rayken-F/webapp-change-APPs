# 大福倉儲 BETA 發布

大福程式在 `beta/dafu-warehouse`。公開的 GitHub Pages 預覽只部署 `DS-DAFU-WAREHOUSE-BETA/`，網址固定為 `https://rayken-f.github.io/webapp-change-APPs/DS-DAFU-WAREHOUSE-BETA/`。

頁面使用生成腳本內的範例機台、採購與領料資料。試填入料、部品與條碼對照保留在當前瀏覽器，由本機模擬後台回覆。公開頁面只使用生成腳本內的範例資料。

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
