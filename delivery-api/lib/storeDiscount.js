/**
 * 店铺折扣按百分比：100 = 原价，80 = 八折。
 * 订单应付 = 商品标价合计 × 百分比/100 + 配送费（配送费不打折）。
 * 兼容旧库以乘数存储（≤1）的数据。
 */
function normalizeDiscountPercent(raw) {
	if (raw === undefined || raw === null || raw === '') return 100
	const n = typeof raw === 'number' ? raw : parseFloat(String(raw).trim())
	if (!Number.isFinite(n) || n <= 0) return 100
	if (n <= 1) return Math.min(100, Math.max(1, Math.round(n * 100)))
	if (n <= 100) return Math.round(n * 100) / 100
	return 100
}

function discountPercentToMultiplier(percent) {
	return normalizeDiscountPercent(percent) / 100
}

module.exports = { normalizeDiscountPercent, discountPercentToMultiplier }
