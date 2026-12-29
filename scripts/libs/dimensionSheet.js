// 「知識向度限定」分頁（kb-1009347）：列出考寫法本身的知識向度，這些題目只收標準答案與建議答案，
// SDK 不套用完整答案對答與數字和國字互通（見 src/libs/dimensionLimit.js）。
// 表頭兩列（同其他分頁）：第 1 列英文欄位ID給程式讀，第 2 列中文說明給人看（編輯可自由改），資料從第 3 列起。
// - ENABLED 啟用（也可寫 enabled，同對答表）：勾選框，沒勾的列不輸出（暫停套用，列留著）；空白視為啟用
// - SUBJECT_NAME 科目：給人選的中文科目（下拉選單），程式不讀
// - SUBJECT 科目代碼：總庫科目代碼（E-MA、J-EN），程式只讀這一欄；表上由公式依「科目」帶出。
//   同一個知識向度代碼在不同科目可能是不同知識點，所以比對用代碼
// - DIMENSION 知識向度：寫哪一層就包含底下各層（M-07-06 包含 M-07-06-01-03）
// - NOTE 備註：給人看，程式不讀
// 輸出 matchTable.dimensionLimits：[{ subject, dimension }]
const { cellOf, quote, rowLabel } = require('./editorMessages')

const HEADER_KEYS = { ENABLED: '啟用', SUBJECT_NAME: '科目', SUBJECT: '科目代碼', DIMENSION: '知識向度', NOTE: '備註' }
// 英文ID的別名：對答表的 enabled 原本就是小寫，照舊接受
const KEY_ALIASES = { enabled: 'ENABLED' }
const REQUIRED_KEYS = ['SUBJECT', 'DIMENSION']
const VALUES = { TRUE: true, FALSE: false, Y: true, N: false }
// 總庫科目代碼：學制一碼＋科目兩碼（E-MA、J-EN、H-PC）
const SUBJECT_PATTERN = /^[A-Z]-[A-Z]{2}$/
// 知識向度代碼：英文字母開頭，以 - 分層（M-07-06、E-1-14-1、HI-3-2-2-8）
const DIMENSION_PATTERN = /^[A-Za-z]+(-[0-9A-Za-z]+)+$/

const __cell = (row, index) => (row?.[index] ?? '').toString().trim()
const __isBlank = (row) => !row.some((_, i) => __cell(row, i) !== '')

/**
 * @description 解析「知識向度限定」分頁。表填錯的地方加到 problems（{ location, text }，見 editorMessages），
 * 由呼叫端擋下上傳；為了一次列出所有問題，填錯的列略過、繼續解析。
 * @param {string[][]} sheet
 * @param {{ location: string, text: string }[]} [problems]
 * @returns {{ limits: { subject: string, dimension: string }[], rowNumbers: number[] }}
 */
