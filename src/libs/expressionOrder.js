// 式子的順序可互換（設定表 expressionOrder，kb-1007518）：把答案解析成固定的寫法再比，只有書寫順序不同就算相同。
// - 加減各項、相乘因子：x+3＝3+x、(x+5)(x-6)＝(x-6)(x+5)、[Ca^{2+}][F^-]^2＝[F^-]^2[Ca^{2+}]，分數、根號、次方、括號裡面也換
// - 分數旁的因子放分子或旁邊：9π/2＝(9/2)π；負號放分數前面、分子、分母：-√2/2＝√2/(-2)
// - 關係式左右反寫，大於小於跟著翻；用 = 連起來的各段不分順序
// - 反應式箭頭同一邊的物質：A+B→C+D＝B+A→D+C，箭頭兩邊不對調
// - 集合的元素：{1,3}＝{3,1}；座標、多個答案各自比，位置不換
// - 圖形名稱：線段、角、三角形（\overline{AB}＝\overline{BA}、∠ABC＝∠CBA、△ABC＝△BCA）
// - 連續不等式拆開寫：-2<x<5＝x>-2、x<5（見 equalsSplitChain）
// 只換順序，不化簡、不展開、不移項。比對原始答案（可為 LaTeX），不是 format() 之後的字串；讀不懂的寫法一律不換
const MAX_ANSWER_LENGTH = 400
const FLIP = { '<': '>', '>': '<', '≥': '≤', '≤': '≥', '=': '=', '≠': '≠' }
const RELATIONS = Object.keys(FLIP).join('')
const ARROWS = '→⇌←↔'
const SEPARATORS = ',、;'
const FUNCTIONS = 'arcsin|arccos|arctan|sin|cos|tan|cot|sec|csc|log|ln'
// sinx、logx 是函數，不是一個一個字母相乘
const FUNCTION_NAME = new RegExp(`^\\\\?(?:${FUNCTIONS})`)
// 函數有沒有加反斜線（\sin、sin）都一樣
const FUNCTION_SLASH = new RegExp(`\\\\(?=${FUNCTIONS})`, 'g')
const SUPERSCRIPTS = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁺': '+', '⁻': '-', 'ⁿ': 'n' }
const GREEK = 'alpha|beta|gamma|delta|epsilon|varepsilon|zeta|eta|theta|vartheta|iota|kappa|lambda|mu|nu|xi|pi|rho|sigma|tau|upsilon|phi|varphi|chi|psi|omega|' +
	'Gamma|Theta|Lambda|Xi|Pi|Sigma|Phi|Psi|Omega|ell|infty|hbar'
const GREEK_NAMES = { α: 'alpha', β: 'beta', γ: 'gamma', θ: 'theta', λ: 'lambda', μ: 'mu', µ: 'mu', ρ: 'rho', σ: 'sigma', φ: 'phi', ω: 'omega' }
// 帶一個大括號內容、整個當成一個符號的指令
const WRAPPED = 'overline|overrightarrow|vec|bar|hat|dot|text|mathrm|textrm|mathit|mathbf'
const ELEMENTS = new Set(('H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Ag Cd ' +
	'In Sn Sb Te I Xe Cs Ba La Ce W Pt Au Hg Tl Pb Bi Ra U').split(' '))
// 三個字母以上的單位不會是相乘的變數，一律當成一個符號
const LONG_UNITS = /^(?:mmHg|cmHg|kcal|mol|min|atm|ppm|kPa|hPa|kHz|MHz)/
// 兩個字母的單位只有「數字＋單位」時才當成單位（3cm）。mg 不列：物理的 5.8mg 是質量乘重力加速度
const SHORT_UNITS = new Set('cm mm km nm kg mL ml kL dL cc hr ms Hz Pa kJ kW mA mV kV dB eV'.split(' '))
// 全等、相似性質的名稱，字母順序就是答案（AAS 不是 ASA）
const CONGRUENCE = /^(?:[AS]{2,3}|RHS|HL|LL)$/

// 「-7or3」的 or 是「或」，不是兩個字母相乘
const OR_WORD = /(?<![a-zA-Z\\])or(?![a-zA-Z])/i

class Unreadable extends Error {}
const __fail = () => { throw new Unreadable() }

