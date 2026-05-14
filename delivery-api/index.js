/**
 * 外卖小程序后端 API（前后端分离，独立部署）
 * 运行: npm start 或 node index.js
 * 端口: 3000（可通过 PORT 环境变量修改）
 * 微信登录需配置: 在 .env 中填写 WECHAT_APPID、WECHAT_SECRET
 */
const path = require('path')
const fs = require('fs')
// 必须相对 index.js 所在目录加载，勿依赖 process.cwd()；pm2/systemd 工作目录常不是项目根，否则读不到 DB_* 会一直写 JSON 不写库
require('dotenv').config({ path: path.join(__dirname, '.env') })
const express = require('express')
const cors = require('cors')
const https = require('https')
const app = express()

app.set('trust proxy', 1)  // 支持 Nginx 反向代理
app.use(cors())

// 微信支付回调需 raw body 验签，必须在 express.json 之前
const wechatpay = require('./lib/wechatpay')
app.post('/api/pay/notify/order', express.raw({ type: 'application/json' }), async (req, res) => {
	const body = req.body?.toString?.() || JSON.stringify(req.body || {})
	const decrypted = await wechatpay.verifyAndDecryptNotify(req.headers, body)
	if (!decrypted || decrypted.event_type !== 'TRANSACTION.SUCCESS') {
		return res.status(400).json({ code: 'FAIL', message: '验签失败或非支付成功' })
	}
	const { out_trade_no } = decrypted
	const order = await store.getOrderByOrderNo(out_trade_no) || await store.getOrder(out_trade_no)
	if (order && order.status === 'pending') {
		await store.updateOrder(order.id, { status: 'paid' })
		const paid = await store.getOrder(order.id)
		if (paid && paid.pickupType === 'store_counter') smartlinkSpeaker.notifyStoreCounterPaid(paid)
	}
	res.status(200).json({ code: 'SUCCESS', message: '成功' })
})
app.post('/api/pay/notify/recharge', express.raw({ type: 'application/json' }), async (req, res) => {
	const body = req.body?.toString?.() || JSON.stringify(req.body || {})
	const decrypted = await wechatpay.verifyAndDecryptNotify(req.headers, body)
	if (!decrypted || decrypted.event_type !== 'TRANSACTION.SUCCESS') {
		return res.status(400).json({ code: 'FAIL', message: '验签失败或非支付成功' })
	}
	const { out_trade_no } = decrypted
	const ro = await store.getRechargeOrderByNo(out_trade_no)
	if (ro && ro.status === 'pending') {
		const user = await store.getOrCreateUser(ro.userId)
		const newBal = (parseFloat(user.balance) || 0) + parseFloat(ro.amount)
		await store.updateUser(ro.userId, { balance: newBal })
		await store.updateRechargeOrder(out_trade_no, { status: 'paid' })
	}
	res.status(200).json({ code: 'SUCCESS', message: '成功' })
})

app.use(express.json({ limit: '10mb' }))

// 反向代理可能会“剥掉”请求路径中的 `/api` 一层，导致 Node 实际收到的路径变为
// `/order/...` 而不是 `/api/order/...`。为兼容该场景，对常见 API 模块做兜底重写。
app.use((req, res, next) => {
	const p = req.url || ''
	if (!p.startsWith('/api/')) {
		const pathOnly = p.split('?')[0] || ''
		if (pathOnly.startsWith('/order/') || pathOnly === '/order' ||
			pathOnly.startsWith('/user/') || pathOnly === '/user' ||
			pathOnly.startsWith('/store/') || pathOnly === '/store' ||
			pathOnly.startsWith('/goods/') || pathOnly === '/goods' ||
			pathOnly.startsWith('/cart/') || pathOnly === '/cart' ||
			pathOnly.startsWith('/merchant/') || pathOnly === '/merchant' ||
			pathOnly.startsWith('/rider/') || pathOnly === '/rider' ||
			pathOnly.startsWith('/common/') ||
			pathOnly.startsWith('/debug/') || pathOnly === '/debug' ||
			pathOnly.startsWith('/pos/') || pathOnly === '/pos'
		) {
			req.url = '/api' + p
		}
	}
	next()
})

/**
 * 上传目录：未配置时默认用「项目上一级」的 data/delivery-uploads，覆盖发布整个 delivery-api 目录时一般不删上一级，商品图可保留。
 * 仍可通过 .env 的 UPLOAD_DIR 指定任意绝对路径（推荐生产用 /var/lib/delivery/uploads）。
 */
function resolveUploadDir() {
	const configured = process.env.UPLOAD_DIR && String(process.env.UPLOAD_DIR).trim()
	const defaultOutsideProject = path.resolve(__dirname, '..', 'data', 'delivery-uploads')
	const dir = configured ? path.resolve(configured) : defaultOutsideProject
	if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
	if (!configured) {
		const legacyInsideProject = path.join(__dirname, 'uploads')
		if (fs.existsSync(legacyInsideProject) && path.resolve(legacyInsideProject) !== dir) {
			try {
				let n = 0
				for (const f of fs.readdirSync(legacyInsideProject)) {
					const src = path.join(legacyInsideProject, f)
					const dest = path.join(dir, f)
					if (!fs.statSync(src).isFile() || fs.existsSync(dest)) continue
					fs.copyFileSync(src, dest)
					n++
				}
				if (n) console.log(`[upload] 已从旧目录复制 ${n} 个文件到持久目录: ${dir}`)
			} catch (e) {
				console.warn('[upload] 旧 uploads 迁移跳过:', e.message)
			}
		}
	}
	return dir
}
const UPLOAD_DIR = resolveUploadDir()
app.use('/uploads', express.static(UPLOAD_DIR))
app.get(['/admin', '/admin/'], (req, res) => {
	res.sendFile(path.join(__dirname, 'admin', 'index.html'))
})
app.use('/admin', express.static(path.join(__dirname, 'admin')))

const crypto = require('crypto')
const QRCode = require('qrcode')
const store = require('./store-adapter')
const {
	formatDateTimeChina,
	nowChinaDateTime,
	todayChinaDateString,
	toApiDateTime,
	normalizeApiDateFieldsDeep
} = require('./lib/datetime')
const smartlinkSpeaker = require('./lib/smartlinkSpeaker')
const { parsePayFlag, normalizeStorePayOptions, payTypeNotAllowedMessage } = require('./lib/storePayOptions')
const { normalizeDiscountPercent, discountPercentToMultiplier } = require('./lib/storeDiscount')
const genOrderNo = () => 'ORD' + Date.now() + Math.random().toString(36).slice(2, 8)
const { PREFIX: USER_NO_PREFIX, formatUserNo } = require('./user-no')

/** 消费机 API：需在 .env 配置 POS_API_SECRET；请求头 X-POS-Secret 或 Authorization Bearer */
function requirePosApiSecret(req, res, next) {
	const secret = process.env.POS_API_SECRET && String(process.env.POS_API_SECRET).trim()
	if (!secret) {
		return res.status(503).json(resErr('服务端未配置 POS_API_SECRET，已拒绝消费机接口调用'))
	}
	const headerKey = (req.headers['x-pos-secret'] || req.headers['x-pos-key'] || '').trim()
	const bearer = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim()
	const provided = headerKey || bearer
	if (!provided || provided !== secret) {
		return res.status(401).json(resErr('消费机接口密钥无效'))
	}
	next()
}

/** 收银机设备 SN 与后台 stores.posDeviceSn 一致（与智网云「音响 SN」speakerSn 无关）；未传则不校验 */
function normalizePosDeviceSn(s) {
	return String(s || '')
		.trim()
		.replace(/\s+/g, '')
		.toUpperCase()
		.slice(0, 64)
}

/**
 * 若请求携带设备 SN，则须与唯一店铺的 posDeviceSn 绑定，且与请求中的 storeId 一致；未传 storeId 时自动使用绑定店铺。
 */
async function resolvePosStoreIdWithDeviceBinding(req, requestedStoreId) {
	const sid =
		requestedStoreId != null && String(requestedStoreId).trim() !== ''
			? String(requestedStoreId).trim()
			: ''
	const headerSn = (
		req.headers['x-pos-device-sn'] ||
		req.headers['x-pos-sn'] ||
		req.headers['x-device-sn'] ||
		''
	).trim()
	const bodySn =
		req.body && req.body.deviceSn != null && String(req.body.deviceSn).trim() !== ''
			? String(req.body.deviceSn).trim()
			: ''
	const querySn =
		req.query && req.query.deviceSn != null && String(req.query.deviceSn).trim() !== ''
			? String(req.query.deviceSn).trim()
			: ''
	const sn = normalizePosDeviceSn(headerSn || bodySn || querySn)
	if (!sn) return { ok: true, storeId: sid }
	const list = await store.getStoresByPosDeviceSn(sn)
	if (!list.length) {
		return {
			ok: false,
			msg: '收银设备 SN 未绑定任何店铺：请在管理后台该店铺「收银设备 SN」填写，并与收银端设置一致'
		}
	}
	if (list.length > 1) {
		return { ok: false, msg: '该设备 SN 被多个店铺绑定，请在后台修改为唯一' }
	}
	const bound = list[0]
	const bid = String(bound.id || '').trim()
	if (!bid) return { ok: false, msg: '店铺数据异常' }
	if (sid && sid !== bid) {
		return {
			ok: false,
			msg: `该设备已绑定店铺「${bound.name || '店铺'}」（${bid}），不可为其他店铺（${sid}）收款`
		}
	}
	return { ok: true, storeId: bid }
}

function normalizePosScanChars(s) {
	let t = String(s || '')
		.replace(/^\uFEFF/, '')
		.replace(/[\u200B-\u200D\uFEFF]/g, '')
		.replace(/\r\n/g, '\n')
	t = t.replace(/[\uFF10-\uFF19]/g, (ch) =>
		String.fromCharCode(ch.charCodeAt(0) - 0xff10 + 0x30)
	)
	t = t.replace(/[\uFF21-\uFF3A]/g, (ch) =>
		String.fromCharCode(ch.charCodeAt(0) - 0xff21 + 0x41)
	)
	t = t.replace(/[\uFF41-\uFF5A]/g, (ch) =>
		String.fromCharCode(ch.charCodeAt(0) - 0xff41 + 0x61)
	)
	return t
}

/** 小程序会员付款码动态令牌（扫码串前缀 `MB1.`，HMAC 防伪造；与静态 ZWF/uid 并存） */
const MEMBER_PAY_QR_PREFIX = 'MB1.'

function getMemberPayQrSecret() {
	const own = process.env.MEMBER_PAY_QR_SECRET && String(process.env.MEMBER_PAY_QR_SECRET).trim()
	if (own) return own
	const pos = process.env.POS_API_SECRET && String(process.env.POS_API_SECRET).trim()
	if (pos) return pos
	return 'dev-member-pay-qr-change-me'
}

function b64urlToBuffer(s) {
	let t = String(s).replace(/-/g, '+').replace(/_/g, '/')
	while (t.length % 4) t += '='
	return Buffer.from(t, 'base64')
}

function bufferToB64url(buf) {
	return Buffer.from(buf)
		.toString('base64')
		.replace(/\+/g, '-')
		.replace(/\//g, '_')
		.replace(/=+$/g, '')
}

/**
 * @param {string} userId 与登录态一致的用户 id（通常为 openid）
 * @param {number} ttlSec
 * @returns {{ token: string, exp: number }}
 */
function createMemberPayQrToken(userId, ttlSec) {
	const uid = String(userId || '').trim()
	if (!uid) throw new Error('no user')
	const exp = Math.floor(Date.now() / 1000) + ttlSec
	const payload = { sub: uid, exp }
	const p1 = bufferToB64url(Buffer.from(JSON.stringify(payload), 'utf8'))
	const secret = getMemberPayQrSecret()
	const sig16 = crypto.createHmac('sha256', secret).update(p1, 'utf8').digest().subarray(0, 16)
	const p2 = bufferToB64url(sig16)
	const token = MEMBER_PAY_QR_PREFIX + p1 + '.' + p2
	return { token, exp }
}

/** 验签成功返回用户 id；过期或无效返回 null（大小写不敏感仅针对前缀 MB1.） */
function tryResolveUserIdFromMemberPayQrToken(raw) {
	const s = normalizePosScanChars(String(raw || '')).trim()
	if (s.length < MEMBER_PAY_QR_PREFIX.length + 8) return null
	if (s.slice(0, MEMBER_PAY_QR_PREFIX.length).toUpperCase() !== MEMBER_PAY_QR_PREFIX) return null
	const rest = s.slice(MEMBER_PAY_QR_PREFIX.length)
	const lastDot = rest.lastIndexOf('.')
	if (lastDot < 1) return null
	const p1 = rest.slice(0, lastDot)
	const p2 = rest.slice(lastDot + 1)
	if (!p1 || !p2) return null
	try {
		const secret = getMemberPayQrSecret()
		const expected = crypto.createHmac('sha256', secret).update(p1, 'utf8').digest().subarray(0, 16)
		const sigBuf = b64urlToBuffer(p2)
		if (!sigBuf || sigBuf.length !== expected.length || !crypto.timingSafeEqual(sigBuf, expected)) return null
		const json = b64urlToBuffer(p1).toString('utf8')
		const payload = JSON.parse(json)
		const sub = payload && typeof payload.sub === 'string' ? payload.sub.trim() : ''
		if (!sub) return null
		const exp = Number(payload.exp)
		if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return null
		return sub
	} catch (_) {
		return null
	}
}

/** 从任意片段中提取 ZWF+7 位数字候选并 push */
function collectZwfKeysFromFragment(text, push) {
	const u = normalizePosScanChars(text).toUpperCase().replace(/\s/g, '')
	for (const m of u.match(/ZWF\d{7}/g) || []) push(m)
	for (const mm of u.matchAll(/ZWF(\d{1,9})/gi)) {
		const rawDigits = mm[1]
		if (!rawDigits || rawDigits.length > 7) continue
		const num = parseInt(rawDigits, 10)
		if (Number.isFinite(num) && num >= 0 && num <= 9999999) {
			push(formatUserNo(num))
			// 库中可能存在非 7 位宽写法（如 ZWF10085），补一条原样大写键
			if (rawDigits.length !== 7) {
				push((USER_NO_PREFIX + rawDigits).toUpperCase())
			}
		}
	}
}

/**
 * 扫码得到的会员号候选（按顺序依次尝试 DB 精确匹配）。
 * - 标准：ZWF + 7 位数字；支持在 **整段** 原文中出现（含 https 链接、scene、JSON；旧逻辑遇 http 直接 return [] 会导致永远查不到）。
 * - 动态会员码：`VC` + 16 位数字 + 6 位十六进制。
 */
function resolvePosMemberScanKeys(raw) {
	const out = []
	const push = (x) => {
		if (x == null || x === '') return
		const u = String(x).trim().toUpperCase().replace(/\s/g, '')
		if (!u || out.includes(u)) return
		out.push(u)
	}
	const rawStr = normalizePosScanChars(raw).trim()
	if (!rawStr) return []

	collectZwfKeysFromFragment(rawStr, push)
	if (out.length) return out

	const tTrim = rawStr.trim()
	if (tTrim.startsWith('{') && tTrim.endsWith('}')) {
		try {
			const j = JSON.parse(tTrim)
			for (const k of [
				'userNo',
				'memberNo',
				'user_no',
				'scanText',
				'scan',
				'code',
				'payload',
				'id',
				'userId',
				'uid',
				'openid',
			]) {
				if (j[k] != null && String(j[k]).trim() !== '') collectZwfKeysFromFragment(String(j[k]), push)
			}
		} catch (_) {}
	}
	if (out.length) return out

	if (/^https?:\/\//i.test(rawStr)) {
		try {
			const url = new URL(rawStr)
			const keys = ['userNo', 'memberNo', 'user_no', 'scan', 'code', 'no', 'scene', 'u', 'q']
			for (const k of keys) {
				const v = url.searchParams.get(k)
				if (v) collectZwfKeysFromFragment(decodeURIComponent(v), push)
			}
			collectZwfKeysFromFragment(url.pathname || '', push)
		} catch (_) {}
	}
	if (out.length) return out

	let t = rawStr.trim().toUpperCase()
	if (t.startsWith('MEMBER:')) t = t.slice(7).trim()
	t = normalizePosScanChars(t).replace(/\s/g, '').toUpperCase()
	const std = new RegExp(`^${USER_NO_PREFIX}\\d{7}$`, 'i')
	if (std.test(t)) {
		push(USER_NO_PREFIX + t.slice(USER_NO_PREFIX.length))
		return out
	}
	const embedded = t.match(/ZWF\d{7}/i)
	if (embedded) {
		push(embedded[0].toUpperCase())
		return out
	}
	// 旧版曾把 VC 内 16 位时间戳误解析成 ZWF，导致与真实会员号无关（如 ZWF7423418）；不再从 VC 推导会员号。
	if (/^ZWF\d{1,9}$/i.test(t) && !/^ZWF\d{7}$/i.test(t)) {
		const n = parseInt(t.slice(USER_NO_PREFIX.length), 10)
		if (Number.isFinite(n) && n >= 0 && n <= 9999999) {
			push(formatUserNo(n))
			push(t)
			return out
		}
	}
	if (/^\d{1,9}$/.test(t)) {
		const n = parseInt(t, 10)
		if (Number.isFinite(n) && n >= 0 && n <= 9999999) push(formatUserNo(n))
	}
	push(t)
	return out
}

/** 会员扣款/预览：ZWF 解析 → userNo 命中；否则按 **用户 id / openid** 命中（小程序常用 openid 制码）。 */
async function findMemberUserForPos(raw) {
	const t0 = normalizePosScanChars(String(raw || '')).trim()
	const mbUid = tryResolveUserIdFromMemberPayQrToken(t0)
	if (mbUid) {
		const u = await store.getUserByOpenidOrId(mbUid)
		if (u) return u
	}
	const userKeys = resolvePosMemberScanKeys(raw)
	for (const k of userKeys) {
		const u = await store.getUserByUserNo(k)
		if (u) return u
	}
	let t = normalizePosScanChars(String(raw || '')).trim()
	if (t.toUpperCase().startsWith('MEMBER:')) t = t.slice(7).trim()
	t = normalizePosScanChars(t).trim()
	const uidTagged = /^uid:([\w\-:.+@]+)$/i.exec(t)
	if (uidTagged) t = String(uidTagged[1] || '').trim()
	t = normalizePosScanChars(t).trim()
	if (!t || /^https?:\/\//i.test(t)) return null
	// 与收银端微信付款码宽度 15～24 位重叠时，会员接口仍可能收到纯数字 id；优先由扫码路由区分，此处仍尝试 id
	const numericShortId = /^\d{1,15}$/.test(t)
	if ((t.length >= 8 && t.length <= 72) || numericShortId) return store.getUserByOpenidOrId(t)
	return null
}

/** @deprecated 单一候选，请优先用 resolvePosMemberScanKeys；保留兼容旧调用 */
function normalizePosMemberUserNo(raw) {
	const keys = resolvePosMemberScanKeys(raw)
	return keys[0] || ''
}

function wxSuccessTimeToDisplay(str) {
	if (!str) return formatDateTimeLocal(new Date())
	const d = new Date(str)
	if (!Number.isNaN(d.getTime())) return formatDateTimeLocal(d)
	return String(str).replace('T', ' ').slice(0, 19)
}

/** DB RowDataPacket 等经 res.json 时可能丢字段；只输出白名单字段，保证 payBalance/payWechat 永为布尔且绝不返回 null */
function storeForApiJson(s, opts = {}) {
	const admin = !!(opts && opts.admin)
	if (s == null || typeof s !== 'object' || Array.isArray(s)) {
		const base = { id: '', name: '', address: '', phone: '', image: '', deliveryFee: 0, discount: 100, visible: true, payBalance: true, payWechat: true }
		if (admin) {
			base.speakerSn = ''
			base.posDeviceSn = ''
		}
		return base
	}
	let plain
	try {
		plain = JSON.parse(JSON.stringify(s))
	} catch (e) {
		plain = { ...s }
	}
	// 库里 NULL 序列化成 null 时，删掉键让 normalize 按「未配置」走默认 true
	if (plain && typeof plain === 'object') {
		if (plain.payBalance === null) delete plain.payBalance
		if (plain.payWechat === null) delete plain.payWechat
		if (plain.paybalance === null) delete plain.paybalance
		if (plain.paywechat === null) delete plain.paywechat
	}
	const n = normalizeStorePayOptions(plain)
	const bal = !!n.payBalance
	const wx = !!n.payWechat
	const out = {
		id: n.id,
		name: n.name ?? '',
		address: n.address ?? '',
		phone: n.phone ?? '',
		image: n.image ?? '',
		deliveryFee: n.deliveryFee,
		/** 店铺不再配置折扣，仅公司入驻折扣生效；固定 100 兼容旧前端字段 */
		discount: 100,
		/** 小程序是否展示该店铺，默认展示 */
		visible: toBoolFlag(plain.visible, true),
		createdAt: toApiDateTime(n.createdAt),
		payBalance: bal,
		payWechat: wx
	}
	if (admin) {
		const sn = n.speakerSn ?? n.speakersn
		out.speakerSn = sn != null && String(sn).trim() !== '' ? String(sn).trim() : ''
		const pds = plain.posDeviceSn ?? plain.posdevicesn ?? n.posDeviceSn
		out.posDeviceSn = pds != null && String(pds).trim() !== '' ? String(pds).trim().slice(0, 64) : ''
	}
	return out
}
const resOk = (data) => ({ code: 0, msg: 'success', data })
const resErr = (msg) => ({ code: -1, msg })
/** 统一成功 JSON：把 MySQL/Date 序列化产生的 ISO(Z) 等转为北京时间可读串 */
app.use((req, res, next) => {
	const send = res.json.bind(res)
	res.json = function (body) {
		try {
			if (body && typeof body === 'object' && body.code === 0 && Object.prototype.hasOwnProperty.call(body, 'data')) {
				body = { ...body, data: normalizeApiDateFieldsDeep(body.data) }
			}
		} catch (_) {}
		return send(body)
	}
	next()
})
const toBoolFlag = (v, d = false) => {
	if (typeof v === 'boolean') return v
	if (typeof v === 'number') return v !== 0
	if (typeof v === 'string') {
		const s = v.trim().toLowerCase()
		if (['1', 'true', 'yes', 'on'].includes(s)) return true
		if (['0', 'false', 'no', 'off'].includes(s)) return false
	}
	return d
}
const toTinyIntFlag = (v, d = 0) => (toBoolFlag(v, d !== 0) ? 1 : 0)
const getShowRiderSwitch = (settings) => {
	// 默认开启，避免升级后前端页面被意外隐藏
	return toBoolFlag(settings?.showRider, true)
}
function getShowHomeShortcutsSwitch(settings) {
	return toBoolFlag(settings?.showHomeShortcuts, true)
}

/** 便于在浏览器 Network 里区分：是否命中本 Node 服务（若看不到此头，说明请求被其它 PHP/网关处理） */
const DELIVERY_API_TAG = 'node-storePay-v2'
function sendDeliveryPing(req, res) {
	res.set('X-Delivery-Api', DELIVERY_API_TAG)
	res.json(resOk({ runtime: 'node', tag: DELIVERY_API_TAG, time: nowChinaDateTime() }))
}
// 同时注册带/不带 /api：宝塔里常见 proxy_pass 会剥掉 /api 前缀，Node 收到的是 /debug/ping
app.get('/api/debug/ping', sendDeliveryPing)
app.get('/debug/ping', sendDeliveryPing)

function pad2(n) { return String(n).padStart(2, '0') }
/** 业务时间展示：固定按北京时间，避免进程 TZ=UTC 时与「消费时间」体感不一致 */
function formatDateTimeLocal(d) {
	return formatDateTimeChina(d)
}
/** 消费记录展示：统一为 YYYY-MM-DD HH:mm:ss */
function consumptionTimeToSeconds(t) {
	if (t == null || t === '') return ''
	const s = String(t).trim()
	if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s)) return s
	if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(s)) return `${s}:00`
	if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(s)) {
		const d = new Date(s)
		if (!Number.isNaN(d.getTime())) return formatDateTimeLocal(d)
	}
	const d2 = new Date(s.replace(/-/g, '/'))
	if (!Number.isNaN(d2.getTime())) return formatDateTimeLocal(d2)
	return s
}

