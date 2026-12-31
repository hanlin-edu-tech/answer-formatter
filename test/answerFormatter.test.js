/**
 * 同義詞表快照與格式化基準由 test/fixtures/generate.js 產生。
 * 遠端表更新或調整 formatter 後，重跑該腳本更新 fixture。
 * 讀 fixture 而非打遠端 API，測試才不會因遠端資料變動而無預警轉紅。
 */
jest.mock('../src/libs/api', () => ({
  getMatchTable: jest.fn(),
  judgeByLLM: jest.fn()
}))

const api = require('../src/libs/api')
const answerFormatter = require('../src/answerFormatter')
const formatters = require('../src/libs/formatters')
const { SUBJECT_CODES } = require('../src/libs/subjects')
const matchTable = require('./fixtures/matchTable.json')
const baseline = require('./fixtures/formatBaseline.json')
const latexKeys = require('./fixtures/latexKeys.json')

beforeAll(() => {
  answerFormatter.matchTable = matchTable
})

describe('answerFormatter', () => {
  describe('toStringFormatter', () => {
    it('should convert value to string', () => {
      expect(answerFormatter.format(123)).toContain('123')
    })
  })

  describe('fullwidthFormatter', () => {
    it('should convert fullwidth to halfwidth', () => {
      expect(answerFormatter.format('ＡｂＣ１２３')).toContain('AbC123')
    })
  })

  describe('synonymsFormatter', () => {
    it('should replace synonyms', () => {
      for (const { primeText, matchText } of matchTable.fullMatch) {
        expect(answerFormatter.format(matchText[0])).toBe(answerFormatter.format(primeText))
      }
    })
  })

  describe('latexFormatter', () => {
    it('should remove \\ and latex patterns', () => {
      expect(answerFormatter.format('\\ sss')).toBe('sss')
      expect(answerFormatter.format('{ }')).toBe('')
      expect(answerFormatter.format('₁₂₃')).toBe('_123')
    })

    it.each([
      ['\\frac {1}{2}', '1/2'],
      ['\\frac {1}{2}+\\frac {1}{3}', '1/2+1/3'],
      ['\\frac {\\frac {1}{2}}{3}', '1/2/3'],
      ['x^{2}', 'x^2'],
      ['x_{z}^{y}', 'x_z^y'],
      ['\\sqrt{2}', '√2'],
      ['\\sqrt[3]{8}', '^3√8'],
      ['\\left|x\\right|', '|x|'],
      ['\\left({1},{2}\\right)', '(1,2)'],
      ['\\left[x\\right]', '[x]'],
      ['\\overline{AB}', 'A\u0305B\u0305'],
      ['\\overrightarrow{AB}', 'A\u20D7B\u20D7'],
      ['\\underline{AB}', 'A\u0332B\u0332'],
      ['\\log_{2}8', 'log_(2)8'],
      ['\\sum_{1}^{n}', 'Σ_1^n'],
      ['\\text{甲級}', '甲級'],
      ['\\pi r^{2}', 'πr^2'],
      ['3\\times 4\\div 2', '3×4÷2']
    ])('線性化 %s 成 %s', (input, expected) => {
      expect(answerFormatter.format(input)).toBe(expected)
    })

    it('unicode 上標與下標轉成 ^ 與 _', () => {
      expect(answerFormatter.format('x²')).toBe('x^2')
      expect(answerFormatter.format('H₂O')).toBe('H_2O')
    })

    it('符號表的每個方程式鍵都能線性化成純文字', () => {
      // fixture 由 keyboardCodes.json 抽出，來源與擷取日期記在檔案裡。
      // 這裡只驗線性化本身，不經同義詞等後續 formatter（'x' 會被同義詞表換成 'false'）
      const latexFormatter = formatters.find(f => f.name === 'latexFormatter')
      const residue = []
      for (const key of latexKeys.keys) {
        const output = latexFormatter(key.input)
        if (output !== key.output || /[\\{}]/.test(output)) {
          residue.push(`${JSON.stringify(key.input)}: ${JSON.stringify(key.output)} -> ${JSON.stringify(output)}`)
        }
      }
      expect(residue).toEqual([])
      expect(latexKeys.keys.length).toBe(66)
    })
  })

  // kb-1007748：度數 ^{\circ}、兩位數上下標、\frac12 簡寫
  describe('LaTeX 轉一般寫法的三處修正', () => {
    it.each([
      ['120°', '120^{\\circ}'],
      ['-30°', '-30^{\\circ}'],
      ['(1,150°)', '(1,150^{\\circ})'],
      ['90°', '90^\\circ'],
      ['x¹⁰', 'x^{10}'],
      ['x²³', 'x^{23}'],
      ['x²3', 'x^{2}3'],
      ['x₁₀', 'x_{10}'],
      ['1/2', '\\frac12'],
      ['1/2', '\\frac{1}2'],
      ['1/2', '\\frac{1}{2}'],
      ['(x+1)/2', '\\frac{x+1}{2}']
    ])('學生 %s 應等於標準答案 %s', (student, standard) => {
      expect(answerFormatter.equals(student, standard, 'H-MA')).toBe(true)
    })

    it.each([
      ['12°', '120^{\\circ}'],
      ['x^2^3', 'x^{23}']
    ])('學生 %s 不應等於標準答案 %s', (student, standard) => {
      expect(answerFormatter.equals(student, standard, 'H-MA')).toBe(false)
    })

    it.each([
      ['120^{\\circ}', '120°'],
      ['120^ { \\circ }', '120°'],
      ['x¹⁰', 'x^10'],
      ['6×10²³', '6×10^23'],
      ['x²³4', 'x^(23)4'],
      ['C₆H₁₂O₆', 'C_6H_12O_6'],
      ['\\frac12', '1/2'],
      ['2\\frac12', '5/2']
    ])('%s 線性化成 %s', (input, expected) => {
      expect(answerFormatter.format(input)).toBe(expected)
    })
  })

  describe('方程式輸入與答案庫純文字答案的等價', () => {
    // 學生用方程式鍵輸入 vs 答案庫既有的純文字答案。這組案例是本功能的驗收指標：
    // 未做線性化前只有 2 組判定相等。
    it.each([
      ['\\frac {1}{2}', '1/2'],
      ['\\frac {3}{4}', '3/4'],
      ['x^{2}', 'x²'],
      ['\\sqrt{2}', '√2'],
      ['\\sqrt[3]{8}', '³√8'],
      ['\\left|-5\\right|', '|-5|'],
      ['\\left({3},{4}\\right)', '(3,4)'],
      ['3\\times 4', '3×4'],
      ['\\log_{2}8', 'log₂8'],
      ['\\pi r^{2}', 'πr²'],
      ['H_{2}O', 'H₂O'],
      ['\\Delta t', 'Δt'],
      // 合併符號表補上的方程式鍵（MathQuill 原生指令）
      ['\\nu \\tau \\Psi', 'ντΨ'],
      ['B\\odot ', 'B⊙'],
      ['B\\otimes ', 'B⊗'],
      ['\\nearrow \\searrow \\swarrow \\nwarrow ', '↗↘↙↖'],
      ['\\triangle ABC', '△ABC'],
      ['A\\cup B', 'A∪B'],
      ['A\\cap B', 'A∩B'],
      ['1+2+\\cdots +n', '1+2+⋯+n'],
      ['\\text{甲級}', '甲級'],
      ['\\text{面積為}\\frac {1}{2}\\times 底\\times 高', '面積為1/2×底×高']
    ])('%s 應等於 %s', (latexInput, plainAnswer) => {
      expect(answerFormatter.equals(latexInput, plainAnswer)).toBe(true)
    })

    // 上下劃線與箭頭會改變答案意義：線段 AB、向量 AB 都不等於 AB；
    // 同一種標記的不同寫法（MathQuill 補的空白、\\vec 與 \\overrightarrow）仍要相等
    it.each([
      ['\\overline{AB}', 'AB'],
      ['\\overrightarrow{AB}', 'AB'],
      ['\\vec{v}', 'v'],
      ['\\overline{AB}', '\\overrightarrow{AB}'],
      ['\\overline{AB}', '\\underline{AB}']
    ])('%s 不應等於 %s', (input, other) => {
      expect(answerFormatter.equals(input, other)).toBe(false)
    })
    it.each([
      ['\\overline{CD}', '\\overline {CD}'],
      ['\\vec{i}+2\\vec{j}', '\\overrightarrow{i}+2\\overrightarrow{j}'],
      ['\\bar{x}', '\\overline{x}']
    ])('%s 應等於 %s', (input, other) => {
      expect(answerFormatter.equals(input, other)).toBe(true)
    })

    // 純文字的大括號是集合符號，不能當 LaTeX 分組拆掉；MathQuill 打出的集合仍要對得上
    it('集合大括號保留', () => {
      expect(answerFormatter.equals('｛1，2｝', '1,2')).toBe(false)
      expect(answerFormatter.equals('｛1，2｝', '{1,2}')).toBe(true)
      expect(answerFormatter.equals('\\left\\{1,2\\right\\}', '｛1，2｝')).toBe(true)
      expect(answerFormatter.format('81\\%')).toBe('81%')
    })

    // 帶分數沒有共通寫法：'6又13分之6' 的中文數字念法無法由 LaTeX 機械推得，
    // 需要答案書寫規範才能處理（已於 sc-126464 請企劃確認）
    it.failing('帶分數與中文數字念法目前無法等價', () => {
      expect(answerFormatter.equals('6\\frac {6}{13}', '6又13分之6')).toBe(true)
    })

    // 攤平後大括號消失，根號、次方、分母蓋到哪裡要用括號保留；帶分數換算成假分數比數值
    // （kb-1004956 空根號、kb-1004948 帶分數、kb-1004958 範圍）
    it.each([
      ['\\sqrt{6+\\sqrt{2}}', '√(6+√2)'],
      ['\\frac{\\sqrt{14}+\\sqrt{2}}{2}', '(√14+√2)/2'],
      ['2^{n-1}', '2^(n-1)'],
      ['\\frac{5}{3x}', '5/(3x)'],
      ['\\frac{5x}{3}', '5x/3'],
      ['\\frac{1}{\\frac{2}{3}}', '1/(2/3)'],
      ['2\\frac{1}{3}', '7/3'],
      ['-1\\frac{3}{8}', '-11/8'],
      ['x^{2}\\frac{1}{3}', 'x^21/3'],
      ['2\\sqrt{ }7', '2√()7'],
      ['\\sqrt[3]{}18', '^3√()18'],
      ['\\sqrt{1}4', '√(1)4']
    ])('保留範圍：%s 線性化成 %s', (input, expected) => {
      expect(answerFormatter.format(input)).toBe(expected)
    })

    // kb-1008398：下標寫不寫大括號，化學式結晶水的點判出來要一樣；小數、上標維持加括號
    it.each([
      ['MgC_{2}O_{4}.2H_{2}O', 'MgC_2O_4.2H_2O'],
      ['KFe(SO_{4})_{2}.12H_{2}O', 'KFe(SO_4)_2.12H_2O'],
      ['x^{2}.5', 'x^(2).5'],
      ['x_{1}.5', 'x_(1).5']
    ])('下標後的點：%s 線性化成 %s', (input, expected) => {
      answerFormatter.matchTable = { fullMatch: [], partialMatch: [] }
      expect(answerFormatter.format(input)).toBe(expected)
      answerFormatter.matchTable = matchTable
    })

    // 點的寫法只在數學、自然開（kb-1005466），這裡照正式設定打開
    it.each([
      ['MgC_2O_4\\cdot2H_2O', 'MgC_{2}O_{4}.2H_{2}O'],
      ['MgC_2O_4\\cdot2H_2O', 'MgC_2O_{4}.2H_2O'],
      ['KFe\\left(SO_4\\right)_2\\cdot12H_2O', 'KFe(SO_{4})_{2}.12H_{2}O'],
      ['CuSO_4\\cdot5H_2O', 'CuSO_{4}.5H_{2}O'],
      ['MgC_2O_4\\cdot2H_2O', 'MgC_2O_4.2H_2O']
    ])('化學式結晶水的點：%s = %s', (answer, student) => {
      answerFormatter.matchTable = { fullMatch: [], partialMatch: [], formatters: { dotFormatter: true } }
      expect(answerFormatter.equals(answer, student)).toBe(true)
      answerFormatter.matchTable = matchTable
    })

    it.each([
      ['x^{2}3', 'x^{23}'],
      ['x^{2.5}', 'x^{2}.5'],
      ['3.14', '3·14'],
      ['x^{2.5}H', 'x^{2}.5H']
    ])('仍要分開：%s ≠ %s', (answer, student) => {
      answerFormatter.matchTable = { fullMatch: [], partialMatch: [], formatters: { dotFormatter: true } }
      expect(answerFormatter.equals(answer, student)).toBe(false)
      answerFormatter.matchTable = matchTable
    })

    it.each([
      ['2\\sqrt{ }7', '2\\sqrt{7}'],
      ['\\sqrt[3]{}18', '\\sqrt[3]{18}'],
      ['21/3', '2\\frac{1}{3}'],
      ['1\\frac{3}{12}', '\\frac{13}{12}'],
      ['\\sqrt{6+\\sqrt{2}}', '\\sqrt{6}+\\sqrt{2}'],
      ['\\frac{\\sqrt{14+\\sqrt{2}}}{2}', '\\frac{\\sqrt{14}+\\sqrt{2}}{2}'],
      ['x^{11-1}', 'x^{11}-1'],
      ['\\frac{5}{3x}', '\\frac{5}{3}x'],
      ['1+\\frac{\\sqrt{5}}{2}', '\\frac{1+\\sqrt{5}}{2}'],
      ['2^{2\\times3^{2\\times7}}', '2^2\\times3^2\\times7'],
      ['\\frac{\\sqrt{1}4+\\sqrt{2}}{2}', '\\frac{\\sqrt{14}+\\sqrt{2}}{2}']
    ])('範圍不同不相等：%s ≠ %s', (input, other) => {
      expect(answerFormatter.equals(input, other, { subject: '數學' })).toBe(false)
    })

    it.each([
      ['\\frac{\\sqrt{6}}{10}', '√6/10'],
      ['\\frac{5x}{3}', '5x/3'],
      ['\\frac{-1}{17}', '-1/17'],
      ['\\frac{1}{\\sqrt{2}}', '1/√2'],
      ['x^{-1}', 'x^-1'],
      ['x^{2}', 'x²'],
      ['\\frac{1+\\sqrt{5}}{2}', '(1+√5)/2'],
      ['\\sqrt{x+1}', '√(x+1)'],
      ['2\\frac{1}{3}', '\\frac{7}{3}'],
      ['3\\frac{3}{10}', '\\frac{33}{10}'],
      ['-1\\frac{3}{8}', '-\\frac{11}{8}']
    ])('範圍相同仍相等：%s = %s', (input, other) => {
      expect(answerFormatter.equals(input, other, { subject: '數學' })).toBe(true)
    })
  })

  describe('長短箭頭相容', () => {
    it.each([
      ['\\rightarrow', '\\longrightarrow', '→', '⟶'],
      ['\\leftarrow', '\\longleftarrow', '←', '⟵'],
      ['\\leftrightarrow', '\\longleftrightarrow', '↔', '⟷']
    ])('%s 與舊指令、長短字元皆相容', (command, oldCommand, arrow, oldArrow) => {
      for (const input of [command, oldCommand, arrow, oldArrow]) {
        expect(answerFormatter.linearizeLatex(input)).toBe(arrow)
        expect(answerFormatter.equals(input, command)).toBe(true)
        expect(answerFormatter.equals(command, input)).toBe(true)
        expect(answerFormatter.equals('A' + input + ' B', 'A' + arrow + 'B')).toBe(true)
      }
    })

    it('不同方向與向量標記仍不相等', () => {
      expect(answerFormatter.equals('→', '←')).toBe(false)
      expect(answerFormatter.equals('→', '↔')).toBe(false)
      expect(answerFormatter.equals('←', '↔')).toBe(false)
      expect(answerFormatter.equals('\\overrightarrow{AB}', 'AB')).toBe(false)
    })
  })

  describe('removeSpaceFormatter', () => {
    it('should remove spaces and control chars', () => {
      expect(answerFormatter.format(' 甲\u200B乙\t丙 ')).toBe('甲 乙 丙')
      expect(answerFormatter.format('3 cm')).toBe('3cm')
      expect(answerFormatter.format('x + 1')).toBe('x+1')
    })

    it('英文單字間保留一個空白', () => {
      expect(answerFormatter.format(' a  b\tc ')).toBe('a b c')
      expect(answerFormatter.equals('a part', 'apart')).toBe(false)
      expect(answerFormatter.equals('may be', 'maybe')).toBe(false)
      expect(answerFormatter.equals('I  am', 'I am')).toBe(true)
    })

    it('數學式字母間的空白同樣保留（刻意取捨：formatter 無法分辨英文句與算式）', () => {
      expect(answerFormatter.equals('x y', 'xy')).toBe(false)
      expect(answerFormatter.equals('\\sin x', 'sinx')).toBe(false)
      expect(answerFormatter.equals('\\sin x', 'sin x')).toBe(true)
    })

    // kb-1005161：標準答案字中有空白（題庫用 U+2009）時，先去空白才命中完整答案對答
    it('標準答案字中有空白時仍比得到同義詞', () => {
      expect(answerFormatter.equals('國道3號', '國道 3 號')).toBe(true)
      expect(answerFormatter.equals('國道 3 號', '國道 3 號')).toBe(true)
    })
  })

  describe('removeTailPeriodFormatter', () => {
    afterEach(() => {
      answerFormatter.matchTable = matchTable
    })

    it('should remove tail period', () => {
      expect(answerFormatter.format('abc。')).toContain('abc')
    })

    it('句尾帶句號仍命中同義詞', () => {
      // 曾排在 synonymsFormatter 之後：'七七事變。' 以原樣比對 fullMatch 而錯過，
      // '七七事變' 卻被換成 '盧溝橋事變'，兩者判不相等
      answerFormatter.matchTable = { fullMatch: [{ primeText: '盧溝橋事變', matchText: ['七七事變'] }], partialMatch: [] }
      expect(answerFormatter.equals('七七事變。', '七七事變')).toBe(true)
      expect(answerFormatter.format('七七事變。')).toBe('盧溝橋事變')
    })
  })

  describe('細項開關（sc-126462 設定表）', () => {
    const withSwitches = (formatters) => ({ fullMatch: [], partialMatch: [], formatters })

    afterEach(() => {
      answerFormatter.matchTable = matchTable
    })

    it('全形轉半形依類別各自開關', () => {
      answerFormatter.matchTable = withSwitches({ fullwidthBracket: false })
      expect(answerFormatter.equals('m／s', 'm/s')).toBe(false)
      expect(answerFormatter.equals('（丙）', '(丙)')).toBe(false)
      expect(answerFormatter.equals('１：２', '1:2')).toBe(true)
      expect(answerFormatter.equals('(4，8)', '(4,8)')).toBe(true)
      expect(answerFormatter.equals('ａ＝ｂ', 'a=b')).toBe(true)
    })

    it('其他全形符號由 fullwidthSymbol 開關控制並依科目套用（kb-1006379）', () => {
      answerFormatter.matchTable = withSwitches({})
      expect(answerFormatter.equals('ａ＋ｂ＝ｃ？', 'a+b=c?')).toBe(true)
      answerFormatter.matchTable = { ...withSwitches({}), subjects: { 國文: { formatters: { fullwidthSymbol: false } } } }
      expect(answerFormatter.equals('什麼？', '什麼?', { subject: '國文' })).toBe(false)
      expect(answerFormatter.equals('ＡＢ（１，２）', 'AB(1,2)', { subject: '國文' })).toBe(true)
      expect(answerFormatter.equals('什麼？', '什麼?', { subject: '數學' })).toBe(true)
    })

    it('fullwidthSymbol 關閉時全形句點仍當小數點（kb-1006379）', () => {
      answerFormatter.matchTable = withSwitches({ fullwidthSymbol: false, dotFormatter: true })
      expect(answerFormatter.equals('3．14', '3.14')).toBe(true)
      expect(answerFormatter.equals('Fe2O3．nH2O', 'Fe2O3·nH2O')).toBe(true)
    })

    it('斜線由 fullwidthSlash formatter 開關控制並依科目套用', () => {
      answerFormatter.matchTable = {
        ...withSwitches({}),
        subjects: {
          數學: { formatters: { fullwidthSlash: true } },
          自然: { formatters: { fullwidthSlash: true } },
          英文: { formatters: { fullwidthSlash: false } }
        }
      }
      for (const subject of ['數學', '自然']) {
        const options = { subject }
        expect(answerFormatter.equals('m／s／s', 'm/s/s', options)).toBe(true)
        const trace = answerFormatter.explain('m／s', options)
        expect(trace.steps.find(step => step.formatter === 'fullwidthFormatter').after).toBe('m/s')
      }
      expect(answerFormatter.equals('m／s', 'm/s', { subject: '英文' })).toBe(false)
      answerFormatter.matchTable = withSwitches({ fullwidthSlash: false })
      expect(answerFormatter.equals('m／s', 'm/s')).toBe(false)
    })

    it('程式預設保留數字與國字中間空白，英文字之間保留一個空白', () => {
      answerFormatter.matchTable = withSwitches({})
      expect(answerFormatter.format('  go  to ')).toBe('go to')
      expect(answerFormatter.format('1  2  3')).toBe('1 2 3')
      expect(answerFormatter.format('法   家')).toBe('法 家')
      expect(answerFormatter.format('3 公分')).toBe('3公分')
    })

    it('中間空白依兩側字元類別保留或去掉', () => {
      answerFormatter.matchTable = withSwitches({ keepDigitSpace: true, keepHanSpace: true, keepLatinSpace: false })
      expect(answerFormatter.format('1  2  3')).toBe('1 2 3')
      expect(answerFormatter.format('法   家')).toBe('法 家')
      expect(answerFormatter.format('go  to')).toBe('goto')
      // 兩側類別不同時一律去掉
      expect(answerFormatter.format('3 公分')).toBe('3公分')
    })

    it('開頭空白依第一個字的類別決定是否去掉', () => {
      answerFormatter.matchTable = withSwitches({ trimLeadingDigit: false })
      expect(answerFormatter.format('  123')).toBe('  123')
      expect(answerFormatter.format('  法家')).toBe('法家')
      expect(answerFormatter.format('  (丙)')).toBe('(丙)')
    })

    it('分科各自設定空白規則', () => {
      answerFormatter.matchTable = {
        ...withSwitches({ keepHanSpace: true }),
        subjects: { 國文: { formatters: { keepHanSpace: false } } }
      }
      expect(answerFormatter.equals('法 家', '法家')).toBe(false)
      expect(answerFormatter.equals('法 家', '法家', { subject: '國文' })).toBe(true)
    })

    it('表上字串走同一套空白規則：保留空白時表上的寫法也保留', () => {
      answerFormatter.matchTable = { ...withSwitches({ keepHanSpace: true }), fullMatch: [{ primeText: '第一次世界大戰', matchText: ['一 戰'] }] }
      expect(answerFormatter.format('一 戰')).toBe('第一次世界大戰')
      expect(answerFormatter.format('一戰')).toBe('一戰')
    })
  })

  describe('arrowFormatter 與不分大小寫', () => {
    afterEach(() => {
      answerFormatter.matchTable = matchTable
    })

    it('開啟不分大小寫時，排序答案的箭頭仍可有可無', () => {
      // caseFormatter 排在 arrowFormatter 之前，代號已轉成小寫
      answerFormatter.matchTable = { fullMatch: [], partialMatch: [], formatters: { caseFormatter: true } }
      expect(answerFormatter.equals('ABC', 'A→B→C')).toBe(true)
      expect(answerFormatter.equals('B⟶A', 'B → A')).toBe(true)
    })

    it('結尾有句號、代號是圈碼／地支／注音／羅馬數字時，箭頭也可有可無（kb-1007878）', () => {
      answerFormatter.matchTable = { fullMatch: [], partialMatch: [] }
      for (const [standard, student, expected] of [
        ['甲→乙→丙。', '甲乙丙', true],
        ['甲→乙→丙。', '甲→乙→丙', true],
        ['甲→乙→丙。', '甲乙丙。', true],
        ['甲→乙、丙→丁。', '甲乙、丙丁', true],
        ['①→②→③', '①②③', true],
        ['①②③', '①→②→③', true],
        ['子→丑', '子丑', true],
        ['ㄅ→ㄆ', 'ㄅㄆ', true],
        ['Ⅰ→Ⅱ', 'ⅠⅡ', true],
        ['①→ D', '①D', true],
        ['①→ D', 'D', false],
        ['①→②→③', '123', false],
        ['ㄅˇ→ㄆ', 'ㄅˇㄆ', false],
        ['左→右', '左右', false],
        ['甲→乙丙', '甲乙丙', false]
      ]) {
        expect([standard, student, answerFormatter.equals(standard, student)]).toEqual([standard, student, expected])
      }
      // 關掉句尾句號時句號留著，箭頭照樣拿掉
      answerFormatter.matchTable = { fullMatch: [], partialMatch: [], formatters: { removeTailPeriodFormatter: false } }
      expect(answerFormatter.format('甲→乙→丙。')).toBe('甲乙丙。')
      expect(answerFormatter.equals('甲→乙→丙。', '甲乙丙')).toBe(false)
    })
  })

  describe('codeBracketOptional（kb-1007879）', () => {
    afterEach(() => {
      answerFormatter.matchTable = matchTable
    })
    const table = (math = {}) => ({
      fullMatch: [],
      partialMatch: [],
      formatters: { codeBracketOptional: true },
      subjects: {
        國文: { formatters: { removeNumberingFormatter: true, outerBracketOptional: true } },
        數學: { formatters: { mathFactorOrder: true, ...math } },
        自然: { formatters: {} }
      }
    })

    it('整格都是帶括號的代號時拿掉代號的括號，箭頭、逗號、頓號保留', () => {
      answerFormatter.matchTable = table()
      const science = { subject: '自然' }
      for (const [input, output] of [
        ['(A)(B)', 'AB'],
        ['(甲)→(乙)', '甲乙'],
        ['(A),(B)', 'A,B'],
        ['(A)、(B)', 'A、B'],
        ['(子)(ㄅ)(Ⅰ)(ⅱ)', '子ㄅⅠⅱ'],
        ['(A)(B)。', 'AB'],
        ['(2)(3)', '23'],
        ['SO3(g)', 'SO3(g)'],
        ['焦耳(J)', '焦耳(J)'],
        ['2(3)', '2(3)'],
        ['(A)B', '(A)B'],
        ['(AB)', '(AB)'],
        ['(一)', '(一)'],
        ['①(A)', '①(A)']
      ]) {
        expect([input, answerFormatter.format(input, science)]).toEqual([input, output])
      }
    })

    it('數學科括號裡是數字時不拿，其他代號照拿', () => {
      answerFormatter.matchTable = table()
      const math = { subject: '數學', stem: '<p>因式分解</p>' }
      expect(answerFormatter.equals('(A)', 'A', math)).toBe(true)
      expect(answerFormatter.equals('(A)、(B)', 'A、B', math)).toBe(true)
      expect(answerFormatter.equals('(子)', '子', math)).toBe(true)
      expect(answerFormatter.equals('(2)(3)', '23', math)).toBe(false)
      expect(answerFormatter.equals('(2),(3)', '2,3', math)).toBe(false)
      // 數字括號留著，照樣走一組一組括號順序可互換
      expect(answerFormatter.equals('(2)(3)', '(3)(2)', math)).toBe(true)
      // 代號括號拿掉後不再換順序
      expect(answerFormatter.equals('(A)(B)', '(B)(A)', math)).toBe(false)
    })

    it('排在去題號之後：(3)(A) 先去題號，學生寫 A 維持判對', () => {
      answerFormatter.matchTable = table()
      expect(answerFormatter.equals('(3)(A)', 'A', { subject: '國文' })).toBe(true)
      expect(answerFormatter.equals('(小南海風景區)', '小南海風景區', { subject: '國文' })).toBe(true)
      const steps = answerFormatter.explain('(3)(A)', { subject: '國文' }).steps
      const changed = steps.filter(step => step.before !== step.after).map(step => step.formatter)
      expect(changed).toEqual(['removeNumberingFormatter', 'codeBracketOptional'])
    })

    it('沒勾的科目不拿', () => {
      answerFormatter.matchTable = { ...table(), subjects: { 自然: { formatters: { codeBracketOptional: false } } } }
      expect(answerFormatter.equals('(A)(B)', 'AB', { subject: '自然' })).toBe(false)
    })
  })

  describe('removeNumberingFormatter', () => {
    afterEach(() => {
      answerFormatter.matchTable = matchTable
    })

    it('預設關閉', () => {
      expect(answerFormatter.equals('①apple', 'apple')).toBe(false)
    })

    it('開啟後只刪開頭、後面還有內容的題號', () => {
      answerFormatter.matchTable = { fullMatch: [], partialMatch: [], formatters: { removeNumberingFormatter: true } }
      expect(answerFormatter.equals('①apple', 'apple')).toBe(true)
      expect(answerFormatter.equals('❷ apple', 'apple')).toBe(true)
      // 黑底圈號 11～20 在另一個 Unicode 區塊（⓫-⓴），和白底一樣支援到 20
      expect(answerFormatter.equals('⓫apple', 'apple')).toBe(true)
      expect(answerFormatter.equals('⓴ apple', 'apple')).toBe(true)
      expect(answerFormatter.equals('（１）apple', 'apple')).toBe(true)
      // kb-1006433：後面接國字、注音也刪，不限英文科
      expect(answerFormatter.equals('①法家', '法家')).toBe(true)
      expect(answerFormatter.equals('(2) 法家', '法家')).toBe(true)
      expect(answerFormatter.equals('③ㄅㄆ', 'ㄅㄆ')).toBe(true)
      // 題號本身就是答案時不刪，否則 ② 會等於 ③
      expect(answerFormatter.equals('②', '③')).toBe(false)
      expect(answerFormatter.equals('①④', '④')).toBe(false)
      expect(answerFormatter.equals('I (1) see', 'I see')).toBe(false)
      // 勾選記號、整串題號時，題號是答案的一部分
      expect(answerFormatter.equals('②ˇ', '①ˇ')).toBe(false)
      expect(answerFormatter.equals('①、②', '②')).toBe(false)
    })

    // kb-1007717 規則表：標準答案 → 對答用
    const format = (answer) => {
      answerFormatter.matchTable = { fullMatch: [], partialMatch: [], formatters: { removeNumberingFormatter: true } }
      return answerFormatter.format(answer)
    }

    it.each([
      // 1. 文字
      ['①予', '予'], ['(10)草聖', '草聖'], ['(１) family', 'family'],
      // 2. 數字
      ['(５)251007', '251007'], ['(１) 2701-6769', '2701-6769'], ['④1', '1'],
      // 3. 括號代號（最外層括號可有可無另由設定表決定）
      ['(１)(Ａ)', '(A)'],
      // 4. 書名號、引號
      ['(１)《尚書》', '《尚書》'], ['①「緘」', '「緘」'],
      // 5. ☑＋文字
      ['(１)☑否', '☑否'],
      // 6. 連續題號後接文字
      ['②❶緘', '緘'], ['（３）①碾', '碾']
    ])('刪：%s → %s', (answer, expected) => {
      expect(format(answer)).toBe(expected)
    })

    it.each([
      // a-1 只有一個題號
      '③', '①', '(1)',
      // a-2 整串只有題號，中間只有分隔號、箭頭或空白
      '①④', '②④③①', '❶❷❶❶❷❷', '③、④、⑦', '⑥→⑤→④→②→①→③', '①＞④＞②＞③', '①和②', '① ②', '①、',
      // b 後面還有題號
      '⑤④甲丁③②乙丙①', '①emotion/②memory', '①降低、②增加',
      // c 每個字都是勾選記號
      '②ˇ', '①ˇ', '③╳', '①X', '①O', '①x', '①✓', '①○', '①×',
      // d 箭頭開頭
      '①→B', '①->D',
      // 題號範圍外：⑴、(一)、➊、(100) 以上、(0)
      '⑴apple', '(一)apple', '➊apple', '(100)apple', '(0)apple',
      // 不在開頭
      'I(1)see'
    ])('不刪：%s', (answer) => {
      const expected = (() => {
        answerFormatter.matchTable = { fullMatch: [], partialMatch: [], formatters: { removeNumberingFormatter: false } }
        return answerFormatter.format(answer)
      })()
      expect(format(answer)).toBe(expected)
    })

    it('題號寫錯也判對，例外的題號寫錯判錯', () => {
      answerFormatter.matchTable = { fullMatch: [], partialMatch: [], formatters: { removeNumberingFormatter: true } }
      expect(answerFormatter.equals('②❶緘', '緘')).toBe(true)
      expect(answerFormatter.equals('(１)《尚書》', '《尚書》')).toBe(true)
      expect(answerFormatter.equals('②ˇ', '②ˇ')).toBe(true)
      expect(answerFormatter.equals('②ˇ', '①ˇ')).toBe(false)
      expect(answerFormatter.equals('①X', '②X')).toBe(false)
      expect(answerFormatter.equals('①→B', '②→B')).toBe(false)
      expect(answerFormatter.equals('⑤④甲丁③②乙丙①', '⑤④甲丁③②乙丙②')).toBe(false)
    })
  })

  describe('numberFormatter', () => {
    afterEach(() => {
      answerFormatter.matchTable = matchTable
    })

    it('預設關閉，數字逗號照原樣比對', () => {
      expect(answerFormatter.equals('12,345,678', '12345678')).toBe(false)
    })

    it('開啟後只刪千分位逗號', () => {
      answerFormatter.matchTable = { fullMatch: [], partialMatch: [], formatters: { numberFormatter: true } }
      expect(answerFormatter.equals('12，345‚678', '12345678')).toBe(true)
      expect(answerFormatter.equals('1,234', '1234')).toBe(true)
      // 座標、數列的逗號後面不是恰好 3 位數字，保留
      expect(answerFormatter.equals('(4,8)', '(48)')).toBe(false)
      expect(answerFormatter.equals('1,23', '123')).toBe(false)
      expect(answerFormatter.equals('1,2345', '12345')).toBe(false)
    })

    it.each([
      ['(45,400)', '(45400)', false],
      ['(45,400)', '(45，400)', true],
      ['(45,400)', '(45, 400)', true],
      ['（675，175）', '（675175）', false],
      ['(-2,100)', '(-2100)', false],
      ['（－329，－163，333）', '（－329－163333）', false],
      ['[6，120°]', '[6120°]', false],
      ['[6，120度]', '[6120度]', false],
      ['(1.5,250)', '(1.5250)', false],
      ['A(45,400)', 'A(45400)', false],
      ['(1,234)', '(1234)', false],
      ['（新臺幣 1,609 億餘元）', '（新臺幣 1609 億餘元）', true],
      ['12,345', '12345', true],
      ['12,345 (3,000)', '12345 (3,000)', true]
    ])('座標、區間裡的逗號不當千分位（kb-1007592）：%s 對 %s → %s', (standard, student, expected) => {
      answerFormatter.matchTable = { fullMatch: [], partialMatch: [], formatters: { numberFormatter: true } }
      expect(answerFormatter.equals(standard, student)).toBe(expected)
    })

    // 國文、英文、社會兩條都勾：去逗號不能先把座標的逗號刪掉，讓最外層括號那條連括號一起去掉
    it.each([
      ['（45，400）', '45400', false],
      ['（45，400）', '(45400)', false],
      ['（45，400）', '(45,400)', true],
      ['（4，3）', '4,3', false],
      ['（4，3）', '(4,3)', true],
      ['42,000 元', '42000元', true]
    ])('去逗號和最外層括號可有可無同時開啟（kb-1007589）：%s 對 %s → %s', (standard, student, expected) => {
      answerFormatter.matchTable = { fullMatch: [], partialMatch: [], subjects: { 社會: { formatters: { numberFormatter: true, outerBracketOptional: true } } } }
      expect(answerFormatter.equals(standard, student, { subject: '社會' })).toBe(expected)
    })

    it.each([
      ['\\left(10，100\\pi ，\\frac{\\pi }{6}\\right)', '(10100π, π/6)', false],
      ['\\left(10，100\\pi ，\\frac{\\pi }{6}\\right)', '\\left(10100\\pi，\\frac{\\pi}{6}\\right)', false],
      ['\\left(10，100\\pi ，\\frac{\\pi }{6}\\right)', '\\left(10，100\\pi ，\\frac{\\pi }{6}\\right)', true],
      ['\\left(10，100\\pi ，\\frac{\\pi }{6}\\right)', '(10, 100π, π/6)', true],
      ['\\left(10,100\\pi,\\frac{1}{6}\\pi\\right)', '(10100π, 1/6π)', false],
      ['\\left(\\frac{1}{5},120\\pi,\\frac{\\pi}{6}\\right)', '(1/5120π, π/6)', false],
      ['(1/2,500)', '(1/2500)', false],
      ['(2,300√2)', '(2300√2)', false]
    ])('含 π、分數、根號的序組，逗號不當千分位（kb-1007688）：%s 對 %s → %s', (standard, student, expected) => {
      answerFormatter.matchTable = { fullMatch: [], partialMatch: [], formatters: { numberFormatter: true } }
      expect(answerFormatter.equals(standard, student)).toBe(expected)
    })

    it('可只對特定科目開啟', () => {
      answerFormatter.matchTable = { fullMatch: [], partialMatch: [], subjects: { 社會: { formatters: { numberFormatter: true } } } }
      expect(answerFormatter.equals('12,345', '12345', { subject: '社會' })).toBe(true)
      expect(answerFormatter.equals('12,345', '12345')).toBe(false)
    })
  })

  describe('chineseNumeralFormatter（kb-1005578）', () => {
    afterEach(() => {
      answerFormatter.matchTable = matchTable
    })
    const on = { fullMatch: [], partialMatch: [], formatters: { chineseNumeralFormatter: true } }

    it('預設關閉，數字和國字不互通', () => {
      answerFormatter.matchTable = { fullMatch: [], partialMatch: [] }
      expect(answerFormatter.equals('24', '二十四')).toBe(false)
    })

    it('開啟後兩個方向都互通', () => {
      answerFormatter.matchTable = on
      for (const [number, chinese] of [['24', '二十四'], ['27500', '二萬七千五百'], ['2500', '二千五百'], ['17500', '一萬七千五百'], ['16500', '一萬六千五百']]) {
        expect(answerFormatter.equals(number, chinese)).toBe(true)
        expect(answerFormatter.equals(chinese, number)).toBe(true)
      }
      expect(answerFormatter.equals('24', '二十五')).toBe(false)
    })

    it('認得兩、零、廿、大寫、省略單位、單獨一個數字、負數、小數、分數', () => {
      answerFormatter.matchTable = on
      const cases = [['2500', '兩千五百'], ['2500', '兩千五'], ['15000', '一萬五'], ['1005', '一千零五'], ['10500', '一萬零五百'],
        ['15', '十五'], ['25', '廿五'], ['12000', '壹萬貳仟'], ['7', '七'], ['2', '兩'], ['0', '零'], ['0.044', '零點零四四'],
        ['-20', '負二十'], ['3.14', '三點一四'], ['\\frac{1}{2}', '二分之一'], ['1/2', '二分之一'], ['-2/3', '負三分之二'], ['1', 'ㄧ'], ['1000', 'ㄧ千']]
      for (const [number, chinese] of cases) expect([number, chinese, answerFormatter.equals(number, chinese)]).toEqual([number, chinese, true])
    })

    it('阿拉伯數字配單位也轉，和國字寫法互通', () => {
      answerFormatter.matchTable = on
      const cases = [['5萬', '五萬'], ['5萬', '50000'], ['3億', '三億'], ['25萬', '二十五萬'], ['2萬5千', '25000'], ['2萬5000', '兩萬五千'],
        ['2千5百', '2500'], ['1萬5', '一萬五'], ['負5萬', '-50000']]
      for (const [left, right] of cases) expect([left, right, answerFormatter.equals(left, right)]).toEqual([left, right, true])
      // 沒有單位的阿拉伯數字、超過 4 位或 0 開頭的段、小數配萬（2.75萬）不轉
      for (const text of ['25', '05萬', '12000萬', '2.75萬', '5萬5萬']) expect(answerFormatter.format(text)).toBe(text)
      expect(answerFormatter.equals('5萬人', '50000人')).toBe(false)
    })

    it('逐位唸的寫法不轉（kb-1008640）', () => {
      answerFormatter.matchTable = on
      for (const [number, chinese] of [['228', '二二八'], ['2026', '二〇二六'], ['528', '五二八'], ['60', '陸零'], ['17.0003', '一七點零零零三']]) {
        expect([number, chinese, answerFormatter.equals(number, chinese)]).toEqual([number, chinese, false])
      }
      expect(answerFormatter.equals('十七點零零零三', '一七點零零零三')).toBe(false)
    })

    it('題幹或大題說明有「讀作」「怎麼讀」「國字」時不轉（kb-1008640）', () => {
      answerFormatter.matchTable = on
      for (const question of [{ stem: '<p>2 疊是（ ）元。怎麼讀？讀作（ ）元。</p>' }, { stem: '<p>「15732864」<span>怎麼</span>讀？（ ）</p>' }, { preamble: '讀讀看，用國字寫出來。' }]) {
        expect([question, answerFormatter.equals('二萬', '20000', question)]).toEqual([question, false])
        expect(answerFormatter.equals('二萬', '二萬', question)).toBe(true)
        expect(answerFormatter.format('二萬', question)).toBe('二萬')
      }
      // 沒帶題目文字、或題目沒有這幾個詞時照常互通
      expect(answerFormatter.equals('二萬', '20000')).toBe(true)
      expect(answerFormatter.equals('70000', '七萬', { stem: '「71083」中，7 表示（ ）' })).toBe(true)
      // 呼叫端不能直接指定結果，只能傳題目文字
      expect(answerFormatter.equals('二萬', '20000', { reading: true })).toBe(true)
    })

    it('含其他字或寫法不完整時不轉', () => {
      answerFormatter.matchTable = on
      for (const [standard, answer] of [['三心二意', '3心2意'], ['30:7', '三十：七'], ['24小時', '二十四小時'], ['0.5', '二分之一']]) {
        expect([standard, answer, answerFormatter.equals(standard, answer)]).toEqual([standard, answer, false])
      }
      for (const text of ['十十', '萬一', '零五', '百', '千萬', '萬', '點五']) expect(answerFormatter.format(text)).toBe(text)
    })

    it('多個答案拆段後各段分別轉', () => {
      answerFormatter.matchTable = { ...on, formatters: { ...on.formatters, answerOrder: true } }
      expect(answerFormatter.equals('24、30', '三十、二十四')).toBe(true)
    })

    it('排在對答表之前，逐字替換「二 → 2」不會把二十四拆成 2十4；表上的字串不轉', () => {
      answerFormatter.matchTable = { ...on, partialMatch: [{ primeText: '2', matchText: ['二'] }, { primeText: '4', matchText: ['四'] }] }
      expect(answerFormatter.equals('24', '二十四')).toBe(true)
      expect(answerFormatter.format('二心')).toBe('2心')
    })

    it('可只對特定科目開啟', () => {
      answerFormatter.matchTable = { fullMatch: [], partialMatch: [], subjects: { 數學: { formatters: { chineseNumeralFormatter: true } } } }
      expect(answerFormatter.equals('24', '二十四', { subject: '數學' })).toBe(true)
      expect(answerFormatter.equals('24', '二十四', { subject: '國文' })).toBe(false)
    })
  })

  describe('知識向度限定（kb-1009347）', () => {
    const table = {
      fullMatch: [{ primeText: 'is not', matchText: ['isn’t', "isn't"] }, { primeText: '大韓民國', matchText: ['韓國'] }],
      partialMatch: [{ primeText: "'", matchText: ['’'] }, { primeText: 'km', matchText: ['公里'] }],
      ruleSubjects: ['EN', 'MA'],
      subjects: { 數學: { formatters: { chineseNumeralFormatter: true } }, 英文: { formatters: {} } },
      dimensionLimits: [{ subject: 'J-EN', dimension: 'E-1-14-1' }, { subject: 'E-MA', dimension: 'M-07-06' }, { subject: 'E-MA', dimension: 'M-07-01-02-01' }]
    }
    beforeEach(() => { answerFormatter.matchTable = table })
    afterAll(() => { answerFormatter.matchTable = matchTable })

    it('命中時不套用完整答案對答：附加問句的縮寫不能展開', () => {
      const tag = { subject: ['J-EN'], dimension: 'E-1-14-1' }
      expect(answerFormatter.equals('isn’t', 'is not', tag)).toBe(false)
      expect(answerFormatter.equals('is not', 'isn’t', tag)).toBe(false)
      // 撇號寫法不同仍靠部分答案對答互通
      expect(answerFormatter.equals('isn’t', "isn't", tag)).toBe(true)
      // 沒命中時照舊展開
      expect(answerFormatter.equals('isn’t', 'is not', { subject: ['J-EN'], dimension: 'E-1-13-1' })).toBe(true)
      expect(answerFormatter.equals('isn’t', 'is not', { subject: ['J-EN'] })).toBe(true)
    })

    it('命中時數字和國字不互通，部分答案對答照常', () => {
      const tag = { subject: 'E-MA', dimension: 'M-07-01-02-01' }
      expect(answerFormatter.equals('2030000', '203萬', tag)).toBe(false)
      expect(answerFormatter.equals('二萬', '20000', tag)).toBe(false)
      expect(answerFormatter.equals('2030000', '2030000', tag)).toBe(true)
      expect(answerFormatter.equals('7.8km', '7.8公里', tag)).toBe(true)
      expect(answerFormatter.equals('2030000', '203萬', { subject: 'E-MA', dimension: 'M-07-01-03-01' })).toBe(true)
    })

    it('表上寫哪一層就包含底下各層', () => {
      for (const dimension of ['M-07-06', 'M-07-06-01-03']) {
        expect([dimension, answerFormatter.equals('2', '二', { subject: 'E-MA', dimension })]).toEqual([dimension, false])
      }
      for (const dimension of ['M-07-061', 'M-07-0', 'M-07']) {
        expect([dimension, answerFormatter.equals('2', '二', { subject: 'E-MA', dimension })]).toEqual([dimension, true])
      }
    })

    it('科目要用總庫代碼對上；題目有多個科目或多個知識向度時任一對上就算', () => {
      expect(answerFormatter.equals('2', '二', { subject: 'J-MA', dimension: 'M-07-06' })).toBe(true)
      expect(answerFormatter.equals('2', '二', { subject: '數學', dimension: 'M-07-06' })).toBe(true)
      expect(answerFormatter.equals('2', '二', { subject: ['E-NA', 'E-MA'], dimension: 'M-07-06' })).toBe(false)
      expect(answerFormatter.equals('2', '二', { subject: 'E-MA', dimension: 'M-01-01;M-07-06-01-03' })).toBe(false)
      expect(answerFormatter.equals('2', '二', { subject: 'E-MA', dimension: ['M-01-01', 'M-07-06'] })).toBe(false)
    })

    it('表上沒有清單（舊的表）或沒帶知識向度時判定不變', () => {
      answerFormatter.matchTable = { ...table, dimensionLimits: undefined }
      expect(answerFormatter.equals('isn’t', 'is not', { subject: 'J-EN', dimension: 'E-1-14-1' })).toBe(true)
      answerFormatter.matchTable = table
      expect(answerFormatter.equals('2', '二', { subject: 'E-MA' })).toBe(true)
    })

    it('explain() 回報命中的那一列', () => {
      expect(answerFormatter.explain('203萬', { subject: 'E-MA', dimension: 'M-07-01-02-01-02' }).dimensionLimit).toEqual({ subject: 'E-MA', dimension: 'M-07-01-02-01' })
      expect(answerFormatter.explain('203萬', { subject: 'E-MA', dimension: 'M-10-01' }).dimensionLimit).toBe(null)
      expect(answerFormatter.explain('203萬', { subject: 'E-MA', dimension: 'M-07-01-02-01' }).fullMatch).toBe(null)
    })
  })

  describe('依知識向度取消規則（kb-1009347）', () => {
    const E_MA = (...years) => years.map(initiationYear => ({ subjectId: 'E-MA', initiationYear }))
    const table = {
      fullMatch: [
        { primeText: 'is not', matchText: ['isn’t', "isn't"] },
        { primeText: 'cannot', matchText: ['can not', 'can’t', "can't"] },
        { primeText: 'It is', matchText: ['It’s', "It's"] },
        { primeText: 'traveled', matchText: ['travelled'] },
        { primeText: 'five o’clock', matchText: ['5 o’clock'] }
      ],
      partialMatch: [{ primeText: "'", matchText: ['’'] }, { primeText: 'km', matchText: ['公里'] }],
      variantMatch: [{ primeText: '臺', matchText: ['台'] }],
      ruleSubjects: ['EN', 'MA'],
      subjects: {
        MA: { formatters: { chineseNumeralFormatter: true, keepDigitSpace: false, expressionOrder: true } },
        EN: { formatters: { keepLatinSpace: true } }
      }
    }
    const use = (...dimensionRules) => { answerFormatter.matchTable = { ...table, dimensionRules } }
    const rule = (dimension, years, subject = 'E-MA') => ({ subject, dimension, years })
    const math = (dimension, curricula, more) => ({ subject: ['E-MA'], stem: '<p>計算</p>', dimension, curricula, ...more })
    const english = { subject: ['J-EN'], dimension: 'E-1-14-1', curricula: [{ subjectId: 'J-EN', initiationYear: 110 }] }
    const useEnglish = (...disabled) => use(rule('E-1-14-1', { 110: disabled }, 'J-EN'))
    afterAll(() => { answerFormatter.matchTable = matchTable })

    it('帶分數和假分數互通：取消後 2⅓ 只收帶分數，其他 LaTeX 寫法照常', () => {
      use(rule('M-07-06', { 110: ['mixedFraction'] }))
      const tag = math('M-07-06', E_MA(110))
      const mixed = '2\\frac{1}{3}'
      expect(answerFormatter.equals(mixed, '\\frac{7}{3}', math('M-09-07', E_MA(110)))).toBe(true)
      for (const answer of ['\\frac{7}{3}', '7/3', '21/3', '\\frac{21}{3}', '\\frac{1}{3}2']) {
        expect([answer, answerFormatter.equals(mixed, answer, tag)]).toEqual([answer, false])
      }
      expect(answerFormatter.equals('\\frac{7}{3}', mixed, tag)).toBe(false)
      expect(answerFormatter.equals(mixed, '2 \\frac{1}{3}', tag)).toBe(true)
      expect(answerFormatter.equals(mixed, '2\\dfrac13', tag)).toBe(true)
      expect(answerFormatter.equals('-' + mixed, '-\\frac{7}{3}', tag)).toBe(false)
      expect(answerFormatter.equals('\\frac{7}{3}', '7/3', tag)).toBe(true)
      expect(answerFormatter.equals('3', '三', tag)).toBe(true)
    })

    it('縮寫和完整寫法互通：取消後只關縮寫和完整寫法之間，其他完整答案對答照常', () => {
      useEnglish('contraction')
      for (const [a, b, expected] of [['isn’t', 'is not', false], ['is not', "isn't", false], ['It’s', 'It is', false], ['can’t', 'cannot', false],
        ['isn’t', "isn't", true], ['cannot', 'can not', true], ['traveled', 'travelled', true], ['five o’clock', '5 o’clock', true]]) {
        expect([a, b, answerFormatter.equals(a, b, english)]).toEqual([a, b, expected])
      }
      expect(answerFormatter.equals('isn’t', 'is not', { ...english, dimension: 'E-1-13-1' })).toBe(true)
    })

    it('三張對答表各自取消；完整答案對答不含縮寫', () => {
      useEnglish('fullMatch')
      expect(answerFormatter.equals('traveled', 'travelled', english)).toBe(false)
      expect(answerFormatter.equals('isn’t', 'is not', english)).toBe(true)
      useEnglish('fullMatch', 'contraction')
      expect(answerFormatter.equals('isn’t', 'is not', english)).toBe(false)
      expect(answerFormatter.equals('cannot', 'can not', english)).toBe(false)
      useEnglish('partialMatch')
      expect(answerFormatter.equals('3km', '3公里', english)).toBe(false)
      useEnglish('variantMatch')
      expect(answerFormatter.equals('臺北', '台北', english)).toBe(false)
      expect(answerFormatter.equals('臺北', '台北', { subject: 'J-EN' })).toBe(true)
    })

    it('一般規則用設定表的規則ID；「中間會去空白」取消後保留空白；不認得的代號略過', () => {
      const tag = math('M-07-06', E_MA(110))
      for (const [id, a, b] of [['removeDigitSpace', '123', '1 2 3'], ['chineseNumeralFormatter', '24', '二十四'], ['expressionOrder', 'x+3', '3+x'], ['fullwidthAlnum', '1：2', '1:2']]) {
        use(rule('M-07-06', { 110: ['已停用的規則'] }))
        expect([id, answerFormatter.equals(a, b, tag)]).toEqual([id, true])
        use(rule('M-07-06', { 110: [id] }))
        expect([id, answerFormatter.equals(a, b, tag)]).toEqual([id, false])
      }
    })

    it('下層優先：下層有設定用下層的，沒設定（null 或沒列）用上層的', () => {
      use(rule('M-07-06', { 110: ['chineseNumeralFormatter'] }), rule('M-07-06-01', { 110: [] }), rule('M-07-06-02', { 110: null }))
      for (const [dimension, expected] of [['M-07-06', false], ['M-07-06-01', true], ['M-07-06-01-03', true], ['M-07-06-02', false], ['M-07-06-03', false], ['M-07-061', true], ['M-07', true]]) {
        expect([dimension, answerFormatter.equals('24', '二十四', math(dimension, E_MA(110)))]).toEqual([dimension, expected])
      }
    })

    it('多個知識向度：任一個取消就不套用', () => {
      use(rule('M-07-06', { 110: ['mixedFraction'] }), rule('M-07-01', { 110: ['chineseNumeralFormatter'] }))
      const tag = math('M-07-06;M-07-01;M-01-01', E_MA(110))
      expect(answerFormatter.explain('2', tag).disabledRules).toEqual(['chineseNumeralFormatter', 'mixedFraction'])
    })

    it('多個學程：結果相同才套用，不同時照科目規則；沒有這個代碼的學程不算', () => {
      use(rule('M-07-06', { 107: null, 108: ['mixedFraction', 'chineseNumeralFormatter'], 109: ['chineseNumeralFormatter', 'mixedFraction'], 110: ['mixedFraction'] }))
      const disabled = (curricula, more) => answerFormatter.explain('2', math('M-07-06', curricula, more)).disabledRules
      const both = ['chineseNumeralFormatter', 'mixedFraction']
      expect(disabled(E_MA(108, 109))).toEqual(both)
      expect(disabled(E_MA(108, 110))).toEqual([])
      expect(disabled(E_MA(107, 108))).toEqual([])
      expect(disabled(E_MA(100, 108))).toEqual(both)
      expect(disabled([{ subjectId: 'E-NA', initiationYear: 108 }])).toEqual([])
      // 產品傳了學生的學程就只看那一個；不完整時當成沒傳
      expect(disabled(E_MA(107, 108), { userCurriculum: { subjectId: 'E-MA', initiationYear: 110 } })).toEqual(['mixedFraction'])
      expect(disabled(E_MA(108, 109), { userCurriculum: { subjectId: '', initiationYear: 0 } })).toEqual(both)
      // 沒帶學程、資料不齊
      expect(disabled(undefined)).toEqual([])
      expect(disabled([null, {}])).toEqual([])
    })

    it('有 dimensionRules 時不看舊格式 dimensionLimits', () => {
      answerFormatter.matchTable = { ...table, dimensionLimits: [{ subject: 'E-MA', dimension: 'M-07-06' }], dimensionRules: [] }
      expect(answerFormatter.equals('24', '二十四', math('M-07-06', E_MA(110)))).toBe(true)
    })
  })

  describe('phoneticFormatter', () => {
    it('should transform phonetic symbols', () => {
      expect(answerFormatter.format('ˉㄅ')).toBe('ㄅ')
    })
  })

  describe('equals', () => {
    it('should compare formatted answers correctly', () => {
      expect(answerFormatter.equals('台灣', '臺灣')).toBe(true)
      expect(answerFormatter.equals('O', 'true')).toBe(true)
      expect(answerFormatter.equals('╳', 'false')).toBe(true)
      expect(answerFormatter.equals('《test》', 'test')).toBe(true)
      expect(answerFormatter.equals('〈本紀〉', '本紀')).toBe(true)
      expect(answerFormatter.equals('啓', '啟')).toBe(true)
      expect(answerFormatter.equals('姊', '姐')).toBe(true)
      expect(answerFormatter.equals('污', '汙')).toBe(true)
      expect(answerFormatter.equals('砂', '沙')).toBe(true)
      expect(answerFormatter.equals('1，234', '1,234')).toBe(true)
      expect(answerFormatter.equals('1‚234', '1,234')).toBe(true)
      expect(answerFormatter.equals('a,bcd', 'a,bcd')).toBe(true)
      expect(answerFormatter.equals('’', "'")).toBe(true)
      expect(answerFormatter.equals('＝', '=')).toBe(true)
    })

    it('should treat latex-escaped answer as its plain form', () => {
      expect(answerFormatter.equals('\\ x', 'x')).toBe(true)
    })
  })
})

