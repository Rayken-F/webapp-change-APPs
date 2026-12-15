# 大福倉儲 BETA 發布

大福程式在 `beta/dafu-warehouse`。公開的 GitHub Pages 預覽只部署 `DS-DAFU-WAREHOUSE-BETA/`，網址固定為 `https://rayken-f.github.io/webapp-change-APPs/DS-DAFU-WAREHOUSE-BETA/`。

頁面使用生成腳本內的範例機台、採購與領料資料。掃描、搜尋和表單可試操作，按儲存只顯示試填訊息。公司工作簿、正式資料、帳號、Portal 或試用後台連線不能加到這個公開頁面。

## 更新與 HOTFIX

1. 從 `beta/dafu-warehouse` 修正模組。更新生成腳本中的 BETA 版號。
2. 執行 `node tools/build-dafu-beta.cjs` 及 `node tools/build-dafu-beta.cjs --check`。驗證搜尋 `P-DEMO-001` 或 `B-DEMO-041` 能找到 `BETA-M01`，履歷三個頁籤能切換，入料頁能查 `DEMO-C001`，按儲存應提示沒有提交。
3. 提交 BETA 分支。從最新的 `main` 開發布分支，只帶入重建後的 `DS-DAFU-WAREHOUSE-BETA/index.html`，以 PR 發布。核對 PR 只含 BETA 目錄，合併後確認 Pages 已部署、網址回應的是本次版號。
4. 已測試的正式改動另行審核。BETA 預覽不會接通正式工作台的選單、登入、入料 API 或 Sheets。

私人 Apps Script 套件在後端儲存庫的同名 BETA 分支，依工作台現有 session 驗證。要做現場測試，先依後端接線說明配對測試資料來源。