const __prepare = answer => `${answer ?? ''}`
	.replace(/<\/?(?:span|p|br|div|b|i|u|em|strong|sub|sup|img|font)(?:\s[^<>]*)?\/?>/gi, '')
	.replace(/&nbsp;|\u3000|\\[ ,;!]/g, ' ')
	.replace(/[\uff01-\uff5e]/g, char => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
	.replace(/[−–]/g, '-')
	.replace(/[⁰¹²³⁴-⁹⁺⁻ⁿ]+/g, run => `^{${[...run].map(char => SUPERSCRIPTS[char]).join('')}}`)
	.replace(/\\(?:left|right)(?![a-zA-Z])/g, '')
	.replace(/\\[dt]frac(?![a-zA-Z])/g, '\\frac')
	.replace(/\\(?:geqslant|geqq|geq|ge)(?![a-zA-Z])|≧/g, '≥')
	.replace(/\\(?:leqslant|leqq|leq|le)(?![a-zA-Z])|≦/g, '≤')
	.replace(/\\(?:neq|ne)(?![a-zA-Z])/g, '≠')
	.replace(/\\gt(?![a-zA-Z])/g, '>')
	.replace(/\\lt(?![a-zA-Z])/g, '<')
	.replace(/\\(?:long)?rightarrow(?![a-zA-Z])|\\to(?![a-zA-Z])|⟶/g, '→')
	.replace(/\\(?:long)?leftarrow(?![a-zA-Z])|⟵/g, '←')
	.replace(/\\(?:rightleftharpoons|rightleftarrows|leftrightharpoons)(?![a-zA-Z])|⇄|⇋/g, '⇌')
	.replace(/\\(?:long)?leftrightarrow(?![a-zA-Z])/g, '↔')
	.replace(/\\times(?![a-zA-Z])|╳/g, '×')
	// · 和 × 互通不是換序，留成不同字元
	.replace(/\\cdot(?![a-zA-Z])/g, '·')
	.replace(/\\div(?![a-zA-Z])/g, '÷')
	.replace(/\\angle(?![a-zA-Z])/g, '∠')
	.replace(/\\triangle(?![a-zA-Z])/g, '△')
	.replace(/\\pi(?![a-zA-Z])/g, 'π')
	.replace(/√/g, '\\sqrt')
	.replace(/\\(?:degree|circ)(?![a-zA-Z])/g, '°')
	.replace(/\^\{?°\}?/g, '°')
	.replace(/\\%/g, '%')
	// 物理的 l×g 在方程式格會變成 \lg
	.replace(/\\lg(?![a-zA-Z]|\s*[\d(_])/g, ' lg ')
	// 用指令還是符號打的希臘字母都一樣
	.replace(/Δ/g, '\\Delta ')
	.replace(/[αβγθλμµρσφω]/g, char => `\\${GREEK_NAMES[char]} `)
	.trim()
// 兩邊寫法一不一樣：不看空白與單一字元外的大括號（x^{2}＝x^2）
const __compact = text => text.replace(/\s/g, '').replace(/([_^])\{(\w)\}/g, '$1$2')
// 只差括號（\frac{(10)}{3}、{15} 和 15）不是換順序
const __withoutBrackets = text => __compact(text).replace(/[(){}[\]]/g, '').replace(FUNCTION_SLASH, '')
// 用到的符號要完全相同。換到最前面的項不寫 +、換到後面要補 +（-a+b＝b-a），所以不數 +；括號由解析結果比，也不數。
// 大於小於會跟著翻，不分方向
const __characters = text => [...__withoutBrackets(text).replace(/\+/g, '').replace(/>/g, '<').replace(/≥/g, '≤')].sort().join('')

// 依括號、絕對值外的符號切開，回傳各段與符號。isSeparator 收到位置，可看前後文
const __splitOutside = function (text, isSeparator) {
	const parts = ['']
	const separators = []
	let depth = 0
	let inAbsolute = false
	for (let i = 0; i < text.length; i++) {
		const char = text[i]
		if ('([{'.includes(char)) depth++
		if (')]}'.includes(char) && --depth < 0) __fail()
		if (depth === 0 && char === '|') inAbsolute = !inAbsolute
		if (depth === 0 && !inAbsolute && isSeparator(char, i)) {
			separators.push(char)
			parts.push('')
		} else {
			parts[parts.length - 1] += char
		}
	}
	if (depth !== 0 || inAbsolute) __fail()
	return { parts, separators }
}
// 從左括號的位置讀到對應的右括號，回傳內容與右括號後面的位置
const __readBrackets = function (text, start) {
	let depth = 0
	for (let i = start; i < text.length; i++) {
		if ('([{'.includes(text[i])) depth++
		if (')]}'.includes(text[i]) && --depth === 0) return { content: text.slice(start + 1, i), close: text[i], end: i + 1 }
	}
	return __fail()
}
const __skipSpaces = function (text, i) {
	while (text[i] === ' ') i++
	return i
}
// 指令、上下標的內容：{...}、\指令或單一字元；分數、根號後面沒加大括號的數字整個算（√23）
const __readArgument = function (text, start, wholeNumber = false) {
	const i = __skipSpaces(text, start)
	if (text[i] === '{') {
		const { content, end } = __readBrackets(text, i)
		return { content, end }
	}
	const rest = text.slice(i)
	const match = rest.match(wholeNumber ? /^(?:\d+(?:\.\d+)?|\([^()]*\)|\\[a-zA-Z]+|[^\s\\+\-×·÷/=)\]}])/ : /^(?:\\[a-zA-Z]+|[^\s\\)\]}])/)
	return match ? { content: match[0], end: i + match[0].length } : __fail()
}

