/**
 * 商家端接口
 */
import request from '@/utils/request.js'

// 商户入驻申请
export const merchantRegister = (data) => request({ url: '/merchant/register', method: 'POST', data })

// 当前登录用户的入驻状态（是否已审核为商户）
export const getMerchantMe = () => request({ url: '/merchant/me', method: 'GET', silent: true })

// 商家订单列表（status: all|pending|done）
export const getMerchantOrders = (status = 'all', page = 1) =>
	request({ url: '/merchant/orders', data: { status, page } })

// 确认订单
export const confirmMerchantOrder = (orderId) =>
	request({ url: '/merchant/order/confirm', method: 'POST', data: { orderId } })

// 自提核销（raw 为扫码得到的整串内容）
export const verifyMerchantPickup = (raw) =>
	request({ url: '/merchant/pickup/verify', method: 'POST', data: { raw } })

// 今日订单统计
export const getTodayStatistics = () => request({ url: '/merchant/statistics/today' })

// 按时间段统计
export const getMerchantStatistics = (startDate, endDate) =>
	request({ url: '/merchant/statistics', data: { startDate, endDate } })
