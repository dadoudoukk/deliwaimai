'use strict'

/** 对外会员编号前缀，总长度 10：ZWF + 7 位数字 */
const PREFIX = 'ZWF'
/**
 * 系统自动发号的最小数值后缀（对应 ZWF0010000）。
 * 小于该值的编号（如 ZWF0000001）保留给后台手工分配。
 */
const AUTO_MIN_SUFFIX = 10000

function formatUserNo(num) {
	const n = Math.max(0, Math.min(9999999, Math.floor(Number(num))))
	return PREFIX + String(n).padStart(7, '0')
}

/** 解析 ZWF 编号的后缀整数（1～7 位均可，如 ZWF10085 → 10085）；非该格式返回 null */
function parseUserNoSuffix(userNo) {
	const s = String(userNo || '').trim()
	if (!s) return null
	const compact = s.replace(/\s/g, '')
	const m7 = /^ZWF(\d{7})$/i.exec(compact)
	if (m7) return parseInt(m7[1], 10)
	const mf = /^ZWF(\d{1,9})$/i.exec(compact)
	if (!mf) return null
	const n = parseInt(mf[1], 10)
	if (!Number.isFinite(n) || n < 0 || n > 9999999) return null
	return n
}

module.exports = {
	PREFIX,
	AUTO_MIN_SUFFIX,
	formatUserNo,
	parseUserNoSuffix
}
