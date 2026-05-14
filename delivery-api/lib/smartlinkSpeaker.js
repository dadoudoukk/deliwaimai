/**
 * 福州智网云音响 / 开放平台 HTTP 播报（门店当面付收款成功后触发）
 * 对接说明见语雀： https://smartlinkall.yuque.com/smartlinkall/mnp19q/dtbf1m?singleDoc#
 *
 * 请按文档中的「请求地址、参数名、签名算法」配置下方环境变量。
 * 若默认签名或字段名与文档不一致，改 SMARTLINK_SIGN_MODE / SMARTLINK_FIELD_* 即可，无需改业务代码。
 */
const crypto = require('crypto')
const https = require('https')
const http = require('http')
const { URL } = require('url')

function md5Hex(s, upper) {
	const h = crypto.createHash('md5').update(String(s), 'utf8').digest('hex')
	return upper ? h.toUpperCase() : h.toLowerCase()
}

function trimEnv(k) {
	const v = process.env[k]
	return v != null && String(v).trim() ? String(v).trim() : ''
}

function parseExtraJson() {
	const raw = trimEnv('SMARTLINK_EXTRA_JSON')
	if (!raw) return {}
	try {
		const o = JSON.parse(raw)
		return o && typeof o === 'object' && !Array.isArray(o) ? o : {}
	} catch (_) {
		return {}
	}
}

function deviceSnForStore(storeId) {
	const raw = trimEnv('SMARTLINK_DEVICE_SN_MAP')
	if (raw) {
		try {
			const m = JSON.parse(raw)
			if (m && m[String(storeId)] != null) return String(m[String(storeId)]).trim()
		} catch (_) {}
	}
	return trimEnv('SMARTLINK_DEVICE_SN')
}

/**
 * paymsg 播报用 SN 解析顺序：①环境变量 SMARTLINK_DEVICE_SN_MAP（可覆盖库）②数据库 stores.speakerSn
 * ③SMARTLINK_DEVICE_SN_FALLBACK=1 时用全局 SMARTLINK_DEVICE_SN。均未命中则空（不播报）。
 */
async function getPaymsgSnForStore(storeId) {
	const sid = storeId != null ? String(storeId) : ''
	const raw = trimEnv('SMARTLINK_DEVICE_SN_MAP')
	if (raw) {
		try {
			const m = JSON.parse(raw)
			if (m && m[sid] != null) {
				const sn = String(m[sid]).trim()
				if (sn) return sn
			}
		} catch (_) {}
	}
	if (sid) {
		try {
			const storeAdapter = require('../store-adapter')
			const row = await storeAdapter.getStore(sid)
			if (row) {
				const dbSn = String(row.speakerSn || row.speakersn || '').trim()
				if (dbSn) return dbSn
			}
		} catch (_) {}
	}
	if (trimEnv('SMARTLINK_DEVICE_SN_FALLBACK') === '1' || trimEnv('SMARTLINK_DEVICE_SN_FALLBACK') === 'true') {
		return String(trimEnv('SMARTLINK_DEVICE_SN') || '').trim()
	}
	return ''
}

function normalizeSn(sn) {
	return String(sn || '')
		.trim()
		.replace(/[\r\n\t]/g, '')
		.replace(/\s+/g, '')
}

/** 文档 2.1 支付语音播报 POST /paymsg：index、sn、price(分)、pt */
function isPaymsgMode() {
	if (trimEnv('SMARTLINK_API_MODE') === 'paymsg') return true
	const u = trimEnv('SMARTLINK_SPEAKER_URL')
	return u.includes('/paymsg')
}

/** 开放平台要求 index 每次唯一；优先 UUID，否则时间戳 + 随机十六进制 */
function genPaymsgIndex() {
	if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
	try {
		return 'PM' + Date.now().toString(36) + crypto.randomBytes(8).toString('hex')
	} catch (_) {
		return 'PM' + Date.now() + Math.random().toString(36).slice(2, 12) + Math.random().toString(36).slice(2, 12)
	}
}

function formatTraceTime(d = new Date()) {
	const pad = (n) => String(n).padStart(2, '0')
	return (
		d.getFullYear() +
		pad(d.getMonth() + 1) +
		pad(d.getDate()) +
		pad(d.getHours()) +
		pad(d.getMinutes()) +
		pad(d.getSeconds())
	)
}

