const answerFormatter = require('../src/answerFormatter')
const { buildMatchTable } = require('../scripts/libs/matchTableBuilder')
const { parseDimensionSheet } = require('../scripts/libs/dimensionSheet')
const { diffMatchTable } = require('../scripts/libs/tableDiff')
const { SheetProblemsError, failureMessage } = require('../scripts/libs/editorMessages')

// 和試算表相同的欄位配置：A 啟用、B 科目（下拉選單）、C 科目代碼（公式帶出）、D 知識向度、E 備註
const header = [['enabled', 'SUBJECT_NAME', 'SUBJECT', 'DIMENSION', 'NOTE'], ['啟用', '科目', '科目代碼', '知識向度', '備註']]
const sheet = (...rows) => [...header, ...rows]
const parse = rows => {
  const problems = []
  return { ...parseDimensionSheet(rows, problems), problems }
}

describe('知識向度限定分頁（kb-1009347）', () => {
  it('輸出啟用的列；沒勾的列暫停，啟用欄空白當成啟用', () => {
    const { limits, rowNumbers, problems } = parse(sheet(
      ['TRUE', '國小數學', 'E-MA', 'M-07-06', '假分數與帶分數'],
      ['FALSE', '國中英語', 'J-EN', 'E-1-14-1', '附加問句'],
      ['', '', '', '', ''],
      ['', '國小數學', ' E-MA ', 'M-07-01-02-01', '']
    ))
    expect(problems).toEqual([])
    expect(limits).toEqual([{ subject: 'E-MA', dimension: 'M-07-06' }, { subject: 'E-MA', dimension: 'M-07-01-02-01' }])
    expect(rowNumbers).toEqual([3, 6])
  })

  it('只有 SUBJECT、DIMENSION 欄也可以；欄位順序不限；ENABLED 大小寫都認得', () => {
    const { limits, problems } = parse([['DIMENSION', 'SUBJECT'], ['知識向度', '科目代碼'], ['E-1-14-1', 'J-EN']])
    expect(problems).toEqual([])
    expect(limits).toEqual([{ subject: 'J-EN', dimension: 'E-1-14-1' }])
    expect(parse([['ENABLED', 'SUBJECT', 'DIMENSION'], ['啟用', '科目代碼', '知識向度'], ['FALSE', 'J-EN', 'E-1-14-1']]).limits).toEqual([])
  })

  it('沒有「科目」欄時，科目代碼填錯的訊息指向科目代碼欄', () => {
    expect(parse([['SUBJECT', 'DIMENSION'], ['科目代碼', '知識向度'], ['數學', 'M-07-09']]).problems.map(p => p.location + p.text)).toEqual([
      'A3（第 3 列「M-07-09」的「科目代碼」欄）填的是「數學」，要填總庫科目代碼，例：E-MA（國小數學）、J-EN（國中英語）。'
    ])
  })

  it('填錯的格子、重複的列一次全部列出，不上傳', async () => {
    const dimensionSheet = sheet(
      ['是', '國小數學', 'E-MA', 'M-07-06', ''],
      ['TRUE', '數學', '#N/A', 'M-07-09', '二位小數'],
      ['TRUE', '國小數學', 'E-MA', 'M-07-09 二位小數', ''],
      ['TRUE', '國小數學', 'E-MA', 'M-08-04', ''],
      ['TRUE', '國小數學', 'E-MA', 'M-08-04', '分數（一）'],
      ['TRUE', '', '', 'M-08-06', '']
    )
    const { problems } = await buildMatchTable({ partialSheet: [], fullSheet: [], dimensionSheet }, async () => answerFormatter)
    expect(failureMessage(new SheetProblemsError(problems)).message).toBe([
      '更新失敗，這次沒有上傳。請修正下面 5 個地方後再按一次：',
      '1. 「知識向度限定」A3（第 3 列「M-07-06」的「啟用」欄）填的是「是」，這一格只能打勾或不打勾。',
      '2. 「知識向度限定」B4（第 4 列「M-07-09」的「科目」欄）選的是「數學」，「科目代碼」欄帶出的是「#N/A」，不是總庫科目代碼。請從下拉選單重選；選單裡沒有這個科目的話請找工程。',
      '3. 「知識向度限定」D5（第 5 列的「知識向度」欄）填的是「M-07-09 二位小數」，要填一個知識向度代碼，例：M-07-06、E-1-14-1。',
      '4. 「知識向度限定」第 6 列和第 7 列都是 E-MA M-08-04，請刪掉其中一列。',
      '5. 「知識向度限定」B8（第 8 列「M-08-06」的「科目」欄）沒有選科目，請從下拉選單選。'
    ].join('\n'))
  })

  it('表頭不認得、少了必要欄、說明列被刪掉時擋下', () => {
    expect(parse([['ENABLED', 'SUBJECT', 'DIM'], ['啟用', '科目', '向度']]).problems.map(p => p.location + p.text)).toEqual([
      'C1 的英文欄位ID「DIM」不認得，只能填 ENABLED、SUBJECT_NAME、SUBJECT、DIMENSION、NOTE（ENABLED 也可寫 enabled）。請改回原本的表頭；不確定的話請找工程。',
      '第 1 列（表頭）找不到「知識向度」欄（英文表頭是 DIMENSION），請改回原本的表頭；不確定的話請找工程。'
    ])
    const { limits, problems } = parse([header[0], ['TRUE', '國小數學', 'E-MA', 'M-07-06', '']])
    expect(limits).toEqual([])
    expect(problems.map(p => p.location + p.text)).toEqual(['第 2 列是資料，但英文表頭下面一列要是中文說明。請在英文表頭下面加回說明列；不確定的話請找工程。'])
  })

  it('有分頁時輸出 matchTable.dimensionLimits，沒有分頁（沒設定 gid）時不帶', async () => {
    const withSheet = await buildMatchTable({ partialSheet: [], fullSheet: [], dimensionSheet: sheet(['TRUE', '國中英語', 'J-EN', 'E-1-14-1', '附加問句']) }, async () => answerFormatter)
    expect(withSheet.problems).toEqual([])
    expect(withSheet.matchTable.dimensionLimits).toEqual([{ subject: 'J-EN', dimension: 'E-1-14-1' }])
    expect(withSheet.matchTableV1).not.toHaveProperty('dimensionLimits')
    const without = await buildMatchTable({ partialSheet: [], fullSheet: [] }, async () => answerFormatter)
    expect(without.matchTable).not.toHaveProperty('dimensionLimits')
  })

  it('變動回報列出多了、少了的知識向度', () => {
    const published = { fullMatch: [], partialMatch: [], dimensionLimits: [{ subject: 'E-MA', dimension: 'M-07-06' }] }
    expect(diffMatchTable(published, { ...published, dimensionLimits: [{ subject: 'J-EN', dimension: 'E-1-14-1' }] })).toEqual([
      '知識向度限定：少了（停用或刪除）E-MA M-07-06',
      '知識向度限定：多了 J-EN E-1-14-1'
    ])
    expect(diffMatchTable(published, { ...published })).toEqual([])
  })
})