/** ORD{Date.now}{6位随机}、CP{Date.now}{8位随机}，用于从单号还原真实下单时刻 */
function orderNoToEpochMs(orderNo) {
	const s = String(orderNo || '')
	if (s.startsWith('ORD') && s.length >= 3 + 10 + 6) {
		const body = s.slice(3)
		const tsStr = body.slice(0, -6)
		if (/^\d{10,}$/.test(tsStr)) {
			const ms = Number(tsStr)
			if (Number.isFinite(ms) && ms > 0) return ms
		}
	}
	if (s.startsWith('CP') && s.length >= 2 + 10 + 8) {
		const body = s.slice(2)
		const tsStr = body.slice(0, -8)
		if (/^\d{10,}$/.test(tsStr)) {
			const ms = Number(tsStr)
			if (Number.isFinite(ms) && ms > 0) return ms
		}
	}
	return null
}

const ORDER_DISPLAY_MS_MIN = 946684800000
const ORDER_DISPLAY_MS_MAX = 4102444800000

/** 消费/订单列表展示时间：优先按单号内嵌时间戳格式化为北京时间，修正旧库 createTime 误存为 UTC 的问题 */
function orderConsumptionDisplayTime(o) {
	const ms = orderNoToEpochMs(o?.orderNo)
	if (ms != null && ms >= ORDER_DISPLAY_MS_MIN && ms <= ORDER_DISPLAY_MS_MAX) {
		return formatDateTimeChina(new Date(ms))
	}
	return consumptionTimeToSeconds(o?.createTime)
}
/**
 * 解析“有效截止时间”，支持：
 * 1) 时间字符串：`YYYY-MM-DD HH:mm:ss` / `YYYY-MM-DD HH:mm`
 * 2) 时间戳（秒/毫秒）：数字或数字字符串
 * 返回 { validUntil, ts }，ts 为毫秒时间戳。
 */
function parseValidUntil(input) {
	if (input === undefined || input === null) return null
	const s0 = typeof input === 'string' ? input.trim() : input
	if (s0 === '' || s0 === 0) return null

	// numeric timestamp
	if (typeof s0 === 'number' || (typeof s0 === 'string' && /^\d+(\.\d+)?$/.test(s0))) {
		const num = typeof s0 === 'number' ? s0 : Number(s0)
		if (!Number.isFinite(num) || num <= 0) return null
		// 10 位左右视为秒
		const ms = num < 1e12 ? Math.floor(num * 1000) : Math.floor(num)
		const d = new Date(ms)
		if (Number.isNaN(d.getTime())) return null
		return { validUntil: formatDateTimeLocal(d), ts: d.getTime() }
	}

	// datetime string
	if (typeof s0 !== 'string') return null
	const s = s0
	const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/)
	if (!m) return null
	const y = Number(m[1])
	const mo = Number(m[2])
	const day = Number(m[3])
	const hh = m[4] == null ? null : Number(m[4])
	const mm = m[5] == null ? null : Number(m[5])
	const ss = m[6] == null ? 0 : Number(m[6])
	// 要求必须带“时分”（否则后台不清楚有效到什么时刻）
	if (hh === null || mm === null) return null
	const d = new Date(y, mo - 1, day, hh, mm, ss)
	if (Number.isNaN(d.getTime())) return null
	return { validUntil: formatDateTimeLocal(d), ts: d.getTime() }
}

