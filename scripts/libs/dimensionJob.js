const logger = require('./logger')
const { fetchDimensionRules, mergeDimensionRules, diffDimensionRules } = require('./dimensionRules')
const { V2_PATH, publishMatchTable } = require('./publisher')

/**
 * @description 總庫儲存知識向度的規則設定後，重讀那一科的設定並更新線上的表（kb-1009347）。只換 dimensionRules，
 * 不讀試算表，編輯還沒按更新的修改不會一起上線。設定沒變時不上傳。
 * @param {object} api - 見 api.js
 * @param {string} subjectId - 總庫科目代碼
 * @returns {Promise<{ updated: boolean, changes: string[], updateTime: number|null }>}
 */
const updateDimensionRules = async (api, subjectId) => {
  let changes = []
  const matchTable = await publishMatchTable(api, async (published) => {
    if (!published) throw new Error('No published match table to update')
    const update = await fetchDimensionRules(subjectId, api.getItembank)
    update.warnings.forEach(warning => logger.warning(`Dimension rules warning: ${warning}`))
    const dimensionRules = mergeDimensionRules(published.dimensionRules, update)
    changes = diffDimensionRules(published.dimensionRules, dimensionRules)
    if (JSON.stringify(dimensionRules) === JSON.stringify(published.dimensionRules || [])) return null
    return { ...published, updateTime: Date.now(), dimensionRules }
  })
  changes.forEach(change => logger.notice(`Match table change: ${change}`))
  if (matchTable) await api.clearCloudFront([`/${V2_PATH}`])
  logger.notice('Dimension rules job finished', { subjectId, updated: Boolean(matchTable), changes: changes.length })
  return { updated: Boolean(matchTable), changes, updateTime: matchTable ? matchTable.updateTime : null }
}

module.exports = { updateDimensionRules }
