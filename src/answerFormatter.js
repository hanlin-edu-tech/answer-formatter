const config = require('./libs/config')
const api = require('./libs/api')
const allFormatters = require('./libs/formatters')
const latex = require('./libs/latex')
const subjects = require('./libs/subjects')
const questionText = require('./libs/questionText')
const dimensionLimit = require('./libs/dimensionLimit')
const expressionOrder = require('./libs/expressionOrder')
const trueFalse = require('./libs/trueFalse')
const defaultTable = require('./data/matchTable.json')

const { MODE, VERSION, API_NAMESPACE, ITEMBANK_ITEM_CLOUDFRONT_ENDPOINT } = config.getConfig()

/**
 * @description 執行雙層非同步語義比對。
 * 1. 完整格式化比對 (基於既有同義詞匹配表)
 * 2. LLM 語義判斷 (針對模糊案例)
 * 僅在 enableLLM() 開啟後才會掛載到 answerFormatter 上。
 * @param {string} answer1
 * @param {string} answer2
 * @param {{ subject?: string }} [options] - 見 format()
 * @returns {Promise<boolean>}
 */
const deepEquals = async function (answer1, answer2, options) {
	if (!answerFormatter.llmEnabled) {
		throw new Error(`${API_NAMESPACE}: deepEquals is unavailable while LLM judgement is disabled.`)
	}

	if (answerFormatter.equals(answer1, answer2, options)) {
		return true
	}

	try {
		return await api.judgeByLLM(answer1, answer2)
	} catch (error) {
		console.error('LLM API call failed:', error)
	}

	return false
}

/**
 * @description 遠端表沒有 variantMatch（欄位不存在或為空陣列）時沿用內建表的。
 * variantMatch 分頁尚未建立時 scripts job 產出空陣列，直接採用會讓內建規則失效。
 * @param {object} remoteTable
 * @returns {object}
 */
// fetcher 只要回應是 JSON 就照回（例如錯誤訊息物件），缺了對答列的不當成表
const isMatchTable = function (table) {
	return Array.isArray(table?.fullMatch) && Array.isArray(table?.partialMatch)
}

// updateMatchTable 的呼叫次數，用來丟掉被後來的呼叫取代的結果
let updateCalls = 0

const withDefaultVariantMatch = function (remoteTable) {
	if (remoteTable.variantMatch?.length) return remoteTable
	return { ...remoteTable, variantMatch: defaultTable.variantMatch }
}

// options.subject 可傳總庫科目代碼（見 libs/subjects），進入流程前先轉成設定表的科目名稱；
// options.stem、preamble（題目文字）先判斷好依題目決定的規則（見 libs/questionText）；
// options.dimension（知識向度）與學程要在科目轉成名稱之前比對，表上的設定寫的是總庫科目代碼（見 libs/dimensionLimit）
const __withSubject = function (options) {
	options = questionText.withQuestionText(options)
	options = dimensionLimit.withDimension(options, answerFormatter.matchTable)
	if (options?.subject === undefined || options.subject === null) return options
	const subject = subjects.normalize(options.subject)
	return subject === options.subject ? options : { ...options, subject }
}

// 依科目設定跑一遍 formatter（不含答案結構的標準化）
const __runFormatters = function (answer, options) {
	// 開頭空白由 removeSpaceFormatter 依開關決定，這裡只去結尾
	let result = answer.toString().trimEnd()
	const enabled = allFormatters.resolve(answerFormatter, options)
	const switches = allFormatters.switches(answerFormatter, options)
	for (let i = 0; i < enabled.length; i++) {
		result = enabled[i](result, answerFormatter, undefined, options, switches)
	}
	return result
}