function csvEscapeCell(s) {
	const t = String(s ?? '')
	if (/[",\r\n]/.test(t)) return '"' + t.replace(/"/g, '""') + '"'
	return t
}
/** 简单 CSV 解析（支持 UTF-8 BOM、逗号/制表符分隔、基础引号字段） */
function parseSimpleCsv(text) {
	const raw = String(text || '').replace(/^\ufeff/, '')
	const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean)
	if (!lines.length) return { rows: [] }
	const splitLine = (line) => {
		const out = []
		let cur = ''
		let q = false
		for (let i = 0; i < line.length; i++) {
			const ch = line[i]
			if (ch === '"') {
				if (q && line[i + 1] === '"') {
					cur += '"'
					i++
					continue
				}
				q = !q
			} else if ((ch === ',' || ch === '\t') && !q) {
				out.push(cur.trim())
				cur = ''
			} else cur += ch
		}
		out.push(cur.trim())
		return out
	}
	const headers = splitLine(lines[0]).map(h => h.replace(/^\ufeff/g, '').trim())
	const rows = []
	for (let i = 1; i < lines.length; i++) {
		const cols = splitLine(lines[i])
		const row = {}
		headers.forEach((h, j) => { row[h] = cols[j] != null ? String(cols[j]).trim() : '' })
		rows.push(row)
	}
	return { rows }
}
function pickImportValue(row, keys = [], fallbackIndex = -1) {
	if (!row || typeof row !== 'object') return ''
	for (const k of keys) {
		const v = row[k]
		if (v != null && String(v).trim() !== '') return String(v).trim()
	}
	if (fallbackIndex >= 0) {
		const vals = Object.values(row)
		const v = vals[fallbackIndex]
		if (v != null && String(v).trim() !== '') return String(v).trim()
	}
	return ''
}
function findCompanyByNameFromList(companies, name) {
	const n = String(name || '').trim()
	if (!n) return null
	let c = companies.find(x => String(x.name || '').trim() === n)
	if (c) return c
	const nl = n.toLowerCase()
	return companies.find(x => String(x.name || '').trim().toLowerCase() === nl) || null
}
async function resolveUserForAdminImport(idCell) {
	const id = String(idCell || '').trim().replace(/^\ufeff/, '')
	if (!id) return null
	let u = await store.getUserByUserNo(id)
	if (u) return u
	return await store.getUser(id)
}
/** 是否已离职（users.resigned 或 JSON 存量缺省视为在职） */
function isUserResigned(u) {
	if (!u || typeof u !== 'object') return false
	const v = u.resigned
	return v === true || v === 1 || v === '1' || String(v).toLowerCase() === 'true'
}
/** 充值/调账流水类型（与单号前缀约定一致） */
function ledgerKindFromOrderNo(orderNo) {
	const on = String(orderNo || '')
	if (on.startsWith('CLR_')) return '离职清零'
	if (on.startsWith('ADJ_')) return '手动调账'
	return '充值'
}
/** 已支付类订单的有效实收（元）= 订单 total 减去累计已退款；待支付为 0 */
function orderNetPaidAmount(o) {
	const st = String(o?.status || '')
	if (st === 'pending') return 0
	const total = parseFloat(o?.total) || 0
	const refunded = parseFloat(o?.refundedAmount) || 0
	return Math.max(0, Number((total - refunded).toFixed(2)))
}
/** 管理端对账（纯函数）：与 computeAdminUserFinanceSummary 同一套规则，便于列表页批量汇总时只查一次订单表 */
function computeAdminUserFinanceSummaryFromRows(userId, balanceInput, recharges, allOrders) {
	const uid = String(userId || '').trim()
	const balance = Number((parseFloat(balanceInput) || 0).toFixed(2))
	if (!uid) return { totalRecharge: 0, totalConsumed: 0, balance: 0 }
	let totalRecharge = 0
	let walletOutFromLedger = 0
	for (const row of recharges || []) {
		if (String(row?.status || '').toLowerCase() !== 'paid') continue
		const a = parseFloat(row.amount)
		if (!Number.isFinite(a)) continue
		if (a > 0) {
			totalRecharge += a
			continue
		}
		if (a < 0) {
			const on = String(row?.orderNo || '')
			if (on.startsWith('ADJ_') || on.startsWith('CLR_')) walletOutFromLedger += -a
		}
	}
	const revenueStatuses = new Set(['paid', 'delivering', 'done', 'refunded'])
	let orderConsumed = 0
	for (const o of allOrders || []) {
		if (String(o?.userId || '') !== uid) continue
		if (!revenueStatuses.has(String(o?.status || ''))) continue
		orderConsumed += orderNetPaidAmount(o)
	}
	const totalConsumed = orderConsumed + walletOutFromLedger
	return {
		totalRecharge: Number(totalRecharge.toFixed(2)),
		totalConsumed: Number(totalConsumed.toFixed(2)),
		balance
	}
}
/** 管理端对账：已付正数入账合计、消费合计（订单实付 + 钱包负向流水绝对值）、当前钱包余额 */
async function computeAdminUserFinanceSummary(userId) {
	const uid = String(userId || '').trim()
	if (!uid) return { totalRecharge: 0, totalConsumed: 0, balance: 0 }
	const user = await store.getOrCreateUser(uid)
	const balance = parseFloat(user?.balance) || 0
	const recharges = await store.getRechargeOrdersByUser(uid)
	const orders = await store.getAllOrders()
	return computeAdminUserFinanceSummaryFromRows(uid, balance, recharges, orders)
}
async function buildAdminUserListRows(query = {}) {
	const usersMap = await store.getAllUsers()
	let users = Object.keys(usersMap).length ? Object.values(usersMap) : [{ id: 'u1', nickName: '默认用户', avatarUrl: '', balance: 0 }]
	const userAddressMap = {}
	await Promise.all(
		users.map(async (u) => {
			try {
				const list = (await store.getAddresses(u.id)) || []
				userAddressMap[u.id] = pickPrimaryUserAddressFromList(list)
			} catch (e) {
				userAddressMap[u.id] = null
			}
		})
	)
	const stores = await store.getStores()
	const companies = await store.getUserCompanies()
	const storeNameMap = stores.reduce((m, s) => {
		m[String(s.id)] = s.name || ''
		return m
	}, {})
	const companyMap = companies.reduce((m, c) => {
		m[String(c.id)] = c
		return m
	}, {})
	const orders = await store.getAllOrders()
	let rows = users.map(u => {
		const addr = userAddressMap[u.id] || null
		const realName = String(addr?.contact || '').trim()
		const phone = String(addr?.phone || '').trim()
		const bindStoreId = u.bindStoreId != null && String(u.bindStoreId).trim() !== '' ? String(u.bindStoreId).trim() : ''
		const merchantVerifyStoreId =
			u.merchantVerifyStoreId != null && String(u.merchantVerifyStoreId).trim() !== ''
				? String(u.merchantVerifyStoreId).trim()
				: ''
		const companyId = u.companyId != null && String(u.companyId).trim() !== '' ? String(u.companyId).trim() : ''
		const company = companyId ? companyMap[companyId] : null
		const companyStoreId = company && company.storeId != null ? String(company.storeId) : ''
		const resigned = isUserResigned(u)
		return {
			...u,
			balance: parseFloat(u.balance) || 0,
			bindStoreId,
			bindStoreName: bindStoreId ? (storeNameMap[bindStoreId] || '') : '',
			merchantVerifyStoreId,
			merchantVerifyStoreName: merchantVerifyStoreId ? (storeNameMap[merchantVerifyStoreId] || '') : '',
			realName: realName || '----',
			phone: phone || '----',
			companyId,
			companyName: company?.name || '',
			companyStoreId: companyStoreId || '',
			companyStoreName: companyStoreId ? (storeNameMap[companyStoreId] || '') : '',
			companyDiscount: company ? normalizeDiscountPercent(company.discount) : null,
			orderCount: orders.filter((o) => o.userId === u.id && ['paid', 'delivering', 'done', 'refunded'].includes(String(o.status || ''))).length,
			orderAmount: orders
				.filter((o) => o.userId === u.id && ['paid', 'delivering', 'done', 'refunded'].includes(String(o.status || '')))
				.reduce((s, o) => s + orderNetPaidAmount(o), 0)
				.toFixed(2),
			resigned: resigned ? 1 : 0,
			resignedAt: u.resignedAt || null,
			employmentStatus: resigned ? '离职' : '在职'
		}
	})
	const realName = String(query.realName || query.name || '').trim()
	const phone = String(query.phone || query.mobile || '').trim()
	const userNo = String(query.userNo || '').trim()
	const bindStoreId = String(query.bindStoreId || '').trim()
	const companyIdFilter = String(query.companyId || '').trim()
	const bindStore = String(query.bindStore || query.bindStoreName || '').trim()
	const companyKw = String(query.company || query.companyName || '').trim()
	if (realName) rows = rows.filter(r => String(r.realName || '').includes(realName))
	if (phone) rows = rows.filter(r => String(r.phone || '').includes(phone))
	if (userNo) rows = rows.filter(r => String(r.userNo || '').includes(userNo))
	if (bindStoreId === '__none__') rows = rows.filter(r => !r.bindStoreId)
	else if (bindStoreId) rows = rows.filter(r => String(r.bindStoreId) === bindStoreId)
	else if (bindStore) rows = rows.filter(r => String(r.bindStoreName || '').includes(bindStore))
	if (companyIdFilter === '__none__') rows = rows.filter(r => !r.companyId)
	else if (companyIdFilter) rows = rows.filter(r => String(r.companyId) === companyIdFilter)
	else if (companyKw) rows = rows.filter(r => String(r.companyName || '').includes(companyKw))
	const onlyResigned = String(query.resignedOnly || query.resigned || '').trim() === '1'
	if (onlyResigned) rows = rows.filter((r) => isUserResigned(r))
	else rows = rows.filter((r) => !isUserResigned(r))
	return rows
}

/** 当前用户可核销的店铺：优先后台「商户绑定」；否则兼容原「商户入驻审核通过」 */
async function getApprovedMerchantStoreId(req) {
	const uid = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').replace(/^tk_/, '').trim()
	if (!uid) return null
	const user = await store.getOrCreateUser(uid)
	const bound = user?.merchantVerifyStoreId != null && String(user.merchantVerifyStoreId).trim() !== '' ? String(user.merchantVerifyStoreId).trim() : ''
	if (bound) {
		const shop = await store.getStore(bound)
		if (shop) return bound
	}
	const apps = await store.getMerchantApplicationsByUserId(uid)
	const row = apps.find((a) => a.status === 'approved' && a.storeId)
	return row ? String(row.storeId) : null
}

async function getUserCompanyDiscountForStore(uid, storeId) {
	if (!uid || !storeId) return null
	const user = await store.getOrCreateUser(uid)
	const companyId = user && user.companyId != null ? String(user.companyId).trim() : ''
	if (!companyId) return null
	const company = await store.getUserCompany(companyId)
	if (!company) return null
	const companyStoreId = company.storeId != null ? String(company.storeId).trim() : ''
	if (!companyStoreId || companyStoreId !== String(storeId)) return null
	return normalizeDiscountPercent(company.discount)
}
async function getUserDiscountContext(uid, storeId) {
	const sid = storeId != null ? String(storeId).trim() : ''
	const out = { applied: false, source: 'none', discountPercent: 100, storeDiscount: 100, hint: '', companyName: '' }
	if (!uid || !sid) return out
	const user = await store.getOrCreateUser(uid)
	const companyId = user && user.companyId != null ? String(user.companyId).trim() : ''
	if (companyId) {
		const company = await store.getUserCompany(companyId)
		if (company) {
			const companyStoreId = company.storeId != null ? String(company.storeId).trim() : ''
			if (companyStoreId && companyStoreId === sid) {
				const cpDiscount = normalizeDiscountPercent(company.discount)
				return {
					...out,
					applied: cpDiscount < 100,
					source: 'company',
					discountPercent: cpDiscount,
					storeDiscount: 100,
					companyName: company.name || '',
					hint: cpDiscount < 100 ? '已应用公司折扣' : '公司折扣为100%，当前等同原价'
				}
			}
			return {
				...out,
				applied: false,
				source: 'none',
				discountPercent: 100,
				storeDiscount: 100,
				companyName: company.name || '',
				hint: '当前店铺未匹配公司绑定店铺，暂不享受公司折扣'
			}
		}
	}
	return out
}

const genPickupToken = () => crypto.randomBytes(16).toString('hex')
const buildPickupQrPayload = (orderId, token) => `delivery_pickup|${orderId}|${token}`
/** 短时取餐图访问密钥（内存），供 <image src> 免鉴权加载 PNG（小程序无法带 Header） */
const pickupQrViewKeys = new Map()
function issuePickupQrViewKey(orderId) {
	const ttl = 30 * 60 * 1000
	const now = Date.now()
	const prev = pickupQrViewKeys.get(orderId)
	if (prev && prev.k && now <= prev.exp) return prev.k
	const k = crypto.randomBytes(16).toString('hex')
	pickupQrViewKeys.set(orderId, { k, exp: now + ttl })
	return k
}
function validPickupQrViewKey(orderId, k) {
	if (!orderId || !k || typeof k !== 'string') return false
	const e = pickupQrViewKeys.get(orderId)
	if (!e || e.k !== k || Date.now() > e.exp) return false
	return true
}
function buildPickupQrFilePublicUrl(req, orderId, k) {
	const envBase = normalizeSiteBaseUrl(process.env.BASE_URL)
	const base = envBase || (req ? buildBaseUrl(req) : '')
	if (!base) return ''
	return `${base}/api/order/pickup-qrcode-file?id=${encodeURIComponent(orderId)}&k=${encodeURIComponent(k)}`
}
async function ensurePickupToken(order) {
	if (!order || order.pickupType !== 'pickup' || order.pickupToken) return order
	if (!['paid', 'delivering'].includes(order.status)) return order
	const pickupToken = genPickupToken()
	await store.updateOrder(order.id, { pickupToken })
	return { ...order, pickupToken }
}
async function orderToClientView(o, withPickupQr, req) {
	if (!o) return o
	const out = { ...o, createTime: orderConsumptionDisplayTime(o) }
	delete out.pickupToken
	if (withPickupQr && o.pickupType === 'pickup' && o.pickupToken && ['paid', 'delivering'].includes(o.status)) {
		try {
			out.pickupQrDataUrl = await QRCode.toDataURL(buildPickupQrPayload(o.id, o.pickupToken), { margin: 2, width: 280 })
			const vk = issuePickupQrViewKey(o.id)
			out.pickupQrFileUrl = buildPickupQrFilePublicUrl(req, o.id, vk) || null
		} catch (e) {}
	}
	return out
}
function stripPickupTokenFromOrder(o) {
	if (!o) return o
	const { pickupToken, ...rest } = o
	return rest
}

const adminTokens = new Set()

app.post('/api/admin/login', async (req, res) => {
	const { username, password } = req.body || {}
	const settings = await store.getSettings()
	const list = settings.adminList?.length ? settings.adminList : [{ id: 'admin', password: 'admin123' }]
	const admin = list.find(a => a.id === username && a.password === password)
	if (admin) {
		const token = 'admin_' + Date.now() + '_' + Math.random().toString(36).slice(2)
		adminTokens.add(token)
		res.json(resOk({ token, username }))
	} else res.json(resErr('账号或密码错误'))
})

app.post('/api/admin/logout', (req, res) => {
	const token = req.headers.authorization?.replace('Bearer ', '')
	if (token) adminTokens.delete(token)
	res.json(resOk(null))
})

app.post('/api/admin/changePassword', async (req, res) => {
	const { username, oldPassword, newPassword } = req.body || {}
	const settings = await store.getSettings()
	const list = settings.adminList || [{ id: 'admin', password: 'admin123' }]
	const admin = list.find(a => a.id === username)
	if (!admin) return res.json(resErr('账号不存在'))
	if (admin.password !== oldPassword) return res.json(resErr('原密码错误'))
	if (!newPassword || newPassword.length < 6) return res.json(resErr('新密码至少6位'))
	admin.password = newPassword
	await store.saveSettings({ ...settings, adminList: list })
	res.json(resOk(null))
})

const PORT = process.env.PORT || 3000
const buildBaseUrl = (req) => {
	const baseUrl = process.env.BASE_URL
	if (baseUrl) return baseUrl.replace(/\/$/, '')
	const host = req.get('x-forwarded-host') || req.get('host') || ''
	const proto = req.get('x-forwarded-proto') || req.protocol || 'http'
	const isLocal = !host || /^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(host)
	if (isLocal) {
		const referer = req.get('referer') || req.get('origin')
		if (referer) {
			try {
				const u = new URL(referer)
				if (u.origin && !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(u.origin)) return u.origin
			} catch (_) {}
		}
	}
	const h = host || 'localhost:' + PORT
	return h.includes(':') ? proto + '://' + h : proto + '://' + h + ':' + PORT
}
/** 站点根地址，不要带 /api；误配时去掉尾部的 /api 以免变成 .../api/uploads/ 无法访问 */
const normalizeSiteBaseUrl = (u) => {
	if (!u || typeof u !== 'string') return u
	return u.replace(/\/$/, '').replace(/\/api$/i, '')
}
const UPLOAD_MIME_MAP = {
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.png': 'image/png',
	'.gif': 'image/gif',
	'.webp': 'image/webp',
	'.bmp': 'image/bmp',
	'.svg': 'image/svg+xml'
}
const extractUploadFileName = (raw) => {
	if (!raw || typeof raw !== 'string') return ''
	let pathname = raw.trim()
	if (!pathname) return ''
	try {
		const u = new URL(pathname)
		pathname = u.pathname || ''
	} catch (_) {}
	let normalized = pathname.replace(/\\/g, '/')
	const idx = normalized.toLowerCase().indexOf('/uploads/')
	if (idx >= 0) normalized = normalized.slice(idx + '/uploads/'.length)
	normalized = normalized.replace(/^\/+/, '')
	if (!normalized || normalized.includes('..') || normalized.includes('/')) return ''
	return decodeURIComponent(normalized)
}
const buildUploadUrl = (req, name) => {
	// 1. 优先使用当前请求域名（避免 BASE_URL 端口过期导致后台图片不显示）
	const host = req.get('x-forwarded-host') || req.get('host') || ''
	const proto = req.get('x-forwarded-proto') || req.protocol || 'http'
	const hasHost = !!host
	const isLocal = !host || /^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(host)
	if (hasHost && !isLocal) {
		const base = host.includes(':') ? `${proto}://${host}` : `${proto}://${host}:${PORT}`
		return `${base}/uploads/${name}`
	}
	// 2. 回退到环境变量 BASE_URL（生产部署时配置，如 https://47.101.64.124，勿填 .../api）
	const baseUrl = normalizeSiteBaseUrl(process.env.BASE_URL)
	if (baseUrl) return `${baseUrl}/uploads/${name}`
	// 3. 若 Host 为 localhost/127.0.0.1，尝试从 Referer 取公网域名（解决反向代理场景）
	if (isLocal) {
		const referer = req.get('referer') || req.get('origin')
		if (referer) {
			try {
				const u = new URL(referer)
				const base = u.origin
				if (base && !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(base)) {
					return `${base}/uploads/${name}`
				}
			} catch (_) {}
		}
	}
	const h = host || 'localhost:3000'
	const hasPort = h.includes(':')
	const base = hasPort ? `${proto}://${h}` : `${proto}://${h}:${PORT}`
	return `${base}/uploads/${name}`
}

app.post('/api/admin/upload', (req, res) => {
	const { base64 } = req.body
	if (!base64) return res.json(resErr('无图片'))
	const dir = UPLOAD_DIR
	if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
	const ext = base64.match(/data:image\/(\w+);/)?.[1] || 'png'
	const name = 'img_' + Date.now() + '.' + ext
	fs.writeFileSync(path.join(dir, name), Buffer.from(base64.replace(/^data:image\/\w+;base64,/, ''), 'base64'))
	res.json(resOk(buildUploadUrl(req, name)))
})

const adminAuth = (req, res, next) => {
	const token = req.headers.authorization?.replace('Bearer ', '')
	if (!token || !adminTokens.has(token)) return res.status(401).json({ code: 401, msg: '请先登录' })
	next()
}
app.use((req, res, next) => {
	if (req.path.startsWith('/api/admin') && !req.path.endsWith('/login') && !req.path.endsWith('/logout')) return adminAuth(req, res, next)
	next()
})

app.post('/api/upload', (req, res) => {
	const { base64 } = req.body
	if (!base64) return res.json(resErr('无图片'))
	const dir = UPLOAD_DIR
	if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
	const ext = base64.match(/data:image\/(\w+);/)?.[1] || 'png'
	const name = 'img_' + Date.now() + '.' + ext
	fs.writeFileSync(path.join(dir, name), Buffer.from(base64.replace(/^data:image\/\w+;base64,/, ''), 'base64'))
	res.json(resOk(buildUploadUrl(req, name)))
})

app.get('/api/common/banners', async (req, res) => { const s = await store.getSettings(); res.json(resOk(s.banners || [])) })
app.get('/api/common/notices', async (req, res) => {
	const s = await store.getSettings()
	const list = Array.isArray(s.notices) ? s.notices : []
	res.json(resOk(list.filter((x) => x && x.enabled !== false)))
})
app.get('/api/common/features', async (req, res) => {
	const s = await store.getSettings()
	res.json(resOk({
		showRider: getShowRiderSwitch(s),
		showHomeShortcuts: getShowHomeShortcutsSwitch(s)
	}))
})
app.get('/api/common/upload-file', (req, res) => {
	const fileName = extractUploadFileName(req.query.name || req.query.src)
	if (!fileName) return res.status(400).json(resErr('图片参数不正确'))
	const absPath = path.resolve(path.join(UPLOAD_DIR, fileName))
	const uploadRoot = path.resolve(UPLOAD_DIR) + path.sep
	if (!absPath.startsWith(uploadRoot) || !fs.existsSync(absPath)) return res.status(404).json(resErr('图片不存在'))
	const ext = path.extname(fileName || '').toLowerCase()
	const type = UPLOAD_MIME_MAP[ext] || 'application/octet-stream'
	res.setHeader('Cache-Control', 'public, max-age=86400')
	res.type(type)
	res.sendFile(absPath)
})
app.get('/api/debug/wx-login', (req, res) => res.json(resOk({
	configured: !!(process.env.WECHAT_APPID && process.env.WECHAT_SECRET),
	useDb: !!(process.env.DB_HOST && process.env.DB_NAME),
	message: process.env.WECHAT_APPID ? '已配置，同一用户会识别' : '未配置，每次登录会创建新用户'
})))
/** 微信支付自检（不含密钥）：小程序不弹收银台时先访问此接口看 enabled / missing */
app.get('/api/debug/wx-pay', (req, res) => res.json(resOk(wechatpay.getWxPaySetupReport())))
/** 音响配置自检 */
app.get('/api/debug/speaker', async (req, res) => {
	const storeId = req.query.storeId ? String(req.query.storeId) : ''
	res.json(resOk(await smartlinkSpeaker.getSpeakerSetupReport(storeId)))
})
/** 手动触发音响播报，用于核对签名/设备号（仅测试环境） */
app.post('/api/debug/speaker-test', async (req, res) => {
	try {
		const amount = parseFloat(req.body?.amount != null ? req.body.amount : 1)
		const order = {
			id: 'debug_' + Date.now(),
			orderNo: 'DEBUG' + Date.now(),
			storeId: req.body?.storeId || req.query?.storeId || 's1',
			storeName: req.body?.storeName || '调试门店',
			total: Number.isFinite(amount) && amount > 0 ? amount : 1,
			payType: req.body?.payType || 'online',
			pickupType: 'store_counter',
			status: 'paid'
		}
		const setup = await smartlinkSpeaker.getSpeakerSetupReport(String(order.storeId))
		const result = await smartlinkSpeaker.sendSpeakerForOrder(order)
		res.json(resOk({ setup, order, result }))
	} catch (e) {
		res.json(resErr(e?.message || '音响测试失败'))
	}
})
app.get('/api/common/deliveryFee', async (req, res) => {
	const sid = req.query.storeId
	if (sid) {
		const s = await store.getStore(sid)
		res.json(resOk(parseFloat(s?.deliveryFee) || 0))
	} else {
		const st = await store.getSettings()
		res.json(resOk(parseFloat(st.merchant?.deliveryFee) || 0))
	}
})
app.get('/api/store/list', async (req, res) => {
	const list = await store.getStores()
	const shown = list.filter((x) => toBoolFlag(x.visible, true))
	res.set('X-Delivery-Api', DELIVERY_API_TAG)
	res.json(resOk(shown.map((x) => storeForApiJson(x))))
})
app.get('/api/store/detail', async (req, res) => {
	const s = await store.getStore(req.query.id)
	if (!s) return res.json(resErr('店铺不存在'))
	if (!toBoolFlag(s.visible, true)) return res.json(resErr('店铺不存在'))
	const cats = await store.getCategories(s.id)
	const gs = await store.getGoods(s.id, null, { includeHidden: false })
	res.json(resOk({ ...storeForApiJson(s), categories: cats, goods: gs }))
})

// 微信 code 换 openid（jscode2session）
const wxCode2Openid = (code) => new Promise((resolve, reject) => {
	const appid = process.env.WECHAT_APPID
	const secret = process.env.WECHAT_SECRET
	if (!appid || !secret) return reject(new Error('未配置 WECHAT_APPID/WECHAT_SECRET'))
	const url = `https://api.weixin.qq.com/sns/jscode2session?appid=${appid}&secret=${secret}&js_code=${code}&grant_type=authorization_code`
	https.get(url, (res) => {
		let data = ''
		res.on('data', c => data += c)
		res.on('end', () => {
			try {
				const j = JSON.parse(data)
				if (j.errcode) return reject(new Error(j.errmsg || '微信登录失败'))
				resolve({ openid: j.openid, sessionKey: j.session_key })
			} catch (e) { reject(e) }
		})
	}).on('error', reject)
})

app.post('/api/user/login', async (req, res) => {
	try {
		const { code, nickName, avatarUrl } = req.body || {}
		let openid = ''
		if (code) {
			try {
				const wx = await wxCode2Openid(code)
				openid = wx.openid
			} catch (e) {
				if (!process.env.WECHAT_APPID) openid = 'dev_' + (code || Date.now()).toString().slice(-12)
				else return res.json(resErr(e.message || '微信登录失败'))
			}
		} else openid = 'h5_' + Date.now()
		let user = await store.getUser(openid)
		if (!user) user = await store.saveUser({ id: openid, openid, nickName: nickName || '用户', avatarUrl: avatarUrl || '', balance: 0 })
		else if (nickName || avatarUrl) user = await store.saveUser({ ...user, nickName: nickName || user.nickName, avatarUrl: avatarUrl || user.avatarUrl })
		res.json(resOk({ token: 'tk_' + openid, user }))
	} catch (e) { res.json(resErr(e.message || '登录失败')) }
})
app.get('/api/user/info', async (req, res) => {
	const uid = (req.headers.authorization || '').replace('Bearer ', '').replace('tk_', '') || 'u1'
	let user = await store.getOrCreateUser(uid)
	if (!user.userNo || !String(user.userNo).trim()) {
		await store.backfillMissingUserNos()
		user = await store.getOrCreateUser(uid)
	}
	user.balance = parseFloat(user.balance) || 0
	res.json(resOk(user))
})

/** 出示给收银机的动态会员码（短时有效+HMAC，避免静态会员号被拍照盗刷） */
app.get('/api/user/member-pay-qr-token', async (req, res) => {
	try {
		const uid = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').replace(/^tk_/, '').trim()
		if (!uid) return res.json(resErr('请先登录'))
		const me = await store.getOrCreateUser(uid)
		if (isUserResigned(me)) return res.json(resErr('该账号已离职，无法使用会员码'))
		let ttl = parseInt(process.env.MEMBER_PAY_QR_TTL_SEC || '180', 10)
		if (!Number.isFinite(ttl) || ttl < 60) ttl = 60
		if (ttl > 600) ttl = 600
		const { token, exp } = createMemberPayQrToken(uid, ttl)
		res.json(resOk({ token, expiresAt: exp * 1000, expiresInSec: ttl }))
	} catch (e) {
		console.error('member-pay-qr-token:', e)
		res.json(resErr(e?.message || '获取会员码失败'))
	}
})
app.get('/api/user/discount-context', async (req, res) => {
	const uid = (req.headers.authorization || '').replace('Bearer ', '').replace('tk_', '').trim()
	if (!uid) return res.json(resErr('请先登录'))
	const ctx = await getUserDiscountContext(uid, req.query.storeId)
	res.json(resOk(ctx))
})
app.post('/api/user/update', async (req, res) => {
	const uid = (req.headers.authorization || '').replace('Bearer ', '').replace('tk_', '').trim()
	if (!uid) return res.json(resErr('请先登录'))
	const updates = {}
	if (req.body.nickName !== undefined) updates.nickName = req.body.nickName
	if (req.body.avatarUrl !== undefined) updates.avatarUrl = req.body.avatarUrl
	if (Object.keys(updates).length) await store.updateUser(uid, updates)
	const user = await store.getOrCreateUser(uid)
	res.json(resOk(user))
})
app.post('/api/user/recharge', async (req, res) => {
	const uid = (req.headers.authorization || '').replace('Bearer ', '').replace('tk_', '').trim()
	if (!uid) return res.json(resErr('请先登录'))
	const me = await store.getOrCreateUser(uid)
	if (isUserResigned(me)) return res.json(resErr('该账号已离职，无法在线充值'))
	const amount = parseFloat(req.body.amount)
	if (!amount || amount <= 0) return res.json(resErr('充值金额必须大于0'))
	const validUntilParsed = req.body?.validUntil !== undefined ? parseValidUntil(req.body.validUntil) : null
	if (req.body?.validUntil !== undefined && !validUntilParsed) return res.json(resErr('有效时间格式不正确（YYYY-MM-DD HH:mm:ss 或时间戳）'))
	const validUntil = validUntilParsed?.validUntil || null
	if (wechatpay.isWxPayEnabled()) {
		if (/^(dev_|h5_)/.test(uid)) return res.json(resErr('请使用微信登录后充值'))
		const orderNo = 'RCH' + Date.now() + Math.random().toString(36).slice(2, 8)
		await store.saveRechargeOrder({ orderNo, userId: uid, amount, status: 'pending', validUntil })
		try {
			const baseUrl = buildBaseUrl(req)
			const notifyUrl = baseUrl + '/api/pay/notify/recharge'
			const amountFen = Math.round(amount * 100)
			if (amountFen < 1) return res.json(resErr('充值金额至少0.01元'))
			const result = await wechatpay.createJsapiOrder({
				description: '余额充值',
				out_trade_no: orderNo,
				notify_url: notifyUrl,
				amount: amountFen,
				openid: uid
			})
			const payParams = result?.data || result
			if (!payParams?.package) {
				const errMsg = payParams?.code || payParams?.message || payParams?.errmsg || result?.error || '微信下单失败'
				return res.json(resErr(typeof errMsg === 'string' ? errMsg : JSON.stringify(errMsg)))
			}
			return res.json(resOk({ payParams, orderNo }))
		} catch (e) {
			console.error('微信支付充值下单失败:', e)
			return res.json(resErr(e.message || '充值下单失败'))
		}
	}
	return res.json(
		resErr(
			'服务端未配置微信支付，无法在线充值。请在 .env 配置 WECHAT_APPID、WECHAT_MCH_ID、WECHAT_MCH_SECRET 与商户证书目录（见 .env.example）。'
		)
	)
})
app.get('/api/user/recharge/list', async (req, res) => {
	const uid = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').replace(/^tk_/, '').trim()
	if (!uid) return res.json(resErr('请先登录'))
	const list = await store.getRechargeOrdersByUser(uid)
	const mapped = (list || []).map((row) => ({ ...row, kind: ledgerKindFromOrderNo(row.orderNo) }))
	res.json(resOk(mapped))
})
/** 已支付及之后的订单，作为个人消费记录（时间精确到秒） */
app.get('/api/user/consumption/list', async (req, res) => {
	const uid = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').replace(/^tk_/, '').trim()
	if (!uid) return res.json(resErr('请先登录'))
	const all = await store.getOrdersByUser(uid, 'all')
	const paidSet = new Set(['paid', 'delivering', 'done', 'refunded'])
	const list = (all || [])
		.filter((o) => paidSet.has(String(o.status || '')))
		.map((o) => ({
			id: o.id,
			orderNo: o.orderNo || '',
			storeName: o.storeName || '',
			total: o.total,
			refundedAmount: Number((parseFloat(o.refundedAmount) || 0).toFixed(2)),
			netPaid: orderNetPaidAmount(o),
			createTime: orderConsumptionDisplayTime(o),
			status: o.status,
			payType: o.payType || 'online',
			pickupType: o.pickupType || 'delivery'
		}))
	list.sort((a, b) => {
		const c = String(b.createTime || '').localeCompare(String(a.createTime || ''))
		if (c !== 0) return c
		return String(b.orderNo || '').localeCompare(String(a.orderNo || ''))
	})
	res.json(resOk(list))
})
app.get('/api/user/address/list', async (req, res) => {
	const uid = (req.headers.authorization || '').replace('Bearer ', '').replace('tk_', '') || ''
	if (!uid) return res.json(resOk([]))
	res.json(resOk(await store.getAddresses(uid)))
})
app.post('/api/user/address/save', async (req, res) => {
	const uid = (req.headers.authorization || '').replace('Bearer ', '').replace('tk_', '') || ''
	if (!uid) return res.json(resErr('请先登录'))
	if (req.body.id) {
		const exist = await store.getAddress(req.body.id)
		if (exist && exist.userId !== uid) return res.json(resErr('无权限修改此地址'))
	}
	const item = { id: req.body.id || 'addr' + Date.now(), userId: uid, ...req.body }
	res.json(resOk(await store.saveAddress(item)))
})
app.post('/api/user/address/del', async (req, res) => {
	const uid = (req.headers.authorization || '').replace('Bearer ', '').replace('tk_', '') || ''
	const addr = await store.getAddress(req.body.id)
	if (!addr) return res.json(resErr('地址不存在'))
	if (addr.userId !== uid) return res.json(resErr('无权限操作此地址'))
	await store.delAddress(req.body.id)
	res.json(resOk(null))
})
app.get('/api/user/address/detail', async (req, res) => {
	const uid = (req.headers.authorization || '').replace('Bearer ', '').replace('tk_', '') || ''
	const addr = await store.getAddress(req.query.id)
	if (!addr || addr.userId !== uid) return res.json(resErr('地址不存在'))
	res.json(resOk(addr))
})

app.get('/api/goods/category/list', async (req, res) => res.json(resOk(await store.getCategories(req.query.storeId))))
app.get('/api/goods/list', async (req, res) =>
	res.json(resOk(await store.getGoods(req.query.storeId, req.query.categoryId, { includeHidden: false })))
)
app.get('/api/goods/detail', async (req, res) => {
	const g = await store.getGood(req.query.id)
	if (!g) return res.json(resErr('商品不存在'))
	if (!toBoolFlag(g.visible, true)) return res.json(resErr('商品不存在'))
	const s = await store.getStore(g.storeId)
	if (!s || !toBoolFlag(s.visible, true)) return res.json(resErr('商品不存在'))
	res.json(resOk({ ...g, storeId: g.storeId, storeName: s?.name, storeDeliveryFee: parseFloat(s?.deliveryFee) || 0 }))
})

app.get('/api/cart/list', async (req, res) => {
	const uid = (req.headers.authorization || '').replace('Bearer ', '').replace('tk_', '') || 'u1'
	res.json(resOk(await store.getCart(uid)))
})
app.post('/api/cart/add', async (req, res) => {
	const uid = (req.headers.authorization || '').replace('Bearer ', '').replace('tk_', '') || 'u1'
	const { goodsId, num = 1, spec, storeId } = req.body
	const goods = await store.getGood(goodsId)
	if (!goods) return res.json(resErr('商品不存在'))
	if (!toBoolFlag(goods.visible, true)) return res.json(resErr('商品已下架'))
	const sid = storeId || goods.storeId
	const stForCart = await store.getStore(sid)
	if (!stForCart || !toBoolFlag(stForCart.visible, true)) return res.json(resErr('店铺已下架'))
	const cartList = await store.getCart(uid)
	const firstStoreId = cartList[0]?.storeId
	if (firstStoreId && firstStoreId !== sid) await store.clearUserCart(uid)
	const exist = (await store.getCart(uid)).find(c => c.goodsId == goodsId && c.spec === (spec || ''))
	if (exist) {
		exist.num += num
		await store.addOrUpdateCart(uid, exist)
		res.json(resOk(exist))
	} else {
		const id = await store.nextCartId()
		const item = { id, userId: uid, goodsId, num, spec: spec || '', storeId: sid, ...goods }
		await store.addOrUpdateCart(uid, item)
		res.json(resOk(item))
	}
})
app.post('/api/cart/update', async (req, res) => {
	const uid = (req.headers.authorization || '').replace('Bearer ', '').replace('tk_', '') || 'u1'
	await store.updateCartNum(uid, req.body.cartId, req.body.num)
	res.json(resOk(null))
})
app.post('/api/cart/del', async (req, res) => {
	const uid = (req.headers.authorization || '').replace('Bearer ', '').replace('tk_', '') || 'u1'
	await store.delCartItem(uid, req.body.cartId)
	res.json(resOk(null))
})

app.get('/api/order/list', async (req, res) => {
	const uid = (req.headers.authorization || '').replace('Bearer ', '').replace('tk_', '') || ''
	if (!uid) return res.json(resOk([]))
	const list = await store.getOrdersByUser(uid, req.query.status)
	res.json(resOk(list.map(stripPickupTokenFromOrder)))
})
app.get('/api/order/detail', async (req, res) => {
	const uid = (req.headers.authorization || '').replace('Bearer ', '').replace('tk_', '') || ''
	let o = await store.getOrder(req.query.id)
	if (!o) return res.json(resErr('订单不存在'))
	if (o.userId !== uid) return res.json(resErr('无权限查看此订单'))
	o = await ensurePickupToken(o)
	res.json(resOk(await orderToClientView(o, true, req)))
})
/** 仅生成自提取餐二维码（与详情一致，供小程序单独拉取或旧版详情无图时用） */
app.get('/api/order/pickup-qrcode', async (req, res) => {
	const uid = (req.headers.authorization || '').replace('Bearer ', '').replace('tk_', '') || ''
	let o = await store.getOrder(req.query.id)
	if (!o) return res.json(resErr('订单不存在'))
	if (o.userId !== uid) return res.json(resErr('无权限查看此订单'))
	if (o.pickupType !== 'pickup') return res.json(resErr('非自提订单'))
	if (!['paid', 'delivering'].includes(o.status)) return res.json(resErr('订单未支付或未就绪'))
	o = await ensurePickupToken(o)
	const view = await orderToClientView(o, true, req)
	res.json(resOk({ pickupQrDataUrl: view.pickupQrDataUrl || '', pickupQrFileUrl: view.pickupQrFileUrl || '' }))
})
/** 自提取餐二维码 PNG；支持 ?k= 短时密钥（<image> 无法带 Authorization）或 Header 登录 */
app.get('/api/order/pickup-qrcode-file', async (req, res) => {
	const k = req.query.k
	let o = await store.getOrder(req.query.id)
	if (!o) return res.status(404).type('text/plain').send('not found')
	let authed = !!(k && validPickupQrViewKey(o.id, k))
	if (!authed) {
		const uid = (req.headers.authorization || '').replace('Bearer ', '').replace('tk_', '') || ''
		authed = uid && o.userId === uid
	}
	if (!authed) return res.status(403).type('text/plain').send('forbidden')
	if (o.pickupType !== 'pickup') return res.status(400).type('text/plain').send('not pickup order')
	if (!['paid', 'delivering'].includes(o.status)) {
		return res.status(400).type('text/plain').send('order not ready')
	}
	try {
		o = await ensurePickupToken(o)
		const payload = buildPickupQrPayload(o.id, o.pickupToken)
		const buf = await QRCode.toBuffer(payload, { type: 'png', margin: 2, width: 280 })
		res.setHeader('Content-Type', 'image/png')
		res.setHeader('Cache-Control', 'private, no-store')
		res.send(buf)
	} catch (e) {
		console.error('pickup-qrcode-file', e)
		res.status(500).type('text/plain').send('error')
	}
})
app.post('/api/order/create', async (req, res) => {
	const uid = (req.headers.authorization || '').replace('Bearer ', '').replace('tk_', '') || 'u1'
	const pickupType = req.body.pickupType || 'delivery'
	const payType = req.body.payType || 'online'
	const isService = toTinyIntFlag(req.body?.is_service, 0)
	let goods = []
	if (req.body.items?.length) {
		for (const i of req.body.items) {
			const g = await store.getGood(i.goodsId) || i
			goods.push({ ...g, num: i.num || 1, spec: i.spec || '' })
		}
	} else {
		const ids = Array.isArray(req.body.cartIds) ? req.body.cartIds : (req.body.cartIds ? String(req.body.cartIds).split(',') : [])
		const carts = (await store.getCart(uid)).filter(c => !ids.length || ids.includes(String(c.id)))
		if (!carts.length) return res.json(resErr('请选择商品'))
		goods = carts.map(c => ({ ...c, image: c.image || '' }))
		for (const c of carts) await store.delCartItem(uid, c.id)
	}
	for (const line of goods) {
		const gid = line.goodsId != null ? line.goodsId : line.id
		const full = gid ? await store.getGood(gid) : null
		if (!full || !toBoolFlag(full.visible, true)) return res.json(resErr('包含已下架商品，请返回购物车重新选择'))
	}
	const storeId = goods[0]?.storeId
	const shop = await store.getStore(storeId) || {}
	if (!shop || !shop.id) return res.json(resErr('店铺不存在'))
	if (!toBoolFlag(shop.visible, true)) return res.json(resErr('店铺已下架'))
	const payErr = payTypeNotAllowedMessage(shop, payType === 'balance' ? 'balance' : 'online')
	if (payErr) return res.json(resErr(payErr))
	const deliveryFee = pickupType === 'delivery' ? (parseFloat(shop.deliveryFee) || 0) : 0
	let addr = null
	if (pickupType === 'delivery') {
		addr = await store.getAddress(req.body.addressId)
		if (!addr) return res.json(resErr('请选择收货地址'))
		if (addr.userId !== uid) return res.json(resErr('请选择自己的收货地址'))
	} else {
		addr = { contact: '自提', phone: shop.phone || '', address: shop.address || '到店自提' }
	}
	const goodsTotal = goods.reduce((s, c) => s + (c.price || 0) * (c.num || 1), 0)
	const companyDiscount = await getUserCompanyDiscountForStore(uid, storeId)
	const discountCoef = companyDiscount != null ? discountPercentToMultiplier(companyDiscount) : 1
	const total = (goodsTotal * discountCoef + deliveryFee).toFixed(2)
	if (payType === 'balance') {
		const user = await store.getOrCreateUser(uid)
		if (isUserResigned(user)) return res.json(resErr('该账号已离职，无法使用钱包支付'))
		const bal = parseFloat(user.balance) || 0
		if (bal < parseFloat(total)) return res.json(resErr('余额不足，请充值或选择在线支付'))
		await store.updateUser(uid, { balance: (bal - parseFloat(total)).toFixed(2) })
	}
	const pickupToken = pickupType === 'pickup' ? genPickupToken() : null
	const order = { id: await store.nextOrderId(), orderNo: genOrderNo(), userId: uid, storeId, storeName: shop.name || '店铺', address: addr, goods, total, goodsTotal: goodsTotal.toFixed(2), deliveryFee: deliveryFee.toFixed(2), pickupType, payType, status: payType === 'balance' ? 'paid' : 'pending', createTime: nowChinaDateTime(), riderId: null, riderName: null, pickupToken, is_service: isService }
	await store.saveOrder(order)
	if (pickupType === 'store_counter' && order.status === 'paid') smartlinkSpeaker.notifyStoreCounterPaid(order)
	res.json(resOk(await orderToClientView(order, true, req)))
})
/** 门店当面付：仅金额 + 店铺，无购物车商品；自提单、无配送费，商品行展示为「门店当面付」 */
app.post('/api/order/store-counter', async (req, res) => {
	try {
		const uid = (req.headers.authorization || '').replace('Bearer ', '').replace('tk_', '').trim()
		if (!uid) return res.json(resErr('请先登录'))
		const storeId = req.body.storeId
		const amount = parseFloat(req.body.amount)
		const payType = req.body.payType === 'balance' ? 'balance' : 'online'
		if (!storeId) return res.json(resErr('请选择店铺'))
		if (!amount || amount <= 0) return res.json(resErr('请输入有效金额'))

		const shop = await store.getStore(storeId)
		if (!shop) return res.json(resErr('店铺不存在'))
		if (!toBoolFlag(shop.visible, true)) return res.json(resErr('店铺已下架'))
		const payErr = payTypeNotAllowedMessage(shop, payType)
		if (payErr) return res.json(resErr(payErr))

		const goodsTotal = amount.toFixed(2)
		const total = goodsTotal
		const deliveryFee = '0.00'
		const goods = [{
			storeId: shop.id,
			name: '门店当面付',
			price: amount,
			num: 1,
			image: shop.image || '',
			desc: '',
			spec: ''
		}]
		const addr = { contact: '到店自提', phone: shop.phone || '', address: shop.address || '到店消费' }

		if (payType === 'balance') {
			const user = await store.getOrCreateUser(uid)
			if (isUserResigned(user)) return res.json(resErr('该账号已离职，无法使用钱包支付'))
			const bal = parseFloat(user.balance) || 0
			if (bal < parseFloat(total)) return res.json(resErr('余额不足，请充值或选择在线支付'))
			await store.updateUser(uid, { balance: (bal - parseFloat(total)).toFixed(2) })
		}

		// 门店当面付不需要核销码：不下发 pickupToken，也不生成自提核销二维码
		const pickupToken = null
		const order = {
			id: await store.nextOrderId(),
			orderNo: genOrderNo(),
			userId: uid,
			storeId: shop.id,
			storeName: shop.name || '店铺',
			address: addr,
			goods,
			total,
			goodsTotal,
			deliveryFee,
			// 不是“自提核销”订单，避免商家端要求扫码核销
			pickupType: 'store_counter',
			payType,
			status: payType === 'balance' ? 'paid' : 'pending',
			createTime: nowChinaDateTime(),
			riderId: null,
			riderName: null,
			pickupToken,
			is_service: 0
		}
		await store.saveOrder(order)
		if (order.status === 'paid') smartlinkSpeaker.notifyStoreCounterPaid(order)
		return res.json(resOk(await orderToClientView(order, true, req)))
	} catch (e) {
		console.error('store-counter 失败:', e)
		return res.status(500).json(resErr(e?.message || '服务器异常'))
	}
})

// ========== 收银机 / 自助消费机（SUNMI 等）：密钥 POS_API_SECRET，Header: X-POS-Secret ==========
/**
 * 1）顾客出示微信付款码：服务端调用微信「付款码支付」，成功后返回金额与时间（可选落库订单并播报音响）
 * Body: { auth_code, amount, storeId? }
 */
app.post('/api/pos/wechat-codepay', requirePosApiSecret, async (req, res) => {
	try {
		if (!wechatpay.isWxPayEnabled()) return res.json(resErr('服务端未配置微信支付，无法进行付款码收款'))
		let auth_code = String(req.body?.auth_code ?? req.body?.authCode ?? '').trim().replace(/\s+/g, '')
		auth_code = auth_code.replace(/[\r\n\t\u200b\ufeff]/g, '')
		const amount = parseFloat(req.body?.amount)
		let storeId = req.body?.storeId != null && String(req.body.storeId).trim() !== '' ? String(req.body.storeId).trim() : ''
		if (!auth_code) return res.json(resErr('请传入付款码 auth_code'))
		if (!amount || amount <= 0) return res.json(resErr('收款金额必须大于 0'))
		const amountFen = Math.round(amount * 100)
		if (amountFen < 1) return res.json(resErr('金额过小'))

		const bindWx = await resolvePosStoreIdWithDeviceBinding(req, storeId)
		if (!bindWx.ok) return res.json(resErr(bindWx.msg))
		storeId = bindWx.storeId

		let shop = null
		if (storeId) {
			shop = await store.getStore(storeId)
			if (!shop) return res.json(resErr('店铺不存在'))
			if (!toBoolFlag(shop.visible, true)) return res.json(resErr('店铺已下架'))
			// 收银「付款码收款」属线下核销，不因小程序端「店铺未开启微信支付」拦截（payWechat 仅约束小程序下单展示）
		}

		const out_trade_no = 'CP' + Date.now() + Math.random().toString(36).slice(2, 10)
		const wxData = await wechatpay.codePayAndPoll(
			{
				auth_code,
				out_trade_no,
				amount: amountFen,
				description: (shop?.name ? `${shop.name}-收款` : '门店收款').slice(0, 127),
				storeId: storeId || '',
				device_ip: wechatpay.clientIpFromReq(req)
			},
			{ maxMs: 60000, intervalMs: 2000 }
		)

		const payerOpenid = wxData?.payer?.openid ? String(wxData.payer.openid) : ''
		const uidForOrder = payerOpenid || `wx_codepay_${out_trade_no}`
		const payTime = wxSuccessTimeToDisplay(wxData.success_time)
		const fen = wxData?.amount?.payer_total ?? wxData?.amount?.total ?? amountFen
		const chargedFen = parseInt(String(fen), 10) || amountFen
		const listYuanFixed = Number(amount).toFixed(2)
		const listNum = parseFloat(listYuanFixed)
		let payAmountYuan = (chargedFen / 100).toFixed(2)
		/** 付款码无法事先识别用户：先按标价收款，若 openid 对应会员且公司绑定本店，则退差额 */
		let discountRefundFen = 0
		let discountRefundAppliedFen = 0
		if (payerOpenid && storeId && chargedFen >= 1) {
			const wxUser = await store.getUserByOpenidOrId(payerOpenid)
			if (wxUser) {
				const companyDisc = await getUserCompanyDiscountForStore(wxUser.id, storeId)
				if (companyDisc != null) {
					const mult = discountPercentToMultiplier(companyDisc)
					const targetFen = Math.round(listNum * mult * 100)
					const gap = chargedFen - targetFen
					if (gap >= 1) discountRefundFen = gap
				}
			}
		}
		if (discountRefundFen >= 1) {
			try {
				const outRefundNo = 'RF' + Date.now() + Math.random().toString(36).slice(2, 12)
				const wxRef = await wechatpay.createRefund({
					out_trade_no,
					out_refund_no: outRefundNo,
					refundFen: discountRefundFen,
					totalFen: chargedFen,
					reason: '公司门店绑定折扣差额'
				})
				const rst = String(wxRef?.status || '')
				if (rst === 'SUCCESS' || rst === 'PROCESSING') {
					payAmountYuan = ((chargedFen - discountRefundFen) / 100).toFixed(2)
					discountRefundAppliedFen = discountRefundFen
				}
			} catch (re) {
				console.error('pos/wechat-codepay 公司折扣差额退款失败', re)
			}
		}

		const goodsTotal = listYuanFixed
		const total = payAmountYuan
		const deliveryFee = '0.00'
		const goods = [{
			storeId: shop?.id || storeId || '',
			name: '收银机微信收款',
			price: listNum,
			num: 1,
			image: shop?.image || '',
			desc: '',
			spec: ''
		}]
		const addr = { contact: '到店', phone: shop?.phone || '', address: shop?.address || '收银机收款' }
		const pickupToken = null
		const order = {
			id: await store.nextOrderId(),
			orderNo: out_trade_no,
			userId: uidForOrder,
			storeId: shop?.id || storeId || null,
			storeName: shop?.name || '门店',
			address: addr,
			goods,
			total,
			goodsTotal,
			deliveryFee,
			pickupType: 'store_counter',
			payType: 'online',
			status: 'paid',
			createTime: nowChinaDateTime(),
			riderId: null,
			riderName: null,
			pickupToken,
			is_service: 0
		}
		await store.saveOrder(order)
		await smartlinkSpeaker.notifyStoreCounterPaid(order)

		res.json(
			resOk({
				payAmount: payAmountYuan,
				listAmount: goodsTotal,
				discountRefundFen: discountRefundAppliedFen,
				payTime,
				transactionId: wxData.transaction_id || '',
				outTradeNo: out_trade_no,
				storeName: order.storeName
			})
		)
	} catch (e) {
		console.error('pos/wechat-codepay:', e)
		return res.json(resErr(e?.message || '付款码支付失败'))
	}
})

/** 收银机：微信支付是否已在服务端就绪（不暴露密钥，需 POS 密钥） */
app.get('/api/pos/wxpay-status', requirePosApiSecret, (req, res) => {
	try {
		res.json(resOk(wechatpay.getWxPaySetupReport()))
	} catch (e) {
		res.json(resErr(e?.message || '查询失败'))
	}
})

/** 仅查询会员信息（不扣款），便于副屏展示核对 */
app.get('/api/pos/member-preview', requirePosApiSecret, async (req, res) => {
	try {
		const raw = req.query.userNo ?? req.query.scan ?? req.query.memberNo ?? ''
		if (!String(raw || '').trim()) return res.json(resErr('请传入会员码内容'))
		const storeIdQ =
			req.query.storeId != null && String(req.query.storeId).trim() !== ''
				? String(req.query.storeId).trim()
				: ''
		const bindPv = await resolvePosStoreIdWithDeviceBinding(req, storeIdQ)
		if (!bindPv.ok) return res.json(resErr(bindPv.msg))
		let u = await findMemberUserForPos(raw)
		const userKeys = resolvePosMemberScanKeys(raw)
		if (!u) {
			console.warn('[pos/member-preview] 未找到', { rawPreview: String(raw).slice(0, 240), userKeys })
			const shown = userKeys.slice(0, 6).join('、') || '无'
			return res.json(resErr(`未找到该会员（已试编号：${shown}）`))
		}
		const discountCtx = await getUserDiscountContext(u.id, storeIdQ || '')
		res.json(
			resOk({
				userNo: String(u.userNo || '').trim(),
				nickName: u.nickName || '会员',
				balance: (parseFloat(u.balance) || 0).toFixed(2),
				discountPercent: discountCtx.discountPercent,
				discountApplied: discountCtx.applied,
				discountHint: discountCtx.hint || '',
				companyName: discountCtx.companyName || ''
			})
		)
	} catch (e) {
		console.error('pos/member-preview:', e)
		return res.json(resErr(e?.message || '查询失败'))
	}
})

/**
 * 2）顾客出示小程序会员码：按会员编号扣余额并记账
 * Body: { scanText | memberNo | userNo, amount, storeId? }
 */
app.post('/api/pos/member-balance-pay', requirePosApiSecret, async (req, res) => {
	try {
		const raw = req.body?.scanText ?? req.body?.memberNo ?? req.body?.userNo ?? req.body?.payload ?? ''
		const userKeys = resolvePosMemberScanKeys(raw)
		const amount = parseFloat(req.body?.amount)
		let storeId = req.body?.storeId != null && String(req.body.storeId).trim() !== '' ? String(req.body.storeId).trim() : ''
		if (!String(raw || '').trim()) return res.json(resErr('请传入会员码扫码内容'))
		if (!amount || amount <= 0) return res.json(resErr('扣款金额必须大于 0'))

		const bindMb = await resolvePosStoreIdWithDeviceBinding(req, storeId)
		if (!bindMb.ok) return res.json(resErr(bindMb.msg))
		storeId = bindMb.storeId

		let member = await findMemberUserForPos(raw)
		if (!member) {
			console.warn('[pos/member-balance-pay] 未找到', { rawPreview: String(raw).slice(0, 240), userKeys })
			const shown = userKeys.slice(0, 6).join('、') || '无'
			return res.json(resErr(`未找到该会员（已试编号：${shown}）`))
		}
		if (isUserResigned(member)) return res.json(resErr('该会员已离职，不可扣减余额'))

		let shop = null
		if (storeId) {
			shop = await store.getStore(storeId)
			if (!shop) return res.json(resErr('店铺不存在'))
			if (!toBoolFlag(shop.visible, true)) return res.json(resErr('店铺已下架'))
			const balBlock = payTypeNotAllowedMessage(shop, 'balance')
			if (balBlock) return res.json(resErr(balBlock))
		}

		const listAmountNum = amount
		const goodsTotal = listAmountNum.toFixed(2)
		const companyDiscountPct = storeId ? await getUserCompanyDiscountForStore(member.id, storeId) : null
		const discountCoef = companyDiscountPct != null ? discountPercentToMultiplier(companyDiscountPct) : 1
		const payableNum = Math.round(listAmountNum * discountCoef * 100) / 100
		const total = payableNum.toFixed(2)
		const deliveryFee = '0.00'
		const goods = [{
			storeId: shop?.id || storeId || '',
			name: '收银机会员余额扣款',
			price: listAmountNum,
			num: 1,
			image: shop?.image || '',
			desc: '',
			spec: ''
		}]
		const addr = { contact: '到店', phone: shop?.phone || '', address: shop?.address || '到店消费' }

		const ded = await store.deductUserBalanceIfEnough(member.id, total)
		if (!ded.ok) {
			if (ded.reason === 'insufficient') return res.json(resErr(`余额不足（当前 ¥${(ded.balance ?? 0).toFixed(2)}）`))
			return res.json(resErr('扣款失败'))
		}

		const payTime = formatDateTimeLocal(new Date())
		const pickupToken = null
		const order = {
			id: await store.nextOrderId(),
			orderNo: genOrderNo(),
			userId: member.id,
			storeId: shop?.id || storeId || null,
			storeName: shop?.name || '门店',
			address: addr,
			goods,
			total,
			goodsTotal,
			deliveryFee,
			pickupType: 'store_counter',
			payType: 'balance',
			status: 'paid',
			createTime: nowChinaDateTime(),
			riderId: null,
			riderName: null,
			pickupToken,
			is_service: 0
		}
		try {
			await store.saveOrder(order)
			await smartlinkSpeaker.notifyStoreCounterPaid(order)
		} catch (e) {
			console.error('pos/member-balance-pay 记账失败，尝试回滚余额:', e)
			const rollbackBal = (parseFloat(ded.balance) || 0) + parseFloat(total)
			await store.updateUser(member.id, { balance: rollbackBal.toFixed(2) })
			return res.json(resErr('记账失败已撤销扣款，请重试'))
		}

		res.json(
			resOk({
				member: {
					userNo: String(member.userNo || '').trim(),
					nickName: member.nickName || '会员'
				},
				payAmount: total,
				listAmount: goodsTotal,
				companyDiscountPercent: companyDiscountPct,
				payTime,
				balance: (parseFloat(ded.balance) || 0).toFixed(2),
				orderNo: order.orderNo,
				storeName: order.storeName
			})
		)
	} catch (e) {
		console.error('pos/member-balance-pay:', e)
		return res.json(resErr(e?.message || '会员扣款失败'))
	}
})

app.post('/api/order/confirm', async (req, res) => {
	const uid = (req.headers.authorization || '').replace('Bearer ', '').replace('tk_', '') || ''
	const o = await store.getOrder(req.body.id)
	if (!o) return res.json(resErr('订单不存在'))
	if (o.userId !== uid) return res.json(resErr('无权限操作此订单'))
	await store.updateOrder(req.body.id, { status: 'done' })
	res.json(resOk(null))
})
app.post('/api/order/pay', async (req, res) => {
	try {
		const uid = (req.headers.authorization || '').replace('Bearer ', '').replace('tk_', '').trim()
		const o = await store.getOrder(req.body.orderId || req.body.id)
		if (!o) return res.json(resErr('订单不存在'))
		if (o.userId !== uid) return res.json(resErr('无权限操作此订单'))
		if (o.status !== 'pending') return res.json(resErr('订单已支付'))
		if (o.payType !== 'online') return res.json(resErr('该订单非在线支付'))

		const shopPay = o.storeId ? await store.getStore(o.storeId) : null
		const wxBlock = payTypeNotAllowedMessage(shopPay, 'online')
		if (wxBlock) return res.json(resErr(wxBlock))

		if (wechatpay.isWxPayEnabled()) {
			if (!uid) return res.json(resErr('请先登录'))
			if (/^(dev_|h5_)/.test(uid)) return res.json(resErr('请使用微信登录后支付'))
			try {
				const baseUrl = buildBaseUrl(req)
				const notifyUrl = baseUrl + '/api/pay/notify/order'
				const amountFen = Math.round(parseFloat(o.total) * 100)
				if (amountFen < 1) return res.json(resErr('订单金额异常'))
				const result = await wechatpay.createJsapiOrder({
					description: '订单-' + (o.orderNo || o.id),
					out_trade_no: o.orderNo || o.id,
					notify_url: notifyUrl,
					amount: amountFen,
					openid: uid
				})
				const payParams = result?.data || result
				if (!payParams?.package) {
					const err = result?.error || payParams?.errmsg || payParams?.message || payParams?.code
					console.error('微信支付下单失败:', { status: result?.status, err, data: payParams })
					return res.json(resErr(err || '微信下单失败，请检查商户号与小程序是否已关联'))
				}
				return res.json(resOk({ payParams, order: stripPickupTokenFromOrder(o) }))
			} catch (e) {
				console.error('微信支付下单失败:', e)
				return res.json(resErr(e.message || '支付下单失败'))
			}
		}

		return res.json(
			resErr(
				'服务端未配置微信支付，无法完成在线支付。请在 .env 配置 WECHAT_APPID、WECHAT_MCH_ID、WECHAT_MCH_SECRET 与商户证书目录（见 .env.example）。'
			)
		)
	} catch (e) {
		console.error('order/pay 失败:', e)
		return res.status(500).json(resErr(e?.message || '服务器异常'))
	}
})

// 支付成功后兜底：强制把在线订单标记为 paid
// 主要用于微信 notify 回调异常/延迟时，前端避免一直显示“待支付”
app.post('/api/order/force-paid', async (req, res) => {
	try {
		const uid = (req.headers.authorization || '').replace('Bearer ', '').replace('tk_', '').trim()
		const orderId = req.body.orderId || req.body.id
		if (!orderId) return res.json(resErr('订单ID缺失'))
		const o = await store.getOrder(orderId)
		if (!o) return res.json(resErr('订单不存在'))
		if (o.userId !== uid) return res.json(resErr('无权限操作此订单'))
		if (o.payType !== 'online') return res.json(resErr('该订单非在线支付'))
		const shopFp = o.storeId ? await store.getStore(o.storeId) : null
		const fpBlock = payTypeNotAllowedMessage(shopFp, 'online')
		if (fpBlock) return res.json(resErr(fpBlock))
		if (!wechatpay.isWxPayEnabled()) {
			return res.json(resErr('服务端未配置微信支付，无法通过该接口将在线订单标为已支付'))
		}
		const wasPending = o.status === 'pending'
		if (wasPending) await store.updateOrder(o.id, { status: 'paid' })
		const paid = await store.getOrder(o.id)
		if (wasPending && paid && paid.pickupType === 'store_counter') smartlinkSpeaker.notifyStoreCounterPaid(paid)
		return res.json(resOk(await orderToClientView(paid, false, req)))
	} catch (e) {
		console.error('order/force-paid 失败:', e)
		return res.status(500).json(resErr(e?.message || '服务器异常'))
	}
})

app.post('/api/rider/register', async (req, res) => {
	const rider = { id: 'r' + Date.now(), name: req.body.name, phone: req.body.phone, status: 'pending' }
	await store.saveRider(rider)
	res.json(resOk(rider))
})
app.get('/api/rider/orders', async (req, res) => {
	let list = (await store.getAllOrders()).filter(o => ['paid', 'delivering', 'done'].includes(o.status))
	if (req.query.status === 'delivering') list = list.filter(o => o.status === 'delivering')
	if (req.query.status === 'done') list = list.filter(o => o.status === 'done')
	list = list.map(o => stripPickupTokenFromOrder({ ...o, statusText: { paid: '待接单', delivering: '配送中', done: '已完成' }[o.status] }))
	res.json(resOk(list.reverse()))
})
app.post('/api/rider/accept', async (req, res) => {
	await store.updateOrder(req.body.orderId, { status: 'delivering', riderId: req.body.riderId, riderName: req.body.riderName })
	res.json(resOk(null))
})
app.post('/api/rider/complete', async (req, res) => { await store.updateOrder(req.body.orderId, { status: 'done' }); res.json(resOk(null)) })
app.get('/api/rider/statistics', async (req, res) => {
	const list = (await store.getAllOrders()).filter(o => o.status === 'done')
	res.json(resOk({ count: list.length, amount: list.reduce((s, o) => s + parseFloat(o.total), 0).toFixed(2), list }))
})

app.post('/api/merchant/register', async (req, res) => {
	const { name, phone, address } = req.body || {}
	const auth = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').replace(/^tk_/, '').trim()
	const userId = auth || null
	const id = 'm' + Date.now()
	const createTime = nowChinaDateTime()
	const row = { id, userId, name: name || '', phone: phone || '', address: address || '', status: 'pending', storeId: null, createTime }
	await store.saveMerchantApplication(row)
	res.json(resOk(row))
})
app.get('/api/merchant/me', async (req, res) => {
	const uid = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').replace(/^tk_/, '').trim()
	if (!uid) {
		return res.json(resOk({ approved: false, status: null, storeId: null, applicationId: null, name: '' }))
	}
	const user = await store.getOrCreateUser(uid)
	const mvs = user?.merchantVerifyStoreId != null && String(user.merchantVerifyStoreId).trim() !== '' ? String(user.merchantVerifyStoreId).trim() : ''
	if (mvs) {
		const shop = await store.getStore(mvs)
		if (shop) {
			return res.json(
				resOk({
					approved: true,
					status: 'approved',
					storeId: mvs,
					applicationId: null,
					name: shop.name || '',
					bindSource: 'admin'
				})
			)
		}
	}
	const apps = await store.getMerchantApplicationsByUserId(uid)
	const approved = apps.find(a => a.status === 'approved')
	if (approved) {
		return res.json(resOk({
			approved: true,
			status: 'approved',
			storeId: approved.storeId || null,
			applicationId: approved.id,
			name: approved.name || ''
		}))
	}
	const latest = apps[0] || null
	if (latest) {
		return res.json(resOk({
			approved: false,
			status: latest.status || 'pending',
			storeId: latest.storeId || null,
			applicationId: latest.id,
			name: latest.name || ''
		}))
	}
	res.json(resOk({ approved: false, status: null, storeId: null, applicationId: null, name: '' }))
})
app.get('/api/merchant/orders', async (req, res) => {
	const merchantStoreId = await getApprovedMerchantStoreId(req)
	if (!merchantStoreId) return res.json(resErr('非审核通过商户，无法查看订单'))
	const statusMap = { pending: '待支付', paid: '待确认', delivering: '配送中', done: '已完成', refunded: '已退款' }
	let list = (await store.getAllOrders())
		.filter((o) => String(o.storeId || '') === merchantStoreId)
		.filter((o) => o.status !== 'pending')
		.map((o) => stripPickupTokenFromOrder({ ...o, statusText: statusMap[o.status] || o.status }))
	if (req.query.status === 'pending') list = list.filter((o) => o.status === 'paid')
	if (req.query.status === 'done') list = list.filter((o) => o.status === 'done')
	res.json(resOk(list.reverse()))
})
app.post('/api/merchant/order/confirm', async (req, res) => {
	const merchantStoreId = await getApprovedMerchantStoreId(req)
	if (!merchantStoreId) return res.json(resErr('非审核通过商户'))
	const o = await store.getOrder(req.body.orderId)
	if (!o || String(o.storeId || '') !== merchantStoreId) return res.json(resErr('订单不存在或无权限'))
	if (o.status !== 'paid') return res.json(resErr('当前状态不可确认'))
	await store.updateOrder(req.body.orderId, { status: 'delivering' })
	res.json(resOk(null))
})
app.post('/api/merchant/pickup/verify', async (req, res) => {
	const merchantStoreId = await getApprovedMerchantStoreId(req)
	if (!merchantStoreId) return res.json(resErr('非审核通过商户'))
	const raw = String(req.body.raw || req.body.payload || '').trim()
	let orderId = req.body.orderId
	let pickupToken = req.body.pickupToken
	if (raw) {
		const parts = raw.split('|')
		if (parts.length === 3 && parts[0] === 'delivery_pickup') {
			orderId = parts[1]
			pickupToken = parts[2]
		}
	}
	if (!orderId || !pickupToken) return res.json(resErr('无效的核销码'))
	const o = await store.getOrder(orderId)
	if (!o) return res.json(resErr('订单不存在'))
	if (String(o.storeId || '') !== merchantStoreId) return res.json(resErr('非本店订单'))
	if (o.pickupType !== 'pickup') return res.json(resErr('非自提订单'))
	if (!o.pickupToken || o.pickupToken !== String(pickupToken)) return res.json(resErr('核销码无效或已更换'))
	if (o.status === 'done') return res.json(resErr('订单已完成核销'))
	if (o.status === 'pending') return res.json(resErr('订单未支付，无法核销'))
	if (o.status === 'refunded') return res.json(resErr('订单已退款，无法核销'))
	await store.updateOrder(orderId, { status: 'done' })
	res.json(resOk({ orderNo: o.orderNo, message: '核销成功' }))
})
app.get('/api/merchant/statistics/today', async (req, res) => {
	const merchantStoreId = await getApprovedMerchantStoreId(req)
	if (!merchantStoreId) return res.json(resErr('非审核通过商户'))
	const today = todayChinaDateString()
	const list = (await store.getAllOrders()).filter(
		(o) => String(o.storeId || '') === merchantStoreId && (o.createTime || '').startsWith(today)
	)
	res.json(resOk({ count: list.length, amount: list.reduce((s, o) => s + orderNetPaidAmount(o), 0).toFixed(2) }))
})
app.get('/api/merchant/statistics', async (req, res) => {
	const merchantStoreId = await getApprovedMerchantStoreId(req)
	if (!merchantStoreId) return res.json(resErr('非审核通过商户'))
	let list = (await store.getAllOrders()).filter((o) => String(o.storeId || '') === merchantStoreId)
	if (req.query.startDate) list = list.filter((o) => (o.createTime || '').slice(0, 10) >= req.query.startDate)
	if (req.query.endDate) list = list.filter((o) => (o.createTime || '').slice(0, 10) <= req.query.endDate)
	res.json(
		resOk({
			count: list.length,
			amount: list.reduce((s, o) => s + orderNetPaidAmount(o), 0).toFixed(2),
			list: list.reverse()
		})
	)
})

app.get('/api/admin/store/list', async (req, res) => {
	const list = await store.getStores()
	res.set('X-Delivery-Api', DELIVERY_API_TAG)
	res.json(resOk(list.map((x) => storeForApiJson(x, { admin: true }))))
})
app.post('/api/admin/store/save', async (req, res) => {
	const body = req.body || {}
	try {
		const existing = body.id ? await store.getStore(body.id) : null
		const has = (k) => Object.prototype.hasOwnProperty.call(body, k)
		const payBalance = parsePayFlag(has('payBalance') ? body.payBalance : existing?.payBalance, true)
		const payWechat = parsePayFlag(has('payWechat') ? body.payWechat : existing?.payWechat, true)
		if (!payBalance && !payWechat) {
			return res.json(resErr('至少需要开启一种支付方式（钱包支付或微信支付）'))
		}
		const saved = await store.saveStoreData({ ...body, payBalance, payWechat, discount: 100 })
		const storeJson = saved ? storeForApiJson(saved, { admin: true }) : null
		res.json(resOk({ storage: store.getStorageBackend(), store: storeJson }))
	} catch (e) {
		console.error('[admin/store/save]', e)
		return res.json(resErr(e.message || '保存失败'))
	}
})
app.post('/api/admin/store/del', async (req, res) => {
	await store.delStore(req.body.id)
	res.json(resOk(null))
})
/** 诊断：是否走 MySQL、.env 是否可读（登录后访问，勿对外公开 token） */
app.get('/api/admin/debug/db', async (req, res) => {
	try {
		const envPath = path.join(__dirname, '.env')
		const storage = store.getStorageBackend()
		const payload = {
			storage,
			envFilePath: envPath,
			envFileExists: fs.existsSync(envPath),
			processCwd: process.cwd(),
			apiDir: __dirname,
			dbHost: process.env.DB_HOST ? '(已设置)' : '(未设置)',
			dbName: process.env.DB_NAME || '(未设置)'
		}
		if (storage === 'mysql') {
			const list = await store.getStores()
			payload.storeCount = list.length
			const s0 = list[0]
			payload.sample = s0
				? { id: s0.id, payBalance: s0.payBalance, payWechat: s0.payWechat, name: s0.name }
				: null
			try {
				payload.storesHasDiscountColumn = await dbLayer.storesDiscountColumnExists()
			} catch (e) {
				payload.storesHasDiscountColumn = null
				payload.storesDiscountColumnCheckErr = e.message
			}
		}
		res.json(resOk(payload))
	} catch (e) {
		res.json(resErr(e.message || 'debug 失败'))
	}
})
app.get('/api/admin/category/list', async (req, res) => res.json(resOk(await store.getCategories(req.query.storeId))))
app.post('/api/admin/category/save', async (req, res) => {
	const { id, name, storeId } = req.body
	if (!storeId) return res.json(resErr('请选择店铺'))
	await store.saveCategory({ id, name, storeId })
	res.json(resOk(null))
})
app.post('/api/admin/category/del', async (req, res) => { await store.delCategory(req.body.id); res.json(resOk(null)) })
app.get('/api/admin/goods/detail', async (req, res) => res.json(resOk(await store.getGood(req.query.id) || {})))
app.get('/api/admin/goods/list', async (req, res) => {
	const list = await store.getGoods(req.query.storeId, req.query.categoryId, { includeHidden: true })
	res.json(resOk(list))
})
app.post('/api/admin/goods/save', async (req, res) => {
	const data = req.body
	if (!data.storeId) return res.json(resErr('请选择店铺'))
	await store.saveGood(data)
	res.json(resOk(null))
})
app.post('/api/admin/goods/del', async (req, res) => { await store.delGood(req.body.id); res.json(resOk(null)) })
app.get('/api/admin/rider/list', async (req, res) => res.json(resOk(await store.getRiders())))
app.post('/api/admin/rider/approve', async (req, res) => { await store.updateRider(req.body.id, { status: 'approved' }); res.json(resOk(null)) })
app.post('/api/admin/rider/reject', async (req, res) => { await store.updateRider(req.body.id, { status: 'rejected' }); res.json(resOk(null)) })
app.get('/api/admin/merchant/list', async (req, res) => res.json(resOk(await store.getMerchantApplications())))
app.post('/api/admin/merchant/approve', async (req, res) => {
	const appRow = await store.getMerchantApplication(req.body.id)
	if (!appRow) return res.json(resErr('申请不存在'))
	if (appRow.status !== 'pending') return res.json(resErr('该申请已处理'))
	const newStore = await store.saveStoreData({
		name: appRow.name,
		address: appRow.address,
		phone: appRow.phone,
		deliveryFee: 3,
		discount: 100,
		image: ''
	})
	if (!newStore?.id) return res.json(resErr('创建店铺失败'))
	await store.updateMerchantApplication(appRow.id, { status: 'approved', storeId: newStore.id })
	res.json(resOk({ storeId: newStore.id }))
})
app.post('/api/admin/merchant/reject', async (req, res) => {
	const appRow = await store.getMerchantApplication(req.body.id)
	if (!appRow) return res.json(resErr('申请不存在'))
	if (appRow.status !== 'pending') return res.json(resErr('该申请已处理'))
	await store.updateMerchantApplication(req.body.id, { status: 'rejected' })
	res.json(resOk(null))
})
/** 管理后台首页：按店铺、按月统计营业额（已支付及之后状态计入） */
app.get('/api/admin/dashboard/stats', async (req, res) => {
	const storeId = req.query.storeId != null ? String(req.query.storeId).trim() : ''
	const now = new Date()
	const year = parseInt(req.query.year != null ? String(req.query.year) : String(now.getFullYear()), 10)
	const month = parseInt(req.query.month != null ? String(req.query.month) : String(now.getMonth() + 1), 10)
	if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
		return res.json(resErr('year 或 month 参数无效'))
	}
	const lastDay = new Date(year, month, 0).getDate()
	const rangeStart = `${year}-${pad2(month)}-01`
	const rangeEnd = `${year}-${pad2(month)}-${pad2(lastDay)}`
	const stores = await store.getStores()
	const storeNameMap = stores.reduce((m, s) => {
		m[String(s.id)] = s.name || ''
		return m
	}, {})
	const allOrders = await store.getAllOrders()
	const isPaidRevenue = (o) => ['paid', 'delivering', 'done', 'refunded'].includes(String(o.status || ''))
	const inStore = (o) => !storeId || String(o.storeId || '') === storeId
	const inMonth = (o) => {
		const d = (o.createTime || '').slice(0, 10)
		return d && d >= rangeStart && d <= rangeEnd
	}
	const filtered = allOrders.filter((o) => inStore(o) && inMonth(o))
	const paidOrders = filtered.filter(isPaidRevenue)
	const revenue = paidOrders.reduce((s, o) => s + orderNetPaidAmount(o), 0)
	const pendingCount = filtered.filter((o) => String(o.status) === 'pending').length
	const todayStr = formatDateTimeChina(now).slice(0, 10)
	const todayOrders = allOrders.filter((o) => inStore(o) && (o.createTime || '').slice(0, 10) === todayStr)
	const todayPaid = todayOrders.filter(isPaidRevenue)
	const todayRevenue = todayPaid.reduce((s, o) => s + orderNetPaidAmount(o), 0)
	const byDay = []
	for (let day = 1; day <= lastDay; day++) {
		const ds = `${year}-${pad2(month)}-${pad2(day)}`
		const dayOrders = filtered.filter((o) => (o.createTime || '').slice(0, 10) === ds)
		const dayPaid = dayOrders.filter(isPaidRevenue)
		const dayRev = dayPaid.reduce((s, o) => s + orderNetPaidAmount(o), 0)
		byDay.push({ date: ds, day, revenue: Number(dayRev.toFixed(2)), count: dayPaid.length })
	}
	const byPayType = { balance: 0, online: 0, other: 0 }
	paidOrders.forEach((o) => {
		const p = String(o.payType || 'online')
		const t = orderNetPaidAmount(o)
		if (p === 'balance') byPayType.balance += t
		else if (p === 'online') byPayType.online += t
		else byPayType.other += t
	})
	const byPickup = { delivery: 0, pickup: 0, store_counter: 0, other: 0 }
	paidOrders.forEach((o) => {
		const t = String(o.pickupType || 'delivery')
		if (t === 'delivery') byPickup.delivery++
		else if (t === 'pickup') byPickup.pickup++
		else if (t === 'store_counter') byPickup.store_counter++
		else byPickup.other++
	})
	const orderCount = paidOrders.length
	res.json(resOk({
		storeId: storeId || '',
		storeName: storeId ? (storeNameMap[storeId] || '未知店铺') : '全部门店',
		year,
		month,
		rangeStart,
		rangeEnd,
		summary: {
			revenue: revenue.toFixed(2),
			orderCount,
			avgOrderAmount: orderCount ? (revenue / orderCount).toFixed(2) : '0.00',
			pendingCount
		},
		today: { revenue: todayRevenue.toFixed(2), count: todayPaid.length },
		byDay,
		byPayType: {
			balance: byPayType.balance.toFixed(2),
			online: byPayType.online.toFixed(2),
			other: byPayType.other.toFixed(2)
		},
		byPickup
	}))
})

