/**
 * 公共接口（无需登录）
 */
import request from '@/utils/request.js'

// 轮播图列表
export const getBanners = () => request({ url: '/common/banners' })

// 首页公告（上图下文）
export const getNotices = () => request({ url: '/common/notices' })

// 前端功能开关
export const getFeatures = () => request({ url: '/common/features' })

// 配送费（按店铺，不传则用全局）
export const getDeliveryFee = (storeId) => request({ url: '/common/deliveryFee', data: storeId ? { storeId } : {} })
