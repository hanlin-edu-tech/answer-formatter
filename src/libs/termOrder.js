// 加減、乘積換序（設定表「式子的順序可互換」expressionOrder 的一部分，kb-1007518）：x+3＝3+x、(x+5)(x-6)＝(x-6)(x+5)、-mgR＝-mRg、(x+5)/2＝(5+x)/2。
// 只換順序，不化簡、不展開、不移項。換序交給 @pie-framework/math-validation 的 literal 模式判斷（輸入是 LaTeX，
// 所以比對原始答案，不是 format() 之後的字串），這裡負責整理寫法與擋掉它會誤判的答案：
// - 先依括號外的關係符號切開，兩邊各自比；整串可以左右反寫，大於小於跟著翻
// - 兩邊的字元必須完全相同，只有位置不同；它會略過的差異（多寫括號、乘號）不在這條規則範圍
// - 讀不懂、或換位置會變成別的意思的寫法一律不換（見 __isBlocked、__tokensMatch）
// 套件啟動要將近 0.1 秒，真的需要比換序時才載入
let latexEqual = null
const __latexEqual = function (standard, answer) {
	if (!latexEqual) latexEqual = require('@pie-framework/math-validation').latexEqual
	return latexEqual(standard, answer, { mode: 'literal', literal: { ignoreOrder: true } }) === true
}

// 答案太長不比，避免整理與解析耗時（學生作答有連打幾百萬個 π 的）；實際答案都在這個長度內
const MAX_ANSWER_LENGTH = 400
const MAX_OPERAND_LENGTH = 120
const RELATIONS = '<>=≥≤≠'
const FLIP = { '<': '>', '>': '<', '≥': '≤', '≤': '≥', '=': '=', '≠': '≠' }
const FUNCTIONS = 'arcsin|arccos|arctan|sin|cos|tan|cot|sec|csc|log|ln'