describe('formatter 順序迴歸', () => {
  it('formatter 順序與基準一致', () => {
    // 順序一變，下方全表比對的失敗清單就是受影響的規則
    expect(formatters.map(f => f.name)).toEqual(baseline.formatterOrder)
  })

  it('全表格式化結果與基準一致', () => {
    const drifted = []
    for (const entry of baseline.entries) {
      let output = null
      try {
        output = answerFormatter.format(entry.input)
      } catch (err) {
        output = `<throw: ${err.message}>`
      }
      if (output !== entry.output) {
        drifted.push(`[${entry.kind}] ${JSON.stringify(entry.input)}: ${JSON.stringify(entry.output)} -> ${JSON.stringify(output)}`)
      }
    }
    expect(drifted).toEqual([])
  })

  it('同義詞規則生效數不低於基準', () => {
    const effective = baseline.entries.filter(entry => {
      if (entry.input === entry.primeText) return false
      return answerFormatter.format(entry.input) === answerFormatter.format(entry.primeText)
    }).length
    const baselineEffective = baseline.entries.filter(e => e.input !== e.primeText && e.equalsPrime === true).length
    expect(effective).toBeGreaterThanOrEqual(baselineEffective)
  })
})

describe('fullMatch 的 primeText 與 matchText 判定一致', () => {
  // 曾經的缺陷（sc-118976）：fullMatch 命中時直接 return primeText，跳過 partialMatch
  // 與排在 synonymsFormatter 之前的 formatter，兩條路徑因此分岔：
  //   format('一戰')           -> '第一次世界大戰'（fullMatch return，未經 partialMatch）
  //   format('第一次世界大戰') -> '第ㄧ次世界大戰'（走 partialMatch，漢字一被換成注音ㄧ）
  // 結果是答同義詞的學生會被判錯。修正後兩路一致，失效群組須維持 0。
  const BROKEN_GROUP_COUNT = 0

  const brokenGroups = () => {
    const groups = []
    for (const { primeText = '', matchText = [] } of matchTable.fullMatch || []) {
      if (matchText.some(text => !answerFormatter.equals(text, primeText))) {
        groups.push(primeText)
      }
    }
    return groups
  }

  it('規則失效的群組數未增加', () => {
    expect(brokenGroups().length).toBeLessThanOrEqual(BROKEN_GROUP_COUNT)
  })

  it('fullMatch 的每個 matchText 都應與其 primeText 判定相等', () => {
    expect(brokenGroups()).toEqual([])
  })
})

