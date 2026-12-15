# 大福倉儲 BETA 發布

大福程式在 `beta/dafu-warehouse`。公開的 GitHub Pages 預覽只部署 `DS-DAFU-WAREHOUSE-BETA/`，網址固定為 `https://rayken-f.github.io/webapp-change-APPs/DS-DAFU-WAREHOUSE-BETA/`。

頁面使用生成腳本內的範例機台、採購與領料資料。試填入料、部品與條碼對照保留在當前瀏覽器，由本機模擬後台回覆。公開頁面只使用生成腳本內的範例資料。

## 更新與 HOTFIX

1. 從 `beta/dafu-warehouse` 修正模組。更新生成腳本中的 BETA 版號。
2. 執行 `node tools/build-dafu-beta.cjs` 及 `node tools/build-dafu-beta.cjs --check`。驗證搜尋 `P-DEMO-001` 或 `B-DEMO-041` 能找到 `BETA-M01`，履歷三個頁籤能切換。到入料頁掃 `DSP000123`，選鋁擠、矩形鋁擠及其中一種規格，填機番、數量後儲存。確認已同步再掃同碼，檢查部品自動帶入及數量可重新填寫。可用另一個測試條碼新增部品，再重開確認條碼能查到。
3. 提交 BETA 分支。從最新的 `main` 開發布分支，只帶入重建後的 `DS-DAFU-WAREHOUSE-BETA/index.html`，以 PR 發布。核對 PR 只含 BETA 目錄，合併後確認 Pages 已部署、網址回應的是本次版號。
4. 已測試的正式改動另行審核。BETA 預覽不會接通正式工作台的選單、登入、入料 API 或 Sheets。

私人 Apps Script 套件在後端儲存庫的同名 BETA 分支，依工作台現有 session 驗證。要做現場測試，先依後端接線說明配對測試資料來源。

## 出貨與庫存驗收（0.3.0）

在全新瀏覽器工作階段開啟 `BETA-M01` 的「設備 Parts 清單」。鋁擠料件 `DEMO-C001` 會顯示製番 `JOB-DEMO-01`、追番 `0291`、庫存 10 及綠色「充足」。開啟「出貨 KEY IN」，選此料件，輸入數量 3 和領料人，按「確認出貨」。庫存應降到 7，核對改為紅色「短缺」。返回機台清單開啟 `BETA-M02`，同料號應顯示庫存 7，追番仍為該機台的 `0293`。兩台設備各自的需求量維持 10 和 8。
