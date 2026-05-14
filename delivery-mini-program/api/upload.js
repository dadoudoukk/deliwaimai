/**
 * 上传接口（base64）
 * 后端返回的 URL 若为 localhost/127.0.0.1，小程序无法访问，需替换为 uploadBase
 */
import request from '@/utils/request.js'
import config from '@/config/index.js'

const uploadBase = config.uploadBase || config.baseUrl.replace(/\/api\/?$/, '')

export const uploadBase64 = async (base64) => {
	let url = await request({ url: '/upload', method: 'POST', data: { base64 } })
	if (typeof url === 'string' && (url.includes('localhost') || url.includes('127.0.0.1'))) {
		const path = url.replace(/^https?:\/\/[^/]+/, '')
		url = uploadBase + (path.startsWith('/') ? path : '/' + path)
	}
	return url
}