describe('字中多打空白仍能命中同義詞', () => {
  // removeSpaceFormatter 曾排在 synonymsFormatter 之後：'一 戰' 以原樣進同義詞比對，
  // 比不到 matchText '一戰'，去空白後已錯過同義詞階段而被判錯。
  // 英文字母間的空白有意義，不在此列
  afterEach(() => {
    answerFormatter.matchTable = matchTable
  })

  it('fullMatch 每個寫法字中插入空白後仍與原寫法相等', () => {
    answerFormatter.matchTable = {
      ...matchTable,
      formatters: { keepDigitSpace: false, keepHanSpace: false }
    }
    const broken = []
    for (const { matchText = [] } of matchTable.fullMatch || []) {
      for (const text of matchText) {
        if (text.length < 2 || /\s/.test(text) || /^[A-Za-z]{2}/.test(text)) continue
        const spaced = `${text[0]} ${text.slice(1)}`
        if (!answerFormatter.equals(text, spaced)) broken.push(spaced)
      }
    }
    expect(broken).toEqual([])
  })

  it('表上含空白的寫法仍命中 fullMatch', () => {
    answerFormatter.matchTable = {
      fullMatch: [{ primeText: '蔣渭水高速公路', matchText: ['Freeway No. 5'] }],
      partialMatch: []
    }
    expect(answerFormatter.format('Freeway No. 5')).toBe('蔣渭水高速公路')
    expect(answerFormatter.format('Freeway  No.5')).toBe('蔣渭水高速公路')
    expect(answerFormatter.format('FreewayNo.5')).toBe('FreewayNo.5')
  })

  it('英文單字間去空白後不會跨字觸發 partialMatch', () => {
    answerFormatter.matchTable = {
      fullMatch: [],
      partialMatch: [{ primeText: '人工智慧', matchText: ['AI'] }]
    }
    expect(answerFormatter.format('SEA IS')).toBe('SEA IS')
  })

  it('含空白的 primeText 仍觸發 partialMatch 撞上 fullMatch 時的還原', () => {
    answerFormatter.matchTable = {
      fullMatch: [{ primeText: 'He is not', matchText: ["He isn't"] }],
      partialMatch: [{ primeText: 'He is not', matchText: ['He aint'] }]
    }
    expect(answerFormatter.format('He aint')).toBe('He aint')
  })
})