const __prepare = answer => `${answer ?? ''}`
	.replace(/<\/?(?:span|p|br|div|b|i|u|em|strong|sub|sup|img|font)(?:\s[^<>]*)?\/?>/gi, '')
	.replace(/&nbsp;|\u3000/g, ' ')
	.replace(/[\uff01-\uff5e]/g, char => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
	.replace(/[−–]/g, '-')
	.replace(/\\(?:left|right)(?![a-zA-Z])/g, '')
	.replace(/\\(?:geqslant|geqq|geq|ge)(?![a-zA-Z])|≧/g, '≥')
	.replace(/\\(?:leqslant|leqq|leq|le)(?![a-zA-Z])|≦/g, '≤')
	.replace(/\\(?:neq|ne)(?![a-zA-Z])/g, '≠')
	.replace(/\\(?:gt)(?![a-zA-Z])/g, '>')
	.replace(/\\(?:lt)(?![a-zA-Z])/g, '<')
	.replace(/×|╳/g, '\\times ')
	// · 和 × 互通不是換序，留成不同字元
	.replace(/·/g, '\\cdot ')
	.replace(/π/g, '\\pi ')
	.replace(/√/g, '\\sqrt')
	.replace(/(?<!\\)%/g, '\\%')
	// 沒加反斜線的函數名稱會被拆成一個一個字母相乘，sinAcosB 會等於 sinBcosA
	.replace(new RegExp(`(?<![\\\\a-zA-Z])(?:${FUNCTIONS})|(?<=[A-Zα-ω\\d)}])(?<!\\\\[a-zA-Z]*)(?:${FUNCTIONS})`, 'g'), name => `\\${name} `)
	.trim()

// 兩邊寫法一不一樣、字元是否相同：不看空白與單一字元外的大括號（x^{2}＝x^2）
const __compact = text => text.replace(/\s|\\[ ,;!]/g, '').replace(/([_^])\{(\w)\}/g, '$1$2')
// 換到最前面的項不寫 +、換到後面要補 +（-a+b＝b-a），所以不數 +；多寫的 + 另由 __hasLeadingPlus 擋
const __characters = text => [...__compact(text).replace(/\+/g, '')].sort().join('')
const __hasLeadingPlus = text => __compact(text).startsWith('+')

// 中文、多個答案、比例、除號、箭頭、±、集合：不是單純的加減乘，不換
const UNSUPPORTED = /[\u3400-\u9fff,，、;；:：÷→⟶←⟵↔⇌⇄⇀±∠△]|\\(?:div|to|pm|mp|angle|triangle|[a-zA-Z]*arrow|overline|\{|\})(?![a-zA-Z])|\\[{}]|\+-|(?<![a-zA-Z\\])or(?![a-zA-Z])|\dor/i

const ELEMENTS = new Set(('H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Ag Cd ' +
	'In Sn Sb Te I Xe Cs Ba La Ce W Pt Au Hg Tl Pb Bi Ra U').split(' '))
// 化學式（NaOH、CO_2、C12H22O11）：字母是元素符號，不是相乘的變數
const __formulas = text => (__compact(text).match(/(?<![\\a-zA-Z])(?:[A-Z][a-z]?(?:_(?:\w|\{\d+\})|\d+)?){2,}/g) || [])
	.filter(run => run.match(/[A-Z][a-z]?/g).every(symbol => ELEMENTS.has(symbol)))
// 數字後面的單位（3cm）：字母是一個單位，不是相乘的變數。mg 不列：物理的 5.8mg 是質量乘重力加速度
const UNITS = /(?<=\d)(?:cm|mm|km|nm|kg|mL|ml|kL|dL|cc|hr|min|ms|Hz|kHz|MHz|Pa|hPa|kPa|atm|mol|cal|kcal|kJ|kW|mA|mV|kV|cmHg|mmHg|dB|eV|ppm)(?![a-zA-Z])/g
const __units = text => __compact(text).match(UNITS) || []
// 帶分數：4⅕ 不能寫成 ⅕4
const __mixedFractions = text => __compact(text).match(/\d\\[dt]?frac/g) || []

// 括號圈起來的內容要一樣（裡面可以換序）：49×(4×6) 和 (49×6)×4 先算的不同，不是換序
const __brackets = function (text) {
	const groups = []
	const starts = []
	const compact = __compact(text)
	for (let i = 0; i < compact.length; i++) {
		if ('(['.includes(compact[i])) starts.push(i + 1)
		if (')]'.includes(compact[i]) && starts.length) groups.push(__characters(compact.slice(starts.pop(), i)))
	}
	return groups
}

const __isBlocked = function (text) {
	const compact = __compact(text)
	return text.length > MAX_OPERAND_LENGTH || UNSUPPORTED.test(text) ||
		// 只有字母：圖形名稱（AAS、DEF）、基因型、代號，和相乘分不出來
		/^[A-Za-z]+$/.test(compact.replace(/\\(?:times|cdot)|[(){}.]/g, '')) ||
		// 0 開頭的數字：編號、時間
		/(?:^|[^\d.])0\d/.test(compact)
}
// 數字直接接在字母後面（x4+5）是寫錯，不是換序；上下標與函數（\sin30）不算
const __hasDigitAfterLetter = function (text) {
	const compact = __compact(text)
		.replace(/[_^](?:\{[^{}]*\}|\\[a-zA-Z]+|.)/g, '')
		.replace(new RegExp(`\\\\(?:sqrt(?:\\[[^\\]]*\\])?|[dt]?frac|times|cdot|${FUNCTIONS})`, 'g'), ' ')
	return /(?:\\[a-zA-Z]+|[A-Za-zθα-ω])\d/.test(compact)
}
const __sameTokens = (find, standard, answer) => find(standard).sort().join(' ') === find(answer).sort().join(' ')
const __tokensMatch = (standard, answer) => [__formulas, __units, __mixedFractions, __brackets].every(find => __sameTokens(find, standard, answer))

const __sameWriting = (standard, answer) => __compact(standard) === __compact(answer)
const __reordered = function (standard, answer) {
	if (__characters(standard) !== __characters(answer)) return false
	// 開頭有沒有寫 + 由 leadingPlusOptional 決定；氧化數 +2 不能寫成 2
	if (__hasLeadingPlus(standard) !== __hasLeadingPlus(answer)) return false
	if (__isBlocked(standard) || __isBlocked(answer) || !__tokensMatch(standard, answer)) return false
	if (__hasDigitAfterLetter(answer) && !__hasDigitAfterLetter(standard)) return false
	try {
		return __latexEqual(standard, answer)
	} catch {
		// 讀不懂的寫法照原本的判定
		return false
	}
}

// 括號外的關係符號把答案切成好幾段
const __splitRelations = function (text) {
	const operands = ['']
	const relations = []
	let depth = 0
	for (const char of text) {
		if ('([{'.includes(char)) depth++
		if (')]}'.includes(char)) depth = Math.max(0, depth - 1)
		if (depth === 0 && RELATIONS.includes(char)) {
			relations.push(char)
			operands.push('')
		} else {
			operands[operands.length - 1] += char
		}
	}
	return { operands, relations }
}
const __reverse = ({ operands, relations }) => ({ operands: [...operands].reverse(), relations: relations.map(char => FLIP[char]).reverse() })

/**
 * @description 兩個答案是不是只差加減各項、相乘因子的順序（可同時左右反寫：y=x+3＝3+x=y）。只差左右反寫、沒有換項時
 * 回傳 false，由 formatters 的關係式標準化判定。
 * @param {string} standard - 標準答案（還沒跑 formatter 的寫法，可為 LaTeX）
 * @param {string} answer - 學生作答
 * @returns {boolean}
 */
const equals = function (standard, answer) {
	if (`${standard ?? ''}`.length > MAX_ANSWER_LENGTH || `${answer ?? ''}`.length > MAX_ANSWER_LENGTH) return false
	const s = __splitRelations(__prepare(standard))
	const a = __splitRelations(__prepare(answer))
	if (s.relations.length !== a.relations.length || [...s.operands, ...a.operands].some(operand => operand.trim() === '')) return false
	// 至少有一邊真的換了順序才算；只有全形半形、LaTeX 寫法不同時由各自的開關決定
	const matches = target => s.relations.every((char, i) => char === target.relations[i]) &&
		s.operands.some((operand, i) => !__sameWriting(operand, target.operands[i])) &&
		s.operands.every((operand, i) => __sameWriting(operand, target.operands[i]) || __reordered(operand, target.operands[i]))
	return matches(a) || (a.relations.length > 0 && matches(__reverse(a)))
}

module.exports = { equals }
