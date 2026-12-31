## Usage

```js
const answerFormatter = require('answer-formatter')
// 瀏覽器：載入 UMD 後使用 window.answerFormatter，並會自動從 S3 更新同義詞匹配表
```

| API | 說明 |
| --- | --- |
| `format(answer, options?)` | 同步格式化，回傳正規化後的答案 |
| `equals(answer1, answer2, options?)` | 比較兩個答案，**answer1 放標準答案**；多個答案的順序、分隔號、`±` 展開與括號因式依各科開關，見「多個答案與分隔號」 |
| `explain(answer, options?)` | 與 `format` 走同一條流程，回報答案觸發了哪些正規化規則 |
| `subjectOf(subject)` | 回報帶這個科目名稱或總庫科目代碼時，實際套用的科目（同 `explain().subject`） |
| `linearizeLatex(answer)` | 只把 LaTeX 寫法線性化成純文字 |
| `trueFalse(answer)` | 是非題的寫法是 O（`true`）、X（`false`）或認不得（`null`），不查對答表，見下方「是非題」 |
| `equalsTrueFalse(standard, answer)` | 是非題的標準答案與作答同為 O 或同為 X 才相等；標準答案認不得時一律不相等 |
| `updateMatchTable({ endpoint })` | 重新下載同義詞匹配表，回傳是否換上了遠端表；S3、CloudFront 都抓不到時保留目前的表（未曾更新過就是內建表），可放心定期呼叫。npm 套件是正式建置，不帶 `endpoint` 時讀正式機的表；測試機要帶 `endpoint: 'https://tw-itembank-sandbox.s3.ap-east-2.amazonaws.com'` 才會讀測試表，帶了就只從那裡抓、抓不到也不改抓正式機。同時有多個呼叫時只套用最後一次的結果（kb-1006262） |
| `enableLLM(enabled = true)` | 開關 LLM 語義判斷；開啟後才掛載 `deepEquals(answer1, answer2, options?)` |

`options.subject` 為科目名稱（與對答表、設定表的科目欄一致，例：`'英文'`），不帶時套用所有規則列與全科開關。也可以直接傳總庫科目代碼（例：`'J-MA'`），SDK 依內建對照表（`src/libs/subjects.js`）轉成國英數自社；多個代碼可傳陣列或逗號分隔字串，取第一個對應得到的。對應不到的代碼（生活、健體、藝術…）視同不帶科目。`subjectOf(subject)` 回報實際套用的科目，對應不到時回傳 `null`。

`options.stem`、`options.preamble` 傳該小題的題幹與大題說明（item.json 的 `content.questions[i].stem`、`content.preamble`，可為 HTML）。依題目決定的規則由 SDK 自己判斷，呼叫端只傳文字：「一組一組括號順序可互換」（`mathFactorOrder`）要設定表該科有勾、而且題目有「因式分解」才生效（HTML 標籤切開也找得到）；沒帶題目文字時 `(x-2)(x+1)` 不等於 `(x+1)(x-2)`，自然「請依序寫出」的 `(A)(E)(F)` 也不會被換順序（kb-1008098，見 `src/libs/questionText.js`）。題目有「讀作」「怎麼讀」「國字」時，數字和國字不互通（`chineseNumeralFormatter`，kb-1008640）。「式子的順序可互換」（`expressionOrder`）相反：有題目文字、而且題目沒有「由大到小」「升冪」「依序」「科學記號」「標準分解式」這類要求固定順序的字才生效（kb-1007518）。SDK 只看傳進來的文字，不會另外讀題目。批改服務（ms-check-answer）與作答元件（question-item-api）讀題目時帶上，各產品不用改。

`options.dimension` 傳題目的知識向度（item.json 的 `metadata["知識向度"]`，可為陣列或以逗號、分號分開的字串），`options.curricula` 傳題目掛的學程（item.json 的 `bodyOfKnowledges`，每筆用 `subjectId`、`initiationYear`），`options.userCurriculum` 傳作答者用的學程（產品知道時才傳，有傳就只看它）。題目的知識向度取消的規則不套用，見下方「依知識向度取消規則」與 `src/libs/dimensionLimit.js`（kb-1009347）。`explain()` 的 `disabledRules` 回報這一題取消了哪些規則。

依設定表開啟時，英文 formatter 會忽略答案最外層一組成對引號，字內撇號仍保留；外層括號 formatter 只略過包住整串答案的一對括號，座標 tuple 保留。各科可依設定表把頂層以分隔號分開的答案視為順序不拘、展開 `±`、交換完整相鄰括號因式順序（見「多個答案與分隔號」）。這些答案結構規則在 `format()` 的最後一步執行：不分順序或有 `±` 時，多個答案標準化後排序，以「、」接成一串（例：`5，-3` → `-3、5`、`±3` → `-3、3`、`(x-2)(x+1)` → `(x+1)(x-2)`）。`equals()` 先比對兩邊 `format()` 的結果，不同時再依分隔號規則比對。

### 分科對答規則

```js
answerFormatter.equals('USA', 'United States', { subject: '英文' })
```

- 完整／部分答案對答表的每一列勾選套用的科目；帶科目時只套用勾了該科的列。fullMatch 照表上的列順序取第一個命中；partialMatch 與列順序無關（見「更新同義詞匹配表」）
- 不帶科目、或帶了表上沒有的科目時，套用所有 enabled 的列，`explain()` 回傳的 `subject` 為 `null`，可用來確認分科是否真的套用
- `subject` 可傳科目名稱（`數學`）、總庫科目代碼（`J-MA`，多個可用陣列或逗號分隔）或對答表科目代碼（`MA`）；`explain()`、`subjectOf()` 一律回報科目名稱
- 表上的科目寫科目名稱或對答表代碼（國文 `PC`、英文 `EN`、數學 `MA`、自然 `NA`、社會 `SO`）都認得（kb-1006085）
- 要執行哪些 formatter 由設定表的開關決定，見下節

對答分頁的格式（後端環境變數 `FORMAT_RULE_SHEET_GID_FULL_MATCH`、`FORMAT_RULE_SHEET_GID_PARTIAL_MATCH`、`FORMAT_RULE_SHEET_GID_VARIANT_MATCH` 指定 gid）：表頭有兩列（kb-1002894，同設定表）：第 1 列英文欄位ID給程式讀，第 2 列中文說明給人看（編輯可自由改），資料從第 3 列起。`STANDARD`（標準答案）之前是 `ENABLED`（也可寫 `enabled`）與各科代碼欄，之後是 `INPUT` 與右邊表頭空白的輸入答案欄。`enabled` 為 FALSE 的列不輸出。英文ID不認得、中文說明列被刪掉、或找不到標準答案欄時，擋下上傳並告訴編輯哪一格要改；以前找不到表頭時當成不分科的舊格式解析，表頭被改名時會默默產出錯的表，已拿掉。過渡期仍接受單列中文表頭（第 1 列有「標準答案」，`reload` 欄忽略）。

