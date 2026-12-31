const answerFormatter = require('../src/answerFormatter')
const formatters = require('../src/libs/formatters')
const subjects = require('../src/libs/subjects')
const { RULE_IDS, SUBJECT_NAMES, switchOf } = require('../scripts/libs/formatterSettings')
const { RULES, SUBJECT_CODES, CATEGORIES } = require('../scripts/libs/ruleCatalog')
const { buildMatchTable } = require('../scripts/libs/matchTableBuilder')

const settingsSheet = [
  ['RULE_NAME', 'RULE_ID', 'DEFAULT', 'PC', 'EN', 'MA', 'NA', 'SO', 'STANDARD', 'INPUT', 'DISPLAY', 'NOTE'],
  ['規則名稱', '規則ID', '預設', '國文', '英文', '數學', '自然', '社會', '標準寫法', '輸入答案', '對答呈現', '備註'],
  ['大小寫互通', 'caseFormatter', 'FALSE', 'TRUE', 'FALSE', 'FALSE', 'FALSE', 'TRUE', 'a', 'A', 'a', ''],
  ['英文字中間會去空白', 'removeLatinSpace', 'TRUE', 'TRUE', 'FALSE', 'TRUE', 'TRUE', 'TRUE', 'go', 'g  o', 'go', ''],
  ['一組一組括號順序可互換', 'mathFactorOrder', 'FALSE', 'FALSE', 'FALSE', 'FALSE', 'FALSE', 'FALSE', '(x+1)(x-2)', '(x-2)(x+1)', '(x+1)(x-2)', ''],
  ['數字和國字互通', 'chineseNumeralFormatter', 'FALSE', 'FALSE', 'FALSE', 'TRUE', 'TRUE', 'TRUE', '24', '二十四', '24', '']
]
const matchHeader = [['ENABLED', 'PC', 'EN', 'MA', 'NA', 'SO', 'STANDARD', 'INPUT'], ['', '國文', '英文', '數學', '自然', '社會', '標準答案', '輸入答案']]
const all = Array(6).fill('TRUE')
const fullSheet = [...matchHeader, [...all, '便利商店', '超商'], ['TRUE', 'FALSE', 'TRUE', 'FALSE', 'FALSE', 'FALSE', 'traveled', 'travelled'], [...all, 'is not', 'isn’t']]
const partialSheet = [...matchHeader, ['TRUE', 'TRUE', 'FALSE', 'TRUE', 'TRUE', 'TRUE', 'kg', '公斤']]

describe('規則清單（kb-1009347）', () => {
  const original = answerFormatter.matchTable
  let table
  beforeAll(async () => {
    table = (await buildMatchTable({ settingsSheet, fullSheet, partialSheet }, async () => answerFormatter)).matchTable
  })
  afterEach(() => { answerFormatter.matchTable = original })
  const ruleOf = id => table.rules.find(rule => rule.id === id)

  it('每個規則ID都有分類，程式預設和 SDK 一致', () => {
    expect(Object.keys(RULES).sort()).toEqual([...RULE_IDS].sort())
    const defaults = formatters.switches({ matchTable: {} }, { stem: '因式分解' })
    for (const id of RULE_IDS) {
      const { name, invert } = switchOf(id)
      expect([id, RULES[id].on]).toEqual([id, invert ? !defaults[name] : defaults[name]])
      expect(CATEGORIES).toContain(RULES[id].category)
    }
  })

  it('科目代碼對照和 SDK 一致', () => {
    expect(Object.fromEntries(Object.entries(SUBJECT_CODES).map(([key, codes]) => [SUBJECT_NAMES[key], codes]))).toEqual(subjects.SUBJECT_CODES)
    expect(table.subjectInfo.MA).toEqual({ name: '數學', codes: ['E-MA', 'J-MA', 'H-MA'] })
  })

  it('名稱、例子、各科有沒有啟用照設定表；反向的開關換成勾選＝啟用；都沒啟用的也列出', () => {
    expect(ruleOf('caseFormatter')).toEqual({ id: 'caseFormatter', name: '大小寫互通', category: '符號和寫法', star: [], default: false, subjects: ['PC', 'SO'], examples: [{ standard: 'a', input: 'A', subjects: ['PC', 'SO'] }] })
    expect(ruleOf('removeLatinSpace')).toMatchObject({ default: true, subjects: ['PC', 'MA', 'NA', 'SO'] })
    expect(ruleOf('mathFactorOrder').subjects).toEqual([])
  })

  it('設定表還沒有的規則照程式預設列出', () => {
    expect(ruleOf('mixedFraction')).toMatchObject({ name: '帶分數和假分數互通', default: true, subjects: ['PC', 'EN', 'MA', 'NA', 'SO'] })
    expect(ruleOf('contraction').examples[0]).toMatchObject({ standard: 'isn’t', input: 'is not' })
  })

  it('三張對答表也列出，例子取該科適用的列；沒有列的表不算啟用', () => {
    expect(ruleOf('fullMatch').examples).toEqual([{ standard: '便利商店', input: '超商', subjects: ['PC', 'MA', 'NA', 'SO'] }, { standard: 'traveled', input: 'travelled', subjects: ['EN'] }])
    expect(ruleOf('partialMatch')).toMatchObject({ subjects: ['PC', 'MA', 'NA', 'SO'], examples: [{ standard: 'kg', input: '公斤' }] })
    expect(ruleOf('variantMatch')).toMatchObject({ default: false, subjects: [], examples: [] })
  })

  it('同一類排在一起，目前都不標 ★', () => {
    expect(table.ruleCategories).toEqual(CATEGORIES)
    const order = table.rules.map(rule => CATEGORIES.indexOf(rule.category))
    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect(table.rules.every(rule => rule.star.length === 0)).toBe(true)
  })

  it('清單上的代號可以直接用在 dimensionRules：取消後例子從算對變成算錯', () => {
    for (const { id, examples } of table.rules.filter(rule => ['caseFormatter', 'removeLatinSpace', 'chineseNumeralFormatter', 'mixedFraction', 'contraction', 'fullMatch', 'partialMatch'].includes(rule.id))) {
      const { standard, input, subjects: [key] } = examples[0]
      const subject = table.subjectInfo[key].codes[0]
      const options = { subject, dimension: 'X-1', curricula: [{ subjectId: subject, initiationYear: 110 }] }
      answerFormatter.matchTable = table
      expect([id, answerFormatter.equals(standard, input, options)]).toEqual([id, true])
      answerFormatter.matchTable = { ...table, dimensionRules: [{ subject, dimension: 'X-1', years: { 110: [id] } }] }
      expect([id, answerFormatter.equals(standard, input, options)]).toEqual([id, false])
    }
  })
})