function genTraceNo(order) {
	const raw = String(order?.orderNo || order?.id || '').replace(/[^a-zA-Z0-9]/g, '')
	if (raw) return raw.slice(0, 32)
	return ('WX' + Date.now() + Math.random().toString(36).slice(2, 8)).slice(0, 32)
}

/** pt：0-255，文档示例 1 支付宝 2 微信 4 余额 … */
function payTypeToPt(payType) {
	const v = trimEnv('SMARTLINK_PAYMSG_PT_' + String(payType || '').toUpperCase())
	if (v !== '') {
		const n = parseInt(v, 10)
		if (!Number.isNaN(n)) return n
	}
	if (payType === 'balance') return 4
	if (payType === 'online') return 2
	return 2
}

function buildSpeakText(order) {
	let tpl = trimEnv('SMARTLINK_SPEAK_TEMPLATE')
	if (!tpl) tpl = '{$store}收款{$amount}元'
	const store = order.storeName || '门店'
	const amount = order.total != null ? String(order.total) : '0'
	return tpl.replace(/\{\$store\}/g, store).replace(/\{\$amount\}/g, amount)
}

/**
 * @returns {boolean}
 */
function isConfigured() {
	const url = trimEnv('SMARTLINK_SPEAKER_URL')
	if (!url) return false
	if (isPaymsgMode()) {
		const token = trimEnv('SMARTLINK_TOKEN')
		const secret = trimEnv('SMARTLINK_APP_SECRET')
		if (!token && !secret) return false
		// paymsg：SN 可走数据库 speakerSn，不要求 env 里必有 map/全局 SN
		return true
	}
	const hasMap = !!trimEnv('SMARTLINK_DEVICE_SN_MAP')
	const hasGlobal = !!trimEnv('SMARTLINK_DEVICE_SN')
	if (!hasMap && !hasGlobal) return false
	const app = trimEnv('SMARTLINK_APP_ID')
	const secret = trimEnv('SMARTLINK_APP_SECRET')
	if (!app || !secret) return false
	return true
}

/**
 * @param {Record<string, string|number>} body 已含业务字段，不含 sign
 * @param {string} secret
 * @param {string} mode
 * @returns {string}
 */
function computeSign(body, secret, mode) {
	const tsKey = trimEnv('SMARTLINK_FIELD_TS') || 'timestamp'
	if (mode === 'none') return ''

	if (mode === 'sort_key_md5_upper') {
		const p = { ...body }
		delete p.sign
		const keys = Object.keys(p)
			.filter((k) => p[k] !== undefined && p[k] !== null && String(p[k]) !== '')
			.sort()
		const str = keys.map((k) => `${k}=${String(p[k])}`).join('&') + `&key=${secret}`
		return md5Hex(str, true)
	}

	if (mode === 'sort_key_md5_lower') {
		const p = { ...body }
		delete p.sign
		const keys = Object.keys(p)
			.filter((k) => p[k] !== undefined && p[k] !== null && String(p[k]) !== '')
			.sort()
		const str = keys.map((k) => `${k}=${String(p[k])}`).join('&') + `&key=${secret}`
		return md5Hex(str, false)
	}

	if (mode === 'concat_md5_lower') {
		const appKey = trimEnv('SMARTLINK_FIELD_APP_ID') || 'appId'
		const snKey = trimEnv('SMARTLINK_FIELD_SN') || 'sn'
		const msgKey = trimEnv('SMARTLINK_FIELD_MSG') || 'msg'
		const s =
			String(body[appKey] || '') +
			String(body[snKey] || '') +
			String(body[msgKey] || '') +
			String(body[tsKey] || '') +
			secret
		return md5Hex(s, false)
	}

	if (mode === 'concat_md5_upper') {
		const appKey = trimEnv('SMARTLINK_FIELD_APP_ID') || 'appId'
		const snKey = trimEnv('SMARTLINK_FIELD_SN') || 'sn'
		const msgKey = trimEnv('SMARTLINK_FIELD_MSG') || 'msg'
		const s =
			String(body[appKey] || '') +
			String(body[snKey] || '') +
			String(body[msgKey] || '') +
			String(body[tsKey] || '') +
			secret
		return md5Hex(s, true)
	}

	// 未知模式：不签名（便于你先打通 URL，再在文档中核对算法后设置 mode）
	return ''
}

