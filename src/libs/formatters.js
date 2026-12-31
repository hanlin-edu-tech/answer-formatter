const latex = require('./latex.js')
const chineseNumeral = require('./chineseNumeral.js')
const dimensionLimit = require('./dimensionLimit')
const contraction = require('./contraction')
const subjects = require('./subjects.js')
const questionText = require('./questionText.js')
const expressionOrder = require('./expressionOrder.js')

const toStringFormatter = function (answer) {
	return answer.toString()
}

// 全形轉半形依字元類別各自開關（對應編輯規則表的條目）；不屬於前幾類的全形符號（＝、％…）歸
// fullwidthSymbol（kb-1006379）。轉換範圍同 string-form-utils：全形空白 U+3000 與 U+FF01–U+FF5E
const __FULLWIDTH_OFFSET = 0xFEE0
const __fullwidthCategory = function (char) {
	if (char === ' ') return 'fullwidthSpace'
	if (/[0-9A-Za-z:]/.test(char)) return 'fullwidthAlnum'
	if (char === ',') return 'fullwidthComma'
	if (/[()[\]{}]/.test(char)) return 'fullwidthBracket'
	return 'fullwidthSymbol'
}
const fullwidthFormatter = function (answer, answerFormatter, trace, options, switches = __DEFAULT_SWITCHES) {
	let result = answer.replace(/[\u3000\uFF01-\uFF0E\uFF10-\uFF5E]/g, (char) => {
		const half = char === '\u3000' ? ' ' : String.fromCharCode(char.charCodeAt(0) - __FULLWIDTH_OFFSET)
		return switches[__fullwidthCategory(half)] !== false ? half : char
	})
	if (switches.fullwidthSlash !== false) result = result.replace(/／/g, '/')
	return result
}

const toLowerCaseFormatter = function (answer) {
	return answer.toLowerCase()
}

// 表上的科目可以寫科目名稱（國文）或對答表代碼（PC，kb-1006085）；subject 一律是科目名稱（見 answerFormatter 的 __withSubject）
const __subjectIn = function (list, subject) {
	return list.includes(subject) || list.includes(subjects.keyOf(subject))
}
const __subjectConfig = function (matchTable, subject) {
	return matchTable.subjects?.[subject] || matchTable.subjects?.[subjects.keyOf(subject)]
}

// 表上認得的科目：對答表的科目欄（matchTable.ruleSubjects）或設定表的科目（matchTable.subjects）。
// 未帶科目、或帶了表上沒有的科目時回傳 null，套用所有規則列與全科開關
const __knownSubject = function (answerFormatter, options) {
	const subject = options?.subject
	if (subject === undefined || subject === null || subject === '') return null
	const matchTable = answerFormatter?.matchTable || {}
	return __subjectIn(matchTable.ruleSubjects || [], subject) || __subjectConfig(matchTable, subject) ? subject : null
}

// 最外層成對引號可有可無（outerQuoteOptional）：只移除整串答案外面的一對引號，字內撇號（isn't）保留。
// 原本只在英文作用，kb-1006433 起各科照設定表勾選；formatter 名稱沿用 englishQuoteFormatter（explain() 的步驟名稱）
const englishQuoteFormatter = function (answer, answerFormatter, trace, options, switches = __DEFAULT_SWITCHES) {
	if (switches.outerQuoteOptional !== true) return answer
	const pairs = [['"', '"'], ["'", "'"], ['“', '”'], ['‘', '’']]
	for (const [open, close] of pairs) {
		if (answer.length >= 2 && answer.startsWith(open) && answer.endsWith(close)) {
			return answer.slice(open.length, answer.length - close.length)
		}
	}
	return answer
}

// 只略過整串答案外面的一對括號；括號內的逗號 tuple（例如座標 (1,2)、(x,y)）保留。
const outerBracketFormatter = function (answer, answerFormatter, trace, options, switches = __DEFAULT_SWITCHES) {
	if (switches.outerBracketOptional !== true || answer[0] !== '(' || answer[answer.length - 1] !== ')') return answer
	let depth = 0
	for (let i = 0; i < answer.length; i++) {
		if (answer[i] === '(') depth++
		if (answer[i] === ')') depth--
		if (depth < 0 || (depth === 0 && i !== answer.length - 1)) return answer
	}
	if (depth !== 0) return answer
	if (/^\([^()]*,[^()]*\)$/.test(answer)) return answer
	return answer.slice(1, -1)
}

// 英文字母不分大小寫，預設關閉（見 __DEFAULT_SWITCHES）。
// 只轉 A-Z：希臘字母大小寫在數理是不同符號（Δ 與 δ），不能跟著轉。
// 排在 latexFormatter 之後，\Delta 這類指令名稱才不會先被轉成小寫而線性化失敗
const caseFormatter = function (answer) {
	return answer.replace(/[A-Z]/g, letter => letter.toLowerCase())
}

