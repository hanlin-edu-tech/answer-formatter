// SDK 裝在 scripts/node_modules，依 api.js 實際載入的路徑 mock
jest.mock(require.resolve('../scripts/node_modules/@aws-sdk/client-s3'), () => {
  const send = jest.fn()
  return { S3Client: jest.fn(() => ({ send })), PutObjectCommand: jest.fn(input => input), __send: send }
})
const { __send: send } = require('../scripts/node_modules/@aws-sdk/client-s3')
const api = require('../scripts/libs/api')

describe('上傳 S3 失敗時讓 job 失敗（kb-1005828）', () => {
  beforeEach(() => {
    send.mockReset()
    jest.spyOn(console, 'log').mockImplementation(() => {})
  })
  afterEach(() => jest.restoreAllMocks())

  it('S3 拋錯時拋出帶檔案路徑的錯誤', async () => {
    send.mockRejectedValue(new Error('Access Denied'))
    await expect(api.uploadToS3({}, 'v1/api/answerFormatter/matchTable.v2.json'))
      .rejects.toThrow('Failed to upload v1/api/answerFormatter/matchTable.v2.json: Access Denied')
  })

  it('回應不是 200 時拋錯', async () => {
    send.mockResolvedValue({ $metadata: { httpStatusCode: 500 } })
    await expect(api.uploadToS3({}, 'v1/api/answerFormatter/matchTable.json'))
      .rejects.toThrow('Failed to upload v1/api/answerFormatter/matchTable.json: HTTP 500')
  })

  it('成功時回傳結果與網址', async () => {
    send.mockResolvedValue({ $metadata: { httpStatusCode: 200 } })
    const result = await api.uploadToS3({}, 'v1/api/answerFormatter/matchTable.json')
    expect(result.Location).toMatch(/\/v1\/api\/answerFormatter\/matchTable\.json$/)
  })

  it('帶 ETag 條件寫入，檔案被別人改過（412）或同時寫入（409）時標成 conflict（kb-1009347）', async () => {
    for (const httpStatusCode of [412, 409]) {
      send.mockRejectedValueOnce(Object.assign(new Error('Precondition Failed'), { $metadata: { httpStatusCode } }))
      await expect(api.uploadToS3({}, 'a.json', { ifMatch: '"1"' })).rejects.toMatchObject({ kind: 'conflict' })
    }
    expect(send.mock.calls[0][0]).toMatchObject({ IfMatch: '"1"' })
    send.mockRejectedValueOnce(Object.assign(new Error('Access Denied'), { $metadata: { httpStatusCode: 403 } }))
    await expect(api.uploadToS3({}, 'a.json', { ifMatch: '"1"' })).rejects.not.toHaveProperty('kind')
    send.mockResolvedValue({ $metadata: { httpStatusCode: 200 } })
    await api.uploadToS3({}, 'a.json', { ifNoneMatch: '*' })
    expect(send.mock.calls[3][0]).toMatchObject({ IfNoneMatch: '*' })
    await api.uploadToS3({}, 'a.json')
    expect(send.mock.calls[4][0]).not.toHaveProperty('IfMatch')
    expect(send.mock.calls[4][0]).not.toHaveProperty('IfNoneMatch')
  })
})

describe('讀線上的表與總庫（kb-1009347）', () => {
  const axios = require('../scripts/node_modules/axios')
  const failed = status => Object.assign(new Error(`Request failed with status code ${status}`), { response: { status } })
  let get
  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation(() => {})
    get = jest.spyOn(axios, 'get')
  })
  afterEach(() => jest.restoreAllMocks())

  it('回傳表與 ETag；檔案不存在時為 null', async () => {
    get.mockResolvedValueOnce({ data: { updateTime: 1 }, headers: { etag: '"1"' } })
    await expect(api.getPublishedMatchTable()).resolves.toEqual({ matchTable: { updateTime: 1 }, etag: '"1"' })
    get.mockRejectedValueOnce(failed(403))
    await expect(api.getPublishedMatchTable()).resolves.toEqual({ matchTable: null, etag: null })
  })

  it('其他原因讀不到線上的表時拋錯，不當成沒有表', async () => {
    get.mockRejectedValueOnce(failed(500))
    await expect(api.getPublishedMatchTable()).rejects.toMatchObject({ kind: 'unavailable' })
    get.mockResolvedValueOnce({ data: 'oops', headers: { etag: '"1"' } })
    await expect(api.getPublishedMatchTable()).rejects.toMatchObject({ kind: 'unavailable' })
  })

  it('讀總庫：沒有這一科為 notFound，其他失敗為 unavailable', async () => {
    get.mockResolvedValueOnce({ data: [] })
    await expect(api.getItembank('/subject/E-MA/curriculums')).resolves.toEqual([])
    expect(get.mock.calls[0][0]).toBe('https://qa-itembank-v2.hle.com.tw/itembank-core-backend/v1/subject/E-MA/curriculums')
    get.mockRejectedValueOnce(failed(404))
    await expect(api.getItembank('/subject/E-XX/curriculums')).rejects.toMatchObject({ kind: 'notFound' })
    get.mockRejectedValueOnce(failed(401))
    await expect(api.getItembank('/subject/E-MA/curriculums')).rejects.toMatchObject({ kind: 'unavailable' })
  })
})