const parseDimensionSheet = (sheet = [], problems = []) => {
  const empty = { limits: [], rowNumbers: [] }
  const firstIndex = sheet.findIndex(row => !__isBlank(row || []))
  if (firstIndex < 0) return empty
  const first = sheet[firstIndex]
  const headerRowNumber = firstIndex + 1
  const keys = first.map((_, i) => __cell(first, i)).map(key => KEY_ALIASES[key] || key)
  const unknown = keys.map((key, index) => ({ key, index })).filter(({ key }) => key !== '' && !(key in HEADER_KEYS))
  unknown.forEach(({ key, index }) => problems.push({
    location: cellOf(index, headerRowNumber),
    text: ` 的英文欄位ID${quote(key)}不認得，只能填 ${Object.keys(HEADER_KEYS).join('、')}（ENABLED 也可寫 enabled）。請改回原本的表頭；不確定的話請找工程。`
  }))
  const missing = REQUIRED_KEYS.filter(key => !keys.includes(key))
  if (missing.length) {
    problems.push({
      location: `第 ${headerRowNumber} 列`,
      text: `（表頭）找不到${missing.map(key => `「${HEADER_KEYS[key]}」欄（英文表頭是 ${key}）`).join('、')}，請改回原本的表頭；不確定的話請找工程。`
    })
  }
  if (unknown.length || missing.length) return empty
  const column = key => keys.indexOf(key)
  const [enabledIndex, subjectNameIndex, subjectIndex, dimensionIndex] = ['ENABLED', 'SUBJECT_NAME', 'SUBJECT', 'DIMENSION'].map(column)

  // 英文表頭下一列要是中文說明：那一列的科目欄已經是科目代碼，表示說明列被刪掉
  let descriptionIndex = firstIndex + 1
  while (descriptionIndex < sheet.length && __isBlank(sheet[descriptionIndex] || [])) descriptionIndex++
  if (SUBJECT_PATTERN.test(__cell(sheet[descriptionIndex], subjectIndex))) {
    problems.push({ location: `第 ${descriptionIndex + 1} 列`, text: '是資料，但英文表頭下面一列要是中文說明。請在英文表頭下面加回說明列；不確定的話請找工程。' })
    return empty
  }

  const limits = []
  const rowNumbers = []
  const seen = new Map()
  sheet.slice(descriptionIndex + 1).forEach((row, offset) => {
    if (__isBlank(row || [])) return
    const rowNumber = descriptionIndex + 1 + offset + 1
    const subject = __cell(row, subjectIndex)
    const dimension = __cell(row, dimensionIndex)
    const label = rowLabel(rowNumber, dimension)
    const enabledValue = enabledIndex < 0 ? '' : __cell(row, enabledIndex).toUpperCase()
    let ok = true
    if (enabledValue !== '' && !(enabledValue in VALUES)) {
      problems.push({ location: `${cellOf(enabledIndex, rowNumber)}（${label}的「${HEADER_KEYS.ENABLED}」欄）`, text: `填的是${quote((row[enabledIndex] ?? '').toString())}，這一格只能打勾或不打勾。` })
      ok = false
    }
    const subjectName = subjectNameIndex < 0 ? '' : __cell(row, subjectNameIndex)
    if (!SUBJECT_PATTERN.test(subject)) {
      // 有「科目」欄時代碼由公式帶出：帶不出來多半是科目沒從選單選
      problems.push(subjectNameIndex >= 0
        ? {
            location: `${cellOf(subjectNameIndex, rowNumber)}（${label}的「${HEADER_KEYS.SUBJECT_NAME}」欄）`,
            text: subjectName === ''
              ? '沒有選科目，請從下拉選單選。'
              : `選的是${quote(subjectName)}，「${HEADER_KEYS.SUBJECT}」欄帶出的是${quote((row[subjectIndex] ?? '').toString())}，不是總庫科目代碼。請從下拉選單重選；選單裡沒有這個科目的話請找工程。`
          }
        : {
            location: `${cellOf(subjectIndex, rowNumber)}（${label}的「${HEADER_KEYS.SUBJECT}」欄）`,
            text: `填的是${quote((row[subjectIndex] ?? '').toString())}，要填總庫科目代碼，例：E-MA（國小數學）、J-EN（國中英語）。`
          })
      ok = false
    }
    if (!DIMENSION_PATTERN.test(dimension)) {
      problems.push({
        location: `${cellOf(dimensionIndex, rowNumber)}（${rowLabel(rowNumber)}的「${HEADER_KEYS.DIMENSION}」欄）`,
        text: `填的是${quote((row[dimensionIndex] ?? '').toString())}，要填一個知識向度代碼，例：M-07-06、E-1-14-1。`
      })
      ok = false
    }
    if (!ok || VALUES[enabledValue] === false) return
    const key = `${subject}|${dimension}`
    if (seen.has(key)) {
      problems.push({ location: `第 ${seen.get(key)} 列和第 ${rowNumber} 列`, text: `都是 ${subject} ${dimension}，請刪掉其中一列。` })
      return
    }
    seen.set(key, rowNumber)
    limits.push({ subject, dimension })
    rowNumbers.push(rowNumber)
  })
  return { limits, rowNumbers }
}

module.exports = { parseDimensionSheet, HEADER_KEYS }
