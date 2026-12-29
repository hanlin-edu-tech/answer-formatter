// 依知識向度限定寫法（kb-1009347）：題目的知識向度在對答表「知識向度限定」分頁上時，只收標準答案（與呼叫端
// 併入的建議答案），完整答案對答表與數字和國字互通都不套用；部分答案對答、通用寫法互換與其他格式整理照常。
// 這類題目考的就是寫法本身，例：附加問句考否定縮寫（isn’t 不能寫成 is not）、大數讀寫（記作（2030000）不能寫 203萬）。
// 清單在 matchTable.dimensionLimits（[{ subject: 總庫科目代碼, dimension: 知識向度 }]，轉檔見 scripts/libs/dimensionSheet.js）。
// 呼叫端在 options 帶題目的總庫科目代碼（subject）與知識向度（dimension）；只寫科目名稱（數學）分不出國小或國中，不會命中
const LIMIT = Symbol('dimensionLimit')

// 陣列，或以逗號、頓號、分號、空白分開的字串
const __codes = value => (Array.isArray(value) ? value : `${value}`.split(/[,，、;；\s]+/))
	.map(code => `${code ?? ''}`.trim())
	.filter(Boolean)

// 表上寫哪一層就包含底下各層：M-07-06 命中 M-07-06、M-07-06-01-03，不命中 M-07-061
const __covers = (limit, code) => code === limit || code.startsWith(`${limit}-`)

/**
 * @param {object} [options] - 對答選項（subject 為總庫科目代碼，dimension 為知識向度）
 * @param {object} [matchTable]
 * @returns {object|undefined} 加上判斷結果的 options；沒帶知識向度時原樣回傳
 */
const withDimension = function (options, matchTable) {
	if (!options || typeof options !== 'object' || LIMIT in options || options.dimension == null || options.subject == null) return options
	const limits = Array.isArray(matchTable?.dimensionLimits) ? matchTable.dimensionLimits : []
	const subjectCodes = __codes(options.subject)
	const dimensions = __codes(options.dimension)
	const hit = limits.find(limit => subjectCodes.includes(limit?.subject) && dimensions.some(code => __covers(limit.dimension, code)))
	return { ...options, [LIMIT]: hit ? { subject: hit.subject, dimension: hit.dimension } : null }
}

// 命中的那一列（{ subject, dimension }），沒命中為 null
const limitOf = options => options?.[LIMIT] || null

module.exports = { withDimension, limitOf }