describe('deepEquals 的 LLM 判斷為 opt-in', () => {
  beforeEach(() => {
    api.judgeByLLM.mockReset()
    answerFormatter.enableLLM(false)
  })

  afterAll(() => {
    answerFormatter.enableLLM(false)
  })

  it('預設關閉且不掛載 deepEquals', () => {
    // 讀 require 後的初始狀態，確保部署新版 SDK 不會意外暴露 LLM 路徑
    const fresh = jest.requireActual('../src/answerFormatter')
    expect(fresh.llmEnabled).toBe(false)
    expect(fresh.deepEquals).toBeUndefined()
  })

  it('關閉時 deepEquals 不存在', () => {
    expect(answerFormatter.deepEquals).toBeUndefined()
    expect('deepEquals' in answerFormatter).toBe(false)
  })

  it('啟用後才掛載 deepEquals', () => {
    answerFormatter.enableLLM()
    expect(typeof answerFormatter.deepEquals).toBe('function')
  })

  it('再關閉即移除 deepEquals', () => {
    answerFormatter.enableLLM()
    answerFormatter.enableLLM(false)
    expect(answerFormatter.deepEquals).toBeUndefined()
  })

  it('啟用後格式化已相等則不呼叫後端', async () => {
    api.judgeByLLM.mockResolvedValue(true)
    answerFormatter.enableLLM()
    await expect(answerFormatter.deepEquals('台灣', '臺灣')).resolves.toBe(true)
    expect(api.judgeByLLM).not.toHaveBeenCalled()
  })

  it('啟用後格式化不相等才呼叫後端', async () => {
    api.judgeByLLM.mockResolvedValue(true)
    answerFormatter.enableLLM()
    await expect(answerFormatter.deepEquals('台灣', '日本')).resolves.toBe(true)
    expect(api.judgeByLLM).toHaveBeenCalledWith('台灣', '日本')
  })

  it('後端拋錯時回 false', async () => {
    api.judgeByLLM.mockRejectedValue(new Error('boom'))
    answerFormatter.enableLLM()
    await expect(answerFormatter.deepEquals('台灣', '日本')).resolves.toBe(false)
  })

  it('持有舊 reference 在關閉後呼叫會拋錯', async () => {
    answerFormatter.enableLLM()
    const held = answerFormatter.deepEquals
    answerFormatter.enableLLM(false)
    await expect(held('台灣', '日本')).rejects.toThrow('deepEquals is unavailable')
    expect(api.judgeByLLM).not.toHaveBeenCalled()
  })
})

describe('explain 回報觸發的正規化規則', () => {
  afterEach(() => {
    answerFormatter.matchTable = matchTable
  })

  it('normalized 與 format 在全表基準上一致', () => {
    const drifted = baseline.entries
      .filter(entry => answerFormatter.explain(entry.input).normalized !== answerFormatter.format(entry.input))
      .map(entry => entry.input)
    expect(drifted).toEqual([])
  })

  it('steps 依 formatter 順序列出且名稱不依賴 Function.name', () => {
    const { steps } = answerFormatter.explain('x')
    expect(steps.map(step => step.formatter)).toEqual(baseline.formatterOrder)
  })

  it('matchText 命中 fullMatch 時列出整組答案', () => {
    answerFormatter.matchTable = {
      fullMatch: [{ primeText: 'true', matchText: ['○', 'O'] }],
      partialMatch: []
    }
    const result = answerFormatter.explain('○')
    expect(result.normalized).toBe('true')
    expect(result.fullMatch).toEqual({ hitBy: 'matchText', primeText: 'true', matchedText: '○', relatedAnswers: ['true', '○', 'O'] })
  })

  it('輸入 primeText 本身也列出該組答案，標註 hitBy primeText', () => {
    answerFormatter.matchTable = {
      fullMatch: [{ primeText: 'true', matchText: ['○', 'O'] }],
      partialMatch: []
    }
    const result = answerFormatter.explain('true')
    expect(result.normalized).toBe('true')
    expect(result.fullMatch.hitBy).toBe('primeText')
    expect(result.fullMatch.relatedAnswers).toEqual(['true', '○', 'O'])
  })

  it('依答案中的位置列出多條 partialMatch 命中', () => {
    answerFormatter.matchTable = {
      fullMatch: [],
      partialMatch: [
        { primeText: '苗栗', matchText: ['苗栗縣'] },
        { primeText: '臺灣', matchText: ['台灣'] }
      ]
    }
    const result = answerFormatter.explain('台灣苗栗縣')
    expect(result.normalized).toBe('臺灣苗栗')
    expect(result.fullMatch).toBeNull()
    expect(result.partialMatch.map(hit => [hit.matchedText, hit.primeText, hit.reverted])).toEqual([
      ['台灣', '臺灣', false],
      ['苗栗縣', '苗栗', false]
    ])
    expect(result.partialMatch[0].relatedAnswers).toEqual(['臺灣', '台灣'])
  })

  it('partialMatch 改寫撞上 fullMatch primeText 而還原時標註 reverted', () => {
    answerFormatter.matchTable = {
      fullMatch: [{ primeText: '臺灣', matchText: ['福爾摩沙'] }],
      partialMatch: [{ primeText: '臺灣', matchText: ['台灣'] }]
    }
    const result = answerFormatter.explain('台灣')
    expect(result.normalized).toBe(answerFormatter.format('台灣'))
    expect(result.normalized).toBe('台灣')
    expect(result.partialMatch).toHaveLength(1)
    expect(result.partialMatch[0].reverted).toBe(true)
  })

  it('沒有觸發任何規則時回傳空結果', () => {
    answerFormatter.matchTable = { fullMatch: [], partialMatch: [] }
    const result = answerFormatter.explain('abc')
    expect(result).toMatchObject({ input: 'abc', normalized: 'abc', fullMatch: null, partialMatch: [] })
  })
})

describe('sc-130522 同義詞擴充', () => {
  // 固定用 sc-130522 當時的內建預設表，內建表換成正式機快照後這裡的基準不跟著變
  const sc130522Table = require('./fixtures/sc130522MatchTable.json')
  const equivalenceBaseline = require('./fixtures/equivalenceBaseline.json')
  const { expected, collectInputs, diffClasses } = require('./fixtures/equivalence')

  beforeEach(() => {
    answerFormatter.matchTable = sc130522Table
  })
  afterAll(() => {
    answerFormatter.matchTable = matchTable
  })

  const pairsOf = rows => rows.flatMap(row => row.slice(1).map(text => [row[0], text]))

  it.each(pairsOf(expected.groups))('詞組互通：%s ＝ %s', (a, b) => {
    expect(answerFormatter.equals(a, b)).toBe(true)
  })

  it.each(pairsOf(expected.pairs))('寫法互通：%s ＝ %s', (a, b) => {
    expect(answerFormatter.equals(a, b)).toBe(true)
  })

  it.each(pairsOf(expected.longAnswers))('較長的答案也互通：%s ＝ %s', (a, b) => {
    expect(answerFormatter.equals(a, b)).toBe(true)
  })

  it.each(expected.negatives)('不可互通：%s ≠ %s', (a, b) => {
    expect(answerFormatter.equals(a, b)).toBe(false)
  })

  it('新增的相等都能由 expectedChanges.json 解釋，且沒有由對轉錯', () => {
    const inputs = [...new Set([...equivalenceBaseline.inputs, ...collectInputs(sc130522Table)])]
    expect(diffClasses(answerFormatter, equivalenceBaseline.classes, inputs)).toEqual({
      unexpectedMerges: [],
      splits: [],
      negativeHits: []
    })
  })

  it('內建預設表的 fullMatch 每個 matchText 都與其 primeText 判定相等', () => {
    const broken = sc130522Table.fullMatch
      .filter(({ primeText, matchText }) => matchText.some(text => !answerFormatter.equals(text, primeText)))
      .map(({ primeText }) => primeText)
    expect(broken).toEqual([])
  })

  it.each([['sc-130522 預設表', sc130522Table], ['內建預設表', require('../src/data/matchTable.json')], ['遠端快照', matchTable]])('%s前處理後沒有不同的 fullMatch 群組收斂成同一個 primeText', (_, table) => {
    answerFormatter.matchTable = table
    const primeTextsByOutput = new Map()
    for (const { primeText } of table.fullMatch) {
      const output = answerFormatter.format(primeText)
      primeTextsByOutput.set(output, new Set([...(primeTextsByOutput.get(output) || []), primeText]))
    }
    // 同一個 primeText 重複列（Sheet 上的重複列）結果相同，不算碰撞
    const collisions = [...primeTextsByOutput.values()].filter(set => set.size > 1).map(set => [...set])
    expect(collisions).toEqual([])
  })

  it('variantMatch 之後才撞上 fullMatch primeText 的答案不會被還原', () => {
    const result = answerFormatter.explain('稀有氣體')
    expect(result.normalized).toBe(answerFormatter.format('惰性氣體'))
    expect(result.variantMatch.map(hit => hit.matchedText)).toEqual(['稀有氣體'])
    expect(result.partialMatch.every(hit => !hit.reverted)).toBe(true)
  })

  it('partialMatch 改寫撞上 fullMatch primeText 時仍會還原（宜蘭縣平原）', () => {
    const result = answerFormatter.explain('宜蘭縣平原')
    expect(result.normalized).toBe('宜蘭縣平原')
    expect(result.partialMatch.some(hit => hit.reverted)).toBe(true)
  })
})

describe('yearFormatter / dotFormatter / arrowFormatter', () => {
  const byName = name => formatters.find(formatter => formatter.formatterName === name)

  it.each([
    ['1980s', '1980年代'],
    ['1980S', '1980年代'],
    ["1980's", '1980年代'],
    ['1980’s', '1980年代'],
    ['1980s,1990s', '1980年代,1990年代'],
    ['10s', '10s'],
    ['12340s', '12340s'],
    ['1980sec', '1980sec']
  ])('年代：%s → %s', (input, output) => {
    expect(byName('yearFormatter')(input)).toBe(output)
  })

  // kb-1005466：「．」已由 fullwidthFormatter 轉成「.」
  it.each([
    ['3.14', '3.14'],
    ['3﹒14', '3.14'],
    ['2·3', '2·3'],
    ['2・3', '2·3'],
    ['2‧3', '2·3'],
    ['Fe2O3.nH2O', 'Fe2O3·nH2O'],
    ['CuSO4・5H2O', 'CuSO4·5H2O'],
    ['MgC2O4.2H2O', 'MgC2O4·2H2O'],
    ['KFe(SO4)2.12H2O', 'KFe(SO4)2·12H2O'],
    // kb-1007851：方程式格的下標寫成 _2、_{2}
    ['MgC_2O_4.2H_2O', 'MgC_2O_4·2H_2O'],
    ['KFe(SO_4)_2.12H_2O', 'KFe(SO_4)_2·12H_2O'],
    ['CuSO_{4}.5H_{2}O', 'CuSO_{4}·5H_{2}O'],
    ['x_1.5', 'x_1.5'],
    ['V_A=1.5V', 'V_A=1.5V'],
    ['4 N.s', '4 N·s'],
    ['2.4 kg•m/s', '2.4 kg·m/s'],
    ['0.24 牛頓.米', '0.24 牛頓·米'],
    ['y=4.9x^2', 'y=4.9x^2'],
    ['F=1.5N', 'F=1.5N'],
    ['ΔH=-552.5kJ', 'ΔH=-552.5kJ']
  ])('點的寫法：%s → %s', (input, output) => {
    expect(byName('dotFormatter')(input)).toBe(output)
  })

  it.each([
    ['乙→甲→丁', '乙甲丁'],
    ['乙⟶甲', '乙甲'],
    ['乙->甲', '乙甲'],
    ['$乙→甲$', '乙甲'],
    ['A→B→C', 'ABC'],
    ['12→3', '12→3'],
    ['H2→O2', 'H2→O2'],
    ['2H2+O2→2H2O', '2H2+O2→2H2O'],
    ['乙甲丁', '乙甲丁'],
    // kb-1007878：結尾的全形句號留給 removeTailPeriodFormatter；代號加上圈碼、地支、注音、羅馬數字，不轉字元
    ['甲→乙→丙。', '甲乙丙。'],
    ['甲→乙。。', '甲→乙。。'],
    ['①→②→③', '①②③'],
    ['⑳→⑲', '⑳⑲'],
    ['子→丑→亥', '子丑亥'],
    ['ㄅ→ㄆ→ㄩ', 'ㄅㄆㄩ'],
    ['Ⅰ→Ⅱ→Ⅻ', 'ⅠⅡⅫ'],
    ['ⅰ->ⅱ', 'ⅰⅱ'],
    ['甲→子', '甲子'],
    ['①→D', '①D'],
    ['ㄅˇ→ㄆ', 'ㄅˇ→ㄆ'],
    ['左→右', '左→右'],
    ['甲→乙丙', '甲→乙丙']
  ])('箭頭：%s → %s', (input, output) => {
    expect(byName('arrowFormatter')(input)).toBe(output)
  })
})

