/**
 * 店铺相关接口
 */
import request from '@/utils/request.js'

// 店铺列表
export const getStoreList = () => request({ url: '/store/list' })

// 店铺详情（含分类和商品）
export const getStoreDetail = (id) => request({ url: '/store/detail', data: { id } })
