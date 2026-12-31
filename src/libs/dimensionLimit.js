// 依知識向度取消對答規則（kb-1009347）：每個知識向度可以取消幾條規則，題目掛在那個知識向度時就不套用。
// 用在考寫法本身的題目，例：附加問句考否定縮寫（isn’t 不能寫成 is not）、假分數與帶分數（2⅓ 不能寫成 7/3）。
//
// 設定在 matchTable.dimensionRules，每個有設定過的知識向度代碼一筆：
//   { subject: 'E-MA', dimension: 'M-07-06', years: { 107: null, 108: ['mixedFraction'], 109: [] } }
// - years 的 key 是入學學年。同一個代碼在不同學程可能是不同知識點，所以分開記；這個學程有這個代碼但沒設定過時為 null，
//   沒有這個代碼的學程不列
// - 值是取消的規則代號（設定表的規則ID，另有 variantMatch、fullMatch、partialMatch 三張對答表）；空陣列＝設定過而且全部都勾。
//   不認得的代號略過，規則停用後總庫不用跟著清
//
// 呼叫端在 options 帶題目的知識向度（dimension）與學程：
// - curricula：題目掛的學程（item.json 的 bodyOfKnowledges，每筆用 subjectId、initiationYear）
// - userCurriculum：作答者用的學程（產品知道時傳），有傳就只看這一個；沒有科目或學年時當成沒傳
// 判斷方式：
// - 下層優先：M-07-06-01 自己有設定就用自己的，沒有才往上找 M-07-06。M-07-06 不包含 M-07-061
// - 一題有多個知識向度：任一個取消就不套用
// - 一題掛在多個學程：各學程的結果不同時不知道作答的是哪個學程，照科目原本的規則判。沒有這個代碼的學程不算在內
// - 沒帶知識向度或學程時照科目原本的規則判
//
// 舊格式 matchTable.dimensionLimits（[{ subject, dimension }]，試算表「知識向度限定」分頁，轉檔見 scripts/libs/dimensionSheet.js）：
// 不看學程，命中就不套用完整答案對答（含縮寫）與數字和國字互通。表上有 dimensionRules 時不看這份
const LIMIT = Symbol('dimensionLimit')
const DISABLED = Symbol('disabledRules')
const LEGACY_DISABLED = ['chineseNumeralFormatter', 'contraction', 'fullMatch']

// 陣列，或以逗號、頓號、分號、空白分開的字串
const __codes = value => (Array.isArray(value) ? value : `${value}`.split(/[,，、;；\s]+/))
	.map(code => `${code ?? ''}`.trim())
	.filter(Boolean)

// 陣列或單筆，只取科目與入學學年都有的
const __curricula = value => (Array.isArray(value) ? value : [value])
	.map(curriculum => ({ subject: `${curriculum?.subjectId ?? ''}`.trim(), year: Number(curriculum?.initiationYear) }))
	.filter(({ subject, year }) => subject && Number.isInteger(year) && year > 0)

// 寫哪一層就包含底下各層：M-07-06 包含 M-07-06、M-07-06-01-03，不包含 M-07-061
const __covers = (limit, code) => code === limit || code.startsWith(`${limit}-`)

// 一個知識向度在一個學程取消的規則；這個學程沒有這個代碼時回 null
const __disabledIn = function (rules, { subject, year }, code) {
	const settings = rules
		.filter(rule => rule?.subject === subject && typeof rule.dimension === 'string' && __covers(rule.dimension, code) && rule.years && year in rule.years)
		.sort((a, b) => b.dimension.length - a.dimension.length)
	if (settings.length === 0) return null
	return settings.map(rule => rule.years[year]).find(Array.isArray) || []
}

const __disabledRules = function (rules, options) {
	const user = options.userCurriculum == null ? [] : __curricula(options.userCurriculum)
	const curricula = user.length ? user : __curricula(options.curricula ?? [])
	const dimensions = __codes(options.dimension)
	const results = curricula
		.map(curriculum => dimensions.map(code => __disabledIn(rules, curriculum, code)).filter(Boolean))
		.filter(found => found.length > 0)
		.map(found => [...new Set(found.flat())].sort())
	const [first, ...others] = results
	return first && others.every(result => result.join() === first.join()) ? first : []
}

/**
 * @param {object} [options] - 對答選項（dimension 為知識向度，curricula、userCurriculum 為學程，subject 為總庫科目代碼）
 * @param {object} [matchTable]
 * @returns {object|undefined} 加上判斷結果的 options；沒帶知識向度時原樣回傳
 */
const withDimension = function (options, matchTable) {
	if (!options || typeof options !== 'object' || DISABLED in options || options.dimension == null) return options
	if (Array.isArray(matchTable?.dimensionRules)) {
		return { ...options, [LIMIT]: null, [DISABLED]: __disabledRules(matchTable.dimensionRules, options) }
	}
	if (options.subject == null) return options
	const limits = Array.isArray(matchTable?.dimensionLimits) ? matchTable.dimensionLimits : []
	const subjectCodes = __codes(options.subject)
	const dimensions = __codes(options.dimension)
	const hit = limits.find(limit => subjectCodes.includes(limit?.subject) && dimensions.some(code => __covers(limit.dimension, code)))
	return { ...options, [LIMIT]: hit ? { subject: hit.subject, dimension: hit.dimension } : null, [DISABLED]: hit ? LEGACY_DISABLED : [] }
}

// 命中舊格式清單的那一列（{ subject, dimension }），沒命中為 null
const limitOf = options => options?.[LIMIT] || null
// 這一題取消的規則代號（已排序），沒有時為空陣列
const disabledOf = options => options?.[DISABLED] || []

module.exports = { withDimension, limitOf, disabledOf }
