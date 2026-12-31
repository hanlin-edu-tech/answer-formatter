const { isSubjectId, fetchDimensionRules, mergeDimensionRules, diffDimensionRules } = require('../scripts/libs/dimensionRules')
const { publishMatchTable, V2_PATH } = require('../scripts/libs/publisher')
const { updateDimensionRules } = require('../scripts/libs/dimensionJob')
const { buildMatchTable } = require('../scripts/libs/matchTableBuilder')
const answerFormatter = require('../src/answerFormatter')

const value = (code, disabledRules = null) => ({ id: `id-${code}`, code, name: code, dimensionId: '1', depth: 0, parentId: null, disabledRules })
const curriculum = (subjectId, entranceYear, ...ids) => ({
  name: `${entranceYear}年入學學程`, subjectId, entranceYear, dimensions: [{ id: '6', type: 'recognition' }, ...ids.map(id => ({ id, type: 'knowledge' }))]
})
// 假的總庫：路徑 → 回應
const itembank = responses => jest.fn(async (path) => {
  if (!(path in responses)) throw Object.assign(new Error(`404 ${path}`), { kind: 'notFound' })
  return responses[path]
})
const conflict = () => Object.assign(new Error('Precondition Failed'), { kind: 'conflict' })
// 假的 S3：寫入時照 ETag 檢查，和真的一樣會拒絕過期的寫入
const storage = (matchTable = null) => {
  const s3 = { matchTable, version: matchTable ? 1 : 0, uploads: 0 }
  s3.getPublishedMatchTable = jest.fn(async () => ({ matchTable: s3.matchTable, etag: s3.version ? `"${s3.version}"` : null }))
  s3.uploadToS3 = jest.fn(async (data, path, { ifMatch, ifNoneMatch }) => {
    if (path !== V2_PATH) throw new Error(`unexpected path ${path}`)
    if (ifNoneMatch === '*' ? s3.version : ifMatch !== `"${s3.version}"`) throw conflict()
    s3.matchTable = JSON.parse(JSON.stringify(data))
    s3.version++
    s3.uploads++
  })
  s3.clearCloudFront = jest.fn(async () => {})
  return s3
}