「通用寫法互換」分頁（`FORMAT_RULE_SHEET_GID_VARIANT_MATCH`，預設 547716751 為正式分頁，測試機在 Cloud Run 環境變數指向測試分頁）：格式同上，輸出成 `variantMatch`，在完整答案對答之前套用，表上所有字串（含完整答案對答的寫法）也先套用，適合任何詞裡都能互換的寫法（異體字、譯名）。套用方式與 partialMatch 相同，與列順序無關；另外檢查循環，也不放進 v1。分頁沒有規則（或沒設定 gid）時 `variantMatch` 為空陣列，SDK 沿用內建表的 variantMatch。kb-1002894 曾改成部分答案對答的「全域替換」勾選欄（`GLOBAL`），編輯偏好獨立一張工作表而改回；表上還有這一欄時擋下上傳，請編輯把勾了的列搬到通用寫法互換。

| ENABLED | PC | EN | MA | NA | SO | STANDARD | INPUT | |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| | 國文 | 英文 | 數學 | 自然 | 社會 | 標準答案 | 輸入答案 | |
| TRUE | TRUE | TRUE | TRUE | TRUE | TRUE | 第一次世界大戰 | 一戰 | WW1 |
| TRUE | TRUE | FALSE | TRUE | TRUE | TRUE | is not | isn't | |

後端轉成 `matchTable.v2.json`：規則列只在部分勾選時帶 `subjects`，`ruleSubjects` 為表上的科目欄；`formatters`／`subjects` 為設定表的開關。科目一律轉成對答表代碼（kb-1006085），分頁表頭寫科目名稱或代碼都可以；log 與變動回報裡的科目仍寫科目名稱，線上的表還是科目名稱時只換寫法不算變動。`matchTable.json`（v1，給舊版 SDK）不帶科目資訊，輸出所有 enabled 的列：

```json
{
  "variantMatch": [],
  "fullMatch": [
    { "primeText": "第一次世界大戰", "matchText": ["一戰", "WW1"] },
    { "primeText": "is not", "matchText": ["isn't"], "subjects": ["PC", "MA", "NA", "SO"] }
  ],
  "partialMatch": [],
  "ruleSubjects": ["PC", "EN", "MA", "NA", "SO"],
  "formatters": { "caseFormatter": false },
  "subjects": { "PC": { "formatters": { "caseFormatter": true } } }
}
```

### 規則清單（kb-1009347）

`matchTable.v2.json` 另帶三個給總庫讀的欄位（`scripts/libs/ruleCatalog.js`，SDK 不讀），只讀這一份檔案就能列出每個科目的規則：

```json
{
  "subjectInfo": { "MA": { "name": "數學", "codes": ["E-MA", "J-MA", "H-MA"] } },
  "ruleCategories": ["全形半形", "空白", "符號和寫法", "代號和多個答案", "對答表"],
  "rules": [{
    "id": "chineseNumeralFormatter", "name": "數字和國字互通", "category": "符號和寫法", "star": [], "default": false,
    "subjects": ["MA", "NA", "SO"], "examples": [{ "standard": "24", "input": "二十四", "subjects": ["MA", "NA", "SO"] }]
  }]
}
```

- 查法：用總庫科目代碼在 `subjectInfo` 找到對答科目，列出 `subjects` 有這一科的規則；找不到科目（生活、健體…）時列出 `default` 為 true 的
- `id` 就是 `dimensionRules` 記的代號，`subjects` 一律是「有啟用」的意思；`formatters`、`subjects` 欄位裡的 `keepDigitSpace` 等三條意思相反，不要拿來用
- `examples` 取 `subjects` 有這一科的那一個，沒有就取第一個。`star` 是要標 ★ 請編輯判斷的科目，目前都是空的
- 名稱、例子、同一類裡的順序來自設定表；分類、★、設定表還沒有的規則記在 `ruleCatalog.js`。新增規則ID時要在那裡補分類

### 依知識向度取消規則（kb-1009347）

`matchTable.dimensionRules` 記每個知識向度取消哪些規則（由總庫設定，更新方式見下方「總庫儲存後更新」）：

```json
"dimensionRules": [{ "subject": "E-MA", "dimension": "M-07-06", "years": { "107": null, "108": ["mixedFraction"], "109": [] } }]
```

- `years` 的 key 是入學學年。值是取消的規則代號；空陣列是設定過而且全部都勾；`null` 是這個學程有這個代碼但沒設定過。沒有這個代碼的學程不列
- 規則代號同設定表的規則ID，另有三張對答表 `variantMatch`、`fullMatch`、`partialMatch`。不認得的代號略過
- 下層優先：`M-07-06-01` 沒設定時才用 `M-07-06` 的；`M-07-06` 不包含 `M-07-061`
- 一題有多個知識向度時，任一個取消就不套用
- 一題掛在多個學程時，各學程的結果相同才套用，不同就照科目原本的規則判。沒帶學程時也照科目原本的規則
- 為了能單獨取消，拆出兩條規則，預設開啟，不加進設定表也照常運作：
  - `mixedFraction` 帶分數和假分數互通：關閉時 `2\frac{1}{3}` 不等於 `7/3`，其他 LaTeX 寫法照常
  - `contraction` 縮寫和完整寫法互通：完整答案對答裡同時有縮寫和完整寫法的列（`isn’t`、`is not`），由程式依內容判斷，表上不用標記。關閉時 `isn’t` 不等於 `is not`，`isn't` 仍等於 `isn’t`、`cannot` 仍等於 `can not`。`fullMatch` 不含這些列

表上有 `dimensionRules` 時不看下面的舊清單 `dimensionLimits`。

#### 總庫儲存後更新

總庫儲存規則設定後，呼叫後端（`scripts/`）的 `POST /dimension-rules`，body 帶改到的科目：

```json
{ "subjectId": "E-MA" }
```

後端回頭讀總庫這一科所有學程的設定，只換掉 `matchTable.v2.json` 裡這一科的 `dimensionRules`，不讀試算表；編輯在試算表上還沒按更新的修改不會一起上線。設定沒變時不上傳，重複呼叫沒有影響。

