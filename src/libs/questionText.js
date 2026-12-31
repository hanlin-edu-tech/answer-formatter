// 依題目文字決定的對答規則（kb-1008098）。呼叫端在 options 帶該小題的題幹（stem）與大題說明（preamble），
// SDK 自己判斷；只看傳進來的文字，不會另外讀題目。
// - 一組一組括號順序可互換（mathFactorOrder）：題幹或大題說明有「因式分解」才生效
// - 數字和國字互通（chineseNumeralFormatter）：題幹或大題說明有「讀作」「怎麼讀」「國字」時不轉。這類題目考的就是
//   讀法，「讀作（ ）元」寫 20000 不能算二萬（kb-1008640）
// - 式子的順序可互換（expressionOrder）：題幹或大題說明有排列方向、順序的字時不換，這類題目考的就是順序
//   （「由大到小排列」寫 c<b<a 不算對）；要求科學記號、標準分解式時也不換，這兩種寫法的順序是固定的
//   （4.3×10^6 不能寫成 10^6×4.3）。沒帶題目文字時無從判斷，也不換（kb-1007518）
const FACTOR_KEYWORDS = ['因式分解']
const READING_KEYWORDS = ['讀作', '怎麼讀', '國字']
// 「由大到小」「由大至小排列」「由高而低」「升冪」「依序」…；寧可多擋，擋到的題目照原本只認標準答案的寫法
const ORDER_KEYWORDS = ['大到小', '小到大', '大至小', '小至大', '大而小', '小而大', '高到低', '低到高', '高至低', '低至高', '高而低', '低而高',
	'升冪', '降冪', '依序', '順序', '排列', '排序', '科學記號', '標準分解式']
// 判斷結果掛在 options 上，同一次 equals() 內多次呼叫 format()／explain() 不必重找；用 Symbol，呼叫端無法直接指定
const FACTOR_ORDER = Symbol('factorOrder')
const READING = Symbol('reading')
const ORDER = Symbol('order')
const FIGURES = Symbol('figures')
// 空格前面的字說明這一格是哪一種圖形的名稱：「△【　】」「邊（　）」「面【　】」；「對稱軸是…」「對稱邊是（　）」也是
const FIGURE_BLANKS = {
	segment: /(?:邊|線段|直線|(?:對稱|對應)邊[是為][：:]?)(?:【】|（）|\(\))|對稱軸(?:是|為)/,
	angle: /(?:∠|角|(?:對稱|對應)角[是為][：:]?)(?:【】|（）|\(\))/,
	triangle: /(?:△|三角形)(?:【】|（）|\(\))/,
	face: /(?:面|四邊形|長方形|正方形)(?:【】|（）|\(\))/
}

// 先去掉 HTML 標籤、&nbsp; 與空白，「<span>因式</span>分解」也找得到
const __mentions = (text, keyword) => typeof text === 'string' && text.includes(keyword.slice(-1)) &&
	text.replace(/<[^>]*>/g, '').replace(/&nbsp;|\s/g, '').includes(keyword)
const __mentionsAny = (options, keywords) => keywords.some(keyword => __mentions(options.stem, keyword) || __mentions(options.preamble, keyword))

const __figures = stem => {
	if (typeof stem !== 'string') return []
	const text = stem.replace(/<[^>]*>|&nbsp;|\s/g, '')
	return Object.keys(FIGURE_BLANKS).filter(figure => FIGURE_BLANKS[figure].test(text))
}

/**
 * @param {object} [options] - 對答選項（stem、preamble 為題目文字，可為 HTML）
 * @returns {object|undefined} 加上判斷結果的 options；沒帶題目文字時原樣回傳
 */
const withQuestionText = function (options) {
	if (!options || typeof options !== 'object' || FACTOR_ORDER in options || (options.stem == null && options.preamble == null)) return options
	return { ...options, [FACTOR_ORDER]: __mentionsAny(options, FACTOR_KEYWORDS), [READING]: __mentionsAny(options, READING_KEYWORDS),
		[ORDER]: __mentionsAny(options, ORDER_KEYWORDS), [FIGURES]: __figures(options.stem) }
}

const factorOrderOf = options => options?.[FACTOR_ORDER] === true
// 題目考讀法：數字和國字不互通
const readingOf = options => options?.[READING] === true

// 有題目文字、而且題目沒有要求順序：式子的順序可以換
const expressionOrderOf = options => options?.[ORDER] === false

// 題目的空格問的是哪些圖形的名稱
const figuresOf = options => options?.[FIGURES] || []

module.exports = { withQuestionText, factorOrderOf, readingOf, expressionOrderOf, figuresOf }
