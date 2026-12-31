// 縮寫和完整寫法互通（isn’t＝is not，kb-1009347）：對答表的完整答案對答裡，同一列同時有縮寫和它的完整寫法時，
// 這一列由 contraction 開關管，其他列由完整答案對答（fullMatch）管。由程式依內容判斷，表上不用另外標記，編輯新增的列也會算進去。
// 縮寫結尾 → 完整寫法要有的字；「o'clock」「Teachers' Day」這類撇號不是縮寫
const EXPANSIONS = [
	[/n't$/i, /\b(?:not|cannot)\b/i],
	[/'re$/i, /\bare\b/i],
	[/'m$/i, /\bam\b/i],
	[/'ll$/i, /\b(?:will|shall)\b/i],
	[/'ve$/i, /\bhave\b/i],
	[/'d$/i, /\b(?:had|would)\b/i],
	[/'s$/i, /\b(?:is|has|us)\b/i]
]
const __words = text => `${text ?? ''}`.replace(/[’‘＇]/g, "'").split(/\s+/)
const __expansionsOf = text => __words(text).flatMap(word => EXPANSIONS.filter(([suffix]) => /^[A-Za-z]/.test(word) && suffix.test(word)).map(([, full]) => full))
const __isContracted = text => __expansionsOf(text).length > 0

/**
 * @description 這一列是不是縮寫和完整寫法互通。
 * @param {{ primeText?: string, matchText?: string[] }} rule
 * @returns {boolean}
 */
const isContraction = function ({ primeText = '', matchText = [] }) {
	const texts = [primeText, ...matchText]
	const full = texts.filter(text => !__isContracted(text))
	return texts.some(text => __expansionsOf(text).some(expansion => full.some(value => expansion.test(value))))
}

/**
 * @description 關掉縮寫互通時，一列拆成「縮寫」和「完整寫法」兩組，同一組裡仍互通（cannot＝can not、isn’t＝isn't）。
 * @param {object} rule - 對答表的一列
 * @returns {object[]}
 */
const splitContraction = function (rule) {
	const texts = [rule.primeText, ...rule.matchText]
	return [texts.filter(__isContracted), texts.filter(text => !__isContracted(text))]
		.filter(group => group.length > 1)
		.map(([primeText, ...matchText]) => ({ ...rule, primeText, matchText }))
}

module.exports = { isContraction, splitContraction }