| 狀態碼 | 意思 |
| --- | --- |
| 200 | 完成。`updated` 是有沒有更新檔案，`changes` 是改了哪些（文字），`updateTime` 是更新時間（沒更新時為 `null`） |
| 400 | 沒帶 `subjectId` 或格式不對 |
| 404 | 總庫沒有這個科目 |
| 503 | 暫時連不上總庫或 S3，或一直和別的更新同時寫入；稍後再呼叫一次 |
| 500 | 其他錯誤，例如總庫回傳的格式不對。線上的檔案不會動 |

- 讀總庫的 `GET /v1/subject/{科目}/curriculums`、`GET /v1/dimension/{id}/values`。每筆知識向度要有 `disabledRules`：沒勾選的規則代號陣列，全部都勾為 `[]`，沒設定過為 `null`。少了這個欄位會回 500，不會當成沒設定
- 子科（`J-BI`）沒有自己的學程，讀到、記錄的都是主科（`J-NA`）
- 同一個學年有兩張表都有同一個代碼時，有設定的優先；兩邊設定不同就照科目原本的規則判，並寫進 log
- 試算表更新（`POST /match-table`）會把線上的 `dimensionRules` 照原樣帶過去。兩種更新都用 S3 的條件寫入（`If-Match`）：讀取之後檔案被別人改過就重讀重算，最多 5 次。上傳用的 AWS 金鑰除了 `s3:PutObject` 還要有 `s3:GetObject`
- 環境變數：`ITEMBANK_KEY`（總庫金鑰，正式機要設；測試機的總庫不用）、`ITEMBANK_API_URL`（預設依 MODE 連測試機或正式機的總庫）

### 知識向度限定（kb-1009347）

考寫法本身的知識向度（附加問句考否定縮寫、大數讀寫考國字或數字寫法）列在「知識向度限定」分頁（後端環境變數 `FORMAT_RULE_SHEET_GID_DIMENSION_LIMIT` 指定 gid；沒設定時不讀，`matchTable.v2.json` 不帶 `dimensionLimits`，所有題目照常判定）。這些題目不套用完整答案對答與數字和國字互通，見上方 `options.dimension`。

| enabled | SUBJECT_NAME | SUBJECT | DIMENSION | NOTE |
| --- | --- | --- | --- | --- |
| 啟用 | 科目 | 科目代碼 | 知識向度 | 備註 |
| TRUE | 國小數學 | E-MA | M-07-06 | 假分數與帶分數 |
| FALSE | 國中英語 | J-EN | E-1-14-1 | 附加問句 |

- 表頭兩列，同其他分頁；欄位依英文欄位ID找，不限順序。`enabled`（也可寫 `ENABLED`）沒勾的列暫停套用，空白視為啟用；只有 `SUBJECT`、`DIMENSION` 必填
- 程式只讀 `SUBJECT`（總庫科目代碼 `E-MA`、`J-EN`）：同一個知識向度代碼在不同科目可能是不同知識點。表上由編輯在 `SUBJECT_NAME` 下拉選單選中文科目，`SUBJECT` 用公式帶出代碼；`SUBJECT_NAME`、`NOTE` 程式不讀。題目標了多個科目時任一個對上就算
- `DIMENSION` 寫哪一層就包含底下各層：`M-07-06` 命中 `M-07-06`、`M-07-06-01-03`，不命中 `M-07-061`
- 不看學程：國小數學的代碼在 106、107 學程多半是別的知識點，但現在的國小生都是 110 年以後入學
- 科目代碼、知識向度格式不對，啟用欄不是勾選，或同一科目＋知識向度重複時，擋下上傳並告訴編輯哪一格要改；有 `SUBJECT_NAME` 欄時，代碼帶不出來的訊息指向「科目」欄，請編輯從選單重選

輸出：`"dimensionLimits": [{ "subject": "E-MA", "dimension": "M-07-06" }]`；v1 不帶。

### 多個答案與分隔號（kb-1005031）

答案依括號外的分隔號拆成多段，各段分別整理後比對，由三條各自獨立的開關決定（各科在設定表勾選，預設都關閉）：

| 開關（規則ID） | 只管什麼 | 例 |
| --- | --- | --- |
| 多個答案順序可互換（`answerOrder`） | 順序 | `丙、甲、己` 等於 `甲、丙、己` |
| 分隔號互通（`separatorInterchange`） | `、` `,` `，` 視為同一種分隔號 | `甲,丙,己`、`6,9` 等於 `甲、丙、己`、`6、9` |
| 寫不寫分隔號都算對（`separatorOptional`） | 一邊有分隔號、另一邊沒有時，接起來相同就相等 | `甲丙己`、`甲 丙 己`（空白已被空白規則去掉）等於 `甲、丙、己` |

