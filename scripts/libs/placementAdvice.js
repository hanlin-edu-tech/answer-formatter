// 轉檔成功時附給編輯的放置建議：表沒有填錯、照樣上傳，但有些列放在別張表會判得更準。
// 只抓程式確定會發生的兩種情況，建議的寫法都是「如果……請……」，由編輯判斷：
// 1. 部分答案對答的列，寫法也出現在完整答案對答的詞裡，學生換個寫法就判錯：
//    部分答案對答在完整答案對答之後才套用，例「臺灣 ← 台灣」與完整答案對答「總督府＝臺灣總督府」，
//    學生寫「台灣總督府」時完整答案對答比不到，換成「臺灣總督府」後也不會再回頭比。
//    放在通用寫法互換才會連表上的字串一起先換。只看每個寫法都是國字、而且一樣長的列（異體字、譯名），
//    「東 ← 東方」「宜蘭 ← 宜蘭縣」這類縮短的列會造出學生不會寫的字串，不檢查
// 2. 完整答案對答某個寫法經過通用寫法互換後已經等於標準答案，這個寫法可以刪掉（例：惰性氣體＝鈍氣）
const { quote, rowLabel } = require('./editorMessages')

const __HAN = /\p{Script=Han}/u
const __MAX_EXAMPLES = 3

const __optionsOf = (subjects) => subjects?.length ? { subject: subjects[0] } : undefined
// 兩列都有勾的科目；都不分科時回傳 undefined（不帶科目）
const __sharedSubjects = (a, b) => {
  if (!a && !b) return undefined
  if (!a) return b
  if (!b) return a
  return a.filter(subject => b.includes(subject))
}
const __sameLengthHan = ({ primeText, matchText }) => {
  const length = [...primeText].length
  return primeText !== '' && [primeText, ...matchText].every(text => __HAN.test(text) && [...text].length === length)
}
const __ruleLabel = ({ primeText, matchText }) => `${primeText} ← ${matchText.join('、')}`
// 比對新舊建議用的鍵：不含列號（見 newPlacementAdvice）
const __withKey = (item) => ({ ...item, key: [item.sheet, item.rule, item.text].join('\n') })

// 學生把完整答案對答的詞換成這一列的另一種寫法時會判錯的例子
const __partialExamples = (sdk, rule, fullMatch) => {
  const texts = [rule.primeText, ...rule.matchText]
  const examples = []
  for (const group of fullMatch) {
    const subjects = __sharedSubjects(rule.subjects, group.subjects)
    if (subjects && !subjects.length) continue
    for (const word of [group.primeText, ...group.matchText]) {
      for (const text of texts) {
        if (word === text || !word.includes(text)) continue
        for (const other of texts) {
          if (other === text) continue
          const student = word.split(text).join(other)
          if (!examples.includes(student) && !sdk.equals(student, group.primeText, __optionsOf(subjects))) examples.push(student)
        }
      }
    }
  }
  return examples
}

/**
 * @description 轉檔成功時附給編輯的放置建議（見檔案開頭）。
 * @param {object} sdk - 已載入的 SDK
 * @param {object} matchTable - 這次要上傳的表
 * @param {{ fullMatch: number[], partialMatch: number[] }} rowNumbers - 與 matchTable 規則列一一對應的試算表列號
 * @returns {{ sheet: string, location: string, text: string }[]} 格式同 problems，用 renderProblem 顯示
 */
const checkPlacement = (sdk, matchTable = {}, rowNumbers = {}) => {
  const original = sdk.matchTable
  const advice = []
  try {
    sdk.matchTable = matchTable
    const fullMatch = matchTable.fullMatch || []
    ;(matchTable.partialMatch || []).forEach((rule, i) => {
      if (!__sameLengthHan(rule)) return
      const examples = __partialExamples(sdk, rule, fullMatch)
      if (!examples.length) return
      const shown = examples.slice(0, __MAX_EXAMPLES).map(example => quote(example)).join('')
      advice.push(__withKey({
        sheet: 'partialMatch',
        rule: __ruleLabel(rule),
        location: rowLabel(rowNumbers.partialMatch?.[i], __ruleLabel(rule)),
        text: `：這些寫法也出現在完整答案對答的詞裡，學生寫${shown}${examples.length > __MAX_EXAMPLES ? '等' : ''}會判錯。如果這兩種寫法在任何詞裡都能互換，請搬到「通用寫法互換」。`
      }))
    })
    // 只套通用寫法互換：完整、部分答案對答拿掉，看兩種寫法是不是已經一樣
    sdk.matchTable = { ...matchTable, fullMatch: [], partialMatch: [] }
    fullMatch.forEach((group, i) => {
      const options = __optionsOf(group.subjects)
      const prime = sdk.explain(group.primeText, options)
      const covered = group.matchText.filter(text => {
        const trace = sdk.explain(text, options)
        return (prime.variantMatch.length || trace.variantMatch.length) && trace.normalized === prime.normalized
      })
      if (!covered.length) return
      advice.push(__withKey({
        sheet: 'fullMatch',
        rule: group.primeText,
        location: rowLabel(rowNumbers.fullMatch?.[i], group.primeText),
        text: `：${covered.map(text => quote(text)).join('')}經過通用寫法互換已經等於${quote(group.primeText)}，可以刪掉${covered.length === group.matchText.length ? '這一列' : '這個寫法'}。`
      }))
    })
  } finally {
    sdk.matchTable = original
  }
  return advice
}

/**
 * @description 只留這次更新新冒出來的放置建議（kb-1008625）：線上那份表算出來也有的建議，之前按更新時已經跳過，
 * 不再跳給編輯。用分頁、規則內容、建議文字比對，不看列號：編輯插入或刪除列不會讓舊建議重跳；
 * 這次新增一列讓別的舊列冒出新建議，文字不同就算新的。抓不到線上的表（null）時全部列出
 * @param {object} sdk - 已載入的 SDK
 * @param {object[]} advice - 這次的表的 checkPlacement 結果
 * @param {object|null} [previousTable] - 線上那份 matchTable.v2.json
 * @returns {object[]}
 */
const newPlacementAdvice = (sdk, advice, previousTable) => {
  if (!advice.length || !previousTable) return advice
  const previous = new Set(checkPlacement(sdk, previousTable).map(item => item.key))
  return advice.filter(item => !previous.has(item.key))
}

module.exports = { checkPlacement, newPlacementAdvice }
