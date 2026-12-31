const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3')
const { CloudFrontClient, CreateInvalidationCommand } = require('@aws-sdk/client-cloudfront')
const axios = require('axios')
const { getConfig } = require('./config')
const { fetchSheetWithRetry } = require('./sheetFetcher')
const logger = require('./logger')

const {
  AWS_ACCESS_KEY,
  AWS_SECRET_KEY,
  AWS_S3_BUCKET,
  AWS_S3_REGION,
  FORMAT_RULE_SHEET_KEY,
  FORMAT_RULE_SHEET_GID_PARTIAL_MATCH,
  FORMAT_RULE_SHEET_GID_FULL_MATCH,
  FORMAT_RULE_SHEET_GID_VARIANT_MATCH,
  FORMAT_RULE_SHEET_GID_DIMENSION_LIMIT,
  GEMINI_API_URL,
  GEMINI_API_KEY,
  ITEMBANK_API_URL,
  ITEMBANK_KEY,
  CLOUD_FRONT_DISTRIBUTION_ID
} = getConfig()

const __judgeByGemini = async (answer1, answer2) => {
  if (!GEMINI_API_KEY || GEMINI_API_KEY === 'GEMINI_API_KEY') {
    throw new Error('Gemini API key is not configured on the server.')
  }
  const prompt = `這是一道問答題，標準答案是：「${answer1}」。有位學生回答：「${answer2}」。請根據以下規則回答這個問題：學生的回答是否可以視為正確？\n1. 你的回答只能是「是」或「否」，不要有任何其他解釋。\n2. 不只比較字面意思，亦需檢查實際語境下的意涵是否相符。`
  const requestBody = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0, maxOutputTokens: 5 }
  }
  try {
    const response = await axios.post(GEMINI_API_URL, requestBody, { headers: { 'x-goog-api-key': GEMINI_API_KEY, 'Content-Type': 'application/json' } })
    const data = response.data
    const llmAnswer = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim()
    logger.info(`[LLM Gemini] Judged "${answer2}" vs "${answer1}". Response: "${llmAnswer}"`)
    return llmAnswer === '是'
  } catch (error) {
    if (error.response && error.response.status === 429) {
      logger.error('Gemini API rate limit exceeded.')
      // 拋出一個帶有狀態碼的自訂錯誤物件
      throw { status: 429, message: 'Gemini API rate limit exceeded.' };
    }
    // 對於其他錯誤，重新拋出
    logger.error(`An error occurred during the Gemini API call: ${error.message}`)
    throw error;
  }
}

