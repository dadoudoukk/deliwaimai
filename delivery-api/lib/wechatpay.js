/**
 * 微信支付 V3 封装（小程序 JSAPI）
 * 需配置：WECHAT_APPID, WECHAT_MCH_ID, WECHAT_MCH_SECRET(APIv3密钥), WECHAT_CERT_DIR(证书目录)
 * 证书文件：apiclient_key.pem, apiclient_cert.pem 放在 WECHAT_CERT_DIR 下
 */
const fs = require('fs')
const path = require('path')
const WxPay = require('wechatpay-node-v3')

let payInstance = null

const apiRoot = path.join(__dirname, '..')

function resolveCertDir() {
	const raw = (process.env.WECHAT_CERT_DIR || 'certs').trim()
	if (path.isAbsolute(raw)) return raw
	// 相对路径一律相对 delivery-api 根目录，避免 pm2/systemd 工作目录不同导致找不到证书
	return path.join(apiRoot, raw)
}

function initWxPay() {
	if (payInstance) return payInstance
	const appid = process.env.WECHAT_APPID
	const mchid = process.env.WECHAT_MCH_ID
	const apiKey = process.env.WECHAT_MCH_SECRET
	const certDir = resolveCertDir()
	if (!appid || !mchid || !apiKey) {
		console.warn('微信支付: 未启用 — 请在 .env 配置 WECHAT_APPID、WECHAT_MCH_ID、WECHAT_MCH_SECRET，并将商户 API 证书放入 certs/（见 .env.example）')
		return null
	}
	const keyPath = path.join(certDir, 'apiclient_key.pem')
	const certPath = path.join(certDir, 'apiclient_cert.pem')
	if (!fs.existsSync(keyPath) || !fs.existsSync(certPath)) {
		console.warn('微信支付: 证书文件不存在，请将 apiclient_key.pem、apiclient_cert.pem 放入', certDir)
		return null
	}
	try {
		payInstance = new WxPay({
			appid,
			mchid,
			publicKey: fs.readFileSync(certPath),
			privateKey: fs.readFileSync(keyPath),
			key: apiKey
		})
		return payInstance
	} catch (e) {
		console.warn('微信支付初始化失败:', e.message)
		return null
	}
}

function getPay() {
	return initWxPay()
}

function isWxPayEnabled() {
	return !!getPay()
}

/** 自检（不暴露密钥）：便于排查「未调起收银台」多为服务端未初始化支付 */
function getWxPaySetupReport() {
	const appid = process.env.WECHAT_APPID
	const mchid = process.env.WECHAT_MCH_ID
	const apiKey = process.env.WECHAT_MCH_SECRET
	const certDir = resolveCertDir()
	const keyPath = path.join(certDir, 'apiclient_key.pem')
	const certPath = path.join(certDir, 'apiclient_cert.pem')
	const keyExists = fs.existsSync(keyPath)
	const certExists = fs.existsSync(certPath)
	const missing = []
	if (!appid) missing.push('WECHAT_APPID')
	if (!mchid) missing.push('WECHAT_MCH_ID')
	if (!apiKey) missing.push('WECHAT_MCH_SECRET')
	if (!keyExists) missing.push('apiclient_key.pem')
	if (!certExists) missing.push('apiclient_cert.pem')
	return {
		enabled: isWxPayEnabled(),
		certDir,
		keyExists,
		certExists,
		missing,
		hint:
			missing.length > 0
				? '商户平台下载的 API 证书解压后，将 apiclient_key.pem、apiclient_cert.pem 放到 certDir 指向的目录，然后重启 Node'
				: undefined,
		codePayNote:
			missing.length === 0
				? '付款码收款另需在微信支付商户平台开通「付款码支付」相关产品；请使用与小程序一致的 WECHAT_APPID 或已关联该商户号的应用 AppID'
				: undefined
	}
}

/**
 * 小程序 JSAPI 统一下单
 * @param {Object} params - { description, out_trade_no, notify_url, amount(分), openid }
 */
async function createJsapiOrder(params) {
	const pay = getPay()
	if (!pay) throw new Error('微信支付未配置')
	const result = await pay.transactions_jsapi({
		description: params.description || '商品支付',
		out_trade_no: params.out_trade_no,
		notify_url: params.notify_url,
		amount: { total: Math.round(params.amount) },
		payer: { openid: params.openid },
		scene_info: { payer_client_ip: params.client_ip || '127.0.0.1' }
	})
	return result
}