describe('正式機真實作答的回歸（sc-130522）', () => {
  // 114 學年度起 ExamAnswer、UserQuestion 的填充題作答，只含學生答案與標準答案。
  // changed：程式改動前後判定不同（包含設定預設對齊後預期改變的答案）；unchanged：判定不變的抽樣。
  // 之後改規則若讓這裡轉紅，代表會改變學生真實作答的批改結果，需逐筆確認
  const sc130522Table = require('./fixtures/sc130522MatchTable.json')
  const realAnswers = require('./fixtures/realAnswers.json')
  const judge = ({ student, standards }) => standards.some(standard => answerFormatter.equals(student, standard))

  beforeAll(() => {
    answerFormatter.matchTable = sc130522Table
  })
  afterAll(() => {
    answerFormatter.matchTable = matchTable
  })

  it('預期改變的實際作答符合新判定', () => {
    const notFixed = realAnswers.changed.filter(row => judge(row) !== row.after).map(row => [row.student, row.standards])
    expect(notFixed).toEqual([])
  })

  it('判定不變的抽樣作答維持原判定', () => {
    const drifted = realAnswers.unchanged.filter(row => judge(row) !== row.expected).map(row => [row.student, row.standards, row.expected])
    expect(drifted).toEqual([])
  })
})

describe('updateMatchTable 沿用內建 variantMatch', () => {
  const defaultTable = require('../src/data/matchTable.json')
  const remote = { updateTime: 1, fullMatch: [{ primeText: 'true', matchText: ['○'] }], partialMatch: [] }

  afterEach(() => {
    api.getMatchTable.mockReset()
    answerFormatter.matchTable = matchTable
  })

  it.each([
    ['沒有 variantMatch 欄位（舊格式表）', remote],
    ['variantMatch 為空陣列（分頁尚未建立）', { ...remote, variantMatch: [] }]
  ])('遠端表%s時沿用內建的 variantMatch，其餘以遠端為準', async (_, table) => {
    api.getMatchTable.mockResolvedValueOnce(table)
    await answerFormatter.updateMatchTable()
    expect(answerFormatter.matchTable.variantMatch).toBe(defaultTable.variantMatch)
    expect(answerFormatter.matchTable.fullMatch).toBe(remote.fullMatch)
    expect(answerFormatter.equals('溼', '濕')).toBe(true)
  })

  it('遠端表有 variantMatch 時以遠端為準', async () => {
    const variantMatch = [{ primeText: '臺', matchText: ['台'] }]
    api.getMatchTable.mockResolvedValueOnce({ ...remote, variantMatch })
    await answerFormatter.updateMatchTable()
    expect(answerFormatter.matchTable.variantMatch).toBe(variantMatch)
  })

  it('S3 抓不到時改抓 CloudFront', async () => {
    api.getMatchTable.mockResolvedValueOnce(null).mockResolvedValueOnce(remote)
    await expect(answerFormatter.updateMatchTable()).resolves.toBe(true)
    expect(api.getMatchTable).toHaveBeenLastCalledWith({ endpoint: expect.any(String) })
    expect(answerFormatter.matchTable.fullMatch).toBe(remote.fullMatch)
  })

  it.each([
    ['都抓不到', null],
    ['回應不是對答表', { message: '<HttpError 429>' }]
  ])('S3、CloudFront %s時保留目前的表', async (_, response) => {
    api.getMatchTable.mockResolvedValueOnce(remote)
    await answerFormatter.updateMatchTable()
    const current = answerFormatter.matchTable

    api.getMatchTable.mockResolvedValue(response)
    await expect(answerFormatter.updateMatchTable()).resolves.toBe(false)
    expect(answerFormatter.matchTable).toBe(current)
    expect(answerFormatter.equals('○', 'true')).toBe(true)
  })
})

describe('updateMatchTable 指定對答表來源（kb-1006262）', () => {
  const sandbox = 'https://tw-itembank-sandbox.s3.ap-east-2.amazonaws.com'
  const sandboxTable = { updateTime: 2, fullMatch: [{ primeText: 'x', matchText: ['X'] }], partialMatch: [] }
  const prodTable = { updateTime: 1, fullMatch: [{ primeText: 'true', matchText: ['○'] }], partialMatch: [] }

  afterEach(() => {
    api.getMatchTable.mockReset()
    answerFormatter.matchTable = matchTable
  })

  it('帶 endpoint 時只從那裡抓', async () => {
    api.getMatchTable.mockResolvedValueOnce(sandboxTable)
    await expect(answerFormatter.updateMatchTable({ endpoint: sandbox })).resolves.toBe(true)
    expect(api.getMatchTable.mock.calls).toEqual([[{ endpoint: sandbox }]])
    expect(answerFormatter.matchTable.fullMatch).toBe(sandboxTable.fullMatch)
  })

  it('帶 endpoint 卻抓不到時保留目前的表，不改抓正式機的 CloudFront', async () => {
    const current = answerFormatter.matchTable
    api.getMatchTable.mockResolvedValue(null)
    await expect(answerFormatter.updateMatchTable({ endpoint: sandbox })).resolves.toBe(false)
    expect(api.getMatchTable).toHaveBeenCalledTimes(1)
    expect(answerFormatter.matchTable).toBe(current)
  })

  it('先發出的呼叫較晚回來時不蓋掉後來的結果：瀏覽器自動抓的預設表不會蓋掉使用端指定的表', async () => {
    let resolveProd
    api.getMatchTable
      .mockReturnValueOnce(new Promise(resolve => { resolveProd = resolve }))
      .mockResolvedValueOnce(sandboxTable)
    const auto = answerFormatter.updateMatchTable()
    await expect(answerFormatter.updateMatchTable({ endpoint: sandbox })).resolves.toBe(true)
    resolveProd(prodTable)
    await expect(auto).resolves.toBe(false)
    expect(answerFormatter.matchTable.fullMatch).toBe(sandboxTable.fullMatch)
  })
})

describe('分科對答規則（sc-126462）', () => {
  // 對答表每列勾選套用的科目：各科都勾的列不帶 subjects
  const subjectTable = {
    variantMatch: [],
    ruleSubjects: ['國文', '英文', '社會'],
    fullMatch: [
      { primeText: 'United States', matchText: ['USA', 'U.S.A.'], subjects: ['英文'] },
      { primeText: '甲', matchText: ['A'], subjects: ['國文'] },
      { primeText: '寶島', matchText: ['福爾摩沙'], subjects: ['社會'] },
      { primeText: '臺灣', matchText: ['福爾摩沙'] },
      { primeText: 'is not', matchText: ["isn't"], subjects: ['國文', '社會'] }
    ],
    partialMatch: [{ primeText: '臺', matchText: ['台'] }],
    subjects: { 英文: { formatters: { caseFormatter: true } } }
  }

  beforeEach(() => {
    answerFormatter.matchTable = subjectTable
  })
  afterEach(() => {
    answerFormatter.matchTable = matchTable
  })

  it('不帶科目時行為與全表基準一致', () => {
    answerFormatter.matchTable = matchTable
    const drifted = baseline.entries
      .filter(entry => !entry.error && answerFormatter.format(entry.input, {}) !== entry.output)
      .map(entry => entry.input)
    expect(drifted).toEqual([])
  })

  it('不帶科目、表上沒有該科或科目為空字串時套用所有規則列', () => {
    for (const options of [undefined, {}, { subject: '' }, { subject: 'X-XX' }]) {
      expect(answerFormatter.equals('USA', 'United States', options)).toBe(true)
      expect(answerFormatter.equals('A', '甲', options)).toBe(true)
      expect(answerFormatter.equals('abc', 'ABC', options)).toBe(false)
    }
  })

  it('只勾部分科目的列只在那些科目生效', () => {
    expect(answerFormatter.equals('USA', 'United States', { subject: '英文' })).toBe(true)
    expect(answerFormatter.equals('USA', 'United States', { subject: '國文' })).toBe(false)
    expect(answerFormatter.equals('A', '甲', { subject: '國文' })).toBe(true)
    expect(answerFormatter.equals('A', '甲', { subject: '英文' })).toBe(false)
  })

  it('取消勾選可讓某科不套用規則（例：英文縮寫不通用）', () => {
    expect(answerFormatter.equals("isn't", 'is not', { subject: '國文' })).toBe(true)
    expect(answerFormatter.equals("isn't", 'is not', { subject: '英文' })).toBe(false)
  })

  it('各科都勾的列在每一科都生效', () => {
    expect(answerFormatter.format('台北', { subject: '英文' })).toBe('臺北')
    expect(answerFormatter.format('福爾摩沙', { subject: '國文' })).toBe('臺灣')
  })

  it('規則依表上列順序套用：同一寫法取該科第一個命中的列', () => {
    expect(answerFormatter.format('福爾摩沙', { subject: '社會' })).toBe('寶島')
    expect(answerFormatter.format('福爾摩沙', { subject: '國文' })).toBe('臺灣')
  })

  it('只出現在對答表科目欄、沒有設定表開關的科目也認得', () => {
    expect(answerFormatter.explain('A', { subject: '國文' }).subject).toBe('國文')
  })

  it('開啟 caseFormatter 的科目英文字母不分大小寫，表上寫法也一併比對', () => {
    const options = { subject: '英文' }
    expect(answerFormatter.equals('Apple', 'apple', options)).toBe(true)
    expect(answerFormatter.equals('usa', 'UNITED STATES', options)).toBe(true)
    expect(answerFormatter.equals('u.s.a.', 'United States', options)).toBe(true)
  })

  it('未開啟 caseFormatter 的科目維持分大小寫（預設關閉）', () => {
    expect(answerFormatter.equals('Apple', 'apple', { subject: '國文' })).toBe(false)
  })

  it('caseFormatter 不轉希臘字母，LaTeX 指令仍能線性化', () => {
    const options = { subject: '英文' }
    expect(answerFormatter.equals('Δ', 'δ', options)).toBe(false)
    expect(answerFormatter.format('\\Delta x', options)).toBe(answerFormatter.format('Δx', options))
  })

  it('explain 回報實際套用的科目與分科規則命中', () => {
    const result = answerFormatter.explain('USA', { subject: '英文' })
    expect(result.subject).toBe('英文')
    expect(result.normalized).toBe(answerFormatter.format('USA', { subject: '英文' }))
    expect(result.fullMatch).toMatchObject({ hitBy: 'matchText', primeText: 'United States' })
    expect(result.steps.find(step => step.formatter === 'caseFormatter')).toEqual({ formatter: 'caseFormatter', enabled: true, before: 'USA', after: 'usa' })
    expect(answerFormatter.explain('USA', { subject: 'X-XX' }).subject).toBeNull()
    expect(answerFormatter.explain('USA').subject).toBeNull()
  })

  it('deepEquals 把科目傳給 equals，格式化已相等就不呼叫後端', async () => {
    answerFormatter.enableLLM(true)
    api.judgeByLLM.mockClear()
    try {
      await expect(answerFormatter.deepEquals('USA', 'United States', { subject: '英文' })).resolves.toBe(true)
      expect(api.judgeByLLM).not.toHaveBeenCalled()
    } finally {
      answerFormatter.enableLLM(false)
    }
  })
})

describe('總庫科目代碼（kb-1005036）', () => {
  const codeTable = {
    variantMatch: [],
    ruleSubjects: ['國文', '英文', '社會'],
    fullMatch: [
      { primeText: 'United States', matchText: ['USA'], subjects: ['英文'] },
      { primeText: '甲', matchText: ['A'], subjects: ['國文'] },
      { primeText: '寶島', matchText: ['福爾摩沙'], subjects: ['社會'] },
      { primeText: '臺灣', matchText: ['福爾摩沙'] }
    ],
    partialMatch: [],
    subjects: { 英文: { formatters: { caseFormatter: true } } }
  }

  beforeEach(() => {
    answerFormatter.matchTable = codeTable
  })
  afterEach(() => {
    answerFormatter.matchTable = matchTable
  })

  it('每個代碼都對應到國英數自社其中一科，沒有重複', () => {
    const codes = Object.values(SUBJECT_CODES).flat()
    expect(Object.keys(SUBJECT_CODES)).toEqual(['國文', '英文', '數學', '自然', '社會'])
    expect(new Set(codes).size).toBe(codes.length)
  })

  it.each([
    ['J-EN', '英文'],
    ['H-HE', '英文'],
    ['H-PC', '國文'],
    ['V-HE', '英文'],
    ['V-PC', '國文'],
    ['J-GE', '社會']
  ])('代碼 %s 與科目名稱「%s」的結果相同', (code, subject) => {
    for (const answer of ['USA', 'A', '福爾摩沙', 'Apple']) {
      expect(answerFormatter.format(answer, { subject: code })).toBe(answerFormatter.format(answer, { subject }))
    }
    expect(answerFormatter.explain('USA', { subject: code }).subject).toBe(subject)
    expect(answerFormatter.subjectOf(code)).toBe(subject)
  })

  it('數學代碼也套用數學的答案結構規則', () => {
    // 答案結構規則預設關閉（kb-1005031），由數學欄勾選
    answerFormatter.matchTable = { ...codeTable, subjects: { ...codeTable.subjects, 數學: { formatters: { answerOrder: true, separatorInterchange: true, mathPlusMinus: true } } } }
    expect(answerFormatter.format('5，-3', { subject: 'J-MA' })).toBe(answerFormatter.format('5，-3', { subject: '數學' }))
    expect(answerFormatter.format('5，-3', { subject: 'J-MA' })).toBe('-3、5')
    expect(answerFormatter.equals('±3', '3，-3', { subject: 'H-MA' })).toBe(true)
  })

  it('多個代碼取第一個對應得到的科目', () => {
    expect(answerFormatter.subjectOf(['E-LI', 'J-EN'])).toBe('英文')
    expect(answerFormatter.subjectOf('E-LI, J-EN')).toBe('英文')
    expect(answerFormatter.equals('USA', 'United States', { subject: ['J-HI', 'J-EN'] })).toBe(false)
  })

  it('對應不到的代碼與不帶科目相同，套用所有規則列', () => {
    for (const subject of ['E-LI', ['E-LI', 'J-HE'], 'E-LI,J-HE']) {
      expect(answerFormatter.explain('USA', { subject }).subject).toBeNull()
      expect(answerFormatter.subjectOf(subject)).toBeNull()
      expect(answerFormatter.format('福爾摩沙', { subject })).toBe(answerFormatter.format('福爾摩沙'))
      expect(answerFormatter.equals('USA', 'United States', { subject })).toBe(true)
    }
  })

  it('科目名稱照舊、不帶科目時 subjectOf 回傳 null', () => {
    expect(answerFormatter.subjectOf('英文')).toBe('英文')
    expect(answerFormatter.subjectOf()).toBeNull()
    expect(answerFormatter.subjectOf('')).toBeNull()
  })
})

describe('formatter 開關由表決定（sc-126462）', () => {
  afterEach(() => {
    answerFormatter.matchTable = matchTable
  })

  it('表上沒有開關時與程式預設相同', () => {
    answerFormatter.matchTable = { ...matchTable, formatters: {} }
    const drifted = baseline.entries
      .filter(entry => !entry.error && answerFormatter.format(entry.input) !== entry.output)
      .map(entry => entry.input)
    expect(drifted).toEqual([])
  })

  it('科目設定覆蓋預設欄，未填的項目繼承預設欄', () => {
    answerFormatter.matchTable = {
      fullMatch: [],
      partialMatch: [],
      formatters: { removeTailPeriodFormatter: false, caseFormatter: true },
      subjects: {
        'H-CH': { formatters: { removeTailPeriodFormatter: true } },
        // 列在設定上但整列空白：繼承預設欄
        'M-MA': { formatters: {} },
        // 只有分科規則、沒列在設定上：退回全科
        'E-EN': { fullMatch: [] }
      }
    }
    // 不帶科目、表上沒有的科目、沒列在設定上的科目：全科
    for (const options of [undefined, { subject: 'X-XX' }, { subject: 'E-EN' }]) {
      expect(answerFormatter.format('臺灣。', options)).toBe('臺灣。')
      expect(answerFormatter.equals('Apple', 'apple', options)).toBe(true)
    }
    // H-CH 的 removeTailPeriodFormatter 覆蓋預設，caseFormatter 繼承預設
    expect(answerFormatter.format('臺灣。', { subject: 'H-CH' })).toBe('臺灣')
    expect(answerFormatter.equals('Apple', 'apple', { subject: 'H-CH' })).toBe(true)
    // M-MA 沒有明確開關時繼承預設欄
    expect(answerFormatter.format('臺灣。', { subject: 'M-MA' })).toBe('臺灣。')
    expect(answerFormatter.equals('Apple', 'apple', { subject: 'M-MA' })).toBe(true)
  })

  it('關閉同義詞以前的 formatter 時，表上寫法也不經過該 formatter', () => {
    answerFormatter.matchTable = {
      fullMatch: [{ primeText: 'AB', matchText: ['a b'] }],
      partialMatch: [],
      subjects: { 'M-MA': { formatters: { removeSpaceFormatter: false } } }
    }
    const options = { subject: 'M-MA' }
    expect(answerFormatter.format('a b', options)).toBe('AB')
    expect(answerFormatter.format('a  b', options)).toBe('a  b')
    // 全科仍去空白：表上 'a b' 與答案都縮成一個空白後比對
    expect(answerFormatter.format('a  b')).toBe('AB')
  })

  it('不認得的名稱、非布林值，以及關閉 toStringFormatter / synonymsFormatter 都會被忽略', () => {
    answerFormatter.matchTable = {
      fullMatch: [{ primeText: '臺灣', matchText: ['福爾摩沙'] }],
      partialMatch: [],
      formatters: { synonymsFormatter: false, toStringFormatter: false, fooFormatter: false, yearFormatter: 'N' }
    }
    expect(answerFormatter.format('福爾摩沙')).toBe('臺灣')
    expect(answerFormatter.format(123)).toBe('123')
    expect(answerFormatter.format('1980s')).toBe('1980年代')
  })

  it('explain 的 steps 列出所有 formatter，關閉的標 enabled: false 且不改變答案', () => {
    answerFormatter.matchTable = { fullMatch: [], partialMatch: [], formatters: { removeTailPeriodFormatter: false } }
    const { steps, normalized } = answerFormatter.explain('臺灣。')
    expect(steps.map(step => step.formatter)).toEqual(baseline.formatterOrder)
    expect(steps.find(step => step.formatter === 'removeTailPeriodFormatter')).toEqual({ formatter: 'removeTailPeriodFormatter', enabled: false, before: '臺灣。', after: '臺灣。' })
    expect(steps.find(step => step.formatter === 'caseFormatter').enabled).toBe(false)
    expect(normalized).toBe('臺灣。')
  })
})