const apis = {
  async getPartialMatchSheet() {
    const url = `https://www.ehanlin.com.tw/msGoogleDoc/Spreadsheet!download?key=${FORMAT_RULE_SHEET_KEY}&gid=${FORMAT_RULE_SHEET_GID_PARTIAL_MATCH}`
    return await fetchSheetWithRetry(axios.get, url)
  },
  async getFullMatchSheet() {
    const url = `https://www.ehanlin.com.tw/msGoogleDoc/Spreadsheet!download?key=${FORMAT_RULE_SHEET_KEY}&gid=${FORMAT_RULE_SHEET_GID_FULL_MATCH}`
    return await fetchSheetWithRetry(axios.get, url)
  },
  // 沒設定 gid 時回傳 null（沒有通用寫法分頁，SDK 沿用內建表）
  async getVariantMatchSheet() {
    if (!FORMAT_RULE_SHEET_GID_VARIANT_MATCH) {
      logger.info('No variantMatch sheet gid configured, skipping.')
      return null
    }
    const url = `https://www.ehanlin.com.tw/msGoogleDoc/Spreadsheet!download?key=${FORMAT_RULE_SHEET_KEY}&gid=${FORMAT_RULE_SHEET_GID_VARIANT_MATCH}`
    return await fetchSheetWithRetry(axios.get, url)
  },
  // 沒設定 gid 時回傳 null（沒有知識向度限定分頁，matchTable 不帶 dimensionLimits，kb-1009347）
  async getDimensionLimitSheet() {
    if (!FORMAT_RULE_SHEET_GID_DIMENSION_LIMIT) {
      logger.info('No dimensionLimit sheet gid configured, skipping.')
      return null
    }
    const url = `https://www.ehanlin.com.tw/msGoogleDoc/Spreadsheet!download?key=${FORMAT_RULE_SHEET_KEY}&gid=${FORMAT_RULE_SHEET_GID_DIMENSION_LIMIT}`
    return await fetchSheetWithRetry(axios.get, url)
  },
  // 範例檢查用：載入 S3 上目前發布的 SDK（使用端實際載入的版本）。UMD 在沒有 window 時只掛到 module.exports，
  // 不會自動下載匹配表
  async loadSdk() {
    const url = `https://${AWS_S3_BUCKET}.s3.${AWS_S3_REGION}.amazonaws.com/v1/api/answerFormatter/latest/answerFormatter.js`
    const res = await axios.get(url, { responseType: 'text', params: { t: Date.now() } })
    const sdkModule = { exports: {} }
    new Function('module', 'exports', res.data)(sdkModule, sdkModule.exports)
    if (typeof sdkModule.exports.equals !== 'function') throw new Error(`Failed to load SDK from ${url}`)
    return sdkModule.exports
  },
  // 線上目前的 matchTable.v2.json 與它的 ETag（上傳時用來確認中間沒被別人改過，見 publisher.js）。
  // 還沒有這個檔案時兩者都是 null（S3 對匿名讀取回 403）；其他原因抓不到就拋錯：不知道線上有什麼就上傳，
  // 會把總庫的知識向度設定清掉（kb-1009347）
  async getPublishedMatchTable() {
    const url = `https://${AWS_S3_BUCKET}.s3.${AWS_S3_REGION}.amazonaws.com/v1/api/answerFormatter/matchTable.v2.json`
    const unavailable = reason => Object.assign(new Error(`Failed to fetch published match table: ${reason}`), { kind: 'unavailable' })
    let res
    try {
      res = await axios.get(url, { params: { t: Date.now() }, timeout: 30000 })
    } catch (err) {
      if ([403, 404].includes(err.response?.status)) {
        logger.warning('No published match table yet')
        return { matchTable: null, etag: null }
      }
      throw unavailable(err.message)
    }
    const etag = res.headers?.etag
    if (!res.data || typeof res.data !== 'object' || !etag) throw unavailable('unexpected response')
    return { matchTable: res.data, etag }
  },
  // 總庫讀取 API（見 dimensionRules.js）。kind：'notFound' 為總庫沒有這個科目或向度表，其他失敗為 'unavailable'
  async getItembank(path) {
    try {
      const res = await axios.get(`${ITEMBANK_API_URL}${path}`, { headers: ITEMBANK_KEY ? { Authorization: ITEMBANK_KEY } : {}, timeout: 30000 })
      return res.data
    } catch (err) {
      throw Object.assign(new Error(`Failed to fetch itembank ${path}: ${err.message}`), { kind: err.response?.status === 404 ? 'notFound' : 'unavailable' })
    }
  },
  async getSheet(gid) {
    const url = `https://www.ehanlin.com.tw/msGoogleDoc/Spreadsheet!download?key=${FORMAT_RULE_SHEET_KEY}&gid=${gid}`
    return await fetchSheetWithRetry(axios.get, url)
  },
  // 上傳失敗時拋錯讓 job 失敗：回傳成功會讓轉表者以為線上已換成新表（kb-1005828）。
  // options.ifMatch（ETag）、options.ifNoneMatch（'*'）：檔案被別人改過時不寫入，拋出 kind 為 'conflict' 的錯誤
  async uploadToS3(data = {}, path = '', options = {}) {
    const clientConfig = {
      region: options.region || AWS_S3_REGION,
      credentials: {
        accessKeyId: AWS_ACCESS_KEY,
        secretAccessKey: AWS_SECRET_KEY
      }
    }
    const s3 = new S3Client(clientConfig)

    const commandInput = {
      Bucket: options.bucket || AWS_S3_BUCKET,
      Key: path,
      Body: JSON.stringify(data),
      ContentType: 'application/json',
      ACL: 'public-read',
      CacheControl: 'no-cache',
      ...(options.ifMatch ? { IfMatch: options.ifMatch } : {}),
      ...(options.ifNoneMatch ? { IfNoneMatch: options.ifNoneMatch } : {})
    }
    const command = new PutObjectCommand(commandInput)

    let result
    try {
      result = await s3.send(command)
    } catch (err) {
      const conflict = (options.ifMatch || options.ifNoneMatch) && [409, 412].includes(err.$metadata?.httpStatusCode)
      throw Object.assign(new Error(`Failed to upload ${path}: ${err.message}`), conflict ? { kind: 'conflict' } : {})
    }
    if (result.$metadata.httpStatusCode !== 200) {
      throw new Error(`Failed to upload ${path}: HTTP ${result.$metadata.httpStatusCode}`)
    }
    result.Location = `https://${commandInput.Bucket}.s3.${clientConfig.region}.amazonaws.com/${commandInput.Key}`
    logger.notice(`Uploaded ${result.Location}`)
    return result
  },
  async clearCloudFront(targetPath = [], options = {}) {
    try {
      if (!CLOUD_FRONT_DISTRIBUTION_ID?.length) {
        logger.info('No CloudFront distribution ID configured, skipping cache invalidation.')
        return
      }

      const clientConfig = {
        region: options.region || AWS_S3_REGION,
        apiVersion: '2020-05-31',
        credentials: {
          accessKeyId: AWS_ACCESS_KEY,
          secretAccessKey: AWS_SECRET_KEY
        }
      }
      const cloudFront = new CloudFrontClient(clientConfig)

      const commandInput = (DistributionId = '') => ({
        DistributionId,
        InvalidationBatch: {
          Paths: {
            Quantity: targetPath.length,
            Items: targetPath
          },
          CallerReference: (new Date() * 1000).toString()
        }
      })
      for (const id of CLOUD_FRONT_DISTRIBUTION_ID) {
        const command = new CreateInvalidationCommand(commandInput(id))
        const result = await cloudFront.send(command)
        logger.notice(`CloudFront invalidation created: ${result.Invalidation.Id}`)
      }
    } catch (error) {
      logger.error(`Error clearing CloudFront cache: ${error.message}`, { stack: error.stack })
    }
  },
  async judgeByLLM(answer1, answer2) {
    return __judgeByGemini(answer1, answer2)
  }
}

module.exports = apis
