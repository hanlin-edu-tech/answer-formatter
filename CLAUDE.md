# answer-formatter

SDK 用法、規則與設定表說明見 README.md。

## 驗證對答改動

改 SDK（`src/`）、轉檔程式（`scripts/`）或對答／設定表之後，除了 `npm test`，可以用真實題目在本機比對判定。以下資料與腳本放在維護者本機的 `~/sc-130522-scan/`，不在 repo 裡，別台電腦上沒有。

| 資料 | 內容 | 能測什麼 | 用法 |
| --- | --- | --- | --- |
| `~/sc-130522-scan/data/`、`data/uq-full/` | 正式機學生作答（ExamAnswer、UserQuestion，114 學年度起，擷取至 2026-09-30） | 學生實際寫法的判定前後差異 | `~/sc-130522-scan/README.md`；依科目比對見 `subject-scan/README.md` |
| `~/sc-130522-scan/sandbox-items/` | 測試機 S3 全部 item.json 中的填充／選填題（2026-11-30，43 萬題，只有標準答案） | 答案正規化變化、原本不同現在相等（放寬）、同一格可接受答案互判 | `REPO=<repo 路徑> node scan-branch.js results/<名稱>.json`，約 15 秒 |
| `~/sc-130522-scan/switch-check/` | 設定表每條規則 | 每條規則在各科勾選後有沒有實際作用 | `node check.js prod\|test` |

- 比正式機行為要用正式機實際部署的版本：使用端（ms-check-answer、question-item-api）裝的 npm SDK 版本，轉檔程式是 master（`scripts/` tag）。不要拿 test 分支推論正式機
- 大量比對在本機重現，不要對正式機 API 大量送請求
- 只有標準答案的測試集測不到學生的寫法；發正式機前用學生作答再跑一次回歸