describe('部分對答不受列順序影響（sc-134172）', () => {
  afterEach(() => {
    answerFormatter.matchTable = matchTable
  })

  const formatAll = (partialMatch, inputs, options) => {
    answerFormatter.matchTable = { fullMatch: [], partialMatch }
    return inputs.map(input => answerFormatter.format(input, options))
  }
  // 決定性的洗牌：測試結果可重現
  const shuffle = (rows, seed) => {
    const result = [...rows]
    for (let i = result.length - 1; i > 0; i--) {
      seed = (seed * 1103515245 + 12345) % 2147483648
      const j = seed % (i + 1);
      [result[i], result[j]] = [result[j], result[i]]
    }
    return result
  }

  it('打亂遠端快照的部分對答列順序，格式化結果都相同', () => {
    const inputs = [...new Set(matchTable.partialMatch.flatMap(({ primeText, matchText }) => [primeText, ...matchText]).filter(Boolean).map(text => `甲${text}乙`))]
    const expected = formatAll(matchTable.partialMatch, inputs)
    for (const seed of [1, 7, 42, 134172]) {
      expect(formatAll(shuffle(matchTable.partialMatch, seed), inputs)).toEqual(expected)
    }
  })

  it('每個位置取最長的輸入答案，與列順序無關', () => {
    const rows = [{ primeText: '臺東', matchText: ['台東'] }, { primeText: '台東', matchText: ['台東縣'] }]
    for (const partialMatch of [rows, [...rows].reverse()]) {
      expect(formatAll(partialMatch, ['台東縣', '台東'])).toEqual(['臺東', '臺東'])
    }
  })

  it('前一條的結果會被下一條接著改寫（反覆套用到不再變動）', () => {
    const rows = [{ primeText: '度', matchText: ['°'] }, { primeText: '°C', matchText: ['℃', '攝氏'] }]
    for (const partialMatch of [rows, [...rows].reverse()]) {
      const [a, b, c] = formatAll(partialMatch, ['10℃', '10攝氏', '10°C'])
      expect(a).toBe(c)
      expect(b).toBe(c)
    }
  })

  it('同一列的多個輸入答案在同一個答案裡都會替換', () => {
    expect(formatAll([{ primeText: '', matchText: ['《', '》'] }], ['《民法》'])).toEqual(['民法'])
  })

  it('擴寫規則不會重複擴寫', () => {
    expect(formatAll([{ primeText: '中國國民黨', matchText: ['國民黨'] }], ['國民黨', '中國國民黨'])).toEqual(['中國國民黨', '中國國民黨'])
  })

  it('規則循環時結果仍與列順序無關', () => {
    const rows = [{ primeText: '劃', matchText: ['畫'] }, { primeText: '計畫', matchText: ['計劃'] }]
    const [a, b] = formatAll(rows, ['計畫', '計劃'])
    expect(a).toBe(b)
    expect(formatAll([...rows].reverse(), ['計畫', '計劃'])).toEqual([a, b])
  })
})

describe('分科規則表中的英文引號與數學答案結構', () => {
  afterEach(() => {
    answerFormatter.matchTable = matchTable
  })

  beforeEach(() => {
    answerFormatter.matchTable = {
      fullMatch: [],
      partialMatch: [],
      ruleSubjects: ['英文', '數學'],
      subjects: {
        英文: { formatters: { outerQuoteOptional: true } },
        數學: { formatters: { numberFormatter: true, answerOrder: true, separatorInterchange: true, mathPlusMinus: true, mathFactorOrder: true } }
      }
    }
  })

  it('英文只移除整個答案外層的成對引號，保留字內撇號', () => {
    const english = { subject: '英文' }
    expect(answerFormatter.format('"answer"', english)).toBe('answer')
    expect(answerFormatter.equals('"answer"', 'answer', english)).toBe(true)
    expect(answerFormatter.equals("'answer'", 'answer', english)).toBe(true)
    expect(answerFormatter.equals('“answer”', 'answer', english)).toBe(true)
    expect(answerFormatter.equals("isn't", 'isnt', english)).toBe(false)
    expect(answerFormatter.equals('answer"', 'answer', english)).toBe(false)
    expect(answerFormatter.equals('"answer"', 'answer', { subject: '數學' })).toBe(false)
    expect(answerFormatter.format('"answer"')).toBe('"answer"')
  })

  it('最外層成對引號可有可無照設定表勾選，各科都能生效（kb-1006433）', () => {
    answerFormatter.matchTable = {
      fullMatch: [], partialMatch: [],
      subjects: { 國文: { formatters: { outerQuoteOptional: true } }, 社會: { formatters: { outerQuoteOptional: false } } }
    }
    expect(answerFormatter.equals('"本紀"', '本紀', { subject: '國文' })).toBe(true)
    expect(answerFormatter.equals('“本紀”', '本紀', { subject: '國文' })).toBe(true)
    expect(answerFormatter.equals('"本紀"', '本紀', { subject: '社會' })).toBe(false)
    expect(answerFormatter.equals('"本紀"', '本紀')).toBe(false)
    answerFormatter.matchTable = { fullMatch: [], partialMatch: [], formatters: { outerQuoteOptional: true } }
    expect(answerFormatter.equals('"本紀"', '本紀')).toBe(true)
  })

  it('新增規則可由科目設定開關控制，外層括號不改寫座標', () => {
    answerFormatter.matchTable = {
      fullMatch: [], partialMatch: [], ruleSubjects: ['國文', '英文', '數學', '自然', '社會'],
      subjects: {
        國文: { formatters: { outerBracketOptional: true } },
        英文: { formatters: { outerBracketOptional: true, outerQuoteOptional: false } },
        數學: { formatters: { outerBracketOptional: false, answerOrder: true, mathPlusMinus: true, mathFactorOrder: true } },
        自然: { formatters: { outerBracketOptional: true } },
        社會: { formatters: { outerBracketOptional: true } }
      }
    }
    expect(answerFormatter.equals('(答案)', '答案', { subject: '國文' })).toBe(true)
    expect(answerFormatter.equals('(答案)', '答案', { subject: '英文' })).toBe(true)
    expect(answerFormatter.equals('(答案)', '答案', { subject: '自然' })).toBe(true)
    expect(answerFormatter.equals('(答案)', '答案', { subject: '社會' })).toBe(true)
    expect(answerFormatter.equals('(1,2)', '1,2', { subject: '自然' })).toBe(false)
    expect(answerFormatter.equals('"answer"', 'answer', { subject: '英文' })).toBe(false)
    expect(answerFormatter.equals('(1+2)*3', '1+2*3', { subject: '數學' })).toBe(false)
    expect(answerFormatter.explain('"answer"', { subject: '英文' }).steps.find(step => step.formatter === 'englishQuoteFormatter').enabled).toBe(false)
    expect(answerFormatter.explain('(answer)', { subject: '數學' }).steps.find(step => step.formatter === 'outerBracketFormatter').enabled).toBe(false)
  })

  it('英文完整答案對答也會先移除外層引號', () => {
    answerFormatter.matchTable = {
      fullMatch: [{ primeText: 'answer', matchText: ['response'] }],
      partialMatch: [],
      ruleSubjects: ['英文', '數學'],
      subjects: { 英文: { formatters: { outerQuoteOptional: true } } }
    }
    expect(answerFormatter.equals('"response"', 'answer', { subject: '英文' })).toBe(true)
  })

  it('科目設定可以啟用內建表尚未配置的科目功能', () => {
    answerFormatter.matchTable = {
      fullMatch: [], partialMatch: [],
      subjects: { 英文: { formatters: { outerQuoteOptional: true } } }
    }
    expect(answerFormatter.equals('"answer"', 'answer', { subject: '英文' })).toBe(true)
    // 答案結構規則預設關閉（kb-1005031），表上沒勾的科目不套用
    expect(answerFormatter.equals('(x+1)(x-2)', '(x-2)(x+1)', { subject: '數學' })).toBe(false)
  })

  it('數學科多答案順序可互換，處理頓號、逗號；「或」只在有 ± 時當分隔號（kb-1005031）', () => {
    const math = { subject: '數學' }
    expect(answerFormatter.equals('甲、乙、丙', '丙、甲、乙', math)).toBe(true)
    expect(answerFormatter.equals('-3，5', '5,-3', math)).toBe(true)
    expect(answerFormatter.equals('-3，5', '5或-3', math)).toBe(false)
    expect(answerFormatter.equals('±3', '3或-3', math)).toBe(true)
    expect(answerFormatter.equals('(4,8)', '(8,4)', math)).toBe(false)
    expect(answerFormatter.equals('1,000', '1000', math)).toBe(true)
  })

  it('± 與因式規則由開關決定，不限科目（kb-1005031）', () => {
    answerFormatter.matchTable = {
      fullMatch: [], partialMatch: [], ruleSubjects: ['國文'],
      subjects: { 國文: { formatters: { answerOrder: true, separatorInterchange: true, mathPlusMinus: true, mathFactorOrder: true } } }
    }
    const chinese = { subject: '國文' }
    expect(answerFormatter.equals('甲、乙', '乙、甲', chinese)).toBe(true)
    expect(answerFormatter.equals('±3', '3，-3', chinese)).toBe(true)
    expect(answerFormatter.equals('(x+1)(x-2)', '(x-2)(x+1)', { ...chinese, stem: '<p>因式分解</p>' })).toBe(true)
  })

  it('數學科 ± 展開成正負兩個答案', () => {
    const math = { subject: '數學' }
    expect(answerFormatter.equals('±3', '3，-3', math)).toBe(true)
    expect(answerFormatter.equals('±3', '3，-4', math)).toBe(false)
  })

  it('只交換完整括號因式的順序，不交換加減項', () => {
    const math = { subject: '數學', stem: '<p>因式分解</p>' }
    expect(answerFormatter.equals('(x+1)(x-2)', '(x-2)(x+1)', math)).toBe(true)
    expect(answerFormatter.equals('x+1', '1+x', math)).toBe(false)
    expect(answerFormatter.equals('(x+1)(x-2)', '(x+1)+(x-2)', math)).toBe(false)
    expect(answerFormatter.equals('(x+1)(x-2)', '(x-2)(x+1)')).toBe(false)
  })

  it('format() 也套用答案結構規則，equals() 等於比對兩邊 format() 的結果', () => {
    const math = { subject: '數學' }
    expect(answerFormatter.format('丙、甲、乙', math)).toBe(answerFormatter.format('甲、乙、丙', math))
    expect(answerFormatter.format('5，-3', math)).toBe('-3、5')
    expect(answerFormatter.format('±3', math)).toBe('-3、3')
    expect(answerFormatter.format('(x-2)(x+1)', { ...math, stem: '<p>因式分解</p>' })).toBe('(x+1)(x-2)')
    expect(answerFormatter.format('(x-2)(x+1)', math)).toBe('(x-2)(x+1)')
    expect(answerFormatter.format('(4,8)', math)).toBe('(4,8)')
    // 不帶科目或沒勾答案結構規則的科目不改寫結構
    expect(answerFormatter.format('丙、甲、乙')).toBe('丙、甲、乙')
    expect(answerFormatter.format('丙、甲、乙', { subject: '英文' })).toBe('丙、甲、乙')
    for (const [a, b] of [['甲、乙、丙', '丙、甲、乙'], ['±3', '3，-3'], ['(x+1)(x-2)', '(x-2)(x+1)'], ['(4,8)', '(8,4)'], ['x+1', '1+x']]) {
      expect(answerFormatter.equals(a, b, math)).toBe(answerFormatter.format(a, math) === answerFormatter.format(b, math))
    }
  })

  it('explain() 以 structure 回報答案結構的標準化，normalized 與 format() 一致', () => {
    const math = { subject: '數學' }
    const result = answerFormatter.explain('5，-3', math)
    expect(result.structure).toEqual({ before: expect.any(String), after: '-3、5' })
    expect(result.normalized).toBe(answerFormatter.format('5，-3', math))
    expect(answerFormatter.explain('5，-3').structure).toBeNull()
  })

  it('數學特殊比對項目分別受設定開關控制', () => {
    answerFormatter.matchTable = {
      fullMatch: [], partialMatch: [], ruleSubjects: ['數學'],
      subjects: { 數學: { formatters: { answerOrder: false, mathPlusMinus: false, mathFactorOrder: false } } }
    }
    const math = { subject: '數學' }
    expect(answerFormatter.equals('1,2', '2,1', math)).toBe(false)
    expect(answerFormatter.equals('±3', '3，-3', math)).toBe(false)
    expect(answerFormatter.equals('(x+1)(x-2)', '(x-2)(x+1)', math)).toBe(false)
  })
})