- 沒勾分隔號互通時只有 `、` 拆答案，`,` `，` 是普通字元
- 括號裡的逗號（座標、區間 `(1,23)`、`[2,5)`）與千分位（`12,345`，交給「去逗號判斷」）不是分隔號
- 寫不寫分隔號：標準答案有分隔號、勾了順序互換、每段都是單一個字的代號（甲乙丙、ABC、①②）時，學生沒寫分隔號就一個字拆一段、不分順序（`己丙甲` 等於 `甲、丙、己`）；其他情況只照原順序接（`九州四國` 等於 `九州、四國`，`四國九州` 不等於）。標準答案沒有分隔號時，學生加分隔號也只照原順序（`甲丙己` 等於 `甲、丙、己`，不等於 `丙、甲、己`）
- `±`（`mathPlusMinus`）只有在一段答案的開頭才展開（kb-1008093）：`3±√3`、`x=±2` 中間的 `±` 不展開，照一般文字比（`3±√3` 不等於 `3+√3、3-√3`）。不看順序開關：展開後一律不分順序；比對對象有開頭是 `±` 的答案時 `,` `，` 「或」也當分隔號（`±3` 等於 `3，-3`、`-3,3`、`3或-3`），其他時候「或」是普通字（「或許」不拆）
- 「或」當分隔號（`orSeparator`，預設關閉，只勾數學，kb-1009320）：比對對象（標準答案或作答）括號外有「或」時，「或」`,` `，` `、` 都當分隔號，各段不分順序，不看分隔號互通與順序開關（`－6 或 5` 等於 `5或-6`、`5,-6`、`5、-6`；`x≧2 或 x≦－3` 等於 `x≦-3或x≧2`）；只寫其中一個不算（`5` 不等於 `5 或 -6`），寫不寫分隔號也不適用（`5-6` 不等於）。沒有「或」的答案照原本的開關；括號裡的「或」不拆。只能擇一的寫法（`RHS 或 SAS`）由編輯拆進建議答案，程式不分辨
- 開頭的 `+` 可省略（`leadingPlusOptional`，預設關閉）：勾了的科目 `+3` 等於 `3`；以前綁在 `mathPlusMinus`、`mathFactorOrder` 上，自然科勾因式順序時連帶讓 `+2` 等於 `2`，現在拆開由各科自己勾。開頭的 `±` 展開時正數本來就不帶 `+`（`±3` 等於 `3，-3`），不必勾這條
- 式子的順序可互換（`expressionOrder`，預設關閉，kb-1007518）：勾了的科目，只差書寫順序的式子也算對。只在 `equals()` 判定，`format()` 的結果不變，自己比較 `format()` 的使用端不會套用
  - 關係式左右反寫：括號外有 `<` `>` `≦` `≧` `≤` `≥` `=` `≠` 的答案整串反過來寫，大於小於跟著翻：`a>c>b` 等於 `b<c<a`、`-3≦x≦2` 等於 `2≧x≧-3`、`4x+3y=12` 等於 `12=4x+3y`。用 `=` 連起來的幾段順序不拘（`甲=乙=丙` 等於 `丙=甲=乙`、`丙>乙=丁>甲` 等於 `丙>丁=乙>甲`），其他中間各段不換順序；答案有好幾個關係式（`x>1,y<2`）時各自反寫、位置不換；用「或」連起來的、分行寫的算式不換
  - 加減各項、相乘因子換順序：`x+3` 等於 `3+x`、`(x+5)(x-6)=33` 等於 `(x-6)(x+5)=33`、`-mgR` 等於 `-mRg`，分數、根號、括號裡面也換（`(x+5)/2` 等於 `(5+x)/2`），`9π/2` 等於 `(9/2)π`（用斜線或 `\frac` 打都可以，`9/2π` 分不出 π 在不在分母，不換）；離子濃度整個當成一個因子（`[Ca^{2+}][F^-]^2` 等於 `[F^-]^2[Ca^{2+}]`）。可以和左右反寫同時發生（`y=x+3` 等於 `3+x=y`）
  - 不化簡、不展開、不移項；兩邊的字元要完全相同，括號圈的內容也要相同（`49×(4×6)` 不等於 `(49×6)×4`）；`·` 和 `×` 不互通；開頭的 `+` 由 `leadingPlusOptional` 決定
  - 負號放在分數前面、分子、分母都算：`-√2/2` 等於 `√2/(-2)`
  - 反應式：箭頭同一邊的物質不分順序（`A+B→C+D` 等於 `B+A→D+C`），箭頭兩邊不對調；電荷沒寫成上標（`Na++Cl-`）時分不出加號，不換
  - 集合的元素：`{1,3}` 等於 `{3,1}`；有刪節號或用條件描述的集合不換，座標、數對的位置不換
  - 圖形名稱：`\overline{AB}` 等於 `\overline{BA}`、`∠ABC` 等於 `∠CBA`（頂點留在中間）、`△ABC` 三個字母任意排。用中文寫的（`線段 GF` 等於 `線段 FG`、`角 ABC`、`三角形 ABC`）也換，射線不換。沒寫符號時（`AE`、`DEF`），題幹的空格前面要有「邊」「線段」「∠」「△」「面」這類字才換（「對稱邊是（　）」也算）；面、四邊形照頂點繞一圈（`CGHD` 等於 `GHDC`，不等於 `CHGD`）；全等性質（`ASA`、`AAS`）不換
  - 一串關係式拆成好幾條寫：標準答案 `-2<x<5` 等於 `x>-2、x<5`、`丙>乙=丁>甲` 等於 `丙>丁，丁=乙，乙>甲`。要剛好是相鄰的關係，漏寫、多寫都不算；標準答案是好幾條、學生合成一串也不算（標準答案的逗號可能是「或」）
  - 字母不是相乘變數的不換：只有字母的答案（基因型 `IBi`，`mgh` 也因此不換）、化學式、結構式（`O=C=O`）、數字後面的單位（`3cm`）；中文、比例、`±` 的加減乘也不換，除號只換前面的因子（`15×y÷2` 等於 `y×15÷2`）。帶分數（`4⅕`）不換；數字接在字母或括號後面（`x4+5`、`(x+1)2`）可能是掉了格式的次方，不當成相乘
  - 要有題目文字（`stem`、`preamble`），而且題目沒有要求固定順序才生效：題幹或大題說明有「大到小」「大至小」「高而低」「升冪」「降冪」「依序」「順序」「排列」「排序」「科學記號」「標準分解式」這類字時不換。命中「知識向度限定」的題目照樣換：那份清單只關完整答案對答與數字和國字互通
  - 已涵蓋「一組一組括號順序可互換」（`mathFactorOrder`），兩條都勾時結果相同
  - 做法是把兩邊各自解析成固定的寫法再比（`src/libs/expressionOrder.js`），讀不懂的寫法、超過 400 字的答案一律不換
- 標準答案在完整答案對答表上的其他寫法也套同一套規則（表上 `三民主義` ← `民族、民權、民生`，學生寫 `民族,民權,民生`、`民族民權民生` 也算）
- 頭尾多打的分隔號不算一段（`甲、` 等於 `甲`）；但標準答案本身是標點符號時不忽略（題目考標點，`，—` 不等於 `—`，kb-1008640）
- 寫不寫分隔號這種相等無法化成同一個 `format()` 字串，只有 `equals()` 會套用；兩個參數不對稱，第一個要放標準答案
- 部分答案對答表「（刪除）← 、」改由「寫不寫分隔號都算對」負責；表上還有這一列時轉檔會提醒可以刪除（留著會讓沒勾的科目也刪掉頓號）

### 點的寫法（`dotFormatter`，kb-1005466）

看點的前後文分辨小數點和間隔點，排在空白整理之後（`30. 7 3 8` 先變成 `30.738`）：

- 句點類（`.` `．` `﹒`）前後都是數字：小數點，統一成 `.`（`3﹒14` 等於 `3.14`）
- 其他位置的點（含中間點類 `·` `‧` `•` `・` `˙`）：間隔點，統一成 `·`（`Fe2O3．nH2O` 等於 `Fe2O3·nH2O`、`4 N．s` 等於 `4 N·s`）。中間點類前後是數字時是乘號，所以 `2·3` 不等於 `2.3`
- 結晶水例外：點左邊的化學式含大寫字母、右邊是數字接大寫字母時當間隔點（`MgC2O4．2H2O` 等於 `MgC2O4·2H2O`）；右邊不是大寫字母的 `y=4.9x`、`F=1.5N` 仍是小數點。方程式格的下標寫不寫大括號都一樣（`MgC_{2}O_{4}.2H_{2}O` 等於 `MgC_2O_4.2H_2O`）