/** 与「用户管理」一致：取该用户一条有姓名或手机号的收货地址（按更新时间/ id 优先） */
function pickPrimaryUserAddressFromList(list) {
	const withTime = (Array.isArray(list) ? list : [])
		.filter((x) => x && (x.contact || x.phone))
		.sort((a, b) => {
			const ta = String(a.createTime || a.createdAt || '')
			const tb = String(b.createTime || b.createdAt || '')
			if (ta && tb) return tb.localeCompare(ta)
			return String(b.id || '').localeCompare(String(a.id || ''))
		})
	return withTime[0] || null
}

/** 到店/自提等订单占位联系人，应回退到会员资料中的姓名与手机 */
function isGenericConsumptionOrderContact(name) {
	const t = String(name || '').trim()
	return !t || t === '自提' || t === '到店自提' || t === '到店'
}

async function buildUserPrimaryContactByUserIds(userIds) {
	const out = {}
	const ids = [...new Set((userIds || []).map((id) => String(id || '').trim()).filter(Boolean))]
	await Promise.all(
		ids.map(async (uid) => {
			try {
				const list = (await store.getAddresses(uid)) || []
				const addr = pickPrimaryUserAddressFromList(list)
				out[uid] = { contact: String(addr?.contact || '').trim(), phone: String(addr?.phone || '').trim() }
			} catch (e) {
				out[uid] = { contact: '', phone: '' }
			}
		})
	)
	return out
}

