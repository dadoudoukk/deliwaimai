/**
 * 商品相关接口
 */
import request from '@/utils/request.js'

// 商品分类列表
export const getCategoryList = () => request({ url: '/goods/category/list' })

// 商品列表（按分类，可选店铺）
export const getGoodsList = (categoryId, page = 1, size = 20, storeId) =>
	request({ url: '/goods/list', data: { categoryId, page, size, storeId } })

// 商品详情
export const getGoodsDetail = (id) => request({ url: '/goods/detail', data: { id } })
