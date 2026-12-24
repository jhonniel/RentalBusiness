import { defineApiHandler } from '../../utils/api'
import { requireCronSecret } from '../../utils/cron'
import { sendWeeklyDatabaseBackup } from '../../services/database-backup.service'

export default defineApiHandler(async (event) => {
  requireCronSecret(event)
  return sendWeeklyDatabaseBackup()
})