function matchLike(hay, needle) {
	const h = String(hay || '').trim()
	const n = String(needle || '').trim()
	if (!n) return true
	return h.includes(n)
}

async function buildAdminConsumptionRows(query = {}) {
	const usersMap = await store.getAllUsers()
	const companies = await store.getUserCompanies()
	const stores = await store.getStores()
	const companyMap = companies.reduce((m, c) => {
		m[String(c.id)] = c
		return m
	}, {})
	const storeNameMap = stores.reduce((m, s) => {
		m[String(s.id)] = s.name || ''
		return m
	}, {})
	const orders = (await store.getAllOrders()).filter((o) =>
		['paid', 'delivering', 'done', 'refunded'].includes(String(o.status || ''))
	)
	const primaryByUser = await buildUserPrimaryContactByUserIds(orders.map((o) => o.userId))
	const list = orders.map((o) => {
			const u = usersMap[o.userId] || null
			const companyId = u?.companyId != null && String(u.companyId).trim() !== '' ? String(u.companyId).trim() : ''
			const cp = companyId ? companyMap[companyId] : null
			const orderContact = String(o?.address?.contact || '').trim()
			const orderPhone = String(o?.address?.phone || '').trim()
			const book = primaryByUser[o.userId] || { contact: '', phone: '' }
			const generic = isGenericConsumptionOrderContact(orderContact)
			let realName = ''
			let phone = ''
			if (!generic) {
				realName = orderContact
				phone = orderPhone || book.phone
			} else {
				realName = book.contact
				phone = book.phone || orderPhone
			}
			const totalNum = parseFloat(o.total || 0) || 0
			const refundedNum = parseFloat(o.refundedAmount) || 0
			const refundableNum = Math.max(0, Number((totalNum - refundedNum).toFixed(2)))
			const baseStatusText = {
				pending: '待支付',
				paid: '待确认',
				delivering: '配送中',
				done: '已完成',
				refunded: '已退款'
			}[o.status] || o.status
			let statusText = baseStatusText
			if (refundedNum > 0 && o.status !== 'refunded') {
				statusText = `${baseStatusText}（已退¥${refundedNum.toFixed(2)}）`
			}
			return {
				id: o.id,
				orderNo: o.orderNo || '',
				userId: o.userId,
				address: o.address || null,
				goods: Array.isArray(o.goods) ? o.goods : [],
				riderId: o.riderId || null,
				userNo: u?.userNo || '',
				realName: realName || '----',
				phone: phone || '----',
				companyName: cp?.name || '',
				storeId: o.storeId || '',
				storeName: o.storeName || (o.storeId ? storeNameMap[String(o.storeId)] || '' : ''),
				createTime: orderConsumptionDisplayTime(o),
				status: o.status || '',
				statusText,
				total: totalNum.toFixed(2),
				refundedAmount: refundedNum.toFixed(2),
				refundableAmount: refundableNum.toFixed(2),
				netPaid: orderNetPaidAmount(o).toFixed(2),
				pickupType: o.pickupType || 'delivery',
				payType: o.payType || 'online',
				riderName: o.riderName || '-',
				_rawRealName: realName,
				_rawPhone: phone
			}
		})

	const userNo = String(query.userNo || '').trim()
	const realName = String(query.realName || query.name || '').trim()
	const phone = String(query.phone || query.mobile || '').trim()
	const companyName = String(query.companyName || query.company || '').trim()
	const storeName = String(query.storeName || query.store || '').trim()
	const storeId = String(query.storeId || '').trim()
	const startTimeRaw = String(query.startTime || query.startDate || '').trim()
	const endTimeRaw = String(query.endTime || query.endDate || '').trim()
	const startTime = /^\d{4}-\d{2}-\d{2}$/.test(startTimeRaw) ? (startTimeRaw + ' 00:00:00') : startTimeRaw
	const endTime = /^\d{4}-\d{2}-\d{2}$/.test(endTimeRaw) ? (endTimeRaw + ' 23:59:59') : endTimeRaw

	let rows = list
	if (userNo) rows = rows.filter((r) => matchLike(r.userNo, userNo))
	if (realName) rows = rows.filter((r) => matchLike(r._rawRealName, realName))
	if (phone) rows = rows.filter((r) => matchLike(r._rawPhone, phone))
	if (companyName) rows = rows.filter((r) => matchLike(r.companyName, companyName))
	if (storeName) rows = rows.filter((r) => matchLike(r.storeName, storeName))
	if (storeId) rows = rows.filter((r) => String(r.storeId || '') === storeId)
	if (startTime) rows = rows.filter((r) => String(r.createTime || '') >= startTime)
	if (endTime) rows = rows.filter((r) => String(r.createTime || '') <= endTime)

	// 最新消费在前：按展示时间降序，单号兜底避免同秒完全重复时顺序不稳定
	rows.sort((a, b) => {
		const c = String(b.createTime || '').localeCompare(String(a.createTime || ''))
		if (c !== 0) return c
		return String(b.orderNo || '').localeCompare(String(a.orderNo || ''))
	})
	return rows
}