// equals() 在兩邊 format() 不同時的結構比對（kb-1005031）：兩邊各自依分隔號拆段（見 formatters.parseStructure）。
// - 各段相同就相等；多個答案順序可互換或有 ± 展開時不分順序
// - 寫不寫分隔號都算對（separatorOptional）：一邊有分隔號、另一邊沒有時，接起來相同就相等。
//   標準答案有分隔號、順序可換、每段都是單一個字的代號（甲乙丙、ABC、①②）時，學生沒寫分隔號就一個字拆一段、
//   不分順序（己丙甲＝甲、丙、己）；其他情況只照原順序接（九州四國＝九州、四國；標準「甲丙己」對學生「丙、甲、己」不算）
// - 比對對象有開頭是 ± 的答案時「,」「，」「或」也當分隔號（±3＝3，-3＝-3,3＝3或-3）；中間的 ± 不算（kb-1008093）
// - 勾了「或」當分隔號、比對對象括號外有「或」時，「或」「,」「，」也當分隔號、不分順序（-6或5＝5,-6，kb-1009320）；
//   這時寫不寫分隔號不適用：「5或-6」不等於「5-6」
// - 標準答案本身是標點符號（題目考標點，答案「——」）時，學生頭尾多打的分隔號不忽略：「，—」不等於「—」（kb-1008640）
const __isSingleChar = value => [...value].length === 1
// 格式化後只剩標點、符號（沒有字母、數字、國字）
const __isPunctuation = value => value !== '' && /^[\p{P}\p{S}\s]+$/u.test(value)
const __sameValues = (x, y, unordered) => {
	if (x.length !== y.length) return false
	const [a, b] = unordered ? [[...x].sort(), [...y].sort()] : [x, y]
	return a.every((value, i) => value === b[i])
}
// 式子的順序可互換（見 libs/expressionOrder，kb-1007518）：各段逐一比，格式化後相同或只差書寫順序就算相同；不分順序時每段找一段沒配過的
const __sameExpressions = function (s, a, figures) {
	if (s.rawPieces.length !== a.rawPieces.length) return false
	const same = (i, j) => s.values[i] === a.values[j] || expressionOrder.equals(s.rawPieces[i], a.rawPieces[j]) ||
		expressionOrder.equalsFigureName(s.rawPieces[i], a.rawPieces[j], figures)
	if (!s.unordered && !a.unordered) return s.rawPieces.every((_, i) => same(i, i))
	const rest = a.rawPieces.map((_, j) => j)
	return s.rawPieces.every((_, i) => {
		const found = rest.findIndex(j => same(i, j))
		if (found === -1) return false
		rest.splice(found, 1)
		return true
	})
}
const __structuralEquals = function (standard, answer, options) {
	const switches = allFormatters.switches(answerFormatter, options)
	const runFormatters = text => __runFormatters(text, options)
	const plusMinus = switches.mathPlusMinus === true &&
		(allFormatters.hasLeadingPlusMinus(standard, runFormatters) || allFormatters.hasLeadingPlusMinus(answer, runFormatters))
	const orSeparator = switches.orSeparator === true &&
		(allFormatters.hasOrSeparator(standard) || allFormatters.hasOrSeparator(answer))
	const keepEdgeSeparators = __isPunctuation(runFormatters(standard))
	const s = allFormatters.parseStructure(standard, runFormatters, switches, { plusMinus, orSeparator, keepEdgeSeparators })
	const a = allFormatters.parseStructure(answer, runFormatters, switches, { plusMinus, orSeparator, keepEdgeSeparators })
	if (!s || !a) return false
	if (__sameValues(s.values, a.values, s.unordered || a.unordered)) return true
	if (switches.expressionOrder === true && !s.plusMinus && !a.plusMinus &&
		(__sameExpressions(s, a, questionText.figuresOf(options)) || expressionOrder.equalsSplitChain(standard, answer))) return true
	if (switches.separatorOptional !== true || s.plusMinus || a.plusMinus || orSeparator) return false
	const standardSplit = s.pieces.length > 1 && a.pieces.length === 1
	const answerSplit = a.pieces.length > 1 && s.pieces.length === 1
	if (!standardSplit && !answerSplit) return false
	const [multi, single] = standardSplit ? [s, a] : [a, s]
	const target = single.pieces[0]
	if (standardSplit && switches.answerOrder === true && multi.pieces.every(__isSingleChar)) {
		return [...target].sort().join('') === [...multi.pieces].sort().join('')
	}
	// 各段格式化後接起來，或原文接起來再格式化，兩種都比：各段單獨去外層括號後
	// （「(A)」→「A」）就接不回整段的「(A)(E)」
	const joined = multi.pieces.join('')
	return joined === target || runFormatters(joined) === target || runFormatters(multi.rawPieces.join('')) === target
}