/** 按商户单号查询微信支付订单（V3）；路径中的单号需编码，避免特殊字符导致查单异常 */
async function queryOrderByOutTradeNo(outTradeNo) {
	const pay = getPay()
	if (!pay) throw new Error('微信支付未配置')
	const raw = String(outTradeNo || '').trim()
	if (!raw) throw new Error('缺少商户订单号')
	const mchid = process.env.WECHAT_MCH_ID
	const url =
		'https://api.mch.weixin.qq.com/v3/pay/transactions/out-trade-no/' +
		encodeURIComponent(raw) +
		'?mchid=' +
		encodeURIComponent(String(mchid || '').trim())
	const authorization = pay.buildAuthorization('GET', url)
	const headers = pay.getHeaders(authorization)
	return pay.httpService.get(url, headers)
}

/**
 * 解析 Wechatpay-Signature 头（格式：WECHATPAY2-SHA256-RSA2048 nonce="x",timestamp="x",signature="x",serial="x"）
 */
function parseSignatureHeader(header) {
	if (!header) return {}
	const parts = header.replace(/^WECHATPAY2-SHA256-RSA2048\s+/i, '').split(',')
	const obj = {}
	parts.forEach(p => {
		const m = p.trim().match(/^(\w+)="([^"]*)"$/)
		if (m) obj[m[1]] = m[2]
	})
	return obj
}

/**
 * 验证支付回调签名并解密（异步）
 */
async function verifyAndDecryptNotify(headers, body) {
	const pay = getPay()
	if (!pay) return null
	try {
		const sigHeader = headers['wechatpay-signature']
		const timestamp = headers['wechatpay-timestamp']
		const nonce = headers['wechatpay-nonce']
		const serial = headers['wechatpay-serial']
		if (!sigHeader || !timestamp || !nonce) return null
		const parsed = parseSignatureHeader(sigHeader)
		const signature = parsed.signature || sigHeader
		const serialNum = serial || parsed.serial || ''
		const bodyStr = typeof body === 'string' ? body : JSON.stringify(body)
		const isValid = await pay.verifySign({ timestamp, nonce, body: bodyStr, serial: serialNum, signature })
		if (!isValid) return null
		const json = typeof body === 'string' ? JSON.parse(body) : body
		if (json.resource) {
			const r = json.resource
			const decrypted = pay.decipher_gcm(r.ciphertext, r.associated_data, r.nonce)
			return typeof decrypted === 'string' ? JSON.parse(decrypted) : decrypted
		}
		return json
	} catch (e) {
		console.error('微信支付回调解密失败:', e)
		return null
	}
}

function sleep(ms) {
	return new Promise((resolve) => setTimeout(resolve, ms))
}

/** 用于付款码 scene_info.device_ip：取收银终端调 API 时的公网 IP（经反向代理时取 X-Forwarded-For） */
function clientIpFromReq(req) {
	if (!req || typeof req !== 'object') return ''
	try {
		const h = req.headers || {}
		const xf = h['x-forwarded-for'] || h['x-real-ip']
		if (xf) {
			const first = String(xf).split(',')[0].trim()
			if (first) return first.slice(0, 45)
		}
		const rip = req.socket?.remoteAddress || req.connection?.remoteAddress
		if (rip) return String(rip).replace(/^::ffff:/, '').slice(0, 45)
	} catch (e) {}
	return ''
}

function parseWxV3ErrPayload(resp) {
	if (!resp) return ''
	const d = resp.data
	if (d && typeof d === 'object') {
		const msg = d.message || d.msg
		if (msg) return String(msg)
		const det = d.detail
		if (det) return typeof det === 'string' ? det : JSON.stringify(det)
		if (d.code) return String(d.code)
	}
	const raw = resp.error || resp.errRaw?.response?.text || resp.errRaw?.response?.data
	if (raw && typeof raw === 'string') {
		try {
			const j = JSON.parse(raw)
			return j.message || j.detail || j.code || raw
		} catch (e) {
			return raw
		}
	}
	return ''
}

/**
 * 付款码支付（免确认收银）POST /v3/pay/transactions/codepay
 * @param {{ auth_code: string, out_trade_no: string, amount: number, description?: string, storeId?: string, device_id?: string, device_ip?: string }} params — amount 单位：分
 */
async function transactionsCodePay(params) {
	const pay = getPay()
	if (!pay) throw new Error('微信支付未配置')
	const url = 'https://api.mch.weixin.qq.com/v3/pay/transactions/codepay'
	const description = String(params.description || '门店收款').slice(0, 127)
	const storeOut = String(
		params.storeId ||
			params.store_out_id ||
			process.env.WECHAT_CODEPAY_DEFAULT_STORE_OUT_ID ||
			'DEFAULT'
	)
		.trim()
		.slice(0, 64)
	const storeOutSafe = storeOut || 'DEFAULT'
	const devId = String(params.device_id || process.env.WECHAT_CODEPAY_DEVICE_ID || 'POS').trim().slice(0, 32)
	let devIp = String(params.device_ip || process.env.WECHAT_CODEPAY_DEVICE_IP || '').trim().slice(0, 45)
	if (!devIp) devIp = '127.0.0.1'
	const _params = {
		appid: process.env.WECHAT_APPID,
		mchid: process.env.WECHAT_MCH_ID,
		description,
		out_trade_no: params.out_trade_no,
		amount: { total: Math.round(params.amount), currency: 'CNY' },
		payer: { auth_code: String(params.auth_code || '').trim() },
		// 文档 2024+：scene_info 必填，且 store_info 需 id/out_id 二选一；线下条码合规
		scene_info: {
			device_id: devId,
			device_ip: devIp,
			store_info: { out_id: storeOutSafe }
		}
	}
	const authorization = pay.buildAuthorization('POST', url, _params)
	const headers = pay.getHeaders(authorization, { 'Content-Type': 'application/json' })
	return pay.httpService.post(url, _params, headers)
}

