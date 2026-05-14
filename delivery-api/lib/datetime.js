/**
 * 订单 createTime、后台消费时间等：与「北京时间」一致，避免 toISOString() 的 UTC 与业务展示错位。
 */
const CHINA_TZ = 'Asia/Shanghai'

/** @param {Date} d @returns {string} YYYY-MM-DD HH:mm:ss */
function formatDateTimeChina(d) {
	if (!(d instanceof Date) || Number.isNaN(d.getTime())) return ''
	const s = d.toLocaleString('sv-SE', { timeZone: CHINA_TZ })
	return s.length >= 19 ? s.slice(0, 19) : ''
}

function nowChinaDateTime() {
	return formatDateTimeChina(new Date())
}

/** 今日日期 YYYY-MM-DD（北京时间） */
function todayChinaDateString() {
	return formatDateTimeChina(new Date()).slice(0, 10)
}

function shouldNormalizeApiDateKey(k) {
	return /(At|Until|Time|Date)$/i.test(k) || k === 'time'
}

function isProbableApiDateString(s) {
	if (typeof s !== 'string' || s.length < 8) return false
	if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return false
	return s.includes('T') || /\d{2}:\d{2}/.test(s)
}

/**
 * API 输出用：Date、带 Z/偏移的 ISO、无 Z 的 ISO(T) 一律转为北京时间 YYYY-MM-DD HH:mm:ss；
 * 已是「空格」形式的 naive 串则只做补秒等轻量规范。
 */
function toApiDateTime(value) {
	if (value == null || value === '') return value
	if (value instanceof Date) {
		return Number.isNaN(value.getTime()) ? '' : formatDateTimeChina(value)
	}
	const s = String(value).trim()
	if (!s) return value
	if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
		const d = new Date(s)
		return Number.isNaN(d.getTime()) ? value : formatDateTimeChina(d)
	}
	if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?$/i.test(s)) {
		const d = new Date(s.endsWith('Z') ? s : `${s}Z`)
		return Number.isNaN(d.getTime()) ? value : formatDateTimeChina(d)
	}
	if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(s)) {
		return s.length === 16 ? `${s}:00` : s.slice(0, 19)
	}
	return s
}

/** 递归处理 resOk(data)，把常见时间字段从 Date/ISO 转为北京时间可读串 */
function normalizeApiDateFieldsDeep(v) {
	if (v == null) return v
	if (v instanceof Date) return toApiDateTime(v)
	if (Array.isArray(v)) return v.map(normalizeApiDateFieldsDeep)
	if (typeof v !== 'object') return v
	const out = {}
	for (const [k, val] of Object.entries(v)) {
		if (val instanceof Date) out[k] = toApiDateTime(val)
		else if (typeof val === 'string' && shouldNormalizeApiDateKey(k) && isProbableApiDateString(val)) {
			out[k] = toApiDateTime(val)
		} else if (Array.isArray(val)) out[k] = val.map((item) => normalizeApiDateFieldsDeep(item))
		else if (val && typeof val === 'object') out[k] = normalizeApiDateFieldsDeep(val)
		else out[k] = val
	}
	return out
}

module.exports = {
	CHINA_TZ,
	formatDateTimeChina,
	nowChinaDateTime,
	todayChinaDateString,
	toApiDateTime,
	normalizeApiDateFieldsDeep
}