部分答案對答表「˙ ← ‧、·、•、．、﹒、・」勾在同一科時會把點全部換成 `˙`，小數點和乘號又分不開；勾這條的科目要取消那一列。

原本的「間隔號互通」（`interpunctFormatter`，只換國字旁邊的點）已拿掉：各科都沒勾，數學、自然由這條取代，其他科的點由上面那一列處理。設定表還留著這一列時轉檔只提醒、不會失敗；發布的表一律寫 `interpunctFormatter: false`，舊版 SDK（預設開啟）讀新表時判定不變。

### 數字和國字互通（`chineseNumeralFormatter`，kb-1005578）

預設關閉，由設定表各科勾選（國文的詞語常是整串國字數字，如「千萬」「萬一」，不建議勾）。整串答案是中文數字時轉成阿拉伯數字，兩邊都轉，學生寫哪一種都對得上：

- 整數：`二十四` 等於 `24`、`二萬七千五百` 等於 `27500`；認得 `兩`（`兩千五百`）、`零`（`一千零五`）、`廿`、大寫（`壹萬貳仟`）、省略最後一個單位（`兩千五` 等於 `2500`、`一萬五` 等於 `15000`）；逐位唸的寫法（`二二八`、`五二八`、`一七點零零零三`）不轉，只認單獨一個數字（`七`、`兩`、`零`）（kb-1008640）
- 負數、小數、分數：`負二十` 等於 `-20`、`三點一四` 等於 `3.14`、`二分之一` 等於 `1/2`、`\frac{1}{2}`
- 阿拉伯數字配單位：`5萬` 等於 `五萬`、`50000`，`2萬5千`、`2萬5000` 等於 `25000`，`3億` 等於 `三億`；沒有單位的阿拉伯數字不轉
- 含其他字就不轉：`3心2意` 不等於 `三心二意`、`三十：七` 不等於 `30:7`（比，見 kb-1005496）、`二十四小時` 不等於 `24小時`；多個答案依分隔號拆段後各段分別轉
- 不比數值：`二分之一` 不等於 `0.5`；千分位、小數配萬單位（`2.75萬`）不在這條
- 題目考讀法時不轉：題幹或大題說明有「讀作」「怎麼讀」「國字」（呼叫端要帶 `options.stem`、`preamble`），「讀作（ ）元」寫 `20000` 不等於 `二萬`（kb-1008640）
- 排在對答表之前，且不套用到對答表上的字串：自然、社會的部分答案對答表有「二 → 2」這類逐字替換，先跑會把 `二十四` 改成 `2十4`

### formatter 開關

formatter 的執行順序固定在程式（順序有前後依賴，例如 LaTeX 要先轉純文字才能轉小寫、同義詞比對前要先整理空白），表上只決定每個 formatter 開或關：

- 開關依序合併程式預設、設定表「預設」欄、科目欄位；科目值覆蓋「預設」，「預設」覆蓋程式預設。空白值沿用較低優先層
- 可開關的 formatter：`fullwidthFormatter`、`latexFormatter`、`caseFormatter`（預設關閉，開啟後英文字母 A-Z 不分大小寫，希臘字母不轉）、`removeSpaceFormatter`、`removeNumberingFormatter`（預設關閉，開啟後刪除開頭連續的題號（①–⑳、❶–❿、⓫–⓴、(1)–(99)），後面接文字、數字、括號、書名號都刪：`①apple` 等於 `apple`、`②❶緘` 等於 `緘`、`(1)《尚書》` 等於 `《尚書》`；題號本身是答案時不刪（kb-1007717）：整串只有題號與分隔號／箭頭（`②`、`①④`、`⑥→⑤`）、後面還有題號（`①emotion/②memory`）、只剩勾選記號（`①ˇ`、`①X`）、箭頭開頭（`①→B`））、`codeBracketOptional`（預設關閉，代號括號可有可無，kb-1007879：整格（或頓號分開的每一段）只由帶括號的單一字元代號組成時拿掉代號的括號，代號之間可以直接相連或用箭頭、逗號、空白分開，結尾可多一個「。」：`(A)(B)` 等於 `AB`、`(甲)→(乙)` 等於 `甲乙`；代號範圍同 `arrowFormatter`（不含圈碼）；有不帶括號的字就不動（`SO3(g)`、`焦耳(J)`、`2(3)`）；數學科括號裡是數字時不拿（`(2)(3)` 可能是 2 乘 3）；排在去題號之後、箭頭之前）、`yearFormatter`、`dotFormatter`（預設關閉，數學、自然使用；見下方「點的寫法」）、`arrowFormatter`（整串（或頓號分開的每一段）都是單一字元代號＋箭頭時刪掉箭頭：`乙→甲→丁` 等於 `乙甲丁`；代號是天干、英文字母、數字、圈碼 ①–⑳、地支、注音 ㄅ–ㄩ、羅馬數字 Ⅰ–Ⅻ，只刪箭頭、不轉字元（`①→②` 不等於 `12`）；結尾可多一個「。」，句號交給 `removeTailPeriodFormatter`（kb-1007878））、`removeTailPeriodFormatter`、`numberFormatter`（預設關閉，開啟後刪除千分位逗號：`12,345` 等於 `12345`，只刪後面恰好接 3 位數字的逗號，`(4,8)` 不受影響）、`chineseNumeralFormatter`（預設關閉，見上方「數字和國字互通」）、`phoneticFormatter`、`outerQuoteOptional`（預設關閉，開啟後只略過完整答案外的一對引號，字內撇號保留；kb-1006433 起各科照設定）、`outerBracketOptional`（預設關閉，只略過完整答案外的一對括號，座標 tuple 保留）、`answerOrder`、`separatorInterchange`、`separatorOptional`、`mathPlusMinus`、`mathFactorOrder`、`leadingPlusOptional`、`expressionOrder`、`orSeparator`（答案結構，各科通用、預設關閉，見上方「多個答案與分隔號」）；除了標明預設關閉的，其餘預設開啟
- `fullwidthFormatter` 的細項：`fullwidthAlnum`（英數與冒號）、`fullwidthSpace`（全形空白）、`fullwidthComma`（逗號）、`fullwidthBracket`（括號）、`fullwidthSymbol`（其他全形符號：`！？；＋－＝％`…）預設開啟；`fullwidthSlash`（斜線）預設關閉，依科目設定轉換
- `fullwidthSpace` 關閉時只有答案中間的全形空白和半形空白不同（`丁　木質部` 不等於 `丁 木質部`），開頭、結尾的全形空白照樣去掉。作答頁小鍵盤送出時已把全形空白轉成半形，所以這條開關只對沒有小鍵盤、直接輸入的科目有作用
- `removeSpaceFormatter` 的細項，見下方「空白處理」
- `toStringFormatter`、`synonymsFormatter` 一律執行；某科不想套同義詞就讓該科規則表為空
- 沒有或不認得的規則ID、非布林值、重複規則或重複科目會讓設定表解析失敗，避免錯誤設定被上傳
- 同義詞以前的 formatter 與細項開關，表上的寫法也照同樣設定處理，比對前後一致
- `explain()` 的 `steps` 列出所有 formatter，關閉的標 `enabled: false`

