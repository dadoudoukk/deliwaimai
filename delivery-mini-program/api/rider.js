/**
 * 骑手端接口
 */
import request from '@/utils/request.js'

// 骑手入驻申请
export const riderRegister = (data) => request({ url: '/rider/register', method: 'POST', data })

// 骑手订单列表（status: all|delivering|done）
export const getRiderOrders = (status = 'all', page = 1) =>
	request({ url: '/rider/orders', data: { status, page } })

// 接单（riderId、riderName 可选，骑手入驻后从 storage 获取）
export const acceptOrder = (orderId, riderId, riderName) =>
	request({ url: '/rider/accept', method: 'POST', data: { orderId, riderId, riderName } })

// 完成配送
export const completeDelivery = (orderId) =>
	request({ url: '/rider/complete', method: 'POST', data: { orderId } })

// 骑手订单统计
export const getRiderStatistics = (startDate, endDate) =>
	request({ url: '/rider/statistics', data: { startDate, endDate } })