describe('答案結構三條開關：順序、分隔號互通、寫不寫分隔號（kb-1005031）', () => {
  const subject = { subject: '國文' }
  // 卡上「要的結果 2」用的設定：三條都勾，或只取消順序互換；國字中間空白去掉（設定表各科現況）
  const tableWith = (formatters, extra = {}) => ({
    fullMatch: [], partialMatch: [], ruleSubjects: ['國文'],
    subjects: { 國文: { formatters: { keepHanSpace: false, ...formatters } } },
    ...extra
  })
  const allOn = { answerOrder: true, separatorInterchange: true, separatorOptional: true }

  afterEach(() => {
    answerFormatter.matchTable = matchTable
  })

  // equals(標準答案, 學生作答)
  it('三條都勾：順序、分隔號種類、寫不寫分隔號都不影響', () => {
    answerFormatter.matchTable = tableWith(allOn)
    for (const student of ['丙、甲、己', '甲,丙,己', '甲，丙，己', '甲丙己', '甲 丙 己']) {
      expect([student, answerFormatter.equals('甲、丙、己', student, subject)]).toEqual([student, true])
    }
    expect(answerFormatter.equals('甲丙己', '甲、丙、己', subject)).toBe(true)
    expect(answerFormatter.equals('6,9', '6、9', subject)).toBe(true)
  })

  it('順序可換時沒寫分隔號：單一個字的代號一個字拆一段，多個字的答案只照原順序', () => {
    answerFormatter.matchTable = tableWith(allOn)
    expect(answerFormatter.equals('甲、丙、己', '己丙甲', subject)).toBe(true)
    expect(answerFormatter.equals('C、E', 'EC', subject)).toBe(true)
    expect(answerFormatter.equals('九州、四國', '九州四國', subject)).toBe(true)
    expect(answerFormatter.equals('九州、四國', '四國九州', subject)).toBe(false)
  })

  it('標準答案是標點符號時，頭尾多打的分隔號不忽略（kb-1008640）', () => {
    answerFormatter.matchTable = tableWith(allOn)
    for (const standard of ['—', '——', '？']) {
      expect([standard, answerFormatter.equals(standard, `，${standard}`, subject)]).toEqual([standard, false])
      expect([standard, answerFormatter.equals(standard, `${standard}、`, subject)]).toEqual([standard, false])
      expect(answerFormatter.equals(standard, standard, subject)).toBe(true)
    }
    // 標準答案是文字時照樣忽略
    expect(answerFormatter.equals('形容詞', '，形容詞', subject)).toBe(true)
    expect(answerFormatter.equals('甲', '甲、', subject)).toBe(true)
  })

  it('標準答案沒有分隔號時，學生加分隔號只照原順序（待翊嘉確認）', () => {
    answerFormatter.matchTable = tableWith(allOn)
    expect(answerFormatter.equals('甲丙己', '甲、丙、己', subject)).toBe(true)
    expect(answerFormatter.equals('甲丙己', '丙、甲、己', subject)).toBe(false)
  })

  it('不勾順序互換（另兩條勾）：順序要一樣，分隔號種類與寫不寫照樣放寬', () => {
    answerFormatter.matchTable = tableWith({ separatorInterchange: true, separatorOptional: true })
    expect(answerFormatter.equals('甲、丙、己', '丙、甲、己', subject)).toBe(false)
    expect(answerFormatter.equals('甲、丙、己', '甲,丙,己', subject)).toBe(true)
    expect(answerFormatter.equals('甲、丙、己', '甲丙己', subject)).toBe(true)
    expect(answerFormatter.equals('6,9', '6、9', subject)).toBe(true)
    expect(answerFormatter.equals('6、9', '69', subject)).toBe(true)
  })

  it('寫不寫分隔號：頭尾多打的分隔號不算一段，各段去外層括號後仍接得回整段', () => {
    answerFormatter.matchTable = tableWith({ separatorInterchange: true, separatorOptional: true, outerBracketOptional: true })
    expect(answerFormatter.equals('甲', '甲、', subject)).toBe(true)
    expect(answerFormatter.equals('甲', '、甲', subject)).toBe(true)
    expect(answerFormatter.equals('甲', '甲,', subject)).toBe(true)
    expect(answerFormatter.equals('甲、乙', '甲、乙、', subject)).toBe(true)
    expect(answerFormatter.equals('(Ａ)(Ｅ)(Ｈ)', '(A)、(E)、(H)', subject)).toBe(true)
    expect(answerFormatter.equals('甲、乙', '甲、、乙', subject)).toBe(false)
    answerFormatter.matchTable = tableWith({ separatorInterchange: true })
    expect(answerFormatter.equals('甲', '甲、', subject)).toBe(false)
  })

  it('一組一組括號順序可互換只在題目有「因式分解」時生效（kb-1008098）', () => {
    answerFormatter.matchTable = tableWith({ mathFactorOrder: true, answerOrder: true })
    const factor = { ...subject, stem: '<p>因式分解</p>' }
    for (const [standard, student, withKeyword, without] of [
      ['(x^2+4x+5)(x^2-4x+5)', '(x^2-4x+5)(x^2+4x+5)', true, false],
      ['(3x+1)(3x-1)', '(3x-1)(3x+1)', true, false],
      ['(1,2)(3,4)', '(3,4)(1,2)', true, false],
      ['(x+1)(x-2)', '(1+x)(x-2)', false, false],
      ['2(x+1)(x-2)', '2(x-2)(x+1)', false, false],
      ['(2x+1)(x-2)、(x+3)(x-1)', '(x-2)(2x+1)、(x-1)(x+3)', true, false]
    ]) {
      expect([standard, student, answerFormatter.equals(standard, student, factor), answerFormatter.equals(standard, student, subject)])
        .toEqual([standard, student, withKeyword, without])
    }
    // 設定表沒勾時帶了也不換
    answerFormatter.matchTable = tableWith({})
    expect(answerFormatter.equals('(x+1)(x-2)', '(x-2)(x+1)', factor)).toBe(false)
    // explain() 有帶才回報因式排序
    answerFormatter.matchTable = tableWith({ mathFactorOrder: true })
    expect(answerFormatter.explain('(x-2)(x+1)', factor).normalized).toBe('(x+1)(x-2)')
    expect(answerFormatter.explain('(x-2)(x+1)', subject).normalized).toBe('(x-2)(x+1)')
  })

  it('題幹或大題說明有「因式分解」才換括號順序，HTML 標籤切開也找得到（kb-1008098）', () => {
    answerFormatter.matchTable = tableWith({ mathFactorOrder: true })
    const swapped = options => answerFormatter.equals('(x+1)(x-2)', '(x-2)(x+1)', { ...subject, ...options })
    expect(swapped({ stem: '<p>將 x^2-x-2 因式分解</p>' })).toBe(true)
    expect(swapped({ stem: '<p>x^2-x-2</p>', preamble: '<p>因式分解下列各式：</p>' })).toBe(true)
    expect(swapped({ stem: '<span>因式</span>分解' })).toBe(true)
    expect(swapped({ stem: '因式&nbsp;分解' })).toBe(true)
    expect(swapped({ stem: '<p>請依序寫出</p>', preamble: null })).toBe(false)
    expect(swapped({ stem: '質因數分解' })).toBe(false)
    expect(swapped({})).toBe(false)
    // 呼叫端不能直接指定結果，只能傳題目文字
    expect(swapped({ factorOrder: true })).toBe(false)
  })

  it('對答表刪掉分隔號後的整段結果也照括號因式順序排序', () => {
    answerFormatter.matchTable = {
      fullMatch: [], partialMatch: [{ primeText: '', matchText: ['、'] }], ruleSubjects: ['自然'],
      subjects: { 自然: { formatters: { mathFactorOrder: true } } }
    }
    const science = { subject: '自然', stem: '<p>因式分解</p>' }
    expect(answerFormatter.equals('(甲)(丙)', '(甲)、(丙)', science)).toBe(true)
    expect(answerFormatter.equals('(甲)(丙)', '（甲）、（丙）', science)).toBe(true)
    expect(answerFormatter.equals('(甲)(丙)', '(丙)、(甲)', science)).toBe(true)
  })

  it('式子的順序可互換：關係式整串反過來寫、大於小於跟著翻（kb-1007518）', () => {
    answerFormatter.matchTable = tableWith({ expressionOrder: true })
    const question = { ...subject, stem: '<p>求 x 的範圍</p>' }
    for (const [standard, student, expected] of [
      ['a＞c＞b', 'b<c<a', true],
      ['－3≦x≦2', '2≧x≧-3', true],
      ['k<-8', '-8>k', true],
      ['4x＋3y＝12', '12=4x+3y', true],
      ['x=5', '5=x', true],
      ['x≠3', '3≠x', true],
      ['C＞A＝B＞D', 'D<B=A<C', true],
      ['丁＞丙＞乙＞甲＞戊', '戊<甲<乙<丙<丁', true],
      ['f(x)=x+1', 'x+1=f(x)', true],
      // 用 = 連起來的幾段順序不拘
      ['甲＝乙＝丙', '丙=甲=乙', true],
      ['a=b=c', 'b=a=c', true],
      ['丙＞乙＝丁＞甲', '丙>丁=乙>甲', true],
      ['丙＞乙＝丁＞甲', '甲<丁=乙<丙', true],
      ['丙＞乙＝丁＞甲', '乙>丙=丁>甲', false],
      ['a≠b≠c', 'b≠a≠c', false],
      // 反寫時大於小於沒跟著翻、或中間的順序換了，都不算
      ['a＞c＞b', 'b>c>a', false],
      ['a＞c＞b', 'c<b<a', false],
      // 括號裡的不等號不切；箭頭、逗號、「或」不反寫
      ['(a<b)=c', 'c=(a<b)', true],
      ['b→c→d→a', 'a→d→c→b', false],
      ['x>1,y<2', 'y<2,x>1', false],
      // 逗號分開的各段位置不變、各自反寫
      ['x>1,y<2', '1<x,2>y', true],
      // 有一段是空的不反寫
      ['>3', '3<', false]
    ]) {
      expect([standard, student, answerFormatter.equals(standard, student, question)]).toEqual([standard, student, expected])
    }
    // 頓號分開的多個答案各段分別反寫
    expect(answerFormatter.equals('x>1、y<2', '1<x、2>y', question)).toBe(true)
    // format() 不變，照學生寫的順序；因式順序仍照 mathFactorOrder
    expect(answerFormatter.format('b<c<a', question)).toBe('b<c<a')
    expect(answerFormatter.explain('b<c<a', question).normalized).toBe('b<c<a')
  })

  it('式子的順序可互換：左右反寫只在有題目文字、題目沒有要求順序時生效（kb-1007518）', () => {
    answerFormatter.matchTable = tableWith({ expressionOrder: true })
    const reversed = options => answerFormatter.equals('a＞c＞b', 'b<c<a', { ...subject, ...options })
    expect(reversed({ stem: '<p>比較 a、b、c 的大小關係</p>' })).toBe(true)
    expect(reversed({ stem: null, preamble: '<p>回答下列問題</p>' })).toBe(true)
    for (const stem of ['請由大到小排列', '請由小到大排列', '請由大至小排列', '熔點由高而低排列', '依升冪排列', '降冪表示',
      '大小依序為', '大小順序為', '由<span>大到</span>小']) {
      expect([stem, reversed({ stem: `<p>${stem}</p>` })]).toEqual([stem, false])
    }
    expect(reversed({ stem: '<p>比較大小</p>', preamble: '<p>請由大到小排列</p>' })).toBe(false)
    // 沒帶題目文字時無從判斷，不反寫；呼叫端不能直接指定結果
    expect(reversed({})).toBe(false)
    expect(reversed({ expressionOrder: true })).toBe(false)
    // 設定表沒勾時帶了題目文字也不反寫
    answerFormatter.matchTable = tableWith({})
    expect(reversed({ stem: '<p>比較大小</p>' })).toBe(false)
  })

  it('式子的順序可互換：只換順序，不化簡、不改先算的順序（kb-1007518）', () => {
    answerFormatter.matchTable = tableWith({ expressionOrder: true })
    const question = { ...subject, stem: '<p>試求下列各式</p>' }
    for (const [standard, student, expected] of [
      ['x＋3', '3+x', true],
      ['11x-12', '-12+11x', true],
      ['-a+b', 'b-a', true],
      ['y＝0.5x＋20', 'y =20+0.5x', true],
      ['450+25x\\ge1799', '25x+450≧1799', true],
      ['(x+5)(x-6)=33', '(x-6)(x+5)=33', true],
      ['-mgR', '-mRg', true],
      ['5.8mg', '5.8gm', true],
      ['2^3\\times5', '5×2^3', true],
      ['\\frac{x+5}{2}', '\\frac{5+x}{2}', true],
      ['\\sqrt{2aR}', '\\sqrt{2Ra}', true],
      ['\\frac{9\\pi}{2}', '\\frac{9}{2}\\pi', true],
      ['12×(21-6)=180', '(21-6)×12=180', true],
      ['1\\times10^{-3}M\\min^{-1}', '1\\times10^{-3}\\min^{-1}M', true],
      ['\\sin A\\cos B', '\\cos B\\sin A', true],
      // 不是換順序：正負號、數字、上下標不同，化簡、展開、移項
      ['x-2', '2-x', false],
      ['12', '21', false],
      ['x^2+2x+3', 'x^3+2x+2', false],
      ['\\frac{1}{2}', '\\frac{2}{4}', false],
      ['2x', 'x+x', false],
      ['y=x-5', 'x-y=5', false],
      // 開頭的 + 由 leadingPlusOptional 決定，· 和 × 不互通
      ['2', '+2', false],
      ['＋2', '2', false],
      ['1.5\\times10^6', '1.5\\cdot10^6', false],
      // 先算的不同、帶分數、數字寫在字母後面
      ['49×(4×6)=1176', '(49×6)×4=1176', false],
      ['(723-158)+226=791', '(723+226)-158=791', false],
      ['4\\frac{1}{5}', '\\frac{1}{5}4', false],
      ['4x+5', 'x4+5', false],
      // 字母不是相乘的變數：圖形名稱、基因型、化學式、單位、函數名稱
      ['AAS', 'ASA', false],
      ['IBi', 'iIB', false],
      ['2NaOH', '2HONa', false],
      ['C12H19Cl3O8', 'C12H19O8Cl3', false],
      ['3cm', '3mc', false],
      ['sinAcosB', 'sinBcosA', false],
      // 座標、箭頭、中文不換
      ['(6,9)', '(9,6)', false],
      ['a→b→c', 'b→a→c', false],
      ['線對稱', '對稱線', false]
    ]) {
      expect([standard, student, answerFormatter.equals(standard, student, question)]).toEqual([standard, student, expected])
    }
    // 頓號分開的多個答案各段分別比，順序照多個答案順序可互換
    expect(answerFormatter.equals('x+3、y+2', '3+x、2+y', question)).toBe(true)
    expect(answerFormatter.equals('x+3、y+2', '2+y、3+x', question)).toBe(false)
    answerFormatter.matchTable = tableWith({ expressionOrder: true, answerOrder: true })
    expect(answerFormatter.equals('x+3、y+2', '2+y、3+x', question)).toBe(true)
    // 可以同時左右反寫、換項
    answerFormatter.matchTable = tableWith({ expressionOrder: true })
    expect(answerFormatter.equals('y=x+3', '3+x=y', question)).toBe(true)
    expect(answerFormatter.equals('x+3>5', '5<3+x', question)).toBe(true)
    expect(answerFormatter.equals('x+3>5', '5>3+x', question)).toBe(false)
  })

  it('式子的順序可互換：反應式、集合、離子濃度、圖形符號、負號位置（kb-1007518）', () => {
    answerFormatter.matchTable = tableWith({ expressionOrder: true })
    const question = { ...subject, stem: '<p>試求下列各式</p>' }
    for (const [standard, student, expected] of [
      // 反應式只換箭頭同一邊的物質
      ['Cl_2+2OH^-\\longrightarrow Cl^-+ClO^-+H_2O', '2OH^-+Cl_2\\longrightarrow Cl^-+H_2O+ClO^-', true],
      ['H⁺+OH⁻→H₂O', 'OH⁻+H⁺→H₂O', true],
      ['葡萄糖+氧→二氧化碳+水', '氧+葡萄糖→水+二氧化碳', true],
      ['2H_2+O_2→2H_2O', '2H_2O→2H_2+O_2', false],
      ['2H_2+O_2→2H_2O', 'H_2+2O_2→2H_2O', false],
      ['Na++Cl-→NaCl', 'Cl-+Na+→NaCl', false],
      // 集合換元素，座標、有刪節號的不換
      ['{1,3}', '{3,1}', true],
      ['\\left\\{1,3\\right\\}', '\\left\\{3,1\\right\\}', true],
      ['{(1,2),(3,4)}', '{(3,4),(1,2)}', true],
      ['{(1,2),(3,4)}', '{(2,1),(3,4)}', false],
      ['{1,3,5,…}', '{3,1,5,…}', false],
      ['{15}', '15', false],
      ['(6,9)', '(9,6)', false],
      ['\\left(2，\\frac{3\\pi}{4}\\right)', '\\left(2,\\frac{3}{4}\\pi\\right)', true],
      // 離子濃度整個當成一個因子
      ['K_{sp}=[Ca^{2+}][F^-]^2', 'K_{sp}=[F^-]^2[Ca^{2+}]', true],
      ['K_{sp}=[Ca^{2+}][F^-]^2', 'K_{sp}=[Ca^{2+}]^2[F^-]', false],
      // 有標符號的線段、角、三角形
      ['\\overline{GF}', '\\overline{FG}', true],
      ['∠ABC', '∠CBA', true],
      ['∠ABC', '∠BAC', false],
      ['△ABC', '△BCA', true],
      ['\\overrightarrow{AB}', '\\overrightarrow{BA}', false],
      // 負號在分母
      ['-\\frac{\\sqrt{2}}{2}', '\\frac{\\sqrt{2}}{-2}', true],
      ['-1/2', '1/-2', true],
      ['-√2/2', '√2/(-2)', true],
      ['24÷(6×2)', '24÷6×2', false],
      ['24÷(-6×2)', '-24÷6×2', false],
      ['\\frac{4}{-5}x+8', '8-\\frac{4x}{5}', true],
      ['-2\\sqrt[3]{18}', '2\\sqrt[3]{-18}', false],
      // 除號後面不換；分數相乘時分子不互換
      ['15×y÷2', 'y×15÷2', true],
      ['24÷6×2', '24×2÷6', false],
      ['\\frac{2}{3}×4', '\\frac{4}{3}×2', false],
      // 用斜線打的分數和 \\frac 一樣比；分不出 π 在不在分母的（9/2π）、帶分數、分數的次方、單位不換
      ['9π/2', '(9/2)π', true],
      ['9π/2', 'π(9/2)', true],
      ['-9π/2', '(-9/2)π', true],
      ['x=9π/2', '(9/2)π=x', true],
      ['5√3/2', '(5/2)√3', true],
      ['9π/2', '9/2π', false],
      ['9π/2', '(2/9)π', false],
      ['1/2x', '1x/2', false],
      ['4(1/5)', '(1/5)4', false],
      ['4(1/5)', '1(4/5)', false],
      ['(2/3)×4', '(4/3)×2', false],
      ['(2/3)^2x', '(2^2/3)x', false],
      ['24/(6×2)', '(24/6)×2', false],
      ['60km/h', '60mk/h', false],
      // 關係式的一邊才把純字母當成相乘
      ['xy=48', 'yx=48', true],
      ['mgh', 'ghm', false],
      ['AB=CD', 'BA=CD', false],
      // 函數有沒有加反斜線都一樣
      ['y=sin(2x+\\pi)', 'y=\\sin(\\pi+2x)', true],
      // 掉了格式的上下標（x³）、「或」、結構式、分行寫的算式
      ['(x+1)2', '2(x+1)', false],
      ['-x3+6x2-5', '-x3+2x6-5', false],
      ['L4', '4L', false],
      ['-7or3', '-3or7', false],
      ['O=C=O', 'C=O=O', false],
      ['2x+5=9  2x=4  x=2', '2x+5=9  2x=2  x=4', false],
      ['f(x)g(y)', 'g(x)f(y)', false],
      ['\\Delta vm', '\\Delta mv', false]
    ]) {
      expect([standard, student, answerFormatter.equals(standard, student, question)]).toEqual([standard, student, expected])
    }
  })

  it('式子的順序可互換：一串關係式拆成好幾條寫（kb-1007518）', () => {
    answerFormatter.matchTable = tableWith({ expressionOrder: true })
    const question = { ...subject, stem: '<p>求 x 的範圍</p>' }
    for (const [standard, student, expected] of [
      ['丙＞乙＝丁＞甲', '丙>丁，丁=乙，乙>甲', true],
      ['－2＜x＜5', 'x<5、x>-2', true],
      ['1<x≦4', 'x>1且x≦4', true],
      ['a=b=c', 'a=b,b=c', true],
      // 漏寫、多寫推得出來的關係、不等號不同、「或」都不算
      ['丙＞乙＝丁＞甲', '丙>乙，丁>甲', false],
      ['丙＞乙＝丁＞甲', '丙>丁，丁=乙，乙>甲，丙>甲', false],
      ['a<b<c', 'a<b,a<c', false],
      ['1<x≦4', 'x>1,x<4', false],
      ['－2＜x＜5', 'x<-2,x>5', false],
      ['－2＜x＜5', 'x<5或x>-2', false],
      // 標準答案是好幾條時，逗號可能是「或」，學生不能合成一串
      ['k>5,k<2', '2>k>5', false],
      ['x>1,x<4', '1<x<4', false]
    ]) {
      expect([standard, student, answerFormatter.equals(standard, student, question)]).toEqual([standard, student, expected])
    }
  })

  it('式子的順序可互換：沒標符號的圖形名稱要題目空格前面有圖形的字（kb-1007518）', () => {
    answerFormatter.matchTable = tableWith({ expressionOrder: true })
    const blank = '<span class="answerarea">【　　　　】</span>'
    for (const [standard, student, stem, expected] of [
      ['AE', 'EA', `邊 DE 的對稱邊是邊${blank}`, true],
      ['AE', 'EA', '<p>對稱軸是？</p>', true],
      ['DEF', 'DFE', `則△ABC≅△${blank}`, true],
      ['ADB', 'BDA', `∠ACB 和∠${blank}`, true],
      ['ADB', 'DAB', `∠ACB 和∠${blank}`, false],
      ['CGHD', 'GHDC', `和面 BFEA 互相平行的是面（　）`, true],
      ['CGHD', 'CHGD', `和面 BFEA 互相平行的是面（　）`, false],
      // 全等性質的字母順序就是答案
      ['ASA', 'AAS', `則△ABC≅△${blank}，根據${blank}全等性質`, false],
      ['SAS', 'SSA', `則△ABC≅△${blank}，根據${blank}全等性質`, false],
      // 「對稱邊是（　）」中間隔了「是」
      ['FE', 'EF', `對稱邊是${blank}`, true],
      ['FE', 'EF', '<p>的對應邊為：（　　）</p>', true],
      ['ABC', 'CBA', `對應角是${blank}`, true],
      ['ABC', 'BAC', `對應角是${blank}`, false],
      ['FE', 'EF', `對稱邊是哪一個？代號為${blank}`, false],
      // 答案自己寫了圖形的字，兩邊要寫同一個字；射線有方向
      ['線段 GF', '線段 FG', `下列何者正確？${blank}`, true],
      ['直線AB', '直線BA', `下列何者正確？${blank}`, true],
      ['角 ABC', '角 CBA', `下列何者正確？${blank}`, true],
      ['角 ABC', '角 BAC', `下列何者正確？${blank}`, false],
      ['三角形ABC', '三角形BCA', `下列何者正確？${blank}`, true],
      ['線段GF', '直線FG', `下列何者正確？${blank}`, false],
      ['射線AB', '射線BA', `下列何者正確？${blank}`, false],
      // 題目沒問圖形、或要求順序
      ['AE', 'EA', `下列何者正確？${blank}`, false],
      ['ADBC', 'CBDA', `實驗步驟為${blank}`, false],
      ['DEF', 'FED', `（按照英文字母順序回答）面${blank}`, false]
    ]) {
      expect([standard, student, stem, answerFormatter.equals(standard, student, { ...subject, stem })]).toEqual([standard, student, stem, expected])
    }
  })

  it('式子的順序可互換：換項只在有題目文字、題目沒有要求順序時生效（kb-1007518）', () => {
    const swapped = options => answerFormatter.equals('x^2+3x', '3x+x^2', { ...subject, ...options })
    answerFormatter.matchTable = tableWith({ expressionOrder: true })
    expect(swapped({ stem: '<p>化簡下列各式</p>' })).toBe(true)
    expect(swapped({ stem: '<p>依降冪排列</p>' })).toBe(false)
    expect(swapped({ stem: '<p>以科學記號表示</p>' })).toBe(false)
    expect(swapped({ stem: '<p>寫出 40 的標準分解式</p>' })).toBe(false)
    expect(swapped({ stem: '<p>化簡</p>', preamble: '<p>請以升冪表示</p>' })).toBe(false)
    expect(swapped({})).toBe(false)
    answerFormatter.matchTable = tableWith({})
    expect(swapped({ stem: '<p>化簡</p>' })).toBe(false)
  })

  it('式子的順序可互換：在「知識向度限定」清單上照樣換，清單只關完整答案對答與數字和國字互通（kb-1007518、kb-1009347）', () => {
    const limited = { stem: '<p>化簡</p>', subject: 'J-PC', dimension: 'M-07-06-01' }
    const table = tableWith({ expressionOrder: true, chineseNumeralFormatter: true })
    answerFormatter.matchTable = table
    expect(answerFormatter.equals('24', '二十四', limited)).toBe(true)
    answerFormatter.matchTable = { ...table, dimensionLimits: [{ subject: 'J-PC', dimension: 'M-07-06' }] }
    expect(answerFormatter.equals('24', '二十四', limited)).toBe(false)
    expect(answerFormatter.equals('x^2+3x', '3x+x^2', limited)).toBe(true)
    expect(answerFormatter.equals('x^2+3x', '3x+x^2', { ...limited, stem: '<p>依降冪排列</p>' })).toBe(false)
  })

  it('式子的順序可互換：很長的答案直接不比，不會卡住（kb-1007518）', () => {
    const expressionOrder = require('../src/libs/expressionOrder')
    const started = Date.now()
    expect(expressionOrder.equals('x+3', 'π'.repeat(3000000))).toBe(false)
    expect(Date.now() - started).toBeLessThan(1000)
  })

  it('各開關沒勾就不放寬', () => {
    answerFormatter.matchTable = tableWith({ answerOrder: true, separatorOptional: true })
    expect(answerFormatter.equals('甲、丙、己', '甲,丙,己', subject)).toBe(false)
    answerFormatter.matchTable = tableWith({ answerOrder: true, separatorInterchange: true })
    expect(answerFormatter.equals('甲、丙、己', '甲丙己', subject)).toBe(false)
    expect(answerFormatter.equals('甲丙己', '甲、丙、己', subject)).toBe(false)
  })

  it('± 不依賴順序與分隔號互通開關，有 ± 時逗號、「或」都當分隔號', () => {
    answerFormatter.matchTable = tableWith({ mathPlusMinus: true })
    for (const student of ['3，-3', '-3,3', '3或-3']) {
      expect([student, answerFormatter.equals('±3', student, subject)]).toEqual([student, true])
    }
    answerFormatter.matchTable = tableWith(allOn)
    expect(answerFormatter.equals('甲或乙', '乙或甲', subject)).toBe(false)
    expect(answerFormatter.format('或許、或者', subject)).toBe(answerFormatter.format('或者、或許', subject))
  })

  it('開頭的 + 可省略是獨立開關，因式順序、± 開關不再連帶去掉 +', () => {
    for (const formatters of [{ mathFactorOrder: true }, { mathPlusMinus: true }, {}]) {
      answerFormatter.matchTable = tableWith(formatters)
      expect([formatters, answerFormatter.equals('+2', '2', subject)]).toEqual([formatters, false])
    }
    answerFormatter.matchTable = tableWith({ leadingPlusOptional: true })
    expect(answerFormatter.equals('2', '+2', subject)).toBe(true)
    expect(answerFormatter.equals('+3m', '3m', subject)).toBe(true)
    expect(answerFormatter.equals('-2', '2', subject)).toBe(false)
    // 開頭的 ± 展開成正數時本來就不帶 +，不必勾這條
    answerFormatter.matchTable = tableWith({ mathPlusMinus: true })
    expect(answerFormatter.equals('±3', '3，-3', subject)).toBe(true)
    expect(answerFormatter.equals('-±3', '-3', subject)).toBe(false)
  })

  it('± 只有在開頭才展開，中間的 ± 照一般文字比（kb-1008093）', () => {
    answerFormatter.matchTable = tableWith({ answerOrder: true, separatorInterchange: true, mathPlusMinus: true })
    const cases = [
      ['±3', '3、-3', true],
      ['±3', '3或-3', true],
      ['±2√3', '2√3、-2√3', true],
      ['±3、5', '5、3、-3', true],
      ['\\pm\\frac{1}{5}', '1/5,-1/5', true],
      ['3±√3', '3±√3', true],
      ['3±√3', '3+√3、3-√3', false],
      ['3±√3', '3+√3,3-√3', false],
      ['3±√3', '3+√3或3-√3', false],
      ['x=±2', 'x=+2、x=-2', false],
      ['x=±2', 'x=2', false],
      ['(1.500±0.079)g/cm3', '1.500+0.079g/cm3', false]
    ]
    for (const [standard, student, expected] of cases) {
      expect([standard, student, answerFormatter.equals(standard, student, subject)]).toEqual([standard, student, expected])
    }
    // 開頭有 ± 時 format() 也把「或」「,」當分隔號，和 equals() 一致
    expect(answerFormatter.format('±2i或±2', subject)).toBe('-2、-2i、2、2i')
    expect(answerFormatter.format('1，±2i', subject)).toBe('-2i、1、2i')
    // 中間有 ± 時「或」是普通字，不拆
    expect(answerFormatter.format('3±√3或4', subject)).toBe('3±√3或4')
    expect(answerFormatter.format('x±3', subject)).toBe('x±3')
  })

  it('勾了「或」當分隔號：有「或」時或、頓號、逗號都當分隔號且不分順序（kb-1009320）', () => {
    // 數學科實際的勾選：不勾順序互換、分隔號互通，寫不寫分隔號有勾
    answerFormatter.matchTable = tableWith({ separatorOptional: true, mathPlusMinus: true, orSeparator: true })
    const cases = [
      ['－6 或 5', '5或-6', true],
      ['－6 或 5', '5,-6', true],
      ['－6 或 5', '5，-6', true],
      ['－6 或 5', '5、-6', true],
      ['－6 或 5', '-6或5', true],
      ['－6 或 5', '5', false],
      ['－6 或 5', '5-6', false],
      ['－6 或 5', '5或-6或7', false],
      ['5、-6', '-6或5', true],
      ['x≧2 或 x≦－3', 'x≦-3或x≧2', true],
      ['（－1，－1，－1）或（3，3，3）', '(3,3,3),(-1,-1,-1)', true],
      ['（－1，－1，－1）或（3，3，3）', '(-1,-1,-1)', false],
      ['5\\text{或}-6', '-6,5', true],
      ['12,345 或 1', '1或12,345', true],
      // 千分位逗號不拆
      ['12,345 或 1', '12或345或1', false],
      // 括號裡的「或」不拆
      ['(甲或乙)、丙', '丙、(甲或乙)', false],
      // 沒有「或」時照原本的開關：不分順序、逗號互通都沒勾
      ['5、-6', '-6、5', false],
      ['5、-6', '5,-6', false],
      ['甲丙', '甲、丙', true]
    ]
    for (const [standard, student, expected] of cases) {
      expect([standard, student, answerFormatter.equals(standard, student, subject)]).toEqual([standard, student, expected])
    }
    // format() 也把「或」當分隔號並排序，和 equals() 一致
    expect(answerFormatter.format('5或-6', subject)).toBe('-6、5')
    expect(answerFormatter.format('－6 或 5', subject)).toBe('-6、5')
    expect(answerFormatter.format('5,-6', subject)).toBe('5,-6')
    // 頭尾多打的「或」和頓號一樣不算一段（寫不寫分隔號有勾時，同「甲、」＝「甲」）
    expect(answerFormatter.equals('或 π', 'π', subject)).toBe(true)
  })

  it('沒勾「或」當分隔號時「或」是普通字（kb-1009320）', () => {
    answerFormatter.matchTable = tableWith({ answerOrder: true, separatorInterchange: true, separatorOptional: true })
    expect(answerFormatter.equals('－6 或 5', '5或-6', subject)).toBe(false)
    expect(answerFormatter.equals('萬善爺或有應公', '有應公或萬善爺', subject)).toBe(false)
    expect(answerFormatter.format('5或-6', subject)).toBe('5或-6')
  })

  it('方程式格小鍵盤打的 \\text{、} 也是分隔號（kb-1008355）', () => {
    answerFormatter.matchTable = tableWith({ answerOrder: true, separatorInterchange: true, mathPlusMinus: true })
    const cases = [
      ['\\pm2\\sqrt{6}', '2\\sqrt{6}\\text{、}-2\\sqrt{6}', true],
      ['\\pm2\\sqrt{6}', '2\\sqrt{6}\\text{，}-2\\sqrt{6}', true],
      ['\\pm2\\sqrt{6}', '2\\sqrt{6}\\text{ 、 }-2\\sqrt{6}', true],
      ['\\pm2\\sqrt{6}', '2\\sqrt{6}\\text{或}-2\\sqrt{6}', true],
      ['\\pm2\\sqrt{6}', '2\\sqrt{6},-2\\sqrt{6}', true],
      ['\\pm2\\sqrt{6}', '2\\sqrt{6}', false],
      ['甲、乙', '乙\\text{、}甲', true],
      // 中間的 ± 仍不展開（kb-1008093）
      ['3\\pm\\sqrt{3}', '3+\\sqrt{3}\\text{、}3-\\sqrt{3}', false],
      // \\text{} 裡不只分隔號時不拆殼
      ['±3', '3\\text{、-}3', false]
    ]
    for (const [standard, student, expected] of cases) {
      expect([standard, student, answerFormatter.equals(standard, student, subject)]).toEqual([standard, student, expected])
    }
    expect(answerFormatter.format('2\\sqrt{6}\\text{、}-2\\sqrt{6}', subject)).toBe(answerFormatter.format('2√6、-2√6', subject))
  })

  it('括號裡的逗號與千分位不是分隔號', () => {
    answerFormatter.matchTable = tableWith(allOn)
    expect(answerFormatter.equals('(1,23)', '(12,3)', subject)).toBe(false)
    expect(answerFormatter.equals('(2,3)', '(2，3)', subject)).toBe(true)
    expect(answerFormatter.equals('[2,5)', '[2，5)', subject)).toBe(true)
    expect(answerFormatter.equals('12,345', '12345', subject)).toBe(false)
    answerFormatter.matchTable = tableWith({ ...allOn, numberFormatter: true })
    expect(answerFormatter.equals('12,345', '12345', subject)).toBe(true)
  })

  it('完整答案對答表裡含分隔號的寫法照常生效，也套用分隔號規則', () => {
    const fullMatch = [{ primeText: '三民主義', matchText: ['民族、民權、民生'] }]
    for (const formatters of [allOn, { separatorInterchange: true, separatorOptional: true }]) {
      answerFormatter.matchTable = tableWith(formatters, { fullMatch })
      for (const student of ['民族、民權、民生', '民族,民權,民生', '民族民權民生']) {
        expect([formatters.answerOrder, student, answerFormatter.equals('三民主義', student, subject)]).toEqual([formatters.answerOrder, student, true])
      }
    }
  })

  it('format() 不變：寫不寫分隔號這種相等只有 equals() 會套用', () => {
    answerFormatter.matchTable = tableWith(allOn)
    expect(answerFormatter.format('甲丙己', subject)).not.toBe(answerFormatter.format('甲、丙、己', subject))
  })
})