開關維護在 Sheet 的「設定表」分頁，由後端環境變數 `FORMAT_RULE_SHEET_GID_FORMATTER_SETTINGS` 指定 gid（未設定時只用程式預設）。表頭有兩列：第 1 列英文鍵給程式讀，第 2 列中文說明給人看（編輯可自由改，程式略過），資料從第 3 列起。英文鍵為 `RULE_NAME`（規則名稱）、`RULE_ID`（規則ID）、`DEFAULT`（預設）與科目代碼（`PC` 國文、`EN` 英文、`MA` 數學、`NA` 自然、`SO` 社會），轉檔時換成中文科目名稱，SDK 的科目維持中文；新增科目要先在 `scripts/libs/formatterSettings.js` 的 `HEADER_KEYS` 加代碼，不認得的英文鍵會讓 job 失敗。第 1 列沒有 `RULE_NAME` 時視為舊的單列中文表頭（「規則名稱」「規則ID」與中文科目名稱）。格子為勾選框（`TRUE` / `FALSE`，也接受 `Y` / `N`）。科目欄空白時先用「預設」欄，該欄也空白時才用程式預設。沒有科目欄設定時，以「全科」或「預設」欄作為 fallback：

| RULE_NAME | RULE_ID | DEFAULT | PC | EN |
| --- | --- | --- | --- | --- |
| 規則名稱 | 規則ID（程式讀取用） | 預設 | 國文 | 英文 |
| 大小寫互通 | caseFormatter | FALSE | TRUE | FALSE |
| 國字中間的空白會去掉 | removeHanSpace | FALSE | TRUE | FALSE |

「規則ID」必填，值為 SDK 開關名稱（`scripts/libs/formatterSettings.js` 的 `RULE_IDS`）；程式只以 ID 比對，規則名稱只用在錯誤訊息，編輯可以自由改名或留空。建議在 Sheet 把第 1 列與 ID 欄設成保護範圍，ID 欄設下拉選單。欄位依表頭文字找，不限放在第幾欄；空白列略過，錯誤訊息的列號為 Sheet 上的列號。沒有規則ID欄、規則ID空白或寫錯、英文鍵下面不是中文說明列（說明列被刪掉，第一條規則跑到第 2 列）、格子不是 TRUE / FALSE / 空白、規則或科目重複時，後端 job 會失敗且不上傳。

文字替換（書名號、頓號、`$`、國字數字、大寫英文括號…）不放在設定表，維護在完整／部分答案對答表；只有某科要用的放該科的分科表。

#### 範例檢查

範例和開關放在同一張設定表：英文鍵 `STANDARD` 標準寫法、`INPUT` 輸入答案、`DISPLAY` 對答呈現三欄放在各科欄後面，解析開關時略過。每一列的範例屬於該列的規則；還沒寫範例的規則只列為警告。job 上傳前會下載 S3 上目前發布的 SDK（`latest`），在全科設定下把該規則打開檢查：

- 其他寫法與標準寫法應判定相等；保留空白類的規則（數字／國字／英文中間不會去空白）開啟時應判定不相等
- 有不符就失敗、不上傳，訊息指出是哪一格（例：K10）、填了什麼、應該怎麼改（見下方「給編輯的訊息」）
- 把規則關掉後結果不變的範例沒有展示到這條規則，只寫進 log 的提醒（`Match table warning:`），不擋上傳；結果不變是因為完整／部分答案對答表已經把兩種寫法換成一樣時（例：部分答案對答 `,` ← `，` 讓全形逗號開關沒有作用），提醒會指出是哪張表的哪個寫法

#### 規則生效檢查

job 上傳前也會用同一份 SDK 檢查完整／部分答案對答表的每一列是否真的生效：在勾選的每個科目（與不帶科目）下，每個輸入答案應與標準答案判定相等，部分對答另檢查放進較長答案時也相等。不相等的列（例：部分對答把 `無煙囪產業` 改寫成 `觀光業` 後撞上完整對答的標準答案而被還原）寫進 log 的提醒，不擋上傳；SDK 載入失敗時 job 失敗（見下方「使用端契約案例」）。提醒只寫進 job 的 log（每則以 `Match table warning:` 開頭，severity 為 WARNING），回應的 `warnings` 固定是空陣列，成功時只顯示更新完成（kb-1005467，見下方「給編輯的訊息」）。每則提醒下面附上學生寫法與標準答案各自的處理過程：一個步驟一行，寫出是哪條規則或哪張對答表、把什麼換成什麼，最後一行是實際拿來比對的值。「多個答案順序可互換」這類答案結構規則會回頭拿原答案拆成多個答案，提醒會寫明前面步驟的結果沒有用上，並照原答案的順序列出拆出來的答案。

#### 使用端契約案例

使用端拿固定寫法查對答表的對應列在 `scripts/libs/contractCases.js`。目前只有 ms-check-answer 的選擇題（單選、多選、題組子題）這樣用，判法是不帶科目的 `format()` 相等（不帶科目會套用所有列，只勾某些科的列也算）；作答頁選擇題直接比字串、不用對答表，填充、選填題依題目內容判定，不列為契約（kb-1005720）：

- 選擇題的選項編號：`1`～`10` 經過 `format()` 要原樣不變；多選題拿 `format()` 後的作答直接比對選項序號，數字被改寫會整題判錯

是非題改用 `trueFalse()`／`equalsTrueFalse()`，不查對答表（kb-1006189），完整答案對答的 `true`、`false` 兩列不再是契約，停用或刪掉都照常上傳（kb-1006190）。正式機的使用端換上新判定前，正式表不能拿掉這兩列。

