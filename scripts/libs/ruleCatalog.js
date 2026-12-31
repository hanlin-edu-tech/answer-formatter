// 規則清單（kb-1009347）：寫進 matchTable.v2.json 的 rules、ruleCategories、subjectInfo，讓總庫只讀這一份檔案就知道
// 每個科目有哪些規則、叫什麼、舉什麼例子，不必另外維護對照。SDK 判題不讀這三個欄位。
// - 名稱、例子、順序來自設定表；設定表沒有的欄位（分類、★、程式預設）記在 RULES
// - 三張對答表不在設定表上，也當成規則列出（代號 variantMatch、fullMatch、partialMatch）
// - id 就是 dimensionRules 用的規則代號，勾選一律是「啟用」的意思（removeDigitSpace 對應的開關 keepDigitSpace 是反的，已換好）
const { RENAMED_IDS, SUBJECT_NAMES, switchOf, sheetHeader, headerProblems, ruleColumns } = require('./formatterSettings')

const CATEGORIES = ['全形半形', '空白', '符號和寫法', '代號和多個答案', '對答表']
const [WIDTH, SPACE, SYMBOL, STRUCTURE, TABLE] = CATEGORIES
// 新增規則ID時要在這裡補分類（測試會檢查）。
// - on：設定表沒有這一列、或格子空白時的程式預設，和 SDK 的 __DEFAULT_SWITCHES 一致（以勾選＝啟用的意思寫，測試會檢查）
// - star：要請編輯逐個知識向度判斷的科目代碼（例：['MA']）；2026-12-31 決定目前都不標
// - name、example：設定表還沒有這一列時用
const RULES = {
  fullwidthAlnum: { category: WIDTH, on: true },
  fullwidthSymbol: { category: WIDTH, on: true },
  fullwidthSpace: { category: WIDTH, on: true },
  fullwidthComma: { category: WIDTH, on: true },
  fullwidthBracket: { category: WIDTH, on: true },
  fullwidthSlash: { category: WIDTH, on: false },
  trimLeadingDigit: { category: SPACE, on: true },
  removeDigitSpace: { category: SPACE, on: false },
  trimLeadingHan: { category: SPACE, on: true },
  removeHanSpace: { category: SPACE, on: false },
  trimLeadingLatin: { category: SPACE, on: true },
  removeLatinSpace: { category: SPACE, on: false },
  removeTailPeriodFormatter: { category: SYMBOL, on: true },
  numberFormatter: { category: SYMBOL, on: false },
  caseFormatter: { category: SYMBOL, on: false },
  latexFormatter: { category: SYMBOL, on: true },
  mixedFraction: { category: SYMBOL, on: true, name: '帶分數和假分數互通', example: { standard: '2\\frac{1}{3}', input: '\\frac{7}{3}' } },
  yearFormatter: { category: SYMBOL, on: true },
  dotFormatter: { category: SYMBOL, on: false },
  phoneticFormatter: { category: SYMBOL, on: true },
  outerQuoteOptional: { category: SYMBOL, on: false },
  outerBracketOptional: { category: SYMBOL, on: false },
  leadingPlusOptional: { category: SYMBOL, on: false },
  expressionOrder: { category: SYMBOL, on: false },
  chineseNumeralFormatter: { category: SYMBOL, on: false },
  contraction: { category: SYMBOL, on: true, name: '縮寫和完整寫法互通', example: { standard: 'isn’t', input: 'is not' } },
  removeNumberingFormatter: { category: STRUCTURE, on: false },
  codeBracketOptional: { category: STRUCTURE, on: false },
  arrowFormatter: { category: STRUCTURE, on: true },
  answerOrder: { category: STRUCTURE, on: false },
  separatorInterchange: { category: STRUCTURE, on: false },
  separatorOptional: { category: STRUCTURE, on: false },
  mathPlusMinus: { category: STRUCTURE, on: false },
  orSeparator: { category: STRUCTURE, on: false },
  mathFactorOrder: { category: STRUCTURE, on: false }
}
// 三張對答表：例子依序取第一個還在表上、而且該科適用的（rule 為表上的標準答案與輸入答案，only 限定科目）；都不在時取表上第一列
const TABLES = {
  variantMatch: { name: '通用寫法互換', examples: [{ standard: '臺灣', input: '台灣', rule: ['臺灣', '台灣'] }] },
  fullMatch: {
    name: '完整答案對答',
    examples: [{ standard: 'traveled', input: 'travelled', rule: ['traveled', 'travelled'], only: ['EN'] }, { standard: '便利商店', input: '超商', rule: ['便利商店', '超商'] }]
  },
  partialMatch: {
    name: '部分答案對答',
    examples: [{ standard: 'It’s', input: "It's", rule: ["'", '’'], only: ['EN'] }, { standard: '3公尺', input: '3m', rule: ['m', '公尺'] }]
  }
}
// 總庫科目代碼 → 對答科目；和 SDK 的 libs/subjects.js 一致（scripts 打包時沒有 src，測試會檢查）。不在表上的科目套用 default
const SUBJECT_CODES = {
  PC: ['E-CH', 'J-PC', 'H-PC', 'V-PC'],
  EN: ['E-EN', 'J-EN', 'H-EN', 'H-HE', 'V-HE'],
  MA: ['E-MA', 'J-MA', 'H-MA'],
  NA: ['E-NA', 'J-NA', 'J-BI', 'J-PY', 'J-EA', 'H-NA', 'H-BI', 'H-PH', 'H-CE', 'H-EA'],
  SO: ['E-SO', 'J-SO', 'J-GE', 'J-HI', 'J-CT', 'H-SO', 'H-GE', 'H-HI', 'H-CS']
}