app.get('/api/admin/order/list', async (req, res) => {
	const rows = await buildAdminConsumptionRows(req.query)
	let list = rows
	if (req.query.status) list = list.filter(o => o.status === req.query.status)
	if (req.query.riderId) list = list.filter(o => o.riderId === req.query.riderId)
	res.json(resOk({ list, count: list.length, amount: list.reduce((s, o) => s + parseFloat(o.netPaid || o.total || 0), 0).toFixed(2) }))
})
app.get('/api/admin/consumption/list', async (req, res) => {
	const rows = await buildAdminConsumptionRows(req.query)
	const mapped = rows.map((r) => ({
		orderNo: r.orderNo || '',
		userNo: r.userNo || '',
		realName: r.realName || '----',
		phone: r.phone || '----',
		companyName: r.companyName || '----',
		storeName: r.storeName || '----',
		createTime: r.createTime || '',
		status: r.status || '',
		statusText: r.statusText || r.status || '',
		total: r.total,
		refundedAmount: r.refundedAmount,
		refundableAmount: r.refundableAmount,
		netPaid: r.netPaid,
		payType: r.payType || 'online'
	}))
	const totalAmountNum = mapped.reduce((s, o) => s + parseFloat(o.netPaid || o.total || 0), 0)
	const totalAmount = totalAmountNum.toFixed(2)
	const page = parseInt(String(req.query.page ?? ''), 10)
	const pageSize = parseInt(String(req.query.pageSize ?? ''), 10)
	if (!Number.isFinite(page) || !Number.isFinite(pageSize) || page < 1 || pageSize < 1) {
		return res.json(
			resOk({
				list: mapped,
				total: mapped.length,
				count: mapped.length,
				amount: totalAmount,
				totalAmount
			})
		)
	}
	const ps = Math.min(200, Math.max(1, pageSize))
	const p = Math.max(1, page)
	const total = mapped.length
	const list = mapped.slice((p - 1) * ps, p * ps)
	res.json(resOk({ list, total, count: total, amount: totalAmount, totalAmount }))
})
app.post('/api/admin/order/confirm', async (req, res) => {
	const o = await store.getOrder(req.body.orderId)
	if (!o) return res.json(resErr('订单不存在'))
	if (String(o.status) === 'refunded') return res.json(resErr('订单已退款，不可再确认配送'))
	await store.updateOrder(req.body.orderId, { status: 'delivering' })
	res.json(resOk(null))
})
app.post('/api/admin/order/assignRider', async (req, res) => {
	const rider = (await store.getRiders()).find(r => r.id === req.body.riderId)
	if (rider) await store.updateOrder(req.body.orderId, { riderId: rider.id, riderName: rider.name })
	res.json(resOk(null))
})
/**
 * 管理端订单退款：余额支付退回用户余额；在线支付调微信退款原路退回。支持多次部分退款（body.amount 可省略表示退剩余全额）。
 * body: { orderId | id, amount?: number, reason?: string }
 */