/**
 * 付款码支付：必要时轮询查单至 SUCCESS（USER_PAYING）
 * @returns {Promise<object>} 查询接口返回的 data（含 trade_state、success_time、payer 等）
 */
async function codePayAndPoll(params, opts = {}) {
	const maxMs = Number(opts.maxMs) > 0 ? Number(opts.maxMs) : 60000
	const intervalMs = Number(opts.intervalMs) > 0 ? Number(opts.intervalMs) : 2000
	const deadline = Date.now() + maxMs

	const first = await transactionsCodePay(params)
	if (first.status === 200 && first.data) {
		const d = first.data
		if (d.transaction_id && (d.trade_state === 'SUCCESS' || d.trade_state === undefined)) return d
		if (d.trade_state === 'SUCCESS') return d
		if (d.trade_state && d.trade_state !== 'USER_PAYING') {
			throw new Error(d.trade_state_desc || d.trade_state || '付款码支付失败')
		}
	}
	if (first.status && first.status !== 200 && first.status !== 202) {
		const msg = parseWxV3ErrPayload(first) || `微信返回 HTTP ${first.status}`
		throw new Error(typeof msg === 'string' ? msg : JSON.stringify(msg))
	}
	if (first.status === 202 || (first.data && first.data.trade_state === 'USER_PAYING')) {
		while (Date.now() < deadline) {
			await sleep(intervalMs)
			const q = await queryOrderByOutTradeNo(params.out_trade_no)
			if (q.status === 200 && q.data) {
				const d = q.data
				if (d.trade_state === 'SUCCESS') return d
				if (d.trade_state === 'PAYERROR' || d.trade_state === 'CLOSED' || d.trade_state === 'REVOKED') {
					throw new Error(d.trade_state_desc || d.trade_state || '支付失败')
				}
			}
		}
		throw new Error('支付超时，请让顾客完成付款或更换付款码重试')
	}

	const msg = parseWxV3ErrPayload(first) || '付款码支付失败'
	throw new Error(typeof msg === 'string' ? msg : JSON.stringify(msg))
}

/**
 * 按商户订单号申请退款（原路退回微信零钱/银行卡等由微信处理）
 * @param {{ out_trade_no: string, out_refund_no: string, refundFen: number, totalFen: number, reason?: string }} p
 * @returns {Promise<object>} 微信返回的 data
 */
async function createRefund(p) {
	const pay = getPay()
	if (!pay) throw new Error('微信支付未配置')
	const out_trade_no = String(p.out_trade_no || '').trim()
	const out_refund_no = String(p.out_refund_no || '').trim()
	const refundFen = Math.round(Number(p.refundFen))
	const totalFen = Math.round(Number(p.totalFen))
	if (!out_trade_no || !out_refund_no) throw new Error('缺少商户订单号或退款单号')
	if (!Number.isFinite(refundFen) || refundFen < 1) throw new Error('退款金额无效')
	if (!Number.isFinite(totalFen) || totalFen < 1) throw new Error('原订单金额无效')
	const body = {
		out_trade_no,
		out_refund_no,
		reason: String(p.reason || '管理员退款').slice(0, 80),
		amount: { currency: 'CNY', total: totalFen, refund: refundFen }
	}
	const r = await pay.refunds(body)
	if (r.status !== 200) {
		const msg = parseWxV3ErrPayload(r) || `HTTP ${r.status}`
		throw new Error(typeof msg === 'string' ? msg : JSON.stringify(msg))
	}
	const st = String(r.data?.status || '')
	if (st && !['SUCCESS', 'PROCESSING'].includes(st)) {
		throw new Error('微信退款状态异常：' + st)
	}
	return r.data
}

module.exports = {
	getPay,
	isWxPayEnabled,
	getWxPaySetupReport,
	createJsapiOrder,
	queryOrderByOutTradeNo,
	createRefund,
	verifyAndDecryptNotify,
	transactionsCodePay,
	codePayAndPoll,
	clientIpFromReq
}
