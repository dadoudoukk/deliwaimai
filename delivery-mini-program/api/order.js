/**
 * 订单相关接口
 */
import config from '@/config/index.js'
import request from '@/utils/request.js'

/** 自提二维码 PNG 下载地址（需带登录态 header，仅微信小程序 downloadFile 使用） */
export const getOrderPickupQrcodeFileRequestUrl = (orderId) => {
	const base = String(config.baseUrl || '').replace(/\/?$/, '')
	return `${base}/order/pickup-qrcode-file?id=${encodeURIComponent(orderId)}`
}

// 用户订单列表（status: all|pending|done）
export const getOrderList = (status = 'all', page = 1) =>
	request({ url: '/order/list', data: { status, page } })

// 订单详情（_t 跳过微信/代理对 JSON 的 304 空缓存体）
export const getOrderDetail = (id) =>
	request({ url: '/order/detail', data: { id, _t: Date.now() } })

// 自提取餐二维码（Base64 图片，与详情接口字段一致）
export const getOrderPickupQrcode = (id) =>
	request({ url: '/order/pickup-qrcode', data: { id }, silent: true })

// 创建订单（从购物车结算）
export const createOrder = (data) => request({ url: '/order/create', method: 'POST', data })

// 门店当面付（仅金额，余额或在线支付）
export const createStoreCounterOrder = (data) =>
	request({ url: '/order/store-counter', method: 'POST', data })

// 订单支付（微信支付时返回 payParams，模拟时直接返回订单）
export const payOrder = (orderId) => request({ url: '/order/pay', method: 'POST', data: { orderId } })

// 支付成功后兜底：把在线订单状态立刻标记为 paid
// 用于微信 notify 回调异常/延迟时，避免前端一直显示“待支付”
export const forcePaidOrder = (orderId) =>
	request({ url: '/order/force-paid', method: 'POST', data: { orderId } })

// 确认收货
export const confirmOrder = (id) => request({ url: '/order/confirm', method: 'POST', data: { id } })
