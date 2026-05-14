/**
 * 购物车相关接口
 */
import request from '@/utils/request.js'

// 购物车列表
export const getCartList = () => request({ url: '/cart/list' })

// 加入购物车
export const addCart = (data) => request({ url: '/cart/add', method: 'POST', data })

// 更新数量
export const updateCartNum = (cartId, num) =>
	request({ url: '/cart/update', method: 'POST', data: { cartId, num } })

// 删除购物车项
export const delCart = (cartId) => request({ url: '/cart/del', method: 'POST', data: { cartId } })