app.post('/api/admin/order/refund', async (req, res) => {
	try {
		const orderId = req.body.orderId || req.body.id
		if (!orderId) return res.json(resErr('请指定订单'))
		const o = await store.getOrder(orderId)
		if (!o) return res.json(resErr('订单不存在'))
		const st = String(o.status || '')
		if (!['paid', 'delivering', 'done'].includes(st)) {
			return res.json(resErr('仅待确认、配送中、已完成订单可退款（待支付请关闭订单；已全额退款请查看退款记录）'))
		}
		const total = parseFloat(o.total) || 0
		const already = parseFloat(o.refundedAmount) || 0
		const remain = Math.max(0, Number((total - already).toFixed(2)))
		if (remain < 0.01) return res.json(resErr('该订单已无可退金额'))
		const rawAmt = req.body.amount
		let reqAmt =
			rawAmt != null && rawAmt !== ''
				? Math.round(parseFloat(String(rawAmt).replace(/,/g, '')) * 100) / 100
				: remain
		if (!Number.isFinite(reqAmt) || reqAmt <= 0) return res.json(resErr('退款金额无效'))
		reqAmt = Math.min(reqAmt, remain)
		if (reqAmt < 0.01) return res.json(resErr('退款金额至少 0.01 元'))
		const payTypeNorm = String(o.payType || 'online').trim().toLowerCase()
		const reason = String(req.body.reason || '管理员退款').slice(0, 80)
		const newRefunded = Number((already + reqAmt).toFixed(2))
		const fullyRefunded = newRefunded >= total - 0.001
		const nextStatus = fullyRefunded ? 'refunded' : st

		if (payTypeNorm === 'balance') {
			const rawUid = String(o.userId ?? o.userid ?? '').trim()
			let user =
				(await store.getUserByOpenidOrId(rawUid)) ||
				(await store.getUser(rawUid)) ||
				(await store.getUserByUserNo(rawUid))
			if (!user?.id) {
				console.error('[admin/order/refund] 无法解析下单用户', { orderId: o.id, orderNo: o.orderNo, rawUid, payType: payTypeNorm })
				return res.json(resErr('下单用户不存在，无法退回余额（请核对订单 userId 与会员是否一致）'))
			}
			const uid = user.id
			const cred = await store.creditUserBalance(uid, reqAmt)
			if (!cred.ok) {
				return res.json(resErr(cred.reason === 'no_user' ? '下单用户不存在，无法退回余额' : '退回余额失败'))
			}
			try {
				await store.updateOrder(o.id, { refundedAmount: newRefunded.toFixed(2), status: nextStatus })
			} catch (eUp) {
				const rb = await store.deductUserBalanceIfEnough(uid, reqAmt)
				if (!rb.ok) console.error('[admin/order/refund] 订单更新失败后回滚余额未完全成功', { uid, reqAmt, rb })
				throw eUp
			}
			const nextBal = (cred.balance != null ? cred.balance : parseFloat((await store.getUser(uid))?.balance) || 0).toFixed(2)
			return res.json(
				resOk({
					refundAmount: reqAmt,
					refundedAmount: newRefunded,
					refundableRemain: Math.max(0, Number((total - newRefunded).toFixed(2))),
					status: nextStatus,
					payType: 'balance',
					userBalance: nextBal
				})
			)
		}

		if (payTypeNorm !== 'online') return res.json(resErr('不支持的支付方式'))

		if (!wechatpay.isWxPayEnabled()) return res.json(resErr('未配置微信支付，无法对在线支付订单发起原路退款'))

		const outTradeNo = String(o.orderNo || o.id || '').trim()
		if (!outTradeNo) return res.json(resErr('订单缺少商户单号，无法退款'))

		const q = await wechatpay.queryOrderByOutTradeNo(outTradeNo)
		if (!q || q.status !== 200 || !q.data) {
			return res.json(resErr('微信查单失败，无法确认支付状态'))
		}
		const td = q.data
		if (String(td.trade_state || '') !== 'SUCCESS') {
			return res.json(resErr('该单在微信侧未支付成功，不可退款'))
		}
		const payerTotalFen = td.amount?.payer_total ?? td.amount?.total
		const payerTotal = (parseInt(String(payerTotalFen), 10) || 0) / 100
		if (payerTotal <= 0) return res.json(resErr('无法读取微信实付金额'))
		const refundFen = Math.round(reqAmt * 100)
		const totalFen = Math.round(payerTotal * 100)
		if (refundFen < 1) return res.json(resErr('退款金额过小'))
		if (refundFen > totalFen) return res.json(resErr('退款金额超过微信实付金额'))
		const wxAlreadyFen = Math.round(already * 100)
		if (wxAlreadyFen + refundFen > totalFen) {
			return res.json(resErr('累计退款将超过微信实付金额，请核对已退记录'))
		}
		const outRefundNo = 'RF' + Date.now() + Math.random().toString(36).slice(2, 12)
		const wxRes = await wechatpay.createRefund({
			out_trade_no: outTradeNo,
			out_refund_no: outRefundNo,
			refundFen,
			totalFen,
			reason
		})
		const wxSt = String(wxRes?.status || '')
		await store.updateOrder(o.id, { refundedAmount: newRefunded.toFixed(2), status: nextStatus })
		return res.json(
			resOk({
				refundAmount: reqAmt,
				refundedAmount: newRefunded,
				refundableRemain: Math.max(0, Number((total - newRefunded).toFixed(2))),
				status: nextStatus,
				payType: 'online',
				wxRefundStatus: wxSt || 'SUCCESS',
				outRefundNo
			})
		)
	} catch (e) {
		console.error('[admin/order/refund]', e)
		return res.json(resErr(e?.message || '退款失败'))
	}
})
/**
 * 收回误退（仅余额单）：从下单用户钱包扣回指定金额，并减少订单 refundedAmount；用于退错金额/重复退等纠偏。
 * 在线支付误退须登录微信支付商户平台处理，本接口不支持从微信侧冲正。
 * body: { orderId | id, amount: number, reason?: string }
 */