const __cell = (row, index) => (row?.[index] ?? '').toString()

// 設定表各列：規則代號、名稱、例子，順序同表
const __sheetRules = (sheet) => {
  const parsed = sheetHeader(sheet)
  if (headerProblems(parsed).length) return []
  const { nameIndex, ruleOf } = ruleColumns(parsed.header)
  const [standardIndex, inputIndex] = ['標準寫法', '輸入答案'].map(title => parsed.header.findIndex(cell => __cell([cell], 0).trim() === title))
  return parsed.dataRows.flatMap(({ row }) => {
    const { id, problem, legacy, renamedTo } = ruleOf(row)
    if (problem || legacy) return []
    const [standard, input] = [__cell(row, standardIndex), __cell(row, inputIndex)]
    // 改名前的代號（keepDigitSpace）範例意思相反，不帶
    const example = !renamedTo && standard.trim() !== '' && input.trim() !== '' ? { standard, input } : undefined
    return [{ id: RENAMED_IDS[id] || id, name: __cell(row, nameIndex).trim() || id, example }]
  })
}

const __appliesTo = (rule, subject) => !rule.subjects || rule.subjects.includes(subject)
const __tableRule = (id, rules, subjectKeys) => {
  const { name, examples } = TABLES[id]
  const subjects = subjectKeys.filter(subject => rules.some(rule => __appliesTo(rule, subject)))
  const exampleOf = (subject) => {
    const applied = rules.filter(rule => __appliesTo(rule, subject))
    const found = examples.find(({ rule: [prime, match], only }) => (!only || only.includes(subject)) &&
      applied.some(({ primeText, matchText }) => primeText === prime && matchText.includes(match)))
    return found ? { standard: found.standard, input: found.input } : { standard: applied[0].primeText, input: applied[0].matchText[0] }
  }
  // 例子相同的科目併在一起
  const grouped = new Map()
  for (const subject of subjects) {
    const example = exampleOf(subject)
    const key = JSON.stringify(example)
    if (!grouped.has(key)) grouped.set(key, { ...example, subjects: [] })
    grouped.get(key).subjects.push(subject)
  }
  return { id, name, category: TABLE, star: [], default: rules.length > 0, subjects, examples: [...grouped.values()] }
}

/**
 * @description 產生規則清單。
 * @param {string[][]} settingsSheet - 設定表分頁
 * @param {object} matchTable - 已轉好的 matchTable.v2.json（讀 formatters、subjects 與三張對答表）
 * @returns {{ subjectInfo: object, ruleCategories: string[], rules: object[] }}
 *   subjectInfo：對答科目 → 名稱與總庫科目代碼；
 *   rules：{ id, name, category, star: 要標 ★ 的科目, default: 其他科目有沒有啟用, subjects: 啟用的科目, examples: [{ standard, input, subjects }] }，
 *   同一類裡照設定表順序，設定表還沒有的規則排在後面。各科都沒啟用的規則也列出，subjects 為空陣列
 */
const buildRuleCatalog = (settingsSheet, matchTable) => {
  const subjectKeys = Object.keys(SUBJECT_NAMES)
  const listed = __sheetRules(settingsSheet)
  const missing = Object.keys(RULES).filter(id => !listed.some(rule => rule.id === id))
    .map(id => ({ id, name: RULES[id].name || id, example: RULES[id].example }))
  const isOn = (id, subject) => {
    const { name, invert } = switchOf(id)
    const value = (subject && matchTable.subjects?.[subject]?.formatters?.[name]) ?? matchTable.formatters?.[name]
    if (typeof value !== 'boolean') return RULES[id].on
    return invert ? !value : value
  }
  const rules = [...listed, ...missing].map(({ id, name, example = RULES[id].example }) => {
    const subjects = subjectKeys.filter(subject => isOn(id, subject))
    return { id, name, category: RULES[id].category, star: RULES[id].star || [], default: isOn(id), subjects, examples: example ? [{ ...example, subjects }] : [] }
  })
  const tables = Object.keys(TABLES).map(id => __tableRule(id, matchTable[id] || [], subjectKeys))
  return {
    subjectInfo: Object.fromEntries(subjectKeys.map(key => [key, { name: SUBJECT_NAMES[key], codes: SUBJECT_CODES[key] }])),
    ruleCategories: CATEGORIES,
    rules: CATEGORIES.flatMap(category => [...rules, ...tables].filter(rule => rule.category === category))
  }
}

module.exports = { buildRuleCatalog, RULES, SUBJECT_CODES, CATEGORIES }
