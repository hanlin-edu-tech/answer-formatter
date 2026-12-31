const logger = require('./logger')
const { parseFormatterSettings, RETIRED_SWITCHES } = require('./formatterSettings')
const { parseMatchSheet } = require('./matchSheet')
const { parseDimensionSheet } = require('./dimensionSheet')
const { buildRuleCatalog } = require('./ruleCatalog')
const { checkRuleExamples } = require('./ruleExamples')
const { checkRuleEffect } = require('./ruleEffect')
const { findPartialCycles } = require('./ruleCycles')
const { checkContractCases } = require('./contractCases')
const { checkPlacement, newPlacementAdvice } = require('./placementAdvice')

// 解析完整／部分答案對答、通用寫法互換分頁，表填錯的地方標上分頁加到 problems
const __parseMatchSheet = (sheet, key, problems) => {
  const sheetProblems = []
  const parsed = parseMatchSheet(sheet || [], sheetProblems)
  problems.push(...sheetProblems.map(problem => ({ sheet: key, ...problem })))
  return parsed
}

/**
 * @description 由試算表分頁產生 matchTable，並檢查表有沒有填錯（不抓表、不上傳，見 scripts/index.js）。
 * 表填錯的地方（problems，見 editorMessages）不在第一個就停下：全部檢查完一次列給編輯，
 * 有任何一個就不該上傳（kb-1005461）。用 loadSdk() 載入的 SDK（使用端實際載入的版本）檢查：
 * - 使用端依賴的對應（見 contractCases.js）：避免停用或改掉使用端依賴的列（kb-1005720）
 * - 設定表上的規則範例（有設定表才檢查）：避免上傳讓範例判錯的表
 * - 每一列規則是否生效：只列為警告（見 ruleEffect.js）；已經有問題時不檢查
 * - 放置建議（見 placementAdvice.js）：附在成功訊息給編輯看，不擋上傳；已經有問題時不檢查。
 *   newAdvice 只留線上那份表（previousTable）沒有的建議，按更新時只跳這些（kb-1008625）
 * SDK 載入失敗時拋錯（系統內部錯誤）。
 * @param {{ settingsSheet?: string[][]|null, partialSheet?: string[][], fullSheet?: string[][], variantSheet?: string[][]|null, dimensionSheet?: string[][]|null }} sheets - settingsSheet 為 null 表示沒有設定表；dimensionSheet 為 null 表示沒有知識向度限定分頁
 * @param {() => Promise<object>} loadSdk
 * @param {number} [updateTime]
 * @param {object|null} [previousTable] - 線上那份 matchTable.v2.json；沒有時 newAdvice 等於 advice。它的 dimensionRules（總庫的
 *   知識向度設定，見 dimensionJob.js）照原樣帶到新的表
 * @returns {Promise<{ matchTable: object, matchTableV1: object, warnings: string[], problems: object[], advice: object[], newAdvice: object[] }>}
 */
const buildMatchTable = async ({ settingsSheet = null, partialSheet, fullSheet, variantSheet, dimensionSheet = null }, loadSdk, updateTime = Date.now(), previousTable = null) => {
  const warnings = []
  const problems = []
  const advice = []
  let newAdvice = []
  // 設定表分頁：各科套用哪些 formatter（見 formatterSettings.js）
  const formatterSettings = settingsSheet ? parseFormatterSettings(settingsSheet, warnings, problems) : { formatters: {}, subjects: {} }
  // 已拿掉的開關寫成關閉：舊版 SDK 還認得、而且預設開啟（kb-1005466 拿掉間隔號互通）
  if (settingsSheet) formatterSettings.formatters = { ...RETIRED_SWITCHES, ...formatterSettings.formatters }
  // 完整／部分答案對答、通用寫法互換分頁：每列勾選套用的科目（見 matchSheet.js）
  const partial = __parseMatchSheet(partialSheet, 'partialMatch', problems)
  const full = __parseMatchSheet(fullSheet, 'fullMatch', problems)
  const variant = __parseMatchSheet(variantSheet, 'variantMatch', problems)
  // 知識向度限定分頁：這些題目只收標準答案與建議答案（見 dimensionSheet.js，kb-1009347）
  const dimensionProblems = []
  const dimension = dimensionSheet ? parseDimensionSheet(dimensionSheet, dimensionProblems) : null
  problems.push(...dimensionProblems.map(problem => ({ sheet: 'dimensionLimit', ...problem })))
  const ruleSubjects = [...new Set([...full.subjectColumns, ...partial.subjectColumns, ...variant.subjectColumns])]
  // v1 給舊版 SDK：格式不變，不帶科目資訊（所有 enabled 的列），舊版不認得 variantMatch
  const matchTableV1 = {
    updateTime,
    partialMatch: partial.rulesV1,
    fullMatch: full.rulesV1
  }
  // matchTable.v2.json 給新版 SDK：多了 variantMatch（通用寫法互換），答案與表上字串都會先套用這一層；
  // 分頁沒有規則時為空陣列，SDK 沿用內建表的 variantMatch。
  // 規則列的 subjects 為勾選的科目（各科都勾時省略），ruleSubjects 為表上的科目欄；
  // formatters 為全科的 formatter 開關、subjects 為各科開關；dimensionLimits 為知識向度限定清單（沒有分頁時不帶）。
  // 不認得的 SDK 會忽略，因此不另開版本路徑
  const matchTable = {
    updateTime,
    variantMatch: variant.rules,
    partialMatch: partial.rules,
    fullMatch: full.rules,
    ...(ruleSubjects.length ? { ruleSubjects } : {}),
    ...(Object.keys(formatterSettings.formatters).length ? { formatters: formatterSettings.formatters } : {}),
    ...(Object.keys(formatterSettings.subjects).length ? { subjects: formatterSettings.subjects } : {}),
    ...(dimension ? { dimensionLimits: dimension.limits } : {}),
    ...(previousTable?.dimensionRules ? { dimensionRules: previousTable.dimensionRules } : {})
  }
  // 規則清單給總庫讀（名稱、例子、分類、各科有沒有啟用，見 ruleCatalog.js）；SDK 不讀
  if (settingsSheet) Object.assign(matchTable, buildRuleCatalog(settingsSheet, matchTable))
  // 部分對答規則互相改寫而不會收斂時擋下（sc-134172）；通用寫法互換自成一層，分開檢查
  problems.push(...findPartialCycles(matchTable.variantMatch, ruleSubjects, variant.rowNumbers, 'variantMatch'))
  problems.push(...findPartialCycles(matchTable.partialMatch, ruleSubjects, partial.rowNumbers))

  let sdk
  try {
    sdk = await loadSdk()
  } catch (err) {
    throw new Error(`Failed to load SDK for match table checks: ${err.message}`)
  }
  logger.info(`Checking match table with SDK ${sdk.version}`)
  const sources = { fullMatch: full.rows, partialMatch: partial.rows, variantMatch: variant.rows }
  problems.push(...checkContractCases(sdk, matchTable, undefined, sources))
  if (settingsSheet) {
    const { failures, warnings: exampleWarnings } = checkRuleExamples(sdk, matchTable, settingsSheet)
    problems.push(...failures)
    warnings.push(...exampleWarnings)
  }
  if (!problems.length) {
    warnings.push(...checkRuleEffect(sdk, matchTable))
    advice.push(...checkPlacement(sdk, matchTable, { fullMatch: full.rowNumbers, partialMatch: partial.rowNumbers }))
    newAdvice = newPlacementAdvice(sdk, advice, previousTable)
  }
  return { matchTable, matchTableV1, warnings, problems, advice, newAdvice }
}

module.exports = { buildMatchTable }
