/**
 * 给 stores 表增加 discount（商品标价折扣百分比：100=原价，80=八折；配送费不打折）
 * 配置 .env 的 DB_* 后执行：node scripts/migrate-store-discount.js
 * 或：npm run migrate:store-discount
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
	const sql =
		"ALTER TABLE `stores` ADD COLUMN `discount` DECIMAL(6,2) NOT NULL DEFAULT 100.00 COMMENT '商品标价折扣百分比：100=原价，80=八折' AFTER `deliveryFee`"
	try {
		await conn.execute(sql)
		console.log('OK: stores.discount')
	} catch (e) {
		if (e.code === 'ER_DUP_FIELDNAME' || String(e.message || '').includes('Duplicate column')) {
			console.log('已存在 stores.discount，跳过 ADD')
		} else if (e.code === 'ER_BAD_FIELD_ERROR' || String(e.message || '').includes('Unknown column')) {
			const fallback =
				"ALTER TABLE `stores` ADD COLUMN `discount` DECIMAL(6,2) NOT NULL DEFAULT 100.00 COMMENT '商品标价折扣百分比'"
			await conn.execute(fallback)
			console.log('OK: stores.discount（无 AFTER）')
		} else {
			throw e
		}
	}
	await conn.execute('UPDATE stores SET discount = ROUND(discount * 100) WHERE discount > 0 AND discount <= 1')
	await conn.execute(
		"ALTER TABLE stores MODIFY COLUMN `discount` DECIMAL(6,2) NOT NULL DEFAULT 100.00 COMMENT '商品标价折扣百分比：100=原价，80=八折'"
	)
	console.log('已同步为百分比语义（旧系数已换算）')
	await conn.end()
	console.log('迁移完成：stores.discount')
}

main().catch((e) => {
	console.error(e)
	process.exit(1)
})