const __LATIN_LETTER = /[A-Za-z\u00C0-\u024F]/
const __charClass = function (char) {
	if (/[0-9]/.test(char)) return 'Digit'
	if (/[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/.test(char)) return 'Han'
	if (__LATIN_LETTER.test(char)) return 'Latin'
	return null
}
// 空白依位置與兩側字元類別各自開關（對應編輯規則表的條目）：
// - 開頭：依第一個字是數字／國字／英文決定是否去掉（trimLeading*）；其他字開頭一律去掉
// - 中間：兩側同為數字／國字／英文時，依 keep*Space 決定保留（縮成一個空白）或去掉；
//   其他組合（例：'3 公分'、標點旁）一律去掉
// - 結尾：一律去掉
// - 全形空白：fullwidthSpace 關閉時 fullwidthFormatter 不轉半形，中間的全形空白照原樣保留（和半形空白不相等，
//   kb-1005019）；開頭、結尾的全形空白和半形空白一樣處理
// 預設等於舊行為：英文字母之間保留一個空白，其餘去掉。不用 lookbehind：iOS 15 不支援
const removeSpaceFormatter = function (answer, answerFormatter, trace, options, switches = __DEFAULT_SWITCHES) {
	return answer.replace(/[\u0000-\u0020\u007F\u200B\s]+/g, (match, offset, wholeStr) => {
		const after = wholeStr[offset + match.length] || ''
		if (offset === 0) {
			const leading = __charClass(after)
			return leading && switches['trimLeading' + leading] === false ? match : ''
		}
		if (after === '') return ''
		if (switches.fullwidthSpace === false && match.includes('\u3000')) return match.replace(/[^\u3000]/g, '')
		const before = __charClass(wholeStr[offset - 1])
		return before && before === __charClass(after) && switches['keep' + before + 'Space'] ? ' ' : ''
	})
}

// 去題號（kb-1007717）：拿掉答案開頭「連續的題號＋中間與後面的空白」，剩下的內容就是對答用的答案
// （①予、(5)251007、(1)(A)、(1)《尚書》、②❶緘）。題號本身就是答案時不刪：
// a. 整串只有題號，中間只有分隔號、箭頭或空白（③、①④、(1)、(2)、⑥→⑤→④）
// b. 剩下的內容裡還有題號（⑤④甲丁③②乙丙①、①emotion/②memory）
// c. 剩下的每個字都是勾選記號（①ˇ、③╳、①X）：刪了 ①ˇ 會等於 ②ˇ
// d. 剩下的內容是箭頭開頭（①→B，連連看）
// 題號：①–⑳、❶–❿、⓫–⓴、(1)–(99)；⑴、(一)、➊ 不算。排在 fullwidthFormatter 之後，'（１）' 已轉成 '(1)'
const __NUMBERING = '(?:[①-⑳❶-❿⓫-⓴]|\\([1-9]\\d?\\))'
const __NUMBERING_PREFIX = new RegExp(`^(?:${__NUMBERING}\\s*)+`)
const __NUMBERING_ANYWHERE = new RegExp(__NUMBERING)
const __NUMBERING_SPACE = '\\s\\u3000\\u202F\\u2009'
const __NUMBERING_ONLY = new RegExp(`^(?:${__NUMBERING}|[、，,；;／/～~－\\-和與及或→⟶＞>${__NUMBERING_SPACE}])+$`)
const __CHECK_MARKS_ONLY = new RegExp(`^[ˇ✓✔╳×✗✘○◯〇XxＸOoＯ${__NUMBERING_SPACE}]+$`)
const __LEADING_ARROW = /^(?:→|⟶|->)/
const removeNumberingFormatter = function (answer) {
	const prefix = answer.match(__NUMBERING_PREFIX)
	if (!prefix) return answer
	const rest = answer.slice(prefix[0].length)
	if (rest === '' || __NUMBERING_ONLY.test(answer)) return answer
	if (__NUMBERING_ANYWHERE.test(rest) || __CHECK_MARKS_ONLY.test(rest) || __LEADING_ARROW.test(rest)) return answer
	return rest
}


// 代號括號可有可無（kb-1007879）：整串（或用頓號「、」分開的每一段）只由代號組成時，拿掉每個代號外面的括號，
// 其他不動（(A)(B) → AB、(甲)→(乙) → 甲→乙、(A),(B) → A,B）。代號＝單一字元：天干、英文字母、數字、地支、注音、
// 羅馬數字（與 arrowFormatter 的代號相同，圈碼 ① 本身不是括號不在此列），每個代號都要有括號；代號之間只能直接相連，
// 或是箭頭、逗號、空白；結尾可多一個「。」。有不帶括號的字就不動：SO3(g) 的 S、O、3 也是單一字元，
// 只看單一字元會把它當成代號（同理 焦耳(J)、2(3)）。
// 數學科括號裡是數字時不拿（(2)(3) 可能是 2 乘 3）。排在 removeNumberingFormatter 之後：(3)(A) 先去題號剩 (A)，
// 學生寫 A 才對得上；排在 arrowFormatter 之前：(甲)→(乙) 先變成 甲→乙，再拿掉箭頭
const __CODE_CHAR = '[甲乙丙丁戊己庚辛壬癸A-Za-z0-9子丑寅卯辰巳午未申酉戌亥\\u3105-\\u3129\\u2160-\\u216B\\u2170-\\u217B]'
const __CODE_TOKEN = `\\(${__CODE_CHAR}\\)`
const __CODE_SEQUENCE = new RegExp(`^${__CODE_TOKEN}(?:(?:→|⟶|->|[,，]|[ \\u3000])*${__CODE_TOKEN})*。?$`)
const __BRACKETED_CODE = new RegExp(`\\((${__CODE_CHAR})\\)`, 'g')
const codeBracketOptional = function (answer, answerFormatter, trace, options, switches = __DEFAULT_SWITCHES) {
	if (switches.codeBracketOptional !== true || !answer.includes('(')) return answer
	const keepDigits = subjects.keyOf(__knownSubject(answerFormatter, options)) === 'MA'
	return answer.split('、').map(piece => __CODE_SEQUENCE.test(piece)
		? piece.replace(__BRACKETED_CODE, (match, code) => keepDigits && /[0-9]/.test(code) ? match : code)
		: piece).join('、')
}

// 同一群組內所有被視為等價的寫法；primeText 為空字串的規則（刪除符號）不列入
const __relatedAnswers = function (primeText, matchText = []) {
	return [primeText, ...matchText].filter(text => text !== '')
}
// primeText 保留表上原字串供 explain() 回報；formattedPrimeText / formattedMatchText
// 為前處理後的比對用字串，matchText 依處理後長度由長到短排序
const __prepareRules = function (rules = [], formatText) {
	return rules.map(({ primeText = '', matchText = [] }) => {
		const formattedPrimeText = formatText(primeText)
		const formattedMatchText = [...new Set(matchText.map(formatText))]
			// 前處理後與 primeText 相同或變成空字串的寫法不會改變答案，直接剔除
			// （例：'\left(' 線性化後是 '('、fullMatch '惰性氣體←鈍氣' 經 variantMatch 後是恆等）
			.filter(text => text !== '' && text !== formattedPrimeText)
			.sort((a, b) => b.length - a.length)
		return { primeText, matchText, formattedPrimeText, formattedMatchText }
	})
}
// partialMatch 的套用與表上列順序無關（sc-134172）：
// - 由左而右掃描，每個位置取最長的輸入答案替換；同一位置等長的不同寫法依標準答案字典序決定
// - 掃完一輪若有改寫就再掃一輪，直到不再變動：前一條的結果可接著被下一條改寫
//   （例：社會科 '一' → 'ㄧ' → '1'、'攝氏' → '°C' → '度C'），且不受列順序影響
// - 擴寫規則（標準答案含自己的輸入答案，例：'中國國民黨' ← '國民黨'）把標準答案本身也當成比對樣式、
//   換成自己，掃到標準答案時取整段，裡面的輸入答案不會再被擴寫。等長時以真正的替換優先
// - 規則互相改寫而循環時（例：'計畫' ⇄ '計劃'），取循環中字典序最小的結果，維持與順序無關；
//   後端 job 上傳前會擋下循環規則（見 scripts/libs/ruleCycles.js）
const __MAX_PARTIAL_ROUNDS = 20
const __partialPatterns = new WeakMap()
const __sortedPatterns = function (rules) {
	if (__partialPatterns.has(rules)) return __partialPatterns.get(rules)
	const patterns = []
	for (const rule of rules) {
		for (const text of rule.formattedMatchText) patterns.push({ text, rule, identity: false })
		const prime = rule.formattedPrimeText
		if (prime && rule.formattedMatchText.some(text => prime.includes(text))) patterns.push({ text: prime, rule, identity: true })
	}
	const prime = ({ rule }) => rule.formattedPrimeText
	patterns.sort((a, b) => b.text.length - a.text.length || a.identity - b.identity || (prime(a) < prime(b) ? -1 : prime(a) > prime(b) ? 1 : 0))
	__partialPatterns.set(rules, patterns)
	return patterns
}
const __applyPartialRules = function (answer, rules = [], hits) {
	const patterns = __sortedPatterns(rules)
	const seen = [answer]
	for (let round = 0; round < __MAX_PARTIAL_ROUNDS; round++) {
		let result = ''
		const roundHits = []
		for (let i = 0; i < answer.length;) {
			const pattern = patterns.find(({ text }) => answer.startsWith(text, i))
			if (!pattern) {
				result += answer[i]
				i++
				continue
			}
			result += pattern.rule.formattedPrimeText
			i += pattern.text.length
			if (!pattern.identity) roundHits.push(pattern)
		}
		if (!roundHits.length) return answer
		for (const { text, rule } of roundHits) {
			hits?.push({
				primeText: rule.primeText,
				matchedText: text,
				before: answer,
				after: result,
				relatedAnswers: __relatedAnswers(rule.primeText, rule.matchText),
				reverted: false
			})
		}
		if (seen.includes(result)) {
			// 循環：取循環中出現過的狀態裡字典序最小者
			return seen.slice(seen.indexOf(result)).sort()[0]
		}
		seen.push(result)
		answer = result
	}
	return answer
}

// formatter 開關依序合併程式預設、設定表預設、科目設定；後者覆蓋前者，空白值沿用上一層。
// 順序固定在 formatters 陣列，表只決定開或關。
// toStringFormatter、synonymsFormatter 不在此列，一律執行（不想套同義詞就讓該科規則表為空）
const __DEFAULT_SWITCHES = {
	fullwidthFormatter: true,
	// fullwidthFormatter 的細項：各類全形字元是否轉半形
	fullwidthAlnum: true,
	// 關閉時中間的全形空白不當成空白，見 removeSpaceFormatter（kb-1005019）
	fullwidthSpace: true,
	fullwidthComma: true,
	fullwidthBracket: true,
	// 其他全形符號（！？；＋－＝％…，kb-1006379）
	fullwidthSymbol: true,
	fullwidthSlash: false,
	latexFormatter: true,
	// 帶分數和假分數互通（2\frac{1}{3}＝7/3，kb-1009347）：latexFormatter 的細項，預設開啟，見 libs/latex
	mixedFraction: true,
	caseFormatter: false,
	removeSpaceFormatter: true,
	// removeSpaceFormatter 的細項：開頭空白是否去掉、中間空白是否保留（依兩側字元類別）
	trimLeadingDigit: true,
	trimLeadingHan: true,
	trimLeadingLatin: true,
	keepDigitSpace: true,
	keepHanSpace: true,
	keepLatinSpace: true,
	// 預設關閉：只在特定科目使用（英文），見 removeNumberingFormatter
	removeNumberingFormatter: false,
	yearFormatter: true,
	// 預設關閉：只在數學、自然使用（kb-1005466），見 dotFormatter
	dotFormatter: false,
	arrowFormatter: true,
	removeTailPeriodFormatter: true,
	// 預設關閉：座標 (4,800) 與千分位 4,800 無法分辨，由科目設定決定哪些科開
	numberFormatter: false,
	// 預設關閉：國文的詞語常是整串國字數字（千萬、萬一），由設定表各科勾選（kb-1005578）
	chineseNumeralFormatter: false,
	phoneticFormatter: true,
	// 縮寫和完整寫法互通（isn’t＝is not，kb-1009347）：完整答案對答裡的縮寫列，預設開啟，見 libs/contraction
	contraction: true,
	outerQuoteOptional: false,
	outerBracketOptional: false,
	// 答案結構三條預設關閉（kb-1005031）：以前只在國文、數學執行所以預設開啟，現在各科通用，由設定表各科勾選
	answerOrder: false,
	mathPlusMinus: false,
	mathFactorOrder: false,
	// 開頭的 + 可省略（+3＝3）：原本綁在 mathPlusMinus、mathFactorOrder 上，自然科勾因式順序時連帶讓 +2＝2，
	// 拆成獨立開關由設定表各科勾選（kb-1005031）
	leadingPlusOptional: false,
	// 式子的順序可互換（kb-1007518）：預設關閉，由設定表各科勾選。關係式左右反寫（a>3＝3<a、4x+3y=12＝12=4x+3y）、
	// 加減與乘積換序（x+3＝3+x）、反應式同一邊的物質、集合元素、圖形名稱等共用一個開關，見 libs/expressionOrder。
	// 只在 equals() 判定，format() 不變；題目沒有要求順序時才生效（見 libs/questionText）
	expressionOrder: false,
	// 代號括號可有可無（(A)(B)＝AB，kb-1007879）：預設關閉，由設定表各科勾選
	codeBracketOptional: false,
	// kb-1005031：預設關閉，由設定表各科勾選。分隔號互通：、 , ， 視為同一種分隔號（separatorInterchange formatter）；
	// 寫不寫分隔號都算對：一邊有分隔號、另一邊沒有時，接起來相同就相等（只有 equals() 會套用）
	separatorInterchange: false,
	separatorOptional: false,
	// 「或」當分隔號（kb-1009320）：預設關閉，由設定表各科勾選（只勾數學）。比對對象括號外有「或」時，
	// 「或」「、」「,」「，」都當分隔號、各段不分順序（5或-6＝-6,5），見 __parseStructure
	orSeparator: false
}
// 只採用認得的 formatter 名稱且值為布林；其餘忽略，表上打錯字不會讓 SDK 出錯
const __pickSwitches = function (switches) {
	const picked = {}
	for (const [name, enabled] of Object.entries(switches || {})) {
		if (name in __DEFAULT_SWITCHES && typeof enabled === 'boolean') picked[name] = enabled
	}
	return picked
}

// 題目的知識向度取消的規則（kb-1009347，見 libs/dimensionLimit）：代號同設定表的規則ID。
// 「中間會去空白」三條的意思和開關相反，取消＝保留空白
const __INVERTED_SWITCHES = { removeDigitSpace: 'keepDigitSpace', removeHanSpace: 'keepHanSpace', removeLatinSpace: 'keepLatinSpace' }
const __disableSwitches = function (switches, disabled) {
	const result = { ...switches }
	for (const id of disabled) {
		if (id in __INVERTED_SWITCHES) result[__INVERTED_SWITCHES[id]] = true
		else if (id in __DEFAULT_SWITCHES) result[id] = false
	}
	return result
}
// 完整答案對答的列：縮寫列由 contraction 管，其他列由 fullMatch 管
const __fullMatchRules = (rules, switches, disabled) => rules.flatMap(rule => {
	if (!contraction.isContraction(rule)) return disabled.includes('fullMatch') ? [] : [rule]
	if (switches.contraction !== false) return [rule]
	return disabled.includes('fullMatch') ? [] : contraction.splitContraction(rule)
})

// 依表物件、科目與取消的規則快取「啟用的 formatter」與前處理後的規則；updateMatchTable() 與測試都是整個
// 換掉 matchTable 物件，不會就地修改內容。表上沒有的科目共用全科那份（key ''），不會因呼叫端
// 傳入任意科目而長出快取
const __profiles = new WeakMap()
const __RULE_KINDS = ['variantMatch', 'fullMatch', 'partialMatch']
const __profile = function (answerFormatter, options) {
	const matchTable = answerFormatter?.matchTable || {}
	const subject = __knownSubject(answerFormatter, options)
	const subjectConfig = subject ? __subjectConfig(matchTable, subject) : null
	const disabled = dimensionLimit.disabledOf(options)
	const cacheKey = [subject || '', ...disabled].join('|')
	if (!__profiles.has(matchTable)) __profiles.set(matchTable, new Map())
	const tableCache = __profiles.get(matchTable)
	if (tableCache.has(cacheKey)) return tableCache.get(cacheKey)

	const switches = __disableSwitches({
		...__DEFAULT_SWITCHES,
		...__pickSwitches(matchTable.formatters),
		...__pickSwitches(subjectConfig?.formatters)
	}, disabled)
	const enabled = formatters.filter(formatter => {
		if (formatter === englishQuoteFormatter) return switches.outerQuoteOptional === true
		if (formatter === outerBracketFormatter) return switches.outerBracketOptional === true
		return switches[formatter.formatterName] !== false
	})

	// 表上字串要走與答案相同的前處理（數字國字互通除外，見 chineseNumeralFormatter），才比得到（例：'Freeway No. 5' → 'Freeway No.5'、
	// '1980s' → '1980年代'）。前處理 = 該科啟用的 formatter 中 synonymsFormatter 以前的項目
	// + variantMatch
	const preSynonymsFormatters = enabled.slice(0, enabled.indexOf(synonymsFormatter)).filter(formatter => formatter !== chineseNumeralFormatter)
	const profileOptions = options
	const preformat = text => preSynonymsFormatters.reduce((result, formatter) => formatter(result, answerFormatter, undefined, profileOptions, switches), text)

	// 規則列帶 subjects 時只在那些科目套用；沒帶 subjects 的列（各科都勾）一律套用。
	// 不帶科目時套用所有列。fullMatch 取第一個命中；variantMatch、partialMatch 與列順序無關（見 __applyPartialRules）
	const rules = {}
	for (const kind of __RULE_KINDS) {
		rules[kind] = (matchTable[kind] || []).filter(rule => !subject || !rule.subjects || __subjectIn(rule.subjects, subject))
	}
	if (disabled.includes('variantMatch')) rules.variantMatch = []
	if (disabled.includes('partialMatch')) rules.partialMatch = []
	rules.fullMatch = __fullMatchRules(rules.fullMatch, switches, disabled)
	const variantMatch = __prepareRules(rules.variantMatch, preformat)
	const formatText = text => __applyPartialRules(preformat(text), variantMatch)
	const profile = {
		enabled,
		switches,
		// 一組一組括號順序可互換只在題目有「因式分解」時生效（options.stem／preamble，kb-1008098）
		switchesWithoutFactorOrder: switches.mathFactorOrder === true ? { ...switches, mathFactorOrder: false } : switches,
		rules: {
			variantMatch,
			fullMatch: __prepareRules(rules.fullMatch, formatText),
			partialMatch: __prepareRules(rules.partialMatch, formatText)
		}
	}
	tableCache.set(cacheKey, profile)
	return profile
}
/**
 * 三層規則，依序套用：
 * 1. variantMatch：任何上下文都等價的寫法（異體字、譯名、同義專有名詞），答案與表上
 *    所有字串都先過這層，fullMatch 的 matchText 因此也吃得到（例：夏雨型暖溼／暖濕）。
 *    來源是部分答案對答表勾了「全域替換」的列，套用方式與 partialMatch 相同（與列順序無關）
 * 2. fullMatch：整串相符才替換成 primeText
 * 3. partialMatch：子字串改寫（縮短類規則），改寫後撞上 fullMatch primeText 時還原
 * 帶科目時只套用勾了該科（或各科都勾）的規則列（見 __profile）。
 * @param {string} answer
 * @param {object} answerFormatter
 * @param {object} [trace] - 由 explain() 傳入，收集命中的規則；format() 不傳，行為不變。
 * @param {{ subject?: string }} [options]
 */
const synonymsFormatter = function (answer, answerFormatter, trace, options) {
	const { variantMatch, partialMatch, fullMatch } = __profile(answerFormatter, options).rules

	answer = __applyPartialRules(answer, variantMatch, trace?.variantMatch)

	// fullMatch 命中後 primeText 仍要過 partialMatch：否則同群組的兩種寫法會走到
	// 不同結果（primeText 本身會被 partialMatch 改寫，matchText 卻直接回原 primeText）
	for (const { primeText, matchText, formattedPrimeText, formattedMatchText } of fullMatch) {
		if (formattedMatchText.includes(answer)) {
			if (trace) {
				trace.fullMatch = { hitBy: 'matchText', primeText, matchedText: answer, relatedAnswers: __relatedAnswers(primeText, matchText) }
			}
			return __applyPartialRules(formattedPrimeText, partialMatch, trace?.partialMatch)
		}
	}

	// 直接輸入 primeText 不會改寫，但仍屬於該群組；只回報給 explain()，不影響結果
	if (trace) {
		const group = fullMatch.find(({ formattedPrimeText }) => formattedPrimeText === answer)
		if (group) {
			trace.fullMatch = { hitBy: 'primeText', primeText: group.primeText, matchedText: answer, relatedAnswers: __relatedAnswers(group.primeText, group.matchText) }
		}
	}

	// 還原目標是 variantMatch 之後的字串：否則 '稀有氣體' 經 variantMatch 變成 fullMatch
	// primeText '惰性氣體' 後，會被當成 partialMatch 撞上而還原回 '稀有氣體'
	const answerTemp = answer
	answer = __applyPartialRules(answer, partialMatch, trace?.partialMatch)
	// partialMatch 改寫後恰好撞上某個 fullMatch 的 primeText 時還原，避免無關字串被
	// 拉進該群組
	if (answer !== answerTemp && fullMatch.some(({ formattedPrimeText }) => answer === formattedPrimeText)) {
		trace?.partialMatch.forEach(hit => { hit.reverted = true })
		return answerTemp
	}

	return answer
}

// 「1980s」「1980's」「1980S」→「1980年代」。只收四位數且結尾為 0，避免把 10s（10 秒）轉掉；
// 左側要有邊界，'12340s' 不會被切成 '1' + '2340年代'。不用 lookbehind：iOS 15 不支援
const yearFormatter = function (answer) {
	return answer.replace(/(^|\D)(\d{3}0)['’]?[sS](?![A-Za-z])/g, '$1$2年代')
}

// 點的寫法（數學、自然，kb-1005466）：看前後文分辨小數點和間隔點。句點類（「.」「﹒」「．」；「．」通常
// 已由 fullwidth 轉成「.」，fullwidthSymbol 關閉時才會留著）前後都是數字時當小數點，統一成「.」
// （3﹒14＝3.14）；其他位置的點都當間隔點，統一成「·」（Fe2O3.nH2O＝Fe2O3·nH2O、N.s＝N·s）。中間點類前後是數字時是乘號（2·3），變成「·」
// 而不是小數點，所以 2·3 ≠ 2.3。結晶水例外：點左邊是化學式、右邊是數字接大寫字母（MgC2O4.2H2O、
// KFe(SO4)2.12H2O；方程式格的下標寫成 _2、_{2} 也算，kb-1007851）時當間隔點；只看右邊接大寫字母，y=4.9x、F=1.5N 的小數點不受影響。
// 排在 removeSpaceFormatter 之後：「30. 7 3 8」先去掉數字間的空白才看得出是小數點
const __DOTS = /[.﹒．·‧•・˙]/g
const __PERIODS = ['.', '﹒', '．']
const __DIGIT = /[0-9]/
const __isHydrate = function (whole, offset) {
	const left = whole.slice(0, offset).match(/[A-Za-z0-9()[\]_{}]*$/)[0]
	return /[A-Z]/.test(left) && /^\d+[A-Z]/.test(whole.slice(offset + 1))
}
const dotFormatter = function (answer) {
	return answer.replace(__DOTS, (dot, offset, whole) => {
		const betweenDigits = __DIGIT.test(whole[offset - 1] || '') && __DIGIT.test(whole[offset + 1] || '')
		return __PERIODS.includes(dot) && betweenDigits && !__isHydrate(whole, offset) ? '.' : '·'
	})
}

// 排序題的代號之間有沒有箭頭都算對（乙甲丁＝乙→甲→丁）。只在整串都是「單一字元代號 +
// 箭頭」時才刪：多字元代號刪掉箭頭會失去分隔（12→3 與 1→23），化學式（H2→O2）也不動。
// 頭尾的 $ 是 latex 線性化留下的，一併刪掉。代號含小寫：caseFormatter 排在前面，開啟時字母已轉小寫。
// kb-1007878：結尾可多一個全形句號「。」（甲→乙→丙。），只刪箭頭、句號留給 removeTailPeriodFormatter，
// 關掉句尾句號的科目行為不變；代號加上圈碼 ①–⑳、地支、注音 ㄅ–ㄩ、羅馬數字 Ⅰ–Ⅻ／ⅰ–ⅻ，只刪箭頭、不轉字元（① 不轉成 1）
const __SEQUENCE_CODE = '[甲乙丙丁戊己庚辛壬癸A-Za-z0-9\u2460-\u2473子丑寅卯辰巳午未申酉戌亥\u3105-\u3129\u2160-\u216B\u2170-\u217B]'
const __SORTING_SEQUENCE = new RegExp(`^\\$?${__SEQUENCE_CODE}(?:(?:→|⟶|->)${__SEQUENCE_CODE})+\\$?。?$`)
const arrowFormatter = function (answer) {
	return __SORTING_SEQUENCE.test(answer) ? answer.replace(/→|⟶|->|\$/g, '') : answer
}

const latexFormatter = function (answer, answerFormatter, _, options, switches) {
	return latex.linearize(answer, { mixedFraction: switches?.mixedFraction !== false })
}

const removeTailPeriodFormatter = function (answer) {
	return answer.replace(/^(.+)。$/, '$1')
}

// 只刪千分位逗號（逗號後面恰好接 3 位數字），(4,8) 這類座標、數列的逗號保留。
// 括號裡只有數字、正負號、小數點、度數（°、度）、π、分數線、根號、逗號、空白時是座標、區間或序組
// （(45,400)、[6，120°]、(10,100π,π/6)），裡面的逗號一律不刪，否則 (45,400) 會等於 (45400)
// （kb-1007592、kb-1007688）；括號裡有文字的照常刪千分位（（新臺幣 1,609 億元））。
// 排在 latexFormatter 之後，\pi、\frac、\sqrt 已線性化成 π、/、√。不用 lookbehind：iOS 15 不支援
const __THOUSANDS_COMMA = /(\d)[,，‚](?=\d{3}(?!\d))/g
const __NUMERIC_TUPLE = /[([（［][-+−－±\d.．°度π/√\s,，‚]*[)\]）］]/g
const numberFormatter = function (answer) {
	const removeCommas = text => text.replace(__THOUSANDS_COMMA, '$1')
	let result = ''
	let last = 0
	for (const match of answer.matchAll(__NUMERIC_TUPLE)) {
		result += removeCommas(answer.slice(last, match.index)) + match[0]
		last = match.index + match[0].length
	}
	return result + removeCommas(answer.slice(last))
}

// 數字和國字互通（kb-1005578）：整串答案是中文數字時轉成阿拉伯數字（二十四＝24、二分之一＝1/2，寫法見
// libs/chineseNumeral.js），兩邊都轉成阿拉伯數字，學生寫哪一種都對得上。含其他字就不轉（「3心2意」「三十：七」）；
// 多個答案依分隔號拆段後各段分別轉（見 __parseStructure）。
// 不套用到對答表上的字串（見 __profile）：表上單獨的「二」「三」轉成數字後，「二 → 2」這類列會跟著失效。
// 題目考讀法（題幹或大題說明有「讀作」「怎麼讀」「國字」）時不轉，見 libs/questionText（kb-1008640）
const chineseNumeralFormatter = function (answer, answerFormatter, _, options) {
	if (questionText.readingOf(options)) return answer
	return chineseNumeral.toArabic(answer) ?? answer
}

const phoneticFormatter = function (answer) {
	let result = answer
	// try {
	//  // IOS 15 不支援此語法
	//  result = result
	// 	.replace(/(?<!˙[ㄅ-ㄩ一丫]|˙[ㄅ-ㄩ一丫][ㄅ-ㄩ一丫]|˙[ㄅ-ㄩ一丫][ㄅ-ㄩ一丫][ㄅ-ㄩ一丫])ˉ/g, "")
	// } catch(e) {
    result = result.replace(/ˉ/g, (match, offset, wholeStr) => {
      const before = wholeStr.slice(Math.max(0, offset - 4), offset)

      if (/˙[ㄅ-ㄩ一丫]{1,3}$/.test(before)) {
        return 'ˉ' // 不刪
      }
      return '' // 刪
    })
	// }
	return result
}

// 分隔號（kb-1005031）：多個答案以分隔號隔開時拆成多段，各段分別整理後比對。
// - 只看括號外，座標、區間 (1,23)、[2,5) 裡的逗號不動
// - 千分位寫法（數字,三位數字）的逗號不是分隔號，留給「去逗號判斷」（numberFormatter）處理
const __OPEN_BRACKETS = '([{（［｛'
const __CLOSE_BRACKETS = ')]}）］｝'
const __isThousandsComma = (text, i) => /\d/.test(text[i - 1] || '') && /^[,，]\d{3}(?!\d)/.test(text.slice(i))
// 依括號外的分隔號拆開；isSeparator(char, index) 決定哪些字元算分隔號
const __splitOutsideBrackets = function (text, isSeparator) {
	const parts = []
	let depth = 0
	let start = 0
	for (let i = 0; i < text.length; i++) {
		const char = text[i]
		if (__OPEN_BRACKETS.includes(char)) depth++
		if (__CLOSE_BRACKETS.includes(char)) depth = Math.max(0, depth - 1)
		if (depth === 0 && isSeparator(char, i)) {
			parts.push(text.slice(start, i))
			start = i + 1
		}
	}
	parts.push(text.slice(start))
	return parts
}

// 方程式格小鍵盤打的分隔號會包成 \text{、}（\text{，}、\text{,}、\text{或} 同理），「、」在大括號裡拆不到；
// 拆段前先拿掉外層的 \text{}，當成一般分隔號（kb-1008355）
const __TEXT_SEPARATOR = /\\(?:text|textrm|mathrm)\s*\{\s*([、,，或])\s*\}/g
const __unwrapTextSeparators = text => text.replace(__TEXT_SEPARATOR, '$1')

// 分隔號互通：括號外的「,」「，」都換成「、」，三者視為同一種分隔號（千分位逗號除外）。
// 排在 synonymsFormatter 之前，表上的字串也會換，「民族,民權,民生」對得到表上的「民族、民權、民生」
const separatorInterchange = function (answer) {
	const text = __unwrapTextSeparators(`${answer}`)
	return __splitOutsideBrackets(text, (char, i) => (char === ',' || char === '，') && !__isThousandsComma(text, i)).join('、')
}

// Only reorder a complete product made of adjacent parenthesized factors. This leaves sums,
// quotients, and expressions with unparenthesized factors untouched.
const __parenthesizedFactors = function (answer) {
	const factors = []
	let i = 0
	while (i < answer.length) {
		if (answer[i] !== '(') return null
		const start = i
		let depth = 0
		for (; i < answer.length; i++) {
			if (answer[i] === '(') depth++
			if (answer[i] === ')') {
				depth--
				if (depth === 0) {
					i++
					break
				}
			}
		}
		if (depth !== 0) return null
		factors.push(answer.slice(start, i))
	}
	return factors.length > 1 ? factors : null
}

// ± 只有在一段答案的開頭才展開成正、負兩個答案（±3 → 3、-3）；中間的 ± 不展開（3±√3、x=±2、測量值 1.50±0.08），
// 照一般文字比（kb-1008093）。展開成正數時不留 +，不受 leadingPlusOptional 影響
const __expandPlusMinus = function (answer) {
	if (!answer.startsWith('±')) return [answer]
	const rest = answer.slice(1)
	return [rest, '-' + rest]
}
// 比對對象有沒有開頭是 ± 的答案：拆段（「、」「,」「，」「或」都當分隔號）後各段跑一般 formatter，再看開頭（kb-1008093）
const __hasLeadingPlusMinus = function (answer, runFormatters) {
	const text = __unwrapTextSeparators(`${answer ?? ''}`)
	if (!text.includes('±') && !text.includes('\\pm')) return false
	return __splitOutsideBrackets(text, (char, i) => char === '、' || char === '或' || ((char === ',' || char === '，') && !__isThousandsComma(text, i)))
		.some(piece => runFormatters(piece).startsWith('±'))
}

// 比對對象括號外有沒有「或」（kb-1009320）：方程式格的 \text{或} 也算；括號裡的「或」不算
const __hasOrSeparator = function (answer) {
	const text = __unwrapTextSeparators(`${answer ?? ''}`)
	if (!text.includes('或')) return false
	return __splitOutsideBrackets(text, char => char === '或').length > 1
}

// 答案結構（kb-1005031）：答案依括號外的「、」拆成多段（分隔號互通開著時「,」「，」已由 separatorInterchange
// 換成「、」），各段分別跑一般 formatter，再依開關標準化：
// - 多個答案順序可互換（answerOrder）：各段不分順序
// - ± 可視同正負兩個答案（mathPlusMinus）：開頭的 ± 展開成正負兩個答案，展開後一律不分順序，不看 answerOrder；
//   比對對象有開頭是 ± 的答案時「,」「，」「或」也當分隔號，不看分隔號互通（±3＝3，-3＝-3,3＝3或-3）；
//   其他時候「或」是普通字（「或許」不拆）。中間的 ± 不展開（3±√3 ≠ 3+√3、3-√3，kb-1008093）
// - 一組一組括號順序可互換（mathFactorOrder）：括號因式排序；題目（options.stem／preamble）有「因式分解」才排序
//   （kb-1008098，見 libs/questionText）
// - 式子的順序可互換（expressionOrder）：整串關係式取固定方向；只給 equals() 用，format() 不變（kb-1007518）
// - 「或」當分隔號（orSeparator）：比對對象括號外有「或」時，「或」「,」「，」也當分隔號，不看分隔號互通，
//   各段不分順序，不看 answerOrder（5或-6＝-6,5＝5、-6，kb-1009320）。只在有「或」時生效，其他答案照原本的開關
// 各科由開關決定，不再只限國文、數學。
/**
 * @param {string} answer - 原始答案（還沒跑 formatter）
 * @param {(text: string) => string} runFormatters - 以同樣設定跑一般 formatter（含 separatorInterchange、對答表）
 * @param {object} switches - 該科實際的開關
 * @param {{ plusMinus?: boolean, orSeparator?: boolean, keepEdgeSeparators?: boolean }} [options] - plusMinus：比對對象有開頭是 ± 的答案，「,」「，」「或」也當分隔號；
 *   orSeparator：比對對象括號外有「或」且勾了「或」當分隔號，「,」「，」「或」也當分隔號，各段不分順序；
 *   keepEdgeSeparators：頭尾多打的分隔號照樣算一段（標準答案本身是標點符號時，見 answerFormatter.__structuralEquals）
 * @returns {{ pieces: string[], values: string[], unordered: boolean, plusMinus: boolean, orSeparator: boolean }|null}
 *   pieces：拆開後各段跑過一般 formatter 的結果；values：再經 ± 展開、去開頭 +、因式排序的結果。
 *   拆不開（分隔號前後是空的）時回傳 null
 */
const __parseStructure = function (answer, runFormatters, switches = {}, { plusMinus: plusMinusSeparators = false, orSeparator = false, keepEdgeSeparators = false } = {}) {
	const raw = __unwrapTextSeparators(`${answer ?? ''}`)
	const text = switches.separatorInterchange === true ? separatorInterchange(raw) : raw
	const extraSeparators = plusMinusSeparators || orSeparator
	const isSeparator = (char, i) => char === '、' ||
		(extraSeparators && (char === '或' || ((char === ',' || char === '，') && !__isThousandsComma(text, i))))
	let rawPieces = __splitOutsideBrackets(text, isSeparator)
	// 寫不寫分隔號都算對時，頭尾多打的分隔號不算一段（「甲、」＝「甲」）
	if (switches.separatorOptional === true && !keepEdgeSeparators && rawPieces.some(piece => piece.trim() !== '')) {
		const isEmpty = piece => piece.trim() === ''
		const first = rawPieces.findIndex(piece => !isEmpty(piece))
		const last = rawPieces.length - [...rawPieces].reverse().findIndex(piece => !isEmpty(piece))
		rawPieces = rawPieces.slice(first, last)
	}
	if (rawPieces.length > 1 && rawPieces.some(piece => piece.trim() === '')) return null
	const pieces = rawPieces.map(piece => runFormatters(piece))
	let plusMinus = false
	const values = []
	for (const piece of pieces) {
		const expanded = switches.mathPlusMinus === true ? __expandPlusMinus(piece) : [piece]
		if (expanded.length > 1) plusMinus = true
		values.push(...expanded)
	}
	// 好幾個式子分行寫時，去掉空白會黏成一串，不能當成一個關係式
	const relationSwitches = switches.expressionOrder === true && expressionOrder.hasSeveralLines(raw) ? { ...switches, expressionOrder: false } : switches
	const normalized = values.map(value => __normalizeValue(value, relationSwitches))
	return { rawPieces, pieces, values: normalized, unordered: switches.answerOrder === true || plusMinus || orSeparator, plusMinus, orSeparator }
}
// 關係式左右反寫（expressionOrder，kb-1007518）：括號外的 < > ≦ ≧ ≤ ≥ = ≠ 把答案切成好幾段，整串反過來寫、
// 大於小於跟著翻（a>c>b＝b<c<a、x=5＝5=x），兩種寫法取字串較小的一種當標準寫法。用 = 連起來的幾段本來就一樣大，
// 順序不拘（甲=乙=丙＝丙=甲=乙、丙>乙=丁>甲＝丙>丁=乙>甲）；其他中間各段不換順序。有箭頭（反應式、步驟）或逗號、分號、「或」（多個關係式）時
// 這裡不動，由 libs/expressionOrder 比；有一段是空的（「>3」）也不動
const __RELATION_FLIP = { '<': '>', '>': '<', '≦': '≧', '≧': '≦', '≤': '≥', '≥': '≤', '=': '=', '≠': '≠' }
const __RELATION_SKIP = /[→⟶←⟵↔⟷⇌⇄⇀⇋⇒⟹,，;；或]/
const __relationCanonical = function (value) {
	if (__RELATION_SKIP.test(value)) return value
	const operands = []
	const relations = []
	let depth = 0
	let current = ''
	for (const char of value) {
		if ('([{（［｛'.includes(char)) depth++
		if (')]}）］｝'.includes(char)) depth = Math.max(0, depth - 1)
		if (depth === 0 && char in __RELATION_FLIP) {
			operands.push(current)
			relations.push(char)
			current = ''
		} else {
			current += char
		}
	}
	operands.push(current)
	if (relations.length === 0 || operands.some(operand => operand === '')) return value
	return expressionOrder.canonicalRelation(operands, relations, __RELATION_FLIP)
}
// 單一個答案的標準化：開頭的 + 可省略時去掉開頭的「+」，一組一組括號順序可互換時因式排序，
// 式子的順序可互換時關係式取固定方向
const __normalizeValue = function (value, switches) {
	if (switches.leadingPlusOptional === true && value.startsWith('+')) value = value.slice(1)
	const factors = switches.mathFactorOrder === true ? __parenthesizedFactors(value) : null
	if (factors) value = factors.sort().join('')
	return switches.expressionOrder === true ? __relationCanonical(value) : value
}
// format() 用：有多段、± 展開或因式排序時，回傳標準化後以「、」接成的字串（不分順序時先排序）；
// 沒有需要改寫的結構時回傳 null，format() 沿用一般 formatter 的結果（整段的對答表改寫得以保留）
const __formatStructure = function (answer, formatted, runFormatters, options, switches) {
	// 式子的順序可互換只在 equals() 判定，format() 照學生寫的順序（kb-1007518）
	if (switches.expressionOrder === true) switches = { ...switches, expressionOrder: false }
	// 有開頭是 ± 的答案時「,」「，」「或」也當分隔號，和 equals() 一致（±2i或±2 → 四個答案）
	const plusMinusSeparators = switches.mathPlusMinus === true && __hasLeadingPlusMinus(answer, runFormatters)
	// 有「或」時同理（kb-1009320）：-6或5 → -6、5
	const orSeparator = switches.orSeparator === true && __hasOrSeparator(answer)
	const parsed = __parseStructure(answer, runFormatters, switches, { plusMinus: plusMinusSeparators, orSeparator })
	if (!parsed) return null
	const { pieces, values, unordered, plusMinus } = parsed
	// 照順序比、沒有 ± 且各段沒被改寫時不算結構：沿用整段結果，部分答案對答「（刪除）← 、」這類列照常生效。
	// 整段結果也照單一答案標準化：「(甲)、(丙)」被對答表刪掉頓號後，要和「(甲)(丙)」一樣排因式
	if (!plusMinus && !orSeparator && (!unordered || pieces.length === 1) && values.join('、') === pieces.join('、')) {
		const whole = __normalizeValue(formatted, switches)
		return whole === formatted ? null : whole
	}
	if (pieces.length === 1 && values.length === 1 && values[0] === formatted) return null
	return (unordered ? [...values].sort() : values).join('、')
}

const formatters = [
	toStringFormatter,
	fullwidthFormatter,
	// 分隔號互通排在 fullwidthFormatter 之後、synonymsFormatter 之前：表上的字串也要換成「、」
	separatorInterchange,
	// toLowerCaseFormatter,
	// latexFormatter 必須排在 synonymsFormatter 之前：帶 LaTeX 語法的答案要先線性化
	// 成純文字，才有機會符合 fullMatch 的全字相符條件
	latexFormatter,
	caseFormatter,
	// removeSpaceFormatter 排在 synonymsFormatter 之前：字中多打空白（例：'一 戰'）
	// 才比得到同義詞
	removeSpaceFormatter,
	removeNumberingFormatter,
	// 代號括號緊接在去題號後面（kb-1007879）
	codeBracketOptional,
	// 以下三個排在 latexFormatter 之後，latex 線性化產生的「·」「⟶」「$」也一併處理。
	// synonymsFormatter 以前啟用的項目都會套用到表上字串（見 __profile），順序可自由調整
	yearFormatter,
	dotFormatter,
	arrowFormatter,
	// removeTailPeriodFormatter 排在 synonymsFormatter 之前：句尾帶「。」的答案（例：'七七事變。'）
	// 要先去句號，才比得到 fullMatch，否則與不帶句號的寫法走到不同結果
	removeTailPeriodFormatter,
	numberFormatter,
	englishQuoteFormatter,
	outerBracketFormatter,
	// 排在 synonymsFormatter 之前：自然、社會的部分答案對答表有「二 → 2」這類逐字替換，先跑會把「二十四」改成「2十4」。
	// 排在 outerBracketFormatter 之後，「(二十四)」略過括號後也轉得到
	chineseNumeralFormatter,
	synonymsFormatter,
	phoneticFormatter
]

// production build 經 terser 壓縮後 Function.name 會被改寫，explain() 回報 steps 時讀這個名稱
const formatterNames = [
	'toStringFormatter',
	'fullwidthFormatter',
	'separatorInterchange',
	'latexFormatter',
	'caseFormatter',
	'removeSpaceFormatter',
	'removeNumberingFormatter',
	'codeBracketOptional',
	'yearFormatter',
	'dotFormatter',
	'arrowFormatter',
	'removeTailPeriodFormatter',
	'numberFormatter',
	'englishQuoteFormatter',
	'outerBracketFormatter',
	'chineseNumeralFormatter',
	'synonymsFormatter',
	'phoneticFormatter'
]
formatters.forEach((formatter, i) => { formatter.formatterName = formatterNames[i] })

/**
 * @description 依程式預設、設定表預設與科目設定，回傳實際執行的 formatter（順序同 formatters）。
 * 掛在陣列上：既有呼叫端與測試把本模組當成 formatter 陣列使用。
 * @param {object} answerFormatter
 * @param {{ subject?: string }} [options]
 * @returns {Function[]}
 */
formatters.resolve = (answerFormatter, options) => __profile(answerFormatter, options).enabled
// 實際套用的科目（表上認得才回傳），explain() 用來回報
formatters.subjectOf = (answerFormatter, options) => __knownSubject(answerFormatter, options)
// 該科實際的開關（含 fullwidthFormatter、removeSpaceFormatter 的細項），傳給 formatter 第 5 個參數
// 一組一組括號順序可互換（mathFactorOrder）要設定表有勾，且題目有「因式分解」才生效（kb-1008098）
// 式子的順序可互換（expressionOrder）要設定表有勾，且有題目文字、題目沒有要求順序才生效（kb-1007518）
formatters.switches = (answerFormatter, options) => {
	const profile = __profile(answerFormatter, options)
	const switches = questionText.factorOrderOf(options) ? profile.switches : profile.switchesWithoutFactorOrder
	if (switches.expressionOrder !== true) return switches
	return questionText.expressionOrderOf(options) ? switches : { ...switches, expressionOrder: false }
}
formatters.formatStructure = (answer, formatted, runFormatters, options, switches) => __formatStructure(answer, formatted, runFormatters, options, switches)
// equals() 用：答案拆段與標準化的結果（見 __parseStructure）
formatters.parseStructure = (answer, runFormatters, switches, options) => __parseStructure(answer, runFormatters, switches, options)
formatters.hasLeadingPlusMinus = (answer, runFormatters) => __hasLeadingPlusMinus(answer, runFormatters)
formatters.hasOrSeparator = answer => __hasOrSeparator(answer)
// 可由表開關的 formatter 名稱；後端「科目設定」分頁的表頭對照以此為準（見測試）
formatters.switchable = Object.keys(__DEFAULT_SWITCHES)

module.exports = formatters
