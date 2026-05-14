/**
 * 店铺支付方式：钱包(payBalance) / 微信在线(payWechat)，至少一种可用。
 */

function parsePayFlag(v, defaultTrue = true) {
	if (v === undefined || v === null) return defaultTrue
	if (Buffer.isBuffer(v)) {
		if (!v.length) return false
		return v[0] !== 0
	}
	if (v === false || v === 0) return false
	if (typeof v === 'string') {
		const s = v.trim().toLowerCase()
		if (s === '0' || s === 'false' || s === 'off' || s === 'no') return false
		if (s === '1' || s === 'true' || s === 'on' || s === 'yes') return true
	}
	return true
}

/** 将库表/接口中的值规范为 0|1，便于写入 MySQL TINYINT */
function payFieldToBit(v, defaultBit = 1) {
	if (v === undefined || v === null) return defaultBit
	if (Buffer.isBuffer(v)) {
		if (!v.length) return 0
		return v[0] === 0 ? 0 : 1
	}
	if (v === false || v === 0) return 0
	if (typeof v === 'string') {
		const s = v.trim().toLowerCase()
		if (s === '0' || s === 'false' || s === 'off' || s === 'no') return 0
		if (s === '1' || s === 'true' || s === 'on' || s === 'yes') return 1
	}
	return 1
}

function normalizeStorePayOptions(shop) {
	if (!shop || typeof shop !== 'object' || Array.isArray(shop)) return shop
	// 库字段为 SQL NULL 时常为 null；用 ?? 会落到下一项，若仍全 null 则按「缺省」处理
	const pbRaw = shop.payBalance ?? shop.paybalance ?? shop.pay_balance
	const pwRaw = shop.payWechat ?? shop.paywechat ?? shop.pay_wechat
	const pb = pbRaw === null ? undefined : pbRaw
	const pw = pwRaw === null ? undefined : pwRaw
	let payBalance = parsePayFlag(pb, true)
	let payWechat = parsePayFlag(pw, true)
	if (!payBalance && !payWechat) {
		payBalance = true
		payWechat = true
	}
	// 明确布尔值，避免前端 checkbox 对 0/1 表现不一致
	return { ...shop, payBalance: !!payBalance, payWechat: !!payWechat }
}

function payTypeNotAllowedMessage(shop, payType) {
	const s = normalizeStorePayOptions(shop)
	if (payType === 'balance' && !s.payBalance) return '该店铺未开启钱包支付'
	if (payType === 'online' && !s.payWechat) return '该店铺未开启微信支付'
	return null
}

module.exports = { parsePayFlag, payFieldToBit, normalizeStorePayOptions, payTypeNotAllowedMessage }