job 上傳前用 S3 上的 SDK 檢查，有不符就失敗、不上傳，訊息寫出是哪張表的哪一列（被停用、被改掉或找不到）、使用端怎麼用這一列；處理過程只寫進 log（`Match table problem detail:`）。這項檢查一定要跑，SDK 載入失敗時 job 也會失敗。新的使用端依賴對答表某個對應時，在這個檔案加案例。

#### 變動回報

job 上傳前抓線上的 `matchTable.v2.json` 和這次的表比對，把變動寫進 log（每則以 `Match table change:` 開頭，severity 為 NOTICE），不擋上傳（kb-1005721）。變動不放進回應的 `warnings`、不跳給編輯（kb-1005467、kb-1005461），要看這次改了什麼請查 log（見下方「job log」）：

- 對答表：多了、少了哪些列，同一個標準答案恰好一列換成另一列時寫成修改（輸入答案或科目從什麼改成什麼）。停用的列不會輸出，和刪除分不出來，一律寫成「少了（停用或刪除）」；只調順序不算變動
- 設定表：哪條規則的哪一欄從什麼改成什麼，用表上的規則名稱與勾選意思
- 沒有變動時記「和線上的對答表相比沒有變動」；抓不到線上的表時說明無法比對

#### 放置建議

表沒有填錯時，job 另外檢查有沒有列放在別張表會判得更準（`scripts/libs/placementAdvice.js`），照常上傳，建議接在成功訊息後面給編輯看：

- 部分答案對答的列，寫法也出現在完整答案對答的詞裡，學生換個寫法就判錯（例：「臺灣 ← 台灣」與完整答案對答「總督府＝臺灣總督府」，學生寫「台灣總督府」）。部分答案對答在完整答案對答之後才套用，比不到；放在通用寫法互換才會連表上的字串一起先換。只檢查每個寫法都是國字、而且一樣長的列（異體字、譯名），「東 ← 東方」這類縮短的列不檢查
- 完整答案對答的寫法經過通用寫法互換後已經等於標準答案，可以刪掉（例：惰性氣體＝鈍氣）

#### 給編輯的訊息

按「建議答案更新」後跳給編輯的訊息只說成功或出錯，由後端組好、Apps Script 照原樣顯示（`scripts/libs/editorMessages.js`，kb-1005461）。訊息不出現 HTTP 狀態碼、SDK 版本或英文，提醒與變動只寫進 log。

- 成功：HTTP 200，`message` 為「更新完成（2026-11-02 10:30），測試機已套用。」（正式機寫正式機）。有放置建議時接在後面逐條列出（見下方「放置建議」），log 也記一份（`Match table advice:`）
- 失敗：HTTP 500，`error` 為完整訊息，`kind` 為出錯種類：
  - `sheet`：表填錯，編輯改得了。設定表、對答表格式、循環、範例、使用端契約案例的問題全部檢查完一次列出（不在第一個就停下），每則寫出分頁＋格子位置（例：K10）、填了什麼、怎麼改；頭尾空白等看不見的字元會寫成「（開頭有 1 個空白）」
  - `unavailable`：讀不到試算表（重試用盡），請編輯稍後再試
  - `internal`：其他系統問題（載入不到 SDK、上傳失敗等），請編輯找工程，附發生時間
- 分頁名稱：job 用分頁編號（gid）讀表，不知道分頁名稱。Apps Script 在 request body 帶 `{ "sheetNames": { "<gid>": "<分頁名稱>" } }`，訊息就照試算表上目前的名稱寫；沒帶時用預設名稱（設定表、完整答案對答、部分答案對答、通用寫法互換）。分頁改名不影響轉檔

#### job log

測試、正式專案的 log sink 排除 INFO 以下的紀錄，純文字的 console 輸出不會留下。job 的 log 一律用 `scripts/libs/logger.js` 輸出成帶 `severity` 的 JSON：提醒 WARNING、變動與上傳結果 NOTICE、失敗 ERROR（附 stack），INFO 的紀錄照樣不保留（kb-1005827）。只有 `severity` 與 `message` 的紀錄，Cloud Run 會把 message 放進 `textPayload`；帶其他欄位的才是 `jsonPayload`，查詢時兩邊都要查。每次轉檔結束記一筆 `Match table job finished`，帶這次的 `updateTime` 與提醒、變動筆數（變動只計真正改到的地方：沒有變動為 0，抓不到線上的表、沒比對為 `null`）。

```sh
gcloud logging read 'resource.labels.service_name=answer-formatter-script AND (textPayload:"Match table" OR jsonPayload.message:"Match table")' --project=tutor-test-238709 --freshness=1d
```

### 空白處理

開頭的空白依第一個字、中間的空白依兩側字元，由細項開關決定：

| 位置 | SDK 開關 | 設定表規則ID（勾選＝） |
| --- | --- | --- |
| 開頭，第一個字是數字／國字／英文 | `trimLeadingDigit`／`trimLeadingHan`／`trimLeadingLatin` | 同名（去掉） |
| 中間，兩側都是數字 | `keepDigitSpace` | `removeDigitSpace`（去掉，`1 2 3` 等於 `123`） |
| 中間，兩側都是國字 | `keepHanSpace` | `removeHanSpace`（去掉，`一 戰` 等於 `一戰`） |
| 中間，兩側都是英文字母 | `keepLatinSpace` | `removeLatinSpace`（去掉，`a part` 等於 `apart`） |

- 設定表上中間空白三條用正面說法（勾選＝空白會去掉），轉檔時反轉成 SDK 的 `keep*` 開關寫進 matchTable，舊版 SDK 讀到的設定不變。表上還是舊的 `keep*` ID 時照舊解析（勾選＝保留），並列為警告提醒改用新 ID；新舊 ID 同時出現視為重複

- 保留時多個空白縮成一個；其他組合（數字與單位之間 `3 cm`、標點旁）與結尾空白一律去掉
- 同義詞比對前就整理空白，匹配表上的寫法也以同樣規則整理後再比對

### explain(answer)

回傳答案觸發的正規化規則，並列出命中的「完整答案對答（fullMatch）」與「部分答案對答（partialMatch）」群組中的所有相關答案。

```js
answerFormatter.explain('一戰')
// {
//   input: '一戰',
//   normalized: '第ㄧ次世界大戰',          // 與 format('一戰') 相同
//   fullMatch: {
//     hitBy: 'matchText',                // 'matchText'：輸入是群組內的替代寫法；'primeText'：輸入即標準答案
//     primeText: '第一次世界大戰',
//     matchedText: '一戰',
//     relatedAnswers: ['第一次世界大戰', '一次世界大戰', 'WW1', '第1次世界大戰', '一戰', '1次世界大戰']
//   },
//   partialMatch: [
//     { primeText: 'ㄧ', matchedText: '一', before: '第一次世界大戰', after: '第ㄧ次世界大戰', relatedAnswers: ['ㄧ', '一'], reverted: false }
//   ],
//   steps: [
//     { formatter: 'toStringFormatter', before: '一戰', after: '一戰' },
//     // ...依序列出每個 formatter 的前後變化
//   ]
// }
```