app.post('/api/admin/order/refund-clawback', async (req, res) => {
	try {
		const orderId = req.body.orderId || req.body.id
		const rawAmt = req.body.amount
		if (!orderId) return res.json(resErr('请指定订单'))
		if (rawAmt == null || rawAmt === '') return res.json(resErr('请填写收回金额（元）'))
		const reqAmt = Math.round(parseFloat(String(rawAmt).replace(/,/g, '')) * 100) / 100
		if (!Number.isFinite(reqAmt) || reqAmt < 0.01) return res.json(resErr('收回金额须 ≥ 0.01 元'))

		const o = await store.getOrder(orderId)
		if (!o) return res.json(resErr('订单不存在'))
		const payTypeNorm = String(o.payType || 'online').trim().toLowerCase()
		if (payTypeNorm !== 'balance') {
			return res.json(
				resErr(
					'仅余额支付订单可在此从用户钱包收回误退金额。在线支付请登录微信支付商户平台「交易中心」处理退款冲正或联系客服。'
				)
			)
		}
		const refunded = parseFloat(o.refundedAmount) || 0
		if (refunded < 0.01) return res.json(resErr('该订单无已记录退款，无可收回金额'))
		const take = Math.min(reqAmt, refunded)
		const total = parseFloat(o.total) || 0
		const st = String(o.status || '')
		const newRefunded = Math.max(0, Number((refunded - take).toFixed(2)))

		const rawUid = String(o.userId ?? o.userid ?? '').trim()
		const user =
			(await store.getUserByOpenidOrId(rawUid)) ||
			(await store.getUser(rawUid)) ||
			(await store.getUserByUserNo(rawUid))
		if (!user?.id) return res.json(resErr('无法定位下单用户，无法从其余额扣回'))

		const ded = await store.deductUserBalanceIfEnough(user.id, take)
		if (!ded.ok) {
			if (ded.reason === 'insufficient') {
				return res.json(
					resErr(
						`用户当前余额不足，最多可收回约 ¥${(Number(ded.balance) || 0).toFixed(2)}，无法一次收回 ¥${take.toFixed(2)}；可先让用户充值或分多次收回。`
					)
				)
			}
			return res.json(resErr('扣回余额失败'))
		}
		let nextStatus = st
		if (st === 'refunded') nextStatus = 'paid'
		const refundedStr = newRefunded < 0.01 ? '0.00' : newRefunded.toFixed(2)
		try {
			await store.updateOrder(o.id, { refundedAmount: refundedStr, status: nextStatus })
		} catch (eUp) {
			const cred = await store.creditUserBalance(user.id, take)
			if (!cred.ok) console.error('[admin/order/refund-clawback] 订单更新失败且回补余额异常', { uid: user.id, take, cred })
			throw eUp
		}
		const bal = (ded.balance != null ? ded.balance : parseFloat((await store.getUser(user.id))?.balance) || 0).toFixed(2)
		return res.json(
			resOk({
				clawbackAmount: take,
				refundedAmount: parseFloat(refundedStr),
				refundableRemain: Math.max(0, Number((total - parseFloat(refundedStr)).toFixed(2))),
				status: nextStatus,
				userBalance: bal,
				hint: st === 'refunded' ? '订单状态已从「已退款」恢复为「待确认」，请视业务再操作配送/完成。' : undefined
			})
		)
	} catch (e) {
		console.error('[admin/order/refund-clawback]', e)
		return res.json(resErr(e?.message || '收回失败'))
	}
})
app.get('/api/admin/company/list', async (req, res) => {
	const list = await store.getUserCompanies()
	res.json(resOk(list))
})
app.post('/api/admin/company/save', async (req, res) => {
	const { id, name, storeId, discount } = req.body || {}
	if (!name || !String(name).trim()) return res.json(resErr('公司名称不能为空'))
	let targetStoreId = null
	if (storeId != null && String(storeId).trim() !== '') {
		targetStoreId = String(storeId).trim()
		const shop = await store.getStore(targetStoreId)
		if (!shop) return res.json(resErr('绑定店铺不存在'))
	}
	const saved = await store.saveUserCompany({
		id: id || undefined,
		name: String(name).trim(),
		storeId: targetStoreId,
		discount: normalizeDiscountPercent(discount)
	})
	res.json(resOk(saved))
})
app.post('/api/admin/company/del', async (req, res) => {
	const { id } = req.body || {}
	if (!id) return res.json(resErr('请指定公司ID'))
	await store.delUserCompany(id)
	res.json(resOk(null))
})
app.get('/api/admin/user/list', async (req, res) => {
	try {
		const rows = await buildAdminUserListRows(req.query)
		const page = parseInt(String(req.query.page ?? ''), 10)
		const pageSize = parseInt(String(req.query.pageSize ?? ''), 10)
		if (!Number.isFinite(page) || !Number.isFinite(pageSize) || page < 1 || pageSize < 1) {
			return res.json(resOk(rows))
		}
		const ps = Math.min(200, Math.max(1, pageSize))
		const p = Math.max(1, page)
		const total = rows.length
		const list = rows.slice((p - 1) * ps, p * ps)
		const pageSummary = { totalRecharge: 0, totalConsumed: 0, totalBalance: 0 }
		if (list.length) {
			const allOrders = await store.getAllOrders()
			const summaries = await Promise.all(
				list.map(async (u) => {
					const recharges = await store.getRechargeOrdersByUser(u.id)
					return computeAdminUserFinanceSummaryFromRows(u.id, u.balance, recharges, allOrders)
				})
			)
			for (const s of summaries) {
				pageSummary.totalRecharge += s.totalRecharge
				pageSummary.totalConsumed += s.totalConsumed
				pageSummary.totalBalance += s.balance
			}
			pageSummary.totalRecharge = Number(pageSummary.totalRecharge.toFixed(2))
			pageSummary.totalConsumed = Number(pageSummary.totalConsumed.toFixed(2))
			pageSummary.totalBalance = Number(pageSummary.totalBalance.toFixed(2))
		}
		return res.json(resOk({ list, total, pageSummary }))
	} catch (e) {
		return res.status(500).json(resErr(e?.message || '加载失败'))
	}
})
/** 管理端：查看某用户充值流水（含后台充值、微信充值成功、离职清零等） */
app.get('/api/admin/user/recharge/list', async (req, res) => {
	const userId = String(req.query.userId || '').trim()
	if (!userId) return res.json(resErr('请指定 userId'))
	const u = await store.getUser(userId)
	if (!u) return res.json(resErr('用户不存在'))
	const list = await store.getRechargeOrdersByUser(userId)
	const mapped = (list || []).map((row) => ({
		orderNo: row.orderNo,
		amount: parseFloat(row.amount),
		status: row.status,
		validUntil: row.validUntil || null,
		kind: ledgerKindFromOrderNo(row.orderNo)
	}))
	const summary = await computeAdminUserFinanceSummary(userId)
	res.json(resOk({ list: mapped, summary }))
})
/** 管理端：在职/离职；标记离职时钱包清零并写入一条 CLR_ 负数流水便于对账 */
app.post('/api/admin/user/set-status', async (req, res) => {
	const { userId, resigned } = req.body || {}
	if (!userId) return res.json(resErr('请指定用户'))
	const want = toBoolFlag(resigned, false)
	const u = await store.getOrCreateUser(userId)
	if (!u) return res.json(resErr('用户不存在'))
	const was = isUserResigned(u)
	if (want === was) {
		return res.json(resOk({ userId, resigned: was, balance: parseFloat(u.balance) || 0 }))
	}
	if (want) {
		const oldBal = parseFloat(u.balance) || 0
		if (oldBal > 0) {
			const orderNo = 'CLR_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10)
			await store.saveRechargeOrder({ orderNo, userId, amount: -oldBal, status: 'paid', validUntil: null })
		}
		const now = nowChinaDateTime()
		await store.updateUser(userId, { balance: '0.00', resigned: true, resignedAt: now })
	} else {
		await store.updateUser(userId, { resigned: false, resignedAt: null })
	}
	const out = await store.getOrCreateUser(userId)
	res.json(resOk({ userId, resigned: isUserResigned(out), balance: parseFloat(out.balance) || 0 }))
})
app.post('/api/admin/user/set-balance', async (req, res) => {
	const { userId, balance } = req.body || {}
	if (!userId) return res.json(resErr('请指定用户'))
	const u = await store.getOrCreateUser(userId)
	if (!u) return res.json(resErr('用户不存在'))
	if (isUserResigned(u)) return res.json(resErr('已离职用户不可直接改余额；请先在「编辑用户」中办理复职（在职）'))
	const next = parseFloat(balance)
	if (!Number.isFinite(next) || next < 0) return res.json(resErr('余额须为大于等于 0 的数字'))
	const oldBal = Number((parseFloat(u.balance) || 0).toFixed(2))
	const nextFixed = Number(next.toFixed(2))
	const delta = Number((nextFixed - oldBal).toFixed(2))
	if (delta !== 0) {
		const orderNo = 'ADJ_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10)
		await store.saveRechargeOrder({ orderNo, userId, amount: delta, status: 'paid', validUntil: null })
	}
	await store.updateUser(userId, { balance: nextFixed.toFixed(2) })
	res.json(resOk({ balance: nextFixed, ledgerDelta: delta }))
})
app.post('/api/admin/user/set-contact', async (req, res) => {
	const { userId, realName, phone } = req.body || {}
	if (!userId) return res.json(resErr('请指定用户'))
	const u = await store.getOrCreateUser(userId)
	if (!u) return res.json(resErr('用户不存在'))
	const list = (await store.getAddresses(userId)) || []
	const first = list[0]
	const id = first?.id || 'addr' + Date.now()
	const addr = {
		id,
		userId,
		contact: String(realName != null ? realName : '').trim(),
		phone: String(phone != null ? phone : '').trim(),
		address: String(first?.address || '').trim() || '—'
	}
	if (!addr.contact && !addr.phone) return res.json(resErr('姓名与手机号至少填写一个'))
	await store.saveAddress(addr)
	res.json(resOk(null))
})
app.get('/api/admin/user/export-csv', async (req, res) => {
	try {
		const rows = await buildAdminUserListRows(req.query)
		const header = ['会员编号', '姓名', '联系方式', '在职状态', '余额', '订单数', '订单金额', '绑定店铺', '绑定公司', '公司折扣%', '商户核销店铺']
		const lines = [header.map(csvEscapeCell).join(',')]
		for (const r of rows) {
			lines.push([
				csvEscapeCell(r.userNo || ''),
				csvEscapeCell(r.realName || '----'),
				csvEscapeCell(r.phone || '----'),
				csvEscapeCell(r.employmentStatus || (isUserResigned(r) ? '离职' : '在职')),
				csvEscapeCell(r.balance),
				csvEscapeCell(r.orderCount),
				csvEscapeCell(r.orderAmount),
				csvEscapeCell(r.bindStoreName || ''),
				csvEscapeCell(r.companyName || ''),
				csvEscapeCell(r.companyDiscount != null ? r.companyDiscount : ''),
				csvEscapeCell(r.merchantVerifyStoreName || r.merchantVerifyStoreId || '')
			].join(','))
		}
		const body = '\ufeff' + lines.join('\r\n')
		res.setHeader('Content-Type', 'text/csv; charset=utf-8')
		res.setHeader('Content-Disposition', 'attachment; filename="users-export.csv"')
		res.send(body)
	} catch (e) {
		res.status(500).json(resErr(e?.message || '导出失败'))
	}
})
app.get('/api/admin/user/import-template', (req, res) => {
	const t = String(req.query.type || 'company').toLowerCase()
	let filename = 'batch-bind-company-template.csv'
	let body = '\ufeff会员编号,公司名称\r\nZWF0010000,示例公司名\r\n'
	if (t === 'recharge' || t === 'topup' || t === 'cz') {
		filename = 'batch-recharge-template.csv'
		body =
			'\ufeff会员编号,姓名,手机号,金额,有效期\r\n' +
			'ZWF0010000,张三,13800138000,100,2026-12-31 23:59:59\r\n'
	}
	res.setHeader('Content-Type', 'text/csv; charset=utf-8')
	res.setHeader('Content-Disposition', 'attachment; filename="' + filename + '"')
	res.send(body)
})
app.post('/api/admin/user/batch-bind-company', async (req, res) => {
	const { csv, rows } = req.body || {}
	let list = Array.isArray(rows) ? rows : null
	if (!list?.length && typeof csv === 'string') list = parseSimpleCsv(csv).rows
	if (!list?.length) return res.json(resErr('请上传 CSV 文件内容（字段：会员编号、公司名称；兼容旧表头 id）'))
	const companies = await store.getUserCompanies()
	const results = []
	let okCount = 0
	for (const row of list) {
		const idCell = pickImportValue(row, ['会员编号', '会员号', '用户编号', 'id', 'ID', 'userNo'], 0)
		const companyName = pickImportValue(row, ['公司名称', 'companyName'], 1)
		const u = await resolveUserForAdminImport(idCell)
		if (!u) {
			results.push({ id: idCell, ok: false, err: '用户不存在' })
			continue
		}
		const nameTrim = String(companyName || '').trim()
		if (!nameTrim) {
			results.push({ id: idCell, userNo: u.userNo, ok: false, err: '公司名称不能为空' })
			continue
		}
		const cp = findCompanyByNameFromList(companies, nameTrim)
		if (!cp) {
			results.push({ id: idCell, userNo: u.userNo, ok: false, err: '公司不存在（名称须与后台一致）' })
			continue
		}
		await store.updateUser(u.id, { companyId: String(cp.id) })
		okCount++
		results.push({ id: u.id, userNo: u.userNo, ok: true })
	}
	res.json(resOk({ results, okCount, failCount: results.length - okCount }))
})
app.post('/api/admin/user/batch-recharge', async (req, res) => {
	const { csv, rows } = req.body || {}
	let list = Array.isArray(rows) ? rows : null
	if (!list?.length && typeof csv === 'string') list = parseSimpleCsv(csv).rows
	if (!list?.length) {
		return res.json(resErr('请上传 CSV 文件内容（必填：会员编号、金额、有效期；选填：姓名、手机号，仅作台账核对）'))
	}
	const results = []
	let okCount = 0
	const now = Date.now()
	for (let idx = 0; idx < list.length; idx++) {
		const row = list[idx]
		const rowIndex = idx + 1
		const idCell = pickImportValue(row, ['会员编号', '会员号', '用户编号', 'id', 'ID', 'userNo'], 0)
		const amtStr = pickImportValue(row, ['金额', 'amount'], 3)
		const validCell = pickImportValue(row, ['有效期', 'validUntil'], 4)
		// 姓名、手机号列若存在仅作台账核对，不参与匹配；匹配用户以会员编号（或兼容旧表头 id）为准
		const u = await resolveUserForAdminImport(idCell)
		if (!u) {
			results.push({ rowIndex, inputId: idCell, id: idCell, ok: false, err: '用户不存在（会员编号无法匹配）' })
			continue
		}
		if (isUserResigned(u)) {
			results.push({ rowIndex, inputId: idCell, id: u.id, userNo: u.userNo, nickName: u.nickName, ok: false, err: '已离职用户不可批量充值' })
			continue
		}
		const amt = parseFloat(amtStr)
		if (!amt || amt <= 0) {
			results.push({ rowIndex, inputId: idCell, id: u.id, userNo: u.userNo, nickName: u.nickName, ok: false, err: '金额须大于0' })
			continue
		}
		const parsedValidUntil = parseValidUntil(validCell)
		if (!parsedValidUntil) {
			results.push({ rowIndex, inputId: idCell, id: u.id, userNo: u.userNo, nickName: u.nickName, ok: false, err: '有效期格式错误，需 YYYY-MM-DD HH:mm:ss 或时间戳' })
			continue
		}
		if (parsedValidUntil.ts <= now) {
			results.push({ rowIndex, inputId: idCell, id: u.id, userNo: u.userNo, nickName: u.nickName, ok: false, err: '有效期必须晚于当前时间' })
			continue
		}
		try {
			const user = await store.getOrCreateUser(u.id)
			const orderNo = 'RCH' + Date.now() + '_' + idx + '_' + Math.random().toString(36).slice(2, 8)
			await store.saveRechargeOrder({ orderNo, userId: u.id, amount: amt, status: 'paid', validUntil: parsedValidUntil.validUntil })
			const newBal = (parseFloat(user.balance) || 0) + amt
			await store.updateUser(u.id, { balance: newBal })
			okCount++
			results.push({
				rowIndex,
				inputId: idCell,
				id: u.id,
				userNo: u.userNo,
				nickName: u.nickName,
				ok: true,
				amount: amt,
				balance: newBal,
				validUntil: parsedValidUntil.validUntil
			})
		} catch (e) {
			results.push({ rowIndex, inputId: idCell, id: u.id, userNo: u.userNo, nickName: u.nickName, ok: false, err: e?.message || '充值失败' })
		}
	}
	res.json(resOk({ results, okCount, failCount: results.length - okCount }))
})
app.post('/api/admin/user/bind-store', async (req, res) => {
	const { userId, storeId } = req.body || {}
	if (!userId) return res.json(resErr('请指定用户'))
	let bindStoreId = null
	if (storeId != null && String(storeId).trim() !== '') {
		const targetStoreId = String(storeId).trim()
		const shop = await store.getStore(targetStoreId)
		if (!shop) return res.json(resErr('店铺不存在'))
		bindStoreId = targetStoreId
	}
	const user = await store.getOrCreateUser(userId)
	if (!user) return res.json(resErr('用户不存在'))
	await store.updateUser(userId, { bindStoreId })
	const updated = await store.getOrCreateUser(userId)
	res.json(resOk({ userId, bindStoreId: updated?.bindStoreId || null }))
})
app.post('/api/admin/user/bind-company', async (req, res) => {
	const { userId, companyId } = req.body || {}
	if (!userId) return res.json(resErr('请指定用户'))
	let targetCompanyId = null
	if (companyId != null && String(companyId).trim() !== '') {
		targetCompanyId = String(companyId).trim()
		const cp = await store.getUserCompany(targetCompanyId)
		if (!cp) return res.json(resErr('公司入驻不存在'))
	}
	const user = await store.getOrCreateUser(userId)
	if (!user) return res.json(resErr('用户不存在'))
	await store.updateUser(userId, { companyId: targetCompanyId })
	const updated = await store.getOrCreateUser(userId)
	res.json(resOk({ userId, companyId: updated?.companyId || null }))
})
/** 后台商户绑定：该用户可在小程序核销所选店铺下的自提订单（与「绑定店铺」公司折扣无关） */
app.post('/api/admin/user/bind-merchant-store', async (req, res) => {
	const { userId, storeId } = req.body || {}
	if (!userId) return res.json(resErr('请指定用户'))
	let merchantVerifyStoreId = null
	if (storeId != null && String(storeId).trim() !== '') {
		merchantVerifyStoreId = String(storeId).trim()
		const shop = await store.getStore(merchantVerifyStoreId)
		if (!shop) return res.json(resErr('店铺不存在'))
	}
	const user = await store.getOrCreateUser(userId)
	if (!user) return res.json(resErr('用户不存在'))
	await store.updateUser(userId, { merchantVerifyStoreId })
	const updated = await store.getOrCreateUser(userId)
	res.json(resOk({ userId, merchantVerifyStoreId: updated?.merchantVerifyStoreId || null }))
})
app.post('/api/admin/user/recharge', async (req, res) => {
	const { userId, amount, validUntil } = req.body || {}
	if (!userId) return res.json(resErr('请指定用户'))
	const user = await store.getOrCreateUser(userId)
	if (isUserResigned(user)) return res.json(resErr('已离职用户不可充值，请先办理复职'))
	const amt = parseFloat(amount)
	if (!amt || amt <= 0) return res.json(resErr('充值金额必须大于0'))
	const parsedValidUntil = parseValidUntil(validUntil)
	if (!parsedValidUntil) return res.json(resErr('有效时间必填，且格式需为 YYYY-MM-DD HH:mm:ss 或时间戳'))
	if (parsedValidUntil.ts <= Date.now()) return res.json(resErr('有效时间必须晚于当前时间'))

	const orderNo = 'RCH' + Date.now() + Math.random().toString(36).slice(2, 8)
	await store.saveRechargeOrder({ orderNo, userId, amount: amt, status: 'paid', validUntil: parsedValidUntil.validUntil })
	const newBal = (parseFloat(user.balance) || 0) + amt
	await store.updateUser(userId, { balance: newBal })
	res.json(resOk({ balance: newBal, orderNo, validUntil: parsedValidUntil.validUntil }))
})
app.get('/api/admin/settings', async (req, res) => {
	const s = await store.getSettings()
	res.json(resOk({
		...s,
		showRider: getShowRiderSwitch(s),
		showHomeShortcuts: getShowHomeShortcutsSwitch(s)
	}))
})
app.post('/api/admin/settings/save', async (req, res) => {
	const { banners, notices, merchant, adminList, showRider, showHomeShortcuts } = req.body
	const s = await store.getSettings()
	if (banners) s.banners = banners
	if (Array.isArray(notices)) s.notices = notices
	if (merchant) s.merchant = { ...s.merchant, ...merchant }
	if (adminList?.length) s.adminList = adminList.filter(a => a?.id && a?.password)
	if (showRider !== undefined) s.showRider = toBoolFlag(showRider, true)
	if (showHomeShortcuts !== undefined) s.showHomeShortcuts = toBoolFlag(showHomeShortcuts, true)
	await store.saveSettings(s)
	res.json(resOk(null))
})

const dbLayer = require('./db')

// 全局兜底错误：避免异常直接导致浏览器提示“Failed to load response data”
app.use((err, req, res, next) => {
	console.error('[api] unhandled error:', err)
	if (res.headersSent) return next(err)
	return res.status(500).json(resErr(err?.message || '服务器异常'))
})
;(async () => {
	if (dbLayer.useDb()) {
		try {
			await dbLayer.ensureOrdersPickupTokenColumnSafe()
		} catch (e) {
			console.error('[db] orders.pickupToken 自动迁移失败，请手动执行 db/migrate-add-pickup-token.sql:', e.message)
		}
		try {
			await dbLayer.ensureOrdersIsServiceColumnSafe()
		} catch (e) {
			console.error('[db] orders.is_service 自动迁移失败，可手动执行 db/migrate-add-orders-is-service.sql:', e.message)
		}
		try {
			await dbLayer.ensureOrdersRefundedAmountColumnSafe()
		} catch (e) {
			console.error('[db] orders.refundedAmount 自动迁移失败，请手动执行 db/migrate-add-orders-refunded-amount.sql:', e.message)
		}
		try {
			await dbLayer.ensureRechargeOrdersValidUntilColumnSafe()
		} catch (e) {
			console.error('[db] recharge_orders.validUntil 自动迁移失败，请手动执行更新数据库结构:', e.message)
		}
		try {
			await dbLayer.ensureMerchantApplicationsTableSafe()
		} catch (e) {
			console.error('[db] merchant_applications 表创建失败，请执行 db/migrate-merchant-applications.sql:', e.message)
		}
		try {
			await dbLayer.ensureStoresDiscountColumnSafe()
		} catch (e) {
			console.error('[db] stores.discount 自动迁移失败，请手动执行 scripts/migrate-store-discount.js:', e.message)
		}
		try {
			await dbLayer.ensureStoresDiscountPercentSemanticsSafe()
		} catch (e) {
			console.warn('[db] stores.discount 百分比语义迁移跳过:', e.message)
		}
		try {
			await dbLayer.ensureStoresSpeakerSnColumnSafe()
		} catch (e) {
			console.error('[db] stores.speakerSn 自动迁移失败，可手动执行 db/migrate-add-store-speaker-sn.sql:', e.message)
		}
		try {
			await dbLayer.ensureStoresPosDeviceSnColumnSafe()
		} catch (e) {
			console.error('[db] stores.posDeviceSn 自动迁移失败，可手动执行 db/migrate-add-store-pos-device-sn.sql:', e.message)
		}
		try {
			await dbLayer.ensureStoresVisibleColumnSafe()
		} catch (e) {
			console.error('[db] stores.visible 自动迁移失败，可手动执行 db/migrate-add-store-goods-visible.sql:', e.message)
		}
		try {
			await dbLayer.ensureGoodsVisibleColumnSafe()
		} catch (e) {
			console.error('[db] goods.visible 自动迁移失败，可手动执行 db/migrate-add-store-goods-visible.sql:', e.message)
		}
		try {
			await dbLayer.ensureGoodsShowBuyButtonColumnSafe()
		} catch (e) {
			console.error('[db] goods.showBuyButton 自动迁移失败:', e.message)
		}
		try {
			await dbLayer.ensureUsersBindStoreIdColumnSafe()
		} catch (e) {
			console.error('[db] users.bindStoreId 自动迁移失败，可手动执行新增列 SQL:', e.message)
		}
		try {
			await dbLayer.ensureUsersCompanyIdColumnSafe()
		} catch (e) {
			console.error('[db] users.companyId 自动迁移失败，可手动执行新增列 SQL:', e.message)
		}
		try {
			await dbLayer.ensureUsersMerchantVerifyStoreIdColumnSafe()
		} catch (e) {
			console.error('[db] users.merchantVerifyStoreId 自动迁移失败，可手动执行新增列 SQL:', e.message)
		}
		try {
			await dbLayer.ensureUsersResignedColumnSafe()
		} catch (e) {
			console.error('[db] users.resigned / resignedAt 自动迁移失败，可手动执行新增列 SQL:', e.message)
		}
		try {
			await dbLayer.ensureUsersUserNoColumnSafe()
		} catch (e) {
			console.error('[db] users.userNo 自动迁移失败，可手动执行 db/migrate-add-users-user-no.sql:', e.message)
		}
		try {
			await dbLayer.backfillMissingUserNos()
		} catch (e) {
			console.error('[db] users.userNo 补全失败:', e.message)
		}
		try {
			await dbLayer.ensureUserCompaniesTableSafe()
		} catch (e) {
			console.error('[db] user_companies 表创建失败，可手动执行迁移 SQL:', e.message)
		}
		try {
			await dbLayer.ensureSettingsShowRiderKeySafe()
		} catch (e) {
			console.error('[db] settings.showRider 初始化失败，可手动向 settings 表写入 key=showRider:', e.message)
		}
	} else {
		try {
			await store.backfillMissingUserNos()
		} catch (e) {
			console.warn('[json-store] userNo 补全:', e.message)
		}
	}
	const uploadResolved = path.resolve(UPLOAD_DIR)
	const projectRoot = path.resolve(__dirname)
	console.log(`上传目录 UPLOAD_DIR=${uploadResolved}`)
	if (uploadResolved === projectRoot || uploadResolved.startsWith(projectRoot + path.sep)) {
		console.warn('[deploy] UPLOAD_DIR 在当前项目目录内，覆盖发布/重装时 uploads 会被清空，商品图会全部失效。请在 .env 配置项目外路径，例如 UPLOAD_DIR=/var/lib/delivery/uploads（见 .env.example）')
	}
	if (!process.env.BASE_URL) {
		console.warn('[deploy] 未设置 BASE_URL 时，后台上传返回的图片 URL 可能与实际访问域名不一致。生产环境请设置 BASE_URL=https://你的域名（无尾斜杠、不要带 /api）')
	}
	app.listen(PORT, () => {
		console.log(`外卖 API 已启动: http://localhost:${PORT}`)
		console.log(`管理后台: http://localhost:${PORT}/admin`)
		const hasDb = !!(process.env.DB_HOST && process.env.DB_NAME)
		console.log(`数据存储: ${hasDb ? 'MySQL 数据库' : '本地 JSON 文件 (data/store.json)'}`)
		const hasWx = !!(process.env.WECHAT_APPID && process.env.WECHAT_SECRET)
		console.log(`微信登录: ${hasWx ? '已配置(openid 唯一用户)' : '未配置! 每次登录会创建新用户，请在 .env 填写 WECHAT_APPID、WECHAT_SECRET'}`)
		const wxPayRep = wechatpay.getWxPaySetupReport()
		console.log(
			wxPayRep.enabled
				? '微信支付: 已配置(真实支付)'
				: `微信支付: 未启用 — ${wxPayRep.missing.length ? '缺少: ' + wxPayRep.missing.join(', ') : '初始化失败（见上方 warn）'}；可 GET /api/debug/wx-pay 自检`
		)
		console.log(`静态图片访问: 需将 ${uploadResolved} 对外映射为 {BASE_URL或同源}/uploads/，若只用 Nginx 反代 /api，请同步配置 /uploads 或把 UPLOAD_DIR 指到 Nginx 静态目录`)
	})
})()
