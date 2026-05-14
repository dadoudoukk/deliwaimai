/**
 * 管理后台接口
 */
import request from '@/utils/request.js'

// 商品分类
export const getAdminCategories = () => request({ url: '/admin/category/list' })
export const saveCategory = (data) => request({ url: '/admin/category/save', method: 'POST', data })
export const delCategory = (id) => request({ url: '/admin/category/del', method: 'POST', data: { id } })

// 商品编辑
export const getAdminGoodsDetail = (id) => request({ url: '/admin/goods/detail', data: { id } })
export const saveGoods = (data) => request({ url: '/admin/goods/save', method: 'POST', data })

// 骑手管理
export const getRiderList = () => request({ url: '/admin/rider/list' })
export const approveRider = (id) => request({ url: '/admin/rider/approve', method: 'POST', data: { id } })
export const rejectRider = (id) => request({ url: '/admin/rider/reject', method: 'POST', data: { id } })

// 订单管理
export const getAdminOrderList = (params) => request({ url: '/admin/order/list', data: params })
export const confirmAdminOrder = (orderId) =>
	request({ url: '/admin/order/confirm', method: 'POST', data: { orderId } })

// 用户管理
export const getUserList = () => request({ url: '/admin/user/list' })

// 设置
export const getSettings = () => request({ url: '/admin/settings' })
export const saveSettings = (data) => request({ url: '/admin/settings/save', method: 'POST', data: data || {} })