const answerFormatter = {
	mode: MODE,
	version: VERSION,
	matchTable: defaultTable,

	/**
	 * @description LLM 語義判斷開關，預設關閉。
	 * 關閉時不掛載 deepEquals，也不會連向後端代理服務，
	 * 因此部署新版 SDK 不會意外啟用 LLM 判斷路徑。
	 */
	llmEnabled: false,

	/**
	 * @description 執行同步格式化。
	 * 帶 subject 時，只套用勾了該科（或各科都勾）的規則列，並依該科的 formatter 開關決定執行哪些
	 * formatter；未帶或表上沒有該科時套用所有規則列與全科開關。
	 * 最後依各科開關標準化答案結構（多答案順序、±、括號因式，見 formatters.formatStructure），
	 * 不分順序或有 ± 時多個答案會排序後以「、」接成一串。
	 * subject 可傳科目名稱，或總庫科目代碼（例：'J-MA'，多個代碼可用陣列或逗號分隔，取第一個對應得到的）。
	 * stem、preamble：該小題的題幹與大題說明（可為 HTML）。題目有「因式分解」時，設定表勾了「一組一組括號順序可互換」
	 * 才會交換括號順序；沒帶題目文字時不換（kb-1008098，見 libs/questionText）。
	 * dimension：題目的知識向度（item.json 的 metadata「知識向度」）；curricula：題目掛的學程（item.json 的 bodyOfKnowledges，
	 * 用 subjectId、initiationYear）；userCurriculum：作答者用的學程（產品知道時傳，有傳就只看它）。那個知識向度取消的規則
	 * 不套用；各學程設定不同、或沒帶學程時照科目原本的規則（kb-1009347，見 libs/dimensionLimit）。
	 * @param {string} answer 
	 * @param {{ subject?: string|string[], stem?: string, preamble?: string, dimension?: string|string[], curricula?: { subjectId: string, initiationYear: number }[], userCurriculum?: { subjectId: string, initiationYear: number } }} [options]
	 * @returns {string}
	 */
	format(answer, options) {
		options = __withSubject(options)
		const switches = allFormatters.switches(answerFormatter, options)
		const runFormatters = text => __runFormatters(text, options)
		const result = runFormatters(answer)
		return allFormatters.formatStructure(answer, result, runFormatters, options, switches) ?? result
	},

	/**
	 * @description 與 format() 走同一條流程，並回報答案觸發了哪些正規化規則。
	 * variantMatch、partialMatch 依觸發順序列出每條規則；fullMatch 回傳命中群組的所有等價寫法，
	 * reverted 為 true 表示該次改寫因撞上 fullMatch 的 primeText 而被還原。
	 * @param {string} answer
	 * @param {{ subject?: string }} [options] - 見 format()
	 * @returns {{ input: string, subject: string|null, normalized: string, variantMatch: object[], fullMatch: object|null, partialMatch: object[], steps: object[] }}
	 */
	explain(answer, options) {
		options = __withSubject(options)
		const trace = { variantMatch: [], fullMatch: null, partialMatch: [] }
		const steps = []
		// 開頭空白由 removeSpaceFormatter 依開關決定，這裡只去結尾
		let result = answer.toString().trimEnd()
		const enabled = allFormatters.resolve(answerFormatter, options)
		const switches = allFormatters.switches(answerFormatter, options)
		// steps 列出所有 formatter，關閉的標 enabled: false 且不改變答案，方便確認開關是否生效
		for (let i = 0; i < allFormatters.length; i++) {
			const formatter = allFormatters[i]
			const before = result
			const isEnabled = enabled.includes(formatter)
			if (isEnabled) result = formatter(result, answerFormatter, trace, options, switches)
			steps.push({ formatter: formatter.formatterName, enabled: isEnabled, before, after: result })
		}
		// 答案結構的標準化不屬於 formatter，另以 structure 回報（null 表示這次沒有改寫）；normalized 與 format() 一致
		const structured = allFormatters.formatStructure(answer, result, text => __runFormatters(text, options), options, switches)
		const structure = structured === null ? null : { before: result, after: structured }
		// subject 只回報表上有定義的科目，呼叫端可據此確認分科規則是否真的套用
		const subject = allFormatters.subjectOf(answerFormatter, options)
		// 題目的知識向度取消的規則代號；dimensionLimit 是舊格式清單命中的那一列（{ subject, dimension }），沒命中為 null（kb-1009347）
		const disabledRules = dimensionLimit.disabledOf(options)
		const limit = dimensionLimit.limitOf(options)
		return { input: answer, subject, dimensionLimit: limit, disabledRules, normalized: structured ?? result, ...trace, steps, structure }
	},

	/**
	 * @description 回報帶這個 subject 時實際套用的科目（與 explain() 的 subject 相同）。
	 * 總庫科目代碼會先轉成科目名稱；表上沒有該科、或代碼對應不到時回傳 null，套用設定表「預設」欄。
	 * @param {string|string[]} [subject] - 見 format() 的 options.subject
	 * @returns {string|null}
	 */
	subjectOf(subject) {
		return allFormatters.subjectOf(answerFormatter, __withSubject({ subject }))
	},

	/**
	 * @description 把 LaTeX 寫法線性化成純文字，不做同義詞與其他格式化。
	 * 供呼叫端判斷「方程式寫法」與「一般寫法」是否為同一個符號。
	 * @param {string} answer
	 * @returns {string}
	 */
	linearizeLatex(answer) {
		return latex.linearize(answer)
	},

	/**
	 * @description 執行同步格式化比對：兩邊 format() 的結果相同即相等，與 format() 走同一套規則
	 * （含答案結構標準化），不同時再依分隔號規則比對（見 __structuralEquals）。
	 * 「寫不寫分隔號都算對」開著時兩個參數不對稱（標準答案有分隔號時學生的單字代號可以換順序，反過來不行），
	 * 第一個參數要放標準答案。這種相等無法化成同一個 format() 字串，自己比較 format() 結果的使用端不會套用，
	 * 要改呼叫 equals()。規則見 README「多個答案與分隔號」。
	 * @param {string} answer1 - 標準答案
	 * @param {string} answer2 - 要比對的答案（學生作答）
	 * @param {{ subject?: string }} [options] - 見 format()
	 * @returns {boolean}
	 */
	equals(answer1, answer2, options) {
		options = __withSubject(options)
		if (answerFormatter.format(answer1, options) == answerFormatter.format(answer2, options)) return true
		const standard = `${answer1 ?? ''}`
		const answer = `${answer2 ?? ''}`
		// 標準答案在完整答案對答表上的其他寫法也套同一套規則（表上「民族、民權、民生」，學生寫「民族民權民生」）
		const related = answerFormatter.explain(standard, options).fullMatch?.relatedAnswers || []
		return [standard, ...related.filter(text => text !== standard)].some(text => __structuralEquals(text, answer, options))
	},

	/**
	 * @description 判斷是非題的作答或標準答案是 O 還是 X，不查對答表（寫法見 libs/trueFalse.js）。
	 * 是非題不要用 format()、equals() 判定：那兩個方法會套用對答表，表上的列被停用或改掉時判定會跟著變。
	 * @param {*} answer - 例：'○'、'╳'、作答系統送的 'true'／'false'
	 * @returns {boolean|null} O 為 true、X 為 false，認不得的寫法為 null
	 */
	trueFalse(answer) {
		return trueFalse.judge(answer)
	},

	/**
	 * @description 是非題的作答與標準答案是否相同：兩邊都要認得，而且同為 O 或同為 X。
	 * 標準答案認不得時（題目資料有誤）一律不相等。
	 * @param {*} standard - 標準答案
	 * @param {*} answer - 學生作答
	 * @returns {boolean}
	 */
	equalsTrueFalse(standard, answer) {
		const expected = trueFalse.judge(standard)
		return expected !== null && expected === trueFalse.judge(answer)
	},

	/**
	 * @description 啟用或停用 LLM 語義判斷。
	 * 停用時 deepEquals 不會掛載，呼叫端可用 typeof 檢查能力是否存在。
	 * @param {boolean} [enabled=true]
	 * @returns {void}
	 */
	enableLLM(enabled = true) {
		answerFormatter.llmEnabled = enabled
		if (enabled) {
			answerFormatter.deepEquals = deepEquals
		} else {
			delete answerFormatter.deepEquals
		}
	},

	/**
	 * @description 更新同義詞匹配表。S3、CloudFront 都抓不到有效的表時保留目前的表（未曾更新過就是內建表），
	 * 使用端定期重抓時，一次網路失敗不會讓判定改用另一份規則。
	 * 帶 endpoint 時只從那裡抓（例：測試機指到 tw-itembank-sandbox），抓不到也不改抓正式機的 CloudFront（kb-1006262）。
	 * 同時有多個呼叫時只套用最後一次呼叫的結果：瀏覽器載入 SDK 時會先自動抓預設的表，使用端接著指定 endpoint，
	 * 預設的表較晚回來也不會蓋掉
	 * @param {object} [options]
	 * @param {string} [options.endpoint] - 對答表所在的 S3 端點，例：https://tw-itembank-sandbox.s3.ap-east-2.amazonaws.com；不帶時依建置模式
	 * @returns {Promise<boolean>} 是否換上了遠端表
	 */
	async updateMatchTable({ endpoint } = {}) {
		const call = ++updateCalls
		const remoteTable = endpoint
			? [await api.getMatchTable({ endpoint })].find(isMatchTable)
			: [await api.getMatchTable()].find(isMatchTable) ||
				[await api.getMatchTable({ endpoint: ITEMBANK_ITEM_CLOUDFRONT_ENDPOINT })].find(isMatchTable)
		if (call !== updateCalls) {
			console.warn('answer formatter ignored a match table superseded by a later update')
			return false
		}
		if (!remoteTable) {
			console.warn('answer formatter failed to fetch match table, keeping the current one')
			return false
		}
		answerFormatter.matchTable = withDefaultVariantMatch(remoteTable)
		console.log(`answer formatter updated match table${endpoint ? ` from ${endpoint}` : ''}`)
		return true
	}
}

if (typeof window !== 'undefined' && window) {
	new Promise(async (resolve) => {
		await answerFormatter.updateMatchTable()
		resolve()
	})
	window[API_NAMESPACE] = answerFormatter
}
if (typeof module !== 'undefined' && module.exports) {
	module.exports = answerFormatter
}