function postToSpeaker(urlStr, bodyObj, contentType, extraHeaders) {
	return new Promise((resolve) => {
		try {
			const data =
				contentType.indexOf('json') !== -1
					? JSON.stringify(bodyObj)
					: new URLSearchParams(
							Object.fromEntries(Object.entries(bodyObj).map(([k, v]) => [k, String(v)]))
						).toString()
			const u = new URL(urlStr)
			const lib = u.protocol === 'https:' ? https : http
			const headers = {
				'Content-Type': contentType,
				'Content-Length': Buffer.byteLength(data, 'utf8'),
				...(extraHeaders && typeof extraHeaders === 'object' ? extraHeaders : {})
			}
			const req = lib.request(
				{
					hostname: u.hostname,
					port: u.port || (u.protocol === 'https:' ? 443 : 80),
					path: u.pathname + u.search,
					method: 'POST',
					headers,
					timeout: 15000
				},
				(res) => {
					let chunks = []
					res.on('data', (c) => chunks.push(c))
					res.on('end', () => {
						const txt = Buffer.concat(chunks).toString('utf8').slice(0, 2000)
						let parsed = null
						try {
							parsed = txt ? JSON.parse(txt) : null
						} catch (_) {}
						if (res.statusCode && res.statusCode >= 400) {
							console.warn('[smartlinkSpeaker] HTTP', res.statusCode, txt)
						} else {
							try {
								const j = parsed || JSON.parse(txt)
								if (j && j.respCode && j.respCode !== '0000') {
									console.warn('[smartlinkSpeaker] resp', j.respCode, j.respMsg || '', txt.slice(0, 500))
								}
							} catch (_) {
								if (txt && txt.length) console.warn('[smartlinkSpeaker] body', txt.slice(0, 300))
							}
						}
						resolve({
							ok: !!(res.statusCode && res.statusCode < 400 && (!parsed?.respCode || parsed.respCode === '0000')),
							statusCode: res.statusCode || 0,
							respCode: parsed?.respCode || '',
							respMsg: parsed?.respMsg || '',
							body: txt
						})
					})
				}
			)
			req.on('error', (e) => {
				console.warn('[smartlinkSpeaker] request error:', e.message)
				resolve({ ok: false, statusCode: 0, respCode: 'REQUEST_ERROR', respMsg: e.message, body: '' })
			})
			req.on('timeout', () => {
				req.destroy()
				console.warn('[smartlinkSpeaker] timeout')
				resolve({ ok: false, statusCode: 0, respCode: 'TIMEOUT', respMsg: 'timeout', body: '' })
			})
			req.write(data)
			req.end()
		} catch (e) {
			console.warn('[smartlinkSpeaker]', e.message)
			resolve({ ok: false, statusCode: 0, respCode: 'EXCEPTION', respMsg: e.message, body: '' })
		}
	})
}

function maskSecret(v) {
	const s = String(v || '')
	if (!s) return ''
	if (s.length <= 8) return '***'
	return s.slice(0, 4) + '***' + s.slice(-4)
}

async function getSpeakerSetupReport(storeId) {
	const url = trimEnv('SMARTLINK_SPEAKER_URL')
	const sid = storeId ? String(storeId) : ''
	const paymsgSn = sid ? normalizeSn(await getPaymsgSnForStore(sid)) : ''
	const snLegacy = normalizeSn(sid ? deviceSnForStore(sid) : trimEnv('SMARTLINK_DEVICE_SN'))
	const token = trimEnv('SMARTLINK_TOKEN')
	const secret = trimEnv('SMARTLINK_APP_SECRET')
	const mode = trimEnv('SMARTLINK_SIGN_MODE') || 'sort_key_md5_upper'
	const paymsg = isPaymsgMode()
	const boundForPaymsg = paymsg && sid ? !!paymsgSn : !!snLegacy
	return {
		configured: isConfigured(),
		mode: paymsg ? 'paymsg' : 'general',
		url,
		deviceSn: (paymsg && sid ? paymsgSn : snLegacy) || '',
		paymsgStoreBound: paymsg && sid ? boundForPaymsg : null,
		paymsgWillNotifyOnPay: paymsg && sid ? boundForPaymsg : null,
		tokenMasked: maskSecret(token),
		secretMasked: maskSecret(secret),
		signMode: mode,
		missing: [
			!url ? 'SMARTLINK_SPEAKER_URL' : '',
			paymsg && sid && !paymsgSn
				? `店铺 ${sid} 未绑定音响 SN（请在后台店铺填写 speakerSn，或 SMARTLINK_DEVICE_SN_MAP，或设 SMARTLINK_DEVICE_SN_FALLBACK=1）`
				: '',
			!token && !secret ? 'SMARTLINK_TOKEN/SMARTLINK_APP_SECRET' : ''
		].filter(Boolean)
	}
}

