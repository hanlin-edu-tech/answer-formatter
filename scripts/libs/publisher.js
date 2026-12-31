// 更新線上的 matchTable.v2.json（kb-1009347）。這份檔案有兩個更新來源：編輯按「建議答案更新」（試算表）、
// 總庫儲存知識向度設定；各自只改自己的部分，其餘照線上的帶過去。
// 服務可能同時開好幾台，只靠程式裡排隊擋不住互相蓋掉，所以寫入時帶讀到的 ETag：檔案在這段期間被別人改過，S3 會拒絕寫入，
// 就重讀、重算再寫。要先讀線上的表再去讀來源，否則較慢的一方會用舊設定蓋掉新設定。
const logger = require('./logger')

const V2_PATH = 'v1/api/answerFormatter/matchTable.v2.json'
const MAX_ATTEMPTS = 5

// 同一台收到的更新依序做，減少彼此撞到而重做
let queue = Promise.resolve()
const __enqueue = (task) => {
  const result = queue.then(task)
  queue = result.catch(() => {})
  return result
}

/**
 * @param {{ getPublishedMatchTable: Function, uploadToS3: Function }} api
 * @param {(published: object|null) => Promise<object|null>} update - 由線上的表（第一次上傳時為 null）算出新的表；回傳 null 表示不用更新。
 *   撞到別人的更新時會再呼叫一次
 * @returns {Promise<object|null>} 上傳的表；沒有更新時為 null
 */
const publishMatchTable = (api, update) => __enqueue(async () => {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const { matchTable: published, etag } = await api.getPublishedMatchTable()
    const matchTable = await update(published)
    if (!matchTable) return null
    try {
      await api.uploadToS3(matchTable, V2_PATH, etag ? { ifMatch: etag } : { ifNoneMatch: '*' })
      return matchTable
    } catch (err) {
      if (err.kind !== 'conflict') throw err
      logger.warning(`Match table was updated by another job, retrying (${attempt}/${MAX_ATTEMPTS})`)
    }
  }
  throw Object.assign(new Error(`Match table kept being updated by other jobs, gave up after ${MAX_ATTEMPTS} attempts`), { kind: 'unavailable' })
})

module.exports = { V2_PATH, publishMatchTable }