describe('點的寫法：小數點和間隔點分開（kb-1005466）', () => {
  const subject = { subject: '自然' }
  // 卡上的設定：自然勾「點的寫法」與「數字中間的空白會去掉」
  const tableWith = formatters => ({
    fullMatch: [], partialMatch: [], ruleSubjects: ['自然'],
    subjects: { 自然: { formatters: { keepDigitSpace: false, ...formatters } } }
  })

  afterEach(() => {
    answerFormatter.matchTable = matchTable
  })

  it.each([
    ['Fe2O3．nH2O', 'Fe2O3·nH2O', true],
    ['Fe2O3．nH2O', 'Fe2O3.nH2O', true],
    ['MgC2O4．2H2O', 'MgC2O4·2H2O', true],
    ['CuSO4．5H2O', 'CuSO4・5H2O', true],
    ['KFe(SO4)2．12H2O', 'KFe(SO4)2·12H2O', true],
    ['4 N．s', '4 N·s', true],
    ['2.4 kg．m／s', '2.4 kg·m/s', true],
    ['0.24 牛頓．米', '0.24 牛頓·米', true],
    ['3.14', '3﹒14', true],
    ['3.14', '3．14', true],
    ['2.3', '2·3', false],
    ['2.3', '2・3', false],
    ['x=2.5', 'x=2·5', false],
    ['1.5 kg', '1·5 kg', false],
    ['30.738', '30. 7 3 8', true],
    ['y=4.9x^2', 'y=4·9x^2', false]
  ])('勾選時：%s 對 %s → %s', (standard, student, expected) => {
    answerFormatter.matchTable = tableWith({ dotFormatter: true, fullwidthSlash: true })
    expect(answerFormatter.equals(standard, student, subject)).toBe(expected)
  })

  it('沒勾時不處理點（化學式的「．」和「·」不相等）', () => {
    answerFormatter.matchTable = tableWith({})
    expect(answerFormatter.equals('Fe2O3．nH2O', 'Fe2O3·nH2O', subject)).toBe(false)
  })
})

describe('是非題判定不查對答表（kb-1006189）', () => {
  it.each([
    ['○', true], ['◯', true], ['〇', true], ['O', true], ['o', true], ['ˇ', true], ['true', true],
    ['╳', false], ['X', false], ['x', false], ['✕', false], ['×', false], ['false', false],
    [' ╳ ', false]
  ])('「%s」判為 %s', (answer, expected) => {
    expect(answerFormatter.trueFalse(answer)).toBe(expected)
  })

  it.each(['', null, undefined, 'ㄆˇ', '①ˇ', '0', '1', '2', 'Ｏ', '()╳', 'C3H4O3'])('認不得「%s」時回傳 null', answer => {
    expect(answerFormatter.trueFalse(answer)).toBeNull()
  })

  it('作答與標準答案同為 O 或同為 X 才相等', () => {
    expect(answerFormatter.equalsTrueFalse('╳', 'false')).toBe(true)
    expect(answerFormatter.equalsTrueFalse('◯', 'true')).toBe(true)
    expect(answerFormatter.equalsTrueFalse('〇', 'true')).toBe(true)
    expect(answerFormatter.equalsTrueFalse('╳', 'true')).toBe(false)
    expect(answerFormatter.equalsTrueFalse('○', 'false')).toBe(false)
  })

  it('標準答案認不得時一律不相等，作答認不得也不相等', () => {
    expect(answerFormatter.equalsTrueFalse('C3H4O3', 'C3H4O3')).toBe(false)
    expect(answerFormatter.equalsTrueFalse('', '')).toBe(false)
    expect(answerFormatter.equalsTrueFalse('╳', '')).toBe(false)
  })

  it('對答表沒有 true／false 列時判定不變', () => {
    const original = answerFormatter.matchTable
    answerFormatter.matchTable = { ...original, fullMatch: original.fullMatch.filter(({ primeText }) => !['true', 'false'].includes(primeText)) }
    try {
      expect(answerFormatter.equalsTrueFalse('╳', 'false')).toBe(true)
      expect(answerFormatter.equalsTrueFalse('○', 'true')).toBe(true)
    } finally {
      answerFormatter.matchTable = original
    }
  })
})

describe('全域替換（variantMatch）與列順序無關', () => {
  const chain = [{ primeText: '乙', matchText: ['甲'] }, { primeText: '丙', matchText: ['乙'] }]
  afterEach(() => {
    answerFormatter.matchTable = matchTable
  })

  it.each([
    ['甲→乙 在前', chain],
    ['乙→丙 在前', [...chain].reverse()]
  ])('接續改寫套到不再變動（%s）', (_, variantMatch) => {
    answerFormatter.matchTable = { variantMatch, fullMatch: [{ primeText: '答案', matchText: ['丙丙'] }], partialMatch: [] }
    expect(answerFormatter.format('甲')).toBe('丙')
    // 表上字串也先套用全域替換：完整答案對答寫的是「丙丙」，學生寫「甲乙」也吃得到
    expect(answerFormatter.equals('甲乙', '答案')).toBe(true)
  })
})