async function sendSpeakerForOrder(order) {
	if (!order) return { ok: false, respCode: 'INVALID_ORDER', respMsg: 'order is required', body: '' }
	if (!isConfigured()) return { ok: false, respCode: 'NOT_CONFIGURED', respMsg: 'speaker env not configured', body: '' }
	const url = trimEnv('SMARTLINK_SPEAKER_URL')
	const appId = trimEnv('SMARTLINK_APP_ID')
	const secret = trimEnv('SMARTLINK_APP_SECRET') || trimEnv('SMARTLINK_TOKEN')
	const sn = normalizeSn(
		isPaymsgMode() ? await getPaymsgSnForStore(order.storeId) : deviceSnForStore(order.storeId)
	)
	if (!sn) {
		const msg = isPaymsgMode()
			? '该店铺未绑定音响 SN（数据库 speakerSn / 环境 MAP），已跳过播报'
			: 'device sn missing'
		return { ok: false, respCode: isPaymsgMode() ? 'NO_STORE_SN_BINDING' : 'NO_DEVICE_SN', respMsg: msg, body: '' }
	}
	const ct =
		trimEnv('SMARTLINK_CONTENT_TYPE') === 'form'
			? 'application/x-www-form-urlencoded; charset=utf-8'
			: 'application/json; charset=utf-8'
	if (isPaymsgMode()) {
		const fen = Math.round((parseFloat(order.total) || 0) * 100)
		if (fen < 1) return { ok: false, respCode: 'INVALID_AMOUNT', respMsg: 'amount too small', body: '' }
		const token = trimEnv('SMARTLINK_TOKEN')
		const kToken = trimEnv('SMARTLINK_FIELD_TOKEN') || 'token'
		const kSign = trimEnv('SMARTLINK_FIELD_SIGN') || 'sign'
		const kIndex = trimEnv('SMARTLINK_PAYMSG_FIELD_INDEX') || 'index'
		const kSn = trimEnv('SMARTLINK_PAYMSG_FIELD_SN') || 'sn'
		const kPrice = trimEnv('SMARTLINK_PAYMSG_FIELD_PRICE') || 'price'
		const kPt = trimEnv('SMARTLINK_PAYMSG_FIELD_PT') || 'pt'
		const kTraceNo = trimEnv('SMARTLINK_PAYMSG_FIELD_TRACE_NO') || 'trace_no'
		const kTraceTime = trimEnv('SMARTLINK_PAYMSG_FIELD_TRACE_TIME') || 'trace_time'
		const kVol = trimEnv('SMARTLINK_PAYMSG_FIELD_VOL') || 'vol'
		const kAddition = trimEnv('SMARTLINK_PAYMSG_FIELD_ADDITION') || 'addition'
		const baseBody = { ...parseExtraJson() }
		baseBody[kIndex] = genPaymsgIndex()
		baseBody[kPrice] = String(fen)
		baseBody[kPt] = payTypeToPt(order.payType)
		baseBody[kTraceNo] = genTraceNo(order)
		baseBody[kTraceTime] = formatTraceTime(new Date())
		// 图 2 可选字段：音量、是否播自定义收款后缀（与 Apifox 示例一致；不需要可设 SMARTLINK_PAYMSG_SKIP_EXTRA=1）
		if (trimEnv('SMARTLINK_PAYMSG_SKIP_EXTRA') !== '1' && trimEnv('SMARTLINK_PAYMSG_SKIP_EXTRA') !== 'true') {
			const volStr = trimEnv('SMARTLINK_PAYMSG_VOL')
			if (volStr !== '' && volStr !== 'off') {
				const v = parseInt(volStr, 10)
				if (!Number.isNaN(v)) baseBody[kVol] = Math.min(100, Math.max(0, v))
			} else {
				baseBody[kVol] = 60
			}
			const addStr = trimEnv('SMARTLINK_PAYMSG_ADDITION')
			if (addStr !== '' && addStr !== 'off') {
				baseBody[kAddition] = addStr === '1' || addStr === 'true' ? 1 : 0
			} else {
				baseBody[kAddition] = 1
			}
		}
		if (token) baseBody[kToken] = token
		if (appId) {
			const kApp = trimEnv('SMARTLINK_PAYMSG_APPID_FIELD') || 'appid'
			baseBody[kApp] = appId
		}
		const mode = trimEnv('SMARTLINK_SIGN_MODE') || 'sort_key_md5_upper'
		const explicitHeaderName = trimEnv('SMARTLINK_TOKEN_HEADER')
		const tryHeaderNames = explicitHeaderName ? [explicitHeaderName] : ['', 'token', 'Authorization']
		const trySnKeys = trimEnv('SMARTLINK_PAYMSG_FIELD_SN')
			? [kSn]
			: ['sn', 'device_sn', 'deviceSn']
		let last = null
		for (const snKey of trySnKeys) {
			for (const headerName of tryHeaderNames) {
				const body = { ...baseBody, [snKey]: sn }
				const sign = computeSign(body, secret, mode)
				if (sign) body[kSign] = sign
				const hdrVal = headerName === 'Authorization' ? `Bearer ${token}` : token
				const extraHeaders = headerName && token ? { [headerName]: hdrVal } : undefined
				const r = await postToSpeaker(url, body, ct, extraHeaders)
				const sent = { ...body }
				if (sent[kToken]) sent[kToken] = maskSecret(sent[kToken])
				last = { ...r, sent, tried: { snKey, headerName: headerName || '(none)' } }
				// 成功直接返回；若 SN/参数类错误则继续尝试兼容字段名
				if (r?.ok || r?.respCode === '0000') return last
				if (!['0002', '0006', '0007', '0008', '0009'].includes(String(r?.respCode || ''))) return last
			}
		}
		return last || { ok: false, respCode: 'NO_RESULT', respMsg: 'speaker request has no result', body: '' }
	}
	const mode = trimEnv('SMARTLINK_SIGN_MODE') || 'sort_key_md5_upper'
	const useSeconds = trimEnv('SMARTLINK_TIMESTAMP_SECONDS') === '1' || trimEnv('SMARTLINK_TIMESTAMP_SECONDS') === 'true'
	const ts = useSeconds ? Math.floor(Date.now() / 1000) : Date.now()
	const kApp = trimEnv('SMARTLINK_FIELD_APP_ID') || 'appId'
	const kSn = trimEnv('SMARTLINK_FIELD_SN') || 'sn'
	const kMsg = trimEnv('SMARTLINK_FIELD_MSG') || 'msg'
	const kTs = trimEnv('SMARTLINK_FIELD_TS') || 'timestamp'
	const kSign = trimEnv('SMARTLINK_FIELD_SIGN') || 'sign'
	const body = {
		...parseExtraJson(),
		[kApp]: appId,
		[kSn]: sn,
		[kMsg]: buildSpeakText(order),
		[kTs]: ts
	}
	const sign = computeSign(body, secret, mode)
	if (sign) body[kSign] = sign
	const r = await postToSpeaker(url, body, ct)
	return { ...r, sent: body }
}

/**
 * 门店当面付订单已支付时调用（异步，不阻塞接口）
 * @param {object} order pickupType=store_counter, status=paid
 */
function notifyStoreCounterPaid(order) {
	if (!order || order.pickupType !== 'store_counter' || order.status !== 'paid') return
	if (!isConfigured()) return
	setImmediate(() => {
		;(async () => {
			if (isPaymsgMode() && !normalizeSn(await getPaymsgSnForStore(order.storeId))) return
			const r = await sendSpeakerForOrder(order)
			if (!r || !r.ok) {
				console.warn('[smartlinkSpeaker] notify failed:', r?.respCode || '', r?.respMsg || '', (r?.body || '').slice(0, 300))
			}
		})().catch(() => {})
	})
}

module.exports = { notifyStoreCounterPaid, isConfigured, getSpeakerSetupReport, sendSpeakerForOrder, buildSpeakText }