const __reverseName = name => [name, [...name].reverse().join('')].sort()[0]
const __sortName = name => [...name].sort().join('')

// 只有字母的答案：圖形名稱（DEF）、基因型（IBi）、英文字、代號（NADP^+），和相乘分不出來，不換；(A)(B) 是選項代號，也不換。
// 關係式的一邊（xy=48、PV=nRT）才當成相乘，但全大寫（AB=CD 是線段）、同一字母大小寫都有的（Aa）仍不換
const __isName = function (text, inRelation) {
	const letters = __compact(text).replace(/\^\{?\d*[+-]\}?$/, '').replace(/[×·(){}.]/g, '')
	if (!/^[A-Za-z]{2,}$/.test(letters)) return false
	return !inRelation || !/[a-z]/.test(letters) || new Set(letters.toLowerCase()).size < new Set(letters).size
}

// 一項裡的因子。fraction：分數；number：數字；run：連在一起、可能是化學式的大寫字母（CO、FN）
const __readFactors = function (text) {
	const factors = []
	let negative = false
	let i = 0
	let implicit = false // 前一個因子後面沒有寫乘號
	const push = factor => {
		factors.push(factor)
		implicit = true
	}
	const last = () => factors[factors.length - 1]
	const withScripts = function (name, start) {
		let end = start
		let value = name
		for (;;) {
			const next = __skipSpaces(text, end)
			if (text[next] === "'" || text[next] === '!' || text[next] === '%') {
				value += text[next]
				end = next + 1
			} else if (text[next] === '°') {
				const unit = text.slice(next).match(/^°\s*[CF]?/)[0]
				value += unit.replace(/\s/g, '')
				end = next + unit.length
			} else if (text[next] === '_') {
				const script = __readArgument(text, next + 1)
				value += `_{${__compact(script.content)}}`
				end = script.end
			} else if (text[next] === '^') {
				const script = __readArgument(text, next + 1)
				value += `^{${__exponent(script.content)}}`
				end = script.end
			} else {
				return { value, end }
			}
		}
	}
	const pushSymbol = function (name, start, extra = {}) {
		const { value, end } = withScripts(name, start)
		push({ value, ...extra })
		i = end
	}

	while (i < text.length) {
		const char = text[i]
		const rest = text.slice(i)
		let match
		if (char === ' ') {
			i++
		} else if (char === '×' || char === '·') {
			if (!implicit) __fail()
			implicit = false
			i++
		} else if (char === '-' && factors.length === 0 && !negative) {
			negative = true
			i++
		} else if ((match = rest.match(/^(?:\d+(?:\.\d+)?|\.\d+)/))) {
			const end = i + match[0].length
			if (implicit) {
				// 數字接在數字、分數後面分不出意思（½4）
				if (last().number || last().fraction || last().mixed) __fail()
				// 接在字母、括號後面多半是掉了格式的上下標（x2、L4、(SO4)3），和前面的字母綁在一起；x4+5 因此也不等於 4x+5
				last().value += `_${match[0]}`
				i = end
				continue
			}
			const mixed = text.slice(end).match(/^\s*(?:\\frac\s*(?:\{\s*\d+\s*\}|\d)\s*(?:\{\s*\d+\s*\}|\d)|[¼-¾⅐-⅞])/)
			if (mixed) {
				pushSymbol(__compact(match[0] + '&' + mixed[0]), end + mixed[0].length, { mixed: true })
			} else {
				pushSymbol(match[0], end, { number: true })
			}
		} else if ((match = rest.match(/^[¼-¾⅐-⅞]/))) {
			push({ value: match[0], mixed: true })
			i++
		} else if (/^\\frac(?![a-zA-Z])/.test(rest)) {
			const top = __readArgument(text, i + 5)
			const bottom = __readArgument(text, top.end)
			i = bottom.end
			push({ fraction: { top: __product(top.content), bottom: __product(bottom.content) } })
		} else if (/^\\sqrt/.test(rest)) {
			let start = __skipSpaces(text, i + 5)
			let root = ''
			if (text[start] === '[') {
				const { content, end } = __readBrackets(text, start)
				root = __compact(content)
				start = end
			}
			const inside = __readArgument(text, start, true)
			pushSymbol(`√[${root}]{${__sum(inside.content.replace(/^\((.*)\)$/, '$1'))}}`, inside.end)
		} else if ((match = rest.match(FUNCTION_NAME))) {
			i = readFunction(match[0])
		} else if ((match = rest.match(new RegExp(`^\\\\(${WRAPPED})(?![a-zA-Z])`)))) {
			const inside = __readArgument(text, i + match[0].length)
			const name = __compact(inside.content)
			if (name === '' || /[\u3400-\u9fff]/.test(name)) __fail()
			pushSymbol(`${match[1]}{${match[1] === 'overline' && /^[A-Z]{2}$/.test(name) ? __sortName(name) : name}}`, inside.end)
		} else if (/^(?:△|\\Delta(?![a-zA-Z]))/.test(rest)) {
			// △ABC 是三角形；△t、\Delta x 是變化量，和後面的符號綁在一起
			const start = __skipSpaces(text, i + (char === '△' ? 1 : 6))
			match = text.slice(start).match(new RegExp(`^(?:[A-Z]{3}(?![A-Za-z])|\\[[^[\\]]*\\]|\\\\(?:${GREEK})(?![a-zA-Z])|\\p{L})`, 'u')) || __fail()
			pushSymbol(`△${/^[A-Z]{3}$/.test(match[0]) && char === '△' ? __sortName(match[0]) : __compact(match[0])}`, start + match[0].length)
		} else if (char === '∠') {
			const start = __skipSpaces(text, i + 1)
			match = text.slice(start).match(/^(?:[A-Z]{3}(?![A-Za-z])|[A-Z](?![A-Za-z])|\d+)/) || __fail()
			pushSymbol(`∠${/^[A-Z]{3}$/.test(match[0]) ? __reverseName(match[0]) : match[0]}`, start + match[0].length)
		} else if ((match = rest.match(new RegExp(`^\\\\(?:${GREEK}|min)(?![a-zA-Z])`)))) {
			pushSymbol(match[0].replace(/^\\min$/, 'min'), i + match[0].length, { letter: true })
		} else if (char === '(' || char === '[') {
			const { content, close, end } = __readBrackets(text, i)
			// (9/2)π 的括號是分數；後面有次方的（(9/2)^2）照括號比
			const slash = char === '(' && !/[+\-×·÷=<>≤≥≠,、;:→⇌←↔]/.test(content.replace(/^\s*-/, '')) && !/^\s*[\^_]/.test(text.slice(end)) &&
				__slashFraction(__splitOutside(content, char => char === '/'))
			if (slash) {
				__readFactors(slash).factors.forEach(push)
				i = end
				continue
			}
			// [Ca^{2+}] 是離子濃度，整個當成一個符號
			const isIon = char === '[' && /^\s*[A-Z]/.test(content) && !/[+\-×·÷/=,]/.test(content.replace(/\^\s*(?:\{[^{}]*\}|[+-])/g, ''))
			pushSymbol(`${char}${isIon ? __compact(content) : __list(content, true)}${close}`, end)
		} else if (char === '{' || rest.startsWith('\\{')) {
			const { content, end } = __readBrackets(text, char === '{' ? i : i + 1)
			const inside = content.replace(/\\$/, '')
			const { parts, separators } = __splitOutside(inside, char => SEPARATORS.includes(char))
			if (separators.length > 0) {
				// 有刪節號的集合要看規律，用條件描述的集合不是一個一個列的，不換
				if (/…|⋯|\\[cl]?dots|[|:]/.test(inside) || new Set(separators).size > 1) __fail()
				pushSymbol(`{${parts.map(part => __relation(part)).sort().join(separators[0])}}`, end)
			} else if (char === '{') {
				// 多包的大括號（5{\sqrt{2}}）
				const product = __product(inside)
				if (product.sum || product.negative) __fail()
				product.factors.forEach(push)
				i = end
			} else {
				pushSymbol(`{${__relation(inside)}}`, end)
			}
		} else if (char === '|') {
			const end = text.indexOf('|', i + 1)
			if (end < 0) __fail()
			pushSymbol(`|${__sum(text.slice(i + 1, end))}|`, end + 1)
		} else if ((match = rest.match(/^(?:[A-Z][a-z]?(?:_(?:\w|\{\d+\})|\d+)?){2,}/)) && !(implicit && last().letter) &&
			match[0].match(/[A-Z][a-z]?/g).every(symbol => ELEMENTS.has(symbol))) {
			// 化學式（NaOH、CO_2）整個當成一個符號；全是單一大寫字母時（CO、FN）先記著，整個答案只有它才當成化學式
			if (/[a-z\d]/.test(match[0])) {
				pushSymbol(__compact(match[0]), i + match[0].length)
			} else {
				[...match[0].slice(0, -1)].forEach(letter => push({ value: letter, letter: true, run: true }))
				pushSymbol(match[0].slice(-1), i + match[0].length, { letter: true, run: true })
			}
		} else if ((match = rest.match(LONG_UNITS))) {
			pushSymbol(match[0], i + match[0].length, { letter: true })
		} else if ((match = rest.match(/^[\p{Lu}\p{Ll}]/u))) {
			// f(x)、P(A) 是函數，和後面的括號綁在一起
			const call = rest.match(/^[A-Za-z]'?\(\s*-?\w+\s*\)/)
			pushSymbol(call ? __compact(call[0]) : char, i + (call ? call[0].length : 1), { letter: true })
		} else {
			__fail()
		}
	}
	if (factors.length === 0 || !implicit) __fail()
	return { factors, negative }

	// 函數和它的引數綁在一起：sinθ cosθ、sin2πft、log_2 3、sin(A+B)。引數讀到運算符號、括號或下一個函數為止，
	// 遇到角度變數（θ、α…）就停，後面的字母是另一個因子（cosθ W）
	function readFunction (name) {
		let { value, end } = withScripts(name.replace('\\', ''), i + name.length)
		const start = __skipSpaces(text, end)
		if ('(['.includes(text[start] || ' ')) {
			const inside = __readBrackets(text, start)
			value += `(${__sum(inside.content)})`
			end = inside.end
		} else {
			const argument = text.slice(start).match(new RegExp(
				'^(?:\\d+(?:\\.\\d+)?°?\\s*)?(?:(?!\\\\?(?:' + FUNCTIONS + '))(?:\\\\(?:' + GREEK + ')(?![a-zA-Z])|[A-Za-zα-ωπ])(?:[_^](?:\\{[^{}]*\\}|\\w))*\\s*)*'))[0]
			const angle = argument.match(/^(?:\d+(?:\.\d+)?\s*)?(?:\\(?:theta|alpha|beta|gamma|phi|varphi)(?![a-zA-Z])|ϕ)/)
			const used = angle ? angle[0] : argument
			if (used.trim() === '') {
				// \log\frac{1}{2}、\sin\sqrt{x}
				const next = text.slice(start).match(/^\\(?:frac|sqrt)/)
				if (!next) __fail()
				const first = __readArgument(text, start + 5)
				const second = next[0] === '\\frac' ? __readArgument(text, first.end) : first
				value += `(${__sum(text.slice(start, second.end))})`
				end = second.end
			} else {
				value += `(${__sum(used)})`
				end = start + used.length
			}
		}
		push({ value })
		return end
	}
}
// 次方：離子的電荷（2+、-）照原樣，其他照式子整理（x^{a+b}＝x^{b+a}）
const __exponent = (text) => /^\s*\d*[+-]\s*$/.test(text) ? __compact(text) : __sum(text)

// 一段文字當成「一項」讀：多項相加減時整段當成一個因子
const __product = function (text) {
	const trimmed = text.trim().replace(/^\(([^()]*)\)$/, '$1')
	const terms = __terms(trimmed)
	if (terms.length > 1 || terms[0].sign === '+' || /[÷/]/.test(__splitOutside(trimmed, () => false).parts[0])) {
		return { sum: true, negative: false, factors: [{ value: `(${__sum(trimmed)})` }] }
	}
	const { factors, negative } = __readFactors(terms[0].text)
	return { factors, negative: negative !== (terms[0].sign === '-') }
}

// 用斜線打的分數改成 \frac，和方程式格打的一樣比（9π/2＝(9/2)π）。分母不只一個因子又沒加括號時（9/2π）
// 分不出 π 在不在分母，單位、化學式（60km/h）也不改，照除號比
const __slashFraction = function ({ parts, separators }) {
	if (separators.length !== 1 || separators[0] !== '/') return null
	const [top, bottom] = parts.map(part => part.trim())
	if (!/^\(.*\)$/.test(bottom) && __readFactors(bottom).factors.length > 1) return null
	return __writeTerm(top).value.includes('#') ? null : `\\frac{${top}}{${bottom}}`
}

const __writeFactors = factors => factors.map(({ value }) => value).sort().join('*')
// 一項的固定寫法。只有一個分數時，把分子和旁邊的因子合在一起比（9π/2＝(9/2)π）；數字有兩個以上時不合
// （2/3×4 和 4/3×2 是不同的列式）。分數的負號放哪裡都算在整項的正負號上
const __writeTerm = function (text) {
	// 除號前面的可以換，除號後面照原本的順序：15×y÷2＝y×15÷2，24÷6×2 不換
	const division = __splitOutside(text, char => char === '÷' || char === '/')
	if (division.separators.length > 0) {
		const fraction = __slashFraction(division)
		if (fraction) return __writeTerm(fraction)
		// √2/(-2) 的括號只是把負號包起來；括號裡還有運算（24÷(6×2)）的不能拿掉
		const [first, ...others] = division.parts.map(part => __writeTerm(part.replace(/^\s*\(\s*(-[^()+\-×·÷/]+)\)\s*$/, '$1')))
		return {
			negative: [first, ...others].filter(part => part.negative).length % 2 === 1,
			value: first.value + others.map((part, i) => division.separators[i] + part.value).join('')
		}
	}
	const { factors, negative: startsNegative } = __readFactors(text)
	let negative = startsNegative
	const others = factors.filter(factor => !factor.number)
	const [first, second] = others
	const hasNumber = factors.length > others.length
	if (others.length > 1 && others.every(factor => factor.run)) {
		return { negative, value: `${__writeFactors(factors.filter(factor => factor.number))}#${others.map(factor => factor.value).join('')}` }
	}
	if (hasNumber && others.length === 2 && SHORT_UNITS.has(`${first.value}${second.value}`.replace(/[_^].*/, ''))) {
		return { negative, value: `${__writeFactors(factors.filter(factor => factor.number))}#${first.value}${second.value}` }
	}
	const fractions = factors.filter(factor => factor.fraction)
	fractions.forEach(({ fraction }) => { negative = negative !== (fraction.top.negative !== fraction.bottom.negative) })
	const beside = factors.filter(factor => !factor.fraction)
	const [only] = fractions
	// 科學記號（1.6×10^{-4}）算一個數字
	const isCoefficient = factor => factor.number && !factor.value.startsWith('10^{')
	if (fractions.length === 1 && [...beside, ...only.fraction.top.factors].filter(isCoefficient).length < 2 &&
		![...only.fraction.top.factors, ...only.fraction.bottom.factors].some(factor => factor.fraction)) {
		return { negative, value: `${__writeFactors([...beside, ...only.fraction.top.factors])}⁄${__writeFactors(only.fraction.bottom.factors)}` }
	}
	const written = fractions.map(({ fraction: { top, bottom } }) => ({ value: `<${__writeNested(top.factors)}⁄${__writeNested(bottom.factors)}>` }))
	return { negative, value: __writeFactors([...beside, ...written]) }
}
// 分數裡還有分數
const __writeNested = factors => __writeFactors(factors.map(factor => factor.fraction
	? { value: `${factor.fraction.top.negative !== factor.fraction.bottom.negative ? '-' : ''}<${__writeNested(factor.fraction.top.factors)}⁄${__writeNested(factor.fraction.bottom.factors)}>` }
	: factor))

// 依括號外的 +、- 切成各項；上標的電荷（^+）、乘除號後面的負號不算
const __terms = function (text) {
	const isOperator = (char, i) => (char === '+' || char === '-') && !/(?:\^|[×·÷/])\s*$/.test(text.slice(0, i))
	const { parts, separators } = __splitOutside(text, isOperator)
	const terms = parts.map((part, i) => ({ sign: i ? separators[i - 1] : '', text: part }))
	if (terms.length > 1 && terms[0].text.trim() === '') terms.shift()
	if (terms.some(term => term.text.trim() === '')) __fail()
	return terms
}
const __sum = function (text) {
	const terms = __terms(text)
	// 開頭有沒有寫 + 由 leadingPlusOptional 決定；氧化數 +2 不能寫成 2
	const leadingPlus = terms[0].sign === '+' ? '⊕' : ''
	return leadingPlus + terms.map(term => {
		const { negative, value } = __writeTerm(term.text)
		return (negative !== (term.sign === '-') ? '-' : '+') + value
	}).sort().join('')
}

// 反應式：箭頭同一邊的物質不分順序，箭頭兩邊不對調。物質照原樣比（化學式、中文名稱都可以）；
// 沒寫成上標的電荷（Na++Cl-）分不出是不是加號，不換
const __reaction = function (text) {
	const { parts, separators } = __splitOutside(text, char => ARROWS.includes(char))
	return parts.map((part, i) => {
		const { parts: species } = __splitOutside(part, (char, j) => char === '+' && !/\^\s*$/.test(part.slice(0, j)))
		const names = species.map(__compact)
		if (names.some(name => name === '')) __fail()
		return (i ? separators[i - 1] : '') + names.sort().join('+')
	}).join('')
}

const __splitRelations = text => __splitOutside(text, char => RELATIONS.includes(char))
// 化學結構式（O=C=O）的 = 是雙鍵，中間的原子不能換
const __isBondChain = operands => operands.some(operand => /^[+#]?C/.test(operand)) &&
	operands.every(operand => /^[+#]?(?:[CNOSH]|(?:CH|NH|H)_?\{?\d?\}?C?)$/.test(operand))
/**
 * @description 一串關係式的固定寫法：整串可以左右反寫，大於小於跟著翻（a>c>b＝b<c<a）；用 = 連起來的各段本來就一樣大，
 * 不分順序（丙>乙=丁>甲＝丙>丁=乙>甲），其他中間各段不換。
 * @param {string[]} operands - 關係符號切開的各段
 * @param {string[]} relations - 各段之間的關係符號，比 operands 少一個
 * @param {object} [flip] - 左右反寫時各符號變成什麼
 * @returns {string}
 */
const canonicalRelation = function (operands, relations, flip = FLIP) {
	const sortsEqual = !__isBondChain(operands) && new Set(operands).size === operands.length
	const join = (operands, relations) => {
		const groups = [[operands[0]]]
		const between = []
		relations.forEach((relation, i) => {
			if (relation === '=' && sortsEqual) {
				groups[groups.length - 1].push(operands[i + 1])
			} else {
				between.push(relation)
				groups.push([operands[i + 1]])
			}
		})
		return groups.map((group, i) => (i ? between[i - 1] : '') + group.sort().join('=')).join('')
	}
	return [join(operands, relations), join([...operands].reverse(), relations.map(char => flip[char]).reverse())].sort()[0]
}
/**
 * @description 答案是不是好幾個式子分行寫（2x＝4 換行 x＝2）。去掉空白會黏成一串，不能當成一個關係式換順序。
 * @param {string} answer - 原始答案
 * @returns {boolean}
 */
const hasSeveralLines = answer => `${answer ?? ''}`.replace(/&nbsp;|\u3000/g, ' ').split(/\n|<br\s*\/?>|\\\\|\s{2,}|(?<=[\d０-９])\s+(?=[A-Za-z]\s*[=＝])/)
	.filter(line => /[^\s=＝<>＜＞≤≥≦≧]\s*[=＝<>＜＞≤≥≦≧]\s*[^\s=＝<>＜＞≤≥≦≧]/.test(line)).length > 1

const __relation = function (text, inBrackets = false) {
	if ([...ARROWS].some(arrow => text.includes(arrow))) return __reaction(text)
	const { parts, separators } = __splitRelations(text)
	// 括號裡的字母是相乘（(eBR)^2）；整個答案只有字母時才可能是名稱
	const operands = parts.map(part => !inBrackets && __isName(part, separators.length > 0) ? `#${__compact(part)}` : __sum(part))
	return canonicalRelation(operands, separators)
}
// 多個答案、座標：各段自己比，位置不換
const __list = function (text, inBrackets = false) {
	const { parts, separators } = __splitOutside(text, char => SEPARATORS.includes(char))
	return parts.map((part, i) => (i ? separators[i - 1] : '') + __relation(part, inBrackets && separators.length === 0)).join('')
}

const __read = function (text) {
	try {
		return __list(text)
	} catch (error) {
		if (error instanceof Unreadable) return null
		throw error
	}
}
const __isTooLong = answer => `${answer ?? ''}`.length > MAX_ANSWER_LENGTH

/**
 * @description 兩個答案是不是只差書寫順序。只有全形半形、LaTeX 寫法不同時回傳 false，由各自的開關決定。
 * @param {string} standard - 標準答案（還沒跑 formatter 的寫法，可為 LaTeX）
 * @param {string} answer - 學生作答
 * @returns {boolean}
 */
const equals = function (standard, answer) {
	if (__isTooLong(standard) || __isTooLong(answer) || hasSeveralLines(standard) || hasSeveralLines(answer)) return false
	const s = __prepare(standard)
	const a = __prepare(answer)
	if (__withoutBrackets(s) === __withoutBrackets(a) || __characters(s) !== __characters(a) || OR_WORD.test(s + ' ' + a)) return false
	const x = __read(s)
	const y = x && __read(a)
	return !!y && x === y
}

/**
 * @description 標準答案是一串關係式、學生拆成好幾條寫：-2<x<5＝x>-2、x<5；丙>乙=丁>甲＝丙>丁、丁=乙、乙>甲。
 * 拆出來的要剛好是相鄰的關係，漏寫或多寫（丙>甲）都不算。反過來（標準答案是好幾條、學生寫成一串）不算：
 * 標準答案的逗號可能是「或」的意思（k>5，k<2）。
 * @param {string} standard - 標準答案
 * @param {string} answer - 學生作答
 * @returns {boolean}
 */
const equalsSplitChain = function (standard, answer) {
	if (__isTooLong(standard) || __isTooLong(answer)) return false
	const whole = __prepare(standard)
	const pieces = __prepare(answer).split(/[,、;且]/)
	if (pieces.length < 2 || /[,、;或且→⇌←↔]/.test(whole + pieces.join('')) || OR_WORD.test(`${whole} ${pieces.join(' ')}`)) return false
	const chainOf = text => {
		try {
			const { parts, separators } = __splitRelations(text)
			return { operands: parts.map(part => __read(part) ?? __compact(part)), relations: separators }
		} catch (error) {
			if (error instanceof Unreadable) return null
			throw error
		}
	}
	const chain = chainOf(whole)
	const steps = pieces.map(chainOf)
	if (!chain || chain.relations.length < 2 || chain.relations.includes('≠') || new Set(chain.operands).size < chain.operands.length) return false
	if (steps.some(step => !step || step.relations.length !== 1)) return false
	// 用 = 連起來的各段是同一組；大於小於只看是哪兩組之間的關係
	const groupOf = new Map()
	const expected = []
	let group = 0
	chain.operands.forEach((operand, i) => {
		if (i && chain.relations[i - 1] !== '=') expected.push([group++, chain.relations[i - 1], group].join(''))
		groupOf.set(operand, group)
	})
	const links = new Map()
	const root = operand => links.has(operand) ? root(links.get(operand)) : operand
	const written = []
	for (const { operands: [left, right], relations: [relation] } of steps) {
		if (!groupOf.has(left) || !groupOf.has(right)) return false
		const [from, to] = [groupOf.get(left), groupOf.get(right)]
		if (relation === '=') {
			if (from !== to || root(left) === root(right)) return false
			links.set(root(left), root(right))
		} else {
			written.push(from < to ? [from, relation, to].join('') : [to, FLIP[relation], from].join(''))
		}
	}
	return links.size === chain.relations.filter(relation => relation === '=').length && written.sort().join() === expected.sort().join()
}

// 用中文寫出是哪一種圖形的名稱：線段 GF、角 ABC、三角形 ABC。射線有方向，不列
const FIGURE_WORDS = { 線段: 'segment', 直線: 'segment', 邊: 'segment', 角: 'angle', 三角形: 'triangle' }
const FIGURE_WORD = new RegExp(`^(${Object.keys(FIGURE_WORDS).join('|')})(?=[A-Z]{2,3}$)`)

/**
 * @description 沒標符號的圖形名稱（邊 AE＝EA、△DEF＝△DFE、面 CGHD＝CDHG）是不是同一個圖形。
 * 只看字母分不出是不是圖形，題目的空格前面要有圖形的字（見 questionText.figuresOf）；全等性質（AAS）不換。
 * 兩邊都寫了同一個圖形的字（線段 GF＝線段 FG）時照寫的算，不看題目。
 * @param {string} standard - 標準答案
 * @param {string} answer - 學生作答
 * @param {string[]} figures - 題目空格問的圖形：segment、angle、triangle、face
 * @returns {boolean}
 */
const equalsFigureName = function (standard, answer, figures) {
	let [s, a] = [standard, answer].map(name => `${name ?? ''}`.length > 40 ? '' : __compact(__prepare(name)).replace(/^\\(?:text|mathrm)\{([A-Z]+)\}$/, '$1'))
	const word = s.match(FIGURE_WORD)?.[1]
	if (word && word === a.match(FIGURE_WORD)?.[1]) {
		figures = [FIGURE_WORDS[word]]
		s = s.slice(word.length)
		a = a.slice(word.length)
	}
	if (figures.length === 0) return false
	if (!/^[A-Z]{2,4}$/.test(s) || s.length !== a.length || CONGRUENCE.test(s) || CONGRUENCE.test(a) || new Set(s).size < s.length) return false
	if (s.length === 2) return figures.includes('segment') && __sortName(s) === __sortName(a)
	// 同一小題有角也有三角形時分不出是哪一格，照比較嚴的角：頂點要留在中間
	if (s.length === 3 && figures.includes('angle')) return __reverseName(s) === __reverseName(a)
	if (s.length === 3) return (figures.includes('triangle') || figures.includes('face')) && __sortName(s) === __sortName(a)
	// 面、四邊形：照頂點繞一圈，從哪一點開始、順時針或逆時針都可以
	const around = s + s
	return figures.includes('face') && (around.includes(a) || around.includes([...a].reverse().join('')))
}

module.exports = { canonicalRelation, hasSeveralLines, equals, equalsSplitChain, equalsFigureName }
