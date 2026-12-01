// 依題目文字決定的對答規則（kb-1008098）。呼叫端在 options 帶該小題的題幹（stem）與大題說明（preamble），
// SDK 自己判斷；只看傳進來的文字，不會另外讀題目。
// 一組一組括號順序可互換（mathFactorOrder）：題幹或大題說明有「因式分解」才生效
const FACTOR_KEYWORD = '因式分解'
// 判斷結果掛在 options 上，同一次 equals() 內多次呼叫 format()／explain() 不必重找；用 Symbol，呼叫端無法直接指定
const FACTOR_ORDER = Symbol('factorOrder')

// 先去掉 HTML 標籤、&nbsp; 與空白，「<span>因式</span>分解」也找得到
const __mentions = (text, keyword) => typeof text === 'string' && text.includes(keyword.slice(-2)) &&
	text.replace(/<[^>]*>/g, '').replace(/&nbsp;|\s/g, '').includes(keyword)

/**
 * @param {object} [options] - 對答選項（stem、preamble 為題目文字，可為 HTML）
 * @returns {object|undefined} 加上判斷結果的 options；沒帶題目文字時原樣回傳
 */
const withQuestionText = function (options) {
	if (!options || typeof options !== 'object' || FACTOR_ORDER in options || (options.stem == null && options.preamble == null)) return options
	return { ...options, [FACTOR_ORDER]: __mentions(options.stem, FACTOR_KEYWORD) || __mentions(options.preamble, FACTOR_KEYWORD) }
}

const factorOrderOf = options => options?.[FACTOR_ORDER] === true

module.exports = { withQuestionText, factorOrderOf }
