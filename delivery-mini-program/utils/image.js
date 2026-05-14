/**
 * 图片 URL 处理：将 localhost/127.0.0.1 替换为 uploadBase，避免小程序无法加载
 */
import config from '@/config/index.js'

const uploadBase = config.uploadBase || config.baseUrl.replace(/\/api\/?$/, '')

const parseHttpUrl = (rawUrl) => {
	if (!rawUrl || typeof rawUrl !== 'string') return null
	const m = rawUrl.match(/^(https?):\/\/([^\/?#]+)([^?#]*)(\?[^#]*)?(#.*)?$/i)
	if (!m) return null
	const protocol = (m[1] || '').toLowerCase() + ':'
	const hostPort = m[2] || ''
	const pathname = m[3] || '/'
	const search = m[4] || ''
	const hash = m[5] || ''
	const hostParts = hostPort.split(':')
	const hostname = (hostParts[0] || '').toLowerCase()
	const port = hostParts.length > 1 ? String(hostParts[1] || '') : ''
	return {
		protocol,
		hostname,
		port,
		pathname,
		search,
		hash,
		origin: `${protocol}//${hostPort}`
	}
}

const uploadBaseUrl = parseHttpUrl(uploadBase)

export function resolveImageUrl(url) {
	if (!url || typeof url !== 'string') return url
	const raw = url.trim()
	if (!raw) return ''
	if (raw.startsWith('data:') || raw.startsWith('/static')) return raw
	if (/^https?:\/\//i.test(raw)) {
		const parsed = parseHttpUrl(raw)
		if (!parsed) return raw
		const path = `${parsed.pathname || ''}${parsed.search || ''}${parsed.hash || ''}`
		// 本地地址/端口不一致/协议不一致：统一落到 uploadBase，避免微信小程序域名校验失败
		const hostIsLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'
		const portMismatch =
			uploadBaseUrl &&
			parsed.hostname === uploadBaseUrl.hostname &&
			(parsed.port || '') !== (uploadBaseUrl.port || '')
		const protocolMismatch =
			uploadBaseUrl &&
			String(parsed.protocol || '').toLowerCase() !== String(uploadBaseUrl.protocol || '').toLowerCase()
		const uploadsPathCrossOrigin =
			uploadBaseUrl &&
			String(parsed.pathname || '').startsWith('/uploads') &&
			parsed.origin !== uploadBaseUrl.origin
		if (hostIsLocal || portMismatch || protocolMismatch || uploadsPathCrossOrigin) {
			return uploadBase + (path.startsWith('/') ? path : '/' + path)
		}
		return raw
	}
	if (raw.startsWith('//')) {
		const protocol = uploadBaseUrl ? uploadBaseUrl.protocol : 'https:'
		return resolveImageUrl(protocol + raw)
	}
	// 兼容 /uploads/... 或 uploads/... 的相对路径
	if (raw.startsWith('/uploads') || raw.startsWith('uploads/')) {
		return uploadBase + (raw.startsWith('/') ? raw : '/' + raw)
	}
	return raw
}

/**
 * 自提取餐 PNG：服务端返回的 pickupQrFileUrl 主机常与小程序 config.baseUrl 不一致（内网/127.0.0.1），
 * <image> 会加载失败。此处用当前小程序请求的 API 根地址拼接 id+k，与 uni.request 同源。
 */
export function resolvePickupQrFileUrl(orderId, serverFileUrl) {
	if (!orderId || !serverFileUrl || typeof serverFileUrl !== 'string') return ''
	const m = serverFileUrl.match(/[?&]k=([^&]+)/)
	const k = m ? decodeURIComponent(m[1]) : ''
	if (!k) return ''
	const base = String(config.baseUrl || '').replace(/\/?$/, '')
	return `${base}/order/pickup-qrcode-file?id=${encodeURIComponent(String(orderId))}&k=${encodeURIComponent(k)}`
}
