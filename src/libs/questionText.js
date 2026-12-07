// 依題目文字決定的對答規則（kb-1008098）。呼叫端在 options 帶該小題的題幹（stem）與大題說明（preamble），
// SDK 自己判斷；只看傳進來的文字，不會另外讀題目。
// - 一組一組括號順序可互換（mathFactorOrder）：題幹或大題說明有「因式分解」才生效
// - 數字和國字互通（chineseNumeralFormatter）：題幹或大題說明有「讀作」「怎麼讀」「國字」時不轉。這類題目考的就是
//   讀法，「讀作（ ）元」寫 20000 不能算二萬（kb-1008640）
const FACTOR_KEYWORDS = ['因式分解']
const READING_KEYWORDS = ['讀作', '怎麼讀', '國字']
// 判斷結果掛在 options 上，同一次 equals() 內多次呼叫 format()／explain() 不必重找；用 Symbol，呼叫端無法直接指定
const FACTOR_ORDER = Symbol('factorOrder')
const READING = Symbol('reading')

// 先去掉 HTML 標籤、&nbsp; 與空白，「<span>因式</span>分解」也找得到
const __mentions = (text, keyword) => typeof text === 'string' && text.includes(keyword.slice(-1)) &&
	text.replace(/<[^>]*>/g, '').replace(/&nbsp;|\s/g, '').includes(keyword)
const __mentionsAny = (options, keywords) => keywords.some(keyword => __mentions(options.stem, keyword) || __mentions(options.preamble, keyword))

/**
 * @param {object} [options] - 對答選項（stem、preamble 為題目文字，可為 HTML）
 * @returns {object|undefined} 加上判斷結果的 options；沒帶題目文字時原樣回傳
 */
const withQuestionText = function (options) {
	if (!options || typeof options !== 'object' || FACTOR_ORDER in options || (options.stem == null && options.preamble == null)) return options
	return { ...options, [FACTOR_ORDER]: __mentionsAny(options, FACTOR_KEYWORDS), [READING]: __mentionsAny(options, READING_KEYWORDS) }
}

const factorOrderOf = options => options?.[FACTOR_ORDER] === true
// 題目考讀法：數字和國字不互通
const readingOf = options => options?.[READING] === true

module.exports = { withQuestionText, factorOrderOf, readingOf }
