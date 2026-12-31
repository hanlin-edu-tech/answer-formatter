// 每個知識向度取消哪些對答規則（kb-1009347）：設定存在總庫，這裡讀出來轉成 matchTable.dimensionRules
// （格式與判斷方式見 src/libs/dimensionLimit.js）。一次只讀一個科目，總庫儲存後通知哪一科就更新哪一科。
//
// 總庫的讀取 API：
// - GET /subject/{科目代碼}/curriculums：各入學學程（entranceYear）與它的知識向度表（dimensions，type 為 knowledge）
// - GET /dimension/{表的 id}/values：表上的知識向度，每筆的 disabledRules 是沒勾選的規則代號（沒設定過為 null）
const SUBJECT_PATTERN = /^[A-Z]-[A-Z]{2,}$/
const isSubjectId = value => typeof value === 'string' && SUBJECT_PATTERN.test(value)

const __codeOrder = (a, b) => a < b ? -1 : a > b ? 1 : 0

// 沒設定過為 null，設定過為排序好的代號。欄位不見或格式不對時拋錯：當成沒設定會把線上的設定清掉
const __disabledOf = (value, tableId) => {
  const { code, disabledRules } = value
  if (disabledRules === null) return null
  if (!Array.isArray(disabledRules) || disabledRules.some(id => typeof id !== 'string' || !id.trim())) {
    throw new Error(`Invalid disabledRules of ${code} in dimension ${tableId}: ${JSON.stringify(disabledRules)}`)
  }
  return [...new Set(disabledRules.map(id => id.trim()))].sort(__codeOrder)
}

// 同一個學年的同一個代碼出現在兩張表（分冊的表偶爾重複、同學年有兩份學程）：有設定的優先；
// 兩邊設定不同時分不出該用哪一份，照科目原本的規則判（空陣列）
const __merge = (before, after, label, warnings) => {
  if (before === undefined || before === null) return after
  if (after === null || before.join() === after.join()) return before
  warnings.push(`${label} has different settings in two dimension tables, using the subject rules`)
  return []
}

/**
 * @description 從總庫讀一個科目的設定。
 * @param {string} subjectId - 總庫科目代碼（E-MA）；子科（J-BI）讀到的是主科（J-NA）的學程
 * @param {(path: string) => Promise<any>} get - 呼叫總庫讀取 API，回傳 JSON
 * @returns {Promise<{ subjects: string[], rules: object[], warnings: string[] }>} subjects 為這次讀到的科目；
 *   rules 只含設定過的代碼，years 列出每個有這個代碼的學年（沒設定過為 null）
 */
const fetchDimensionRules = async (subjectId, get) => {
  const curricula = await get(`/subject/${encodeURIComponent(subjectId)}/curriculums`)
  if (!Array.isArray(curricula)) throw new Error(`Invalid curriculums of ${subjectId}`)
  const warnings = []
  const subjects = new Set([subjectId])
  const settings = new Map()
  for (const { subjectId: subject, entranceYear: year, dimensions } of curricula) {
    if (!isSubjectId(subject) || !Number.isInteger(year) || !Array.isArray(dimensions)) throw new Error(`Invalid curriculum of ${subjectId}: ${subject} ${year}`)
    subjects.add(subject)
    const tables = dimensions.filter(({ type }) => `${type}`.toLowerCase() === 'knowledge')
    const values = await Promise.all(tables.map(({ id }) => get(`/dimension/${encodeURIComponent(id)}/values`)))
    values.forEach((rows, i) => {
      if (!Array.isArray(rows)) throw new Error(`Invalid values of dimension ${tables[i].id}`)
      for (const row of rows) {
        const dimension = `${row?.code ?? ''}`.trim()
        if (!dimension) continue
        const key = `${subject} ${dimension}`
        if (!settings.has(key)) settings.set(key, { subject, dimension, years: {} })
        const { years } = settings.get(key)
        years[year] = __merge(years[year], __disabledOf(row, tables[i].id), `${key} (${year})`, warnings)
      }
    })
  }
  const rules = [...settings.values()].filter(({ years }) => Object.values(years).some(Array.isArray))
  return { subjects: [...subjects], rules, warnings }
}

/**
 * @description 換掉指定科目的設定，其他科目照舊；排序固定，內容相同時結果就相同。
 * @param {object[]} [published] - 線上的 dimensionRules
 * @param {{ subjects: string[], rules: object[] }} update - fetchDimensionRules 的結果
 * @returns {object[]}
 */
const mergeDimensionRules = (published = [], { subjects, rules }) =>
  [...published.filter(rule => !subjects.includes(rule.subject)), ...rules]
    .sort((a, b) => __codeOrder(a.subject, b.subject) || __codeOrder(a.dimension, b.dimension))

const __settingText = setting => setting === undefined ? '沒有這個代碼' : setting === null ? '沒設定' : setting.length ? `取消 ${setting.join('、')}` : '全部啟用'
// 前後差在哪裡，一個學程一行，寫進 log；只看有設定的，沒設定過的代碼不列
const diffDimensionRules = (before = [], after = []) => {
  const keyed = rules => new Map(rules.flatMap(({ subject, dimension, years }) =>
    Object.entries(years).map(([year, setting]) => [`${subject} ${dimension}（${year} 學程）`, setting])))
  const from = keyed(before)
  const to = keyed(after)
  return [...new Set([...from.keys(), ...to.keys()])]
    .filter(key => (from.get(key) || to.get(key)) && JSON.stringify(from.get(key)) !== JSON.stringify(to.get(key)))
    .map(key => `知識向度規則：${key}從「${__settingText(from.get(key))}」改成「${__settingText(to.get(key))}」`)
}

module.exports = { isSubjectId, fetchDimensionRules, mergeDimensionRules, diffDimensionRules }
