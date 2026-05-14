/**
 * 消费相关时间展示：解析后端多种字段 / ISO / 时间戳，按用户设备本地时区格式化为 YYYY-MM-DD HH:mm:ss。
 * ISO 含 Z 或 ±offset 时会先转为绝对时刻再按本地输出。
 */

function pad2(n) {
	return String(n).padStart(2, '0')
}

export function formatLocalDateTimeSeconds(date) {
	if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '—'
	const y = date.getFullYear()
	const m = pad2(date.getMonth() + 1)
	const d = pad2(date.getDate())
	const h = pad2(date.getHours())
	const mi = pad2(date.getMinutes())
	const s = pad2(date.getSeconds())
	return `${y}-${m}-${d} ${h}:${mi}:${s}`
}

export function parseToDate(input) {
	if (input === undefined || input === null || input === '') return null
	if (typeof input === 'number' && Number.isFinite(input)) {
		const ms = input < 1e12 ? input * 1000 : input
		const d = new Date(ms)
		return Number.isNaN(d.getTime()) ? null : d
	}
	const str = String(input).trim()
	if (!str) return null
	if (/^\d+$/.test(str)) {
		const n = Number(str)
		if (!Number.isFinite(n)) return null
		const ms = n < 1e12 ? n * 1000 : n
		const d = new Date(ms)
		return Number.isNaN(d.getTime()) ? null : d
	}
	let t = Date.parse(str)
	if (!Number.isNaN(t)) return new Date(t)
	const normalized = str.replace(/-/g, '/').replace('T', ' ')
	t = Date.parse(normalized)
	if (!Number.isNaN(t)) return new Date(t)
	return null
}

const PAID_LIKE_KEYS = [
	'paidAt',
	'payAt',
	'payTime',
	'paidTime',
	'paymentTime',
	'consumptionTime',
	'consumeTime',
	'payFinishedAt',
	'successTime'
]

function firstParsedDate(obj, keys) {
	if (!obj) return null
	for (let i = 0; i < keys.length; i++) {
		const d = parseToDate(obj[keys[i]])
		if (d) return d
	}
	return null
}

/** 订单列表：待支付无消费时间；已支付起优先支付时刻，否则退回创建时间 */
export function pickOrderConsumptionInstant(order) {
	const status = String(order?.status || '').trim()
	const paid = firstParsedDate(order, PAID_LIKE_KEYS)
	if (paid) return paid
	if (status === 'pending') return null
	// createdAt 多为 ISO8601（含 Z/偏移），createTime 常为无时区字符串易被当成「本地」误解析，故优先 createdAt
	return firstParsedDate(order, ['createdAt', 'createTime'])
}

export function formatOrderConsumptionTime(order) {
	const d = pickOrderConsumptionInstant(order)
	return d ? formatLocalDateTimeSeconds(d) : '—'
}

/** 消费记录接口：均为已支付流水；无时区 createTime 易与 UTC 混淆，故在支付字段之后优先 createdAt */
export function pickRecordConsumptionInstant(row) {
	return firstParsedDate(row, PAID_LIKE_KEYS.concat(['createdAt', 'createTime']))
}

export function formatRecordConsumptionTime(row) {
	const d = pickRecordConsumptionInstant(row)
	return d ? formatLocalDateTimeSeconds(d) : '—'
}

/** 充值/通用流水：优先 ISO 的 createdAt，避免无时区 createTime 被当成本地时刻 */
export function formatCreatedDisplay(row) {
	const d = firstParsedDate(row, ['createdAt', 'createTime'])
	return d ? formatLocalDateTimeSeconds(d) : '—'
}
