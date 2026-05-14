/**
 * 给 stores 表增加 payBalance、payWechat（钱包/微信支付开关）
 * 在服务器上配置好 .env 的 DB_HOST / DB_USER / DB_PASSWORD / DB_NAME 后执行：
 *   node scripts/migrate-store-pay-options.js
 * 或：npm run migrate:store-pay
 *
 * 已存在列时会跳过（不报错退出）。
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') })
const mysql = require('mysql2/promise')

async function main() {
	const host = process.env.DB_HOST
	const user = process.env.DB_USER
	const password = process.env.DB_PASSWORD || ''
	const database = process.env.DB_NAME
	if (!host || !database) {
		console.error('请在 .env 中配置 DB_HOST、DB_USER、DB_PASSWORD（可选）、DB_NAME')
		process.exit(1)
	}

	const conn = await mysql.createConnection({ host, user, password, database, multipleStatements: false })

	const alters = [
		'ALTER TABLE `stores` ADD COLUMN `payBalance` TINYINT(1) NOT NULL DEFAULT 1 COMMENT \'1=展示钱包支付\' AFTER `deliveryFee`',
		'ALTER TABLE `stores` ADD COLUMN `payWechat` TINYINT(1) NOT NULL DEFAULT 1 COMMENT \'1=展示微信支付\' AFTER `payBalance`'
	]

	for (const sql of alters) {
		try {
			await conn.execute(sql)
			console.log('OK:', sql.slice(0, 80) + '...')
		} catch (e) {
			const code = e.code
			const msg = String(e.message || '')
			if (code === 'ER_DUP_FIELDNAME' || msg.includes('Duplicate column')) {
				console.log('已存在，跳过:', sql.match(/ADD COLUMN `(\w+)`/)?.[1] || '')
				continue
			}
			// 若 AFTER deliveryFee 失败（列名大小写不一致），尝试不加 AFTER
			if (code === 'ER_BAD_FIELD_ERROR' || msg.includes('Unknown column')) {
				const col = sql.includes('payBalance') ? 'payBalance' : 'payWechat'
				const fallback =
					col === 'payBalance'
						? 'ALTER TABLE `stores` ADD COLUMN `payBalance` TINYINT(1) NOT NULL DEFAULT 1 COMMENT \'1=展示钱包支付\''
						: 'ALTER TABLE `stores` ADD COLUMN `payWechat` TINYINT(1) NOT NULL DEFAULT 1 COMMENT \'1=展示微信支付\''
				try {
					await conn.execute(fallback)
					console.log('OK (无 AFTER):', col)
				} catch (e2) {
					if (e2.code === 'ER_DUP_FIELDNAME' || String(e2.message).includes('Duplicate column')) {
						console.log('已存在，跳过:', col)
					} else {
						throw e2
					}
				}
				continue
			}
			throw e
		}
	}

	await conn.end()
	console.log('迁移完成：stores.payBalance / stores.payWechat')
}

main().catch((e) => {
	console.error(e)
	process.exit(1)
})