describe('總庫的知識向度規則設定（kb-1009347）', () => {
  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {})
  })
  afterEach(() => jest.restoreAllMocks())

  it('科目代碼格式', () => {
    expect(['E-MA', 'J-EN', 'V-PC'].every(isSubjectId)).toBe(true)
    expect([undefined, null, '', 'MA', 'e-ma', 'E-MA/../x', 'E-MA ', ['E-MA']].some(isSubjectId)).toBe(false)
  })

  describe('讀取一個科目', () => {
    it('只留設定過的代碼，years 列出每個有這個代碼的學年；沒有代碼的學年不列', async () => {
      const get = itembank({
        '/subject/E-MA/curriculums': [curriculum('E-MA', 107, '1'), curriculum('E-MA', 108, '2', '3'), curriculum('E-MA', 109, '4'), curriculum('E-MA', 116)],
        '/dimension/1/values': [value('M-07-06'), value('M-01')],
        '/dimension/2/values': [value('M-01')],
        '/dimension/3/values': [value('M-07-06', ['mixedFraction', ' caseFormatter ', 'mixedFraction'])],
        '/dimension/4/values': [value('M-07-06', []), value('M-07-07', ['contraction'])]
      })
      await expect(fetchDimensionRules('E-MA', get)).resolves.toEqual({
        subjects: ['E-MA'],
        warnings: [],
        rules: [
          { subject: 'E-MA', dimension: 'M-07-06', years: { 107: null, 108: ['caseFormatter', 'mixedFraction'], 109: [] } },
          { subject: 'E-MA', dimension: 'M-07-07', years: { 109: ['contraction'] } }
        ]
      })
      expect(get).not.toHaveBeenCalledWith('/dimension/6/values')
    })

    it('子科讀到的是主科的學程，記在主科底下', async () => {
      const get = itembank({ '/subject/J-BI/curriculums': [curriculum('J-NA', 113, '1')], '/dimension/1/values': [value('N-1', ['numberFormatter'])] })
      const { subjects, rules } = await fetchDimensionRules('J-BI', get)
      expect(subjects).toEqual(['J-BI', 'J-NA'])
      expect(rules).toEqual([{ subject: 'J-NA', dimension: 'N-1', years: { 113: ['numberFormatter'] } }])
    })

    it('同學年同代碼出現在兩張表：有設定的優先，兩邊設定不同時照科目規則並警告', async () => {
      const get = itembank({
        '/subject/J-SO/curriculums': [curriculum('J-SO', 113, '1', '2'), curriculum('J-SO', 113, '3')],
        '/dimension/1/values': [value('G-1'), value('G-2', ['caseFormatter']), value('G-3', ['caseFormatter'])],
        '/dimension/2/values': [value('G-1', ['caseFormatter']), value('G-2'), value('G-3', ['numberFormatter'])],
        '/dimension/3/values': [value('G-2', ['caseFormatter'])]
      })
      const { rules, warnings } = await fetchDimensionRules('J-SO', get)
      expect(rules.map(({ dimension, years }) => [dimension, years[113]])).toEqual([['G-1', ['caseFormatter']], ['G-2', ['caseFormatter']], ['G-3', []]])
      expect(warnings).toHaveLength(1)
      expect(warnings[0]).toContain('J-SO G-3 (113)')
    })

    it.each([
      ['沒有 disabledRules 欄位', { code: 'M-01' }],
      ['不是陣列', { code: 'M-01', disabledRules: 'mixedFraction' }],
      ['代號不是文字', { code: 'M-01', disabledRules: [1] }]
    ])('回傳格式不對時拋錯，不當成沒設定：%s', async (_, row) => {
      const get = itembank({ '/subject/E-MA/curriculums': [curriculum('E-MA', 108, '1')], '/dimension/1/values': [row] })
      await expect(fetchDimensionRules('E-MA', get)).rejects.toThrow('Invalid disabledRules of M-01')
    })
  })

  it('只換掉讀到的科目，其他科目照舊', () => {
    const published = [{ subject: 'J-EN', dimension: 'E-1', years: { 110: ['contraction'] } }, { subject: 'E-MA', dimension: 'M-09', years: { 110: [] } }]
    const rules = [{ subject: 'E-MA', dimension: 'M-07', years: { 110: ['mixedFraction'] } }]
    const merged = mergeDimensionRules(published, { subjects: ['E-MA'], rules })
    expect(merged).toEqual([rules[0], published[0]])
    expect(mergeDimensionRules(undefined, { subjects: ['E-MA'], rules: [] })).toEqual([])
  })

  it('列出前後差異，沒設定過的不列', () => {
    const before = [{ subject: 'E-MA', dimension: 'M-07', years: { 107: null, 108: ['mixedFraction'], 109: [] } }]
    const after = [{ subject: 'E-MA', dimension: 'M-07', years: { 107: null, 108: null, 109: ['contraction'], 110: null } }]
    expect(diffDimensionRules(before, after)).toEqual([
      '知識向度規則：E-MA M-07（108 學程）從「取消 mixedFraction」改成「沒設定」',
      '知識向度規則：E-MA M-07（109 學程）從「全部啟用」改成「取消 contraction」'
    ])
    expect(diffDimensionRules(after, after)).toEqual([])
  })

  describe('更新線上的表', () => {
    const responses = disabledRules => ({ '/subject/E-MA/curriculums': [curriculum('E-MA', 108, '1')], '/dimension/1/values': [value('M-07-06', disabledRules)] })
    const table = { updateTime: 1, fullMatch: [{ primeText: 'a', matchText: ['b'] }], partialMatch: [], variantMatch: [], formatters: { latexFormatter: true } }

    it('只換 dimensionRules，其餘欄位不動；更新後該學程的題目就不套用取消的規則', async () => {
      const s3 = storage(table)
      s3.getItembank = itembank(responses(['mixedFraction']))
      const result = await updateDimensionRules(s3, 'E-MA')
      expect(result).toMatchObject({ updated: true, changes: [expect.stringContaining('M-07-06')] })
      const { dimensionRules, updateTime, ...rest } = s3.matchTable
      expect({ ...rest, updateTime: 1 }).toEqual(table)
      expect(updateTime).toBe(result.updateTime)
      expect(dimensionRules).toEqual([{ subject: 'E-MA', dimension: 'M-07-06', years: { 108: ['mixedFraction'] } }])
      expect(s3.clearCloudFront).toHaveBeenCalledWith([`/${V2_PATH}`])

      const original = answerFormatter.matchTable
      try {
        answerFormatter.matchTable = s3.matchTable
        const judge = year => answerFormatter.equals('2\\frac{1}{3}', '7/3', { subject: 'E-MA', dimension: 'M-07-06', curricula: [{ subjectId: 'E-MA', initiationYear: year }] })
        expect([judge(108), judge(109)]).toEqual([false, true])
      } finally {
        answerFormatter.matchTable = original
      }
    })

    it('設定沒變時不上傳；從來沒有設定時也不加欄位', async () => {
      const s3 = storage(table)
      s3.getItembank = itembank(responses(null))
      await expect(updateDimensionRules(s3, 'E-MA')).resolves.toEqual({ updated: false, changes: [], updateTime: null })
      s3.getItembank = itembank(responses(['mixedFraction']))
      await updateDimensionRules(s3, 'E-MA')
      await expect(updateDimensionRules(s3, 'E-MA')).resolves.toMatchObject({ updated: false })
      expect(s3.uploads).toBe(1)
      expect(s3.clearCloudFront).toHaveBeenCalledTimes(1)
    })

    it('改回沒設定時移除那個代碼', async () => {
      const s3 = storage({ ...table, dimensionRules: [{ subject: 'E-MA', dimension: 'M-07-06', years: { 108: ['mixedFraction'] } }] })
      s3.getItembank = itembank(responses(null))
      await updateDimensionRules(s3, 'E-MA')
      expect(s3.matchTable.dimensionRules).toEqual([])
    })

    it('總庫讀不到、或線上還沒有表時失敗，不動線上的表', async () => {
      const s3 = storage(table)
      s3.getItembank = itembank({})
      await expect(updateDimensionRules(s3, 'E-MA')).rejects.toMatchObject({ kind: 'notFound' })
      const empty = storage()
      empty.getItembank = itembank(responses(['mixedFraction']))
      await expect(updateDimensionRules(empty, 'E-MA')).rejects.toThrow('No published match table')
      expect([s3.uploads, empty.uploads]).toEqual([0, 0])
    })

    it('撞到別台的更新時重讀重算：兩邊的修改都留著', async () => {
      const s3 = storage(table)
      let reads = 0
      s3.getItembank = jest.fn(async (path) => {
        // 讀總庫的途中，另一台換了對答表
        if (path === '/dimension/1/values' && !reads++) {
          s3.matchTable = { ...s3.matchTable, fullMatch: [{ primeText: 'new', matchText: ['x'] }] }
          s3.version++
        }
        return responses(['mixedFraction'])[path]
      })
      await updateDimensionRules(s3, 'E-MA')
      expect(s3.uploadToS3).toHaveBeenCalledTimes(2)
      expect(s3.matchTable.fullMatch).toEqual([{ primeText: 'new', matchText: ['x'] }])
      expect(s3.matchTable.dimensionRules).toHaveLength(1)
    })

    it('試算表更新途中總庫存了設定：試算表那次會帶上最新的設定', async () => {
      const s3 = storage(table)
      const sheets = { partialSheet: [], fullSheet: [], variantSheet: [] }
      let builds = 0
      const seen = []
      await publishMatchTable(s3, async (published) => {
        const { matchTable, matchTableV1 } = await buildMatchTable(sheets, async () => answerFormatter, 2, published)
        expect(matchTableV1).not.toHaveProperty('dimensionRules')
        if (!builds++) {
          s3.matchTable = { ...table, dimensionRules: [{ subject: 'E-MA', dimension: 'M-07-06', years: { 108: ['mixedFraction'] } }] }
          s3.version++
        }
        seen.push(Boolean(matchTable.dimensionRules))
        return matchTable
      })
      expect(seen).toEqual([false, true])
      expect(s3.matchTable.updateTime).toBe(2)
      expect(s3.matchTable.dimensionRules).toHaveLength(1)
    })

    it('一直撞到時放棄並說明原因；其他錯誤不重試；前一個失敗不影響下一個', async () => {
      const s3 = storage(table)
      const upload = s3.uploadToS3
      s3.uploadToS3 = jest.fn(async () => { throw conflict() })
      await expect(publishMatchTable(s3, async published => published)).rejects.toMatchObject({ kind: 'unavailable' })
      expect(s3.uploadToS3).toHaveBeenCalledTimes(5)
      s3.uploadToS3 = jest.fn(async () => { throw new Error('Access Denied') })
      await expect(publishMatchTable(s3, async published => published)).rejects.toThrow('Access Denied')
      expect(s3.uploadToS3).toHaveBeenCalledTimes(1)
      s3.uploadToS3 = upload
      await expect(publishMatchTable(s3, async published => published)).resolves.toEqual(table)
    })

    it('同一台同時收到很多個通知時依序做，不會互撞', async () => {
      const s3 = storage(table)
      const subjects = ['E-MA', 'J-MA', 'H-MA', 'J-EN', 'H-EN', 'E-EN', 'J-PC', 'H-PC']
      s3.getItembank = async (path) => {
        const [, kind, id] = path.split('/')
        return kind === 'subject' ? [curriculum(id, 110, id)] : [value('X-1', ['caseFormatter'])]
      }
      await Promise.all(subjects.map(subject => updateDimensionRules(s3, subject)))
      expect(s3.uploadToS3).toHaveBeenCalledTimes(subjects.length)
      expect(s3.matchTable.dimensionRules.map(({ subject }) => subject)).toEqual([...subjects].sort())
    })
  })

  it('第一次上傳（線上還沒有表）只在檔案真的不存在時寫入', async () => {
    const s3 = storage()
    await publishMatchTable(s3, async (published) => {
      expect(published).toBeNull()
      return { updateTime: 1 }
    })
    expect(s3.uploadToS3).toHaveBeenCalledWith({ updateTime: 1 }, V2_PATH, { ifNoneMatch: '*' })
  })
})