| 欄位 | 說明 |
| --- | --- |
| `normalized` | 正規化結果，恆與 `format(answer)` 相同 |
| `fullMatch` | 命中的完整答案對答群組；沒命中為 `null`。fullMatch 比對的是經全形轉半形、LaTeX 線性化與空白整理後的字串 |
| `fullMatch.hitBy` | `matchText` 會改寫成 primeText；`primeText` 表示輸入本身就是標準答案，不改寫但仍列出群組 |
| `partialMatch` | 依觸發順序列出每條命中的部分答案對答規則；可同時命中多條，fullMatch 命中後的 primeText 也會再跑 partialMatch |
| `partialMatch[].reverted` | `true` 表示改寫結果撞上某個 fullMatch 的 primeText 而被還原，實際未生效 |
| `relatedAnswers` | 該群組 primeText 與所有 matchText；primeText 為空字串的刪除規則（如 `《`）不列入空字串 |
| `steps` | 每個 formatter 的輸入與輸出，用來判斷是哪一步造成命中 |

### 是非題

是非題不要用 `format()`、`equals()` 判定：那兩個方法會套用對答表，表上的列被停用或改掉時判定會跟著變（kb-1005668）。作答頁（question-item-api）與對答服務（ms-check-answer）都改用 `trueFalse()`／`equalsTrueFalse()`，兩邊判法相同（kb-1006189）。寫法在 `src/libs/trueFalse.js`，前後空白不計：

| 判為 | 寫法 |
| --- | --- |
| O | `○` `◯` `〇` `O` `o` `ˇ` `true` |
| X | `╳` `X` `x` `✕` `×` `false` |

作答系統把作答 O／X 送成 `true`／`false`，題庫標準答案多寫成 `○`、`◯`、`╳`；`ˇ` 是「對的打ˇ，錯的打╳」題的打勾。其他寫法（`ㄆˇ`、題號加圈叉、化學式等題目資料有誤的內容）回傳 `null`，該題 O、X 都判錯。

## 本機測試頁

```sh
npm run build
python3 -m http.server 8000
# 開啟 http://localhost:8000/test/index.html
git checkout -- dist   # dist/ 有進版控，測完還原，避免把 dev build 一起提交
```

## Deploy

推 tag 觸發建置並上傳（SDK 走 GitHub Actions `.github/workflows/`，後端走 Cloud Build）：

| tag | 部署目標 |
| --- | --- |
| `X.Y.Z-SNAPSHOT` | SDK → 測試 S3 `tw-itembank-sandbox/v1/api/answerFormatter/{X.Y.Z,latest}/answerFormatter.js` |
| `X.Y.Z` | SDK → 正式 S3 `tw-itembank/v1/api/answerFormatter/{X.Y.Z,latest}/answerFormatter.js` |
| `scripts/X.Y.Z-SNAPSHOT` | 後端（`scripts/`）→ 測試 Cloud Run `answer-formatter-script`（Cloud Build trigger `answer-formatter-script-test`，設定檔 `scripts/cloudbuild.test.yaml`） |
| `scripts/X.Y.Z` | 後端（`scripts/`）→ 正式 Cloud Run `answer-formatter-script`（Cloud Build trigger `answer-formatter-script`，設定檔 `scripts/cloudbuild.prod.yaml`） |

```sh
git tag <版本>-SNAPSHOT && git push origin <版本>-SNAPSHOT   # 版本接續 git tag 最新一個
```

手動部署 SDK（需本機 AWS 權限；版本目錄固定為 `0.0.0`，另覆蓋 `latest`）：

```sh
npm run deploy-test   # 測試
npm run deploy-prod   # 正式
```

發布 npm 套件：`npm publish`（`prepare` 會先跑 `build-prod`）。

後端的 AWS 金鑰存在各專案（測試 `tutor-test-238709`、正式 `tutor-204108`）的 Secret Manager（`answer-formatter-aws-access-key`、`answer-formatter-aws-secret-key`），部署時掛成 Cloud Run 環境變數，不打包進 image。

手動部署後端（trigger 無法使用時；需本機 gcloud 權限）：

```sh
cd scripts
npm run docker -- -v <版本>        # 建置 image（正式用 docker-prod）；docker.sh 內的 push 已註解，需自行推送
gcloud auth configure-docker asia-east1-docker.pkg.dev
docker push asia-east1-docker.pkg.dev/tutor-test-238709/answer-formatter/script:latest-SNAPSHOT   # 正式：tutor-204108/…:latest
npm run cloudrun                   # 部署 Cloud Run（正式用 cloudrun-prod）
```

### 更新同義詞匹配表

匹配表維護在 Google Sheet（partialMatch / fullMatch 兩個分頁），由後端轉成 JSON 上傳 S3 並清 CloudFront 快取：

```sh
curl -X POST https://answer-formatter-script-184800465453.asia-east1.run.app/match-table   # 測試
curl -X POST https://answer-formatter-script-613393819622.asia-east1.run.app/match-table   # 正式
```

內建預設表 `src/data/matchTable.json` 是正式機 `matchTable.v2.json` 的快照（含設定表開關），只在 SDK 還沒抓到遠端表時使用。Sheet 改動較多時重抓一份放進來，抓不到遠端表時判定才會跟正式機一致：

```sh
curl -s --compressed https://tw-itembank.s3.ap-east-2.amazonaws.com/v1/api/answerFormatter/matchTable.v2.json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(JSON.stringify(JSON.parse(s),null,2)+"\n"))' > src/data/matchTable.json
```

partialMatch 的套用與表上列順序無關（sc-134172）：

- 由左而右掃描答案，每個位置取最長的輸入答案替換（同一列的多個輸入答案在同一個答案裡都會替換）
- 掃完一輪若有改寫就再掃一輪，直到不再變動，前一條的結果可接著被下一條改寫（例：`攝氏` → `°C` → `度C`）
- 標準答案含有自己輸入答案的擴寫規則（例：`中國國民黨` ← `國民黨`）不會重複擴寫
- 規則彼此改來改去而不會收斂時（例：`劃` ← `畫` 與 `計畫` ← `計劃`），job 失敗、不上傳，訊息寫出是哪幾列互相改寫與循環的寫法
