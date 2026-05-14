/**
 * 商户核销身份：/merchant/me 返回 approved 且带 storeId 时视为可操作门店。
 * 来源：① 管理后台「用户管理 → 绑商户」；② 兼容原「商户入驻」审核通过并分配店铺。
 */
import request from '@/utils/request.js'

const KEYS = ['merchantStatus', 'merchantStoreId', 'merchantApplicationId', 'merchantName', 'merchantId']

export function clearMerchantStorage() {
	KEYS.forEach((k) => uni.removeStorageSync(k))
}

export function writeMerchantLocal(me) {
	if (!me) {
		clearMerchantStorage()
		return
	}
	if (me.status == null && !me.applicationId) {
		clearMerchantStorage()
		return
	}
	uni.setStorageSync('merchantStatus', me.status || '')
	uni.setStorageSync('merchantStoreId', me.storeId || '')
	uni.setStorageSync('merchantApplicationId', me.applicationId || '')
	if (me.name) uni.setStorageSync('merchantName', me.name)
	uni.removeStorageSync('merchantId')
}

export function isApprovedMerchant() {
	const st = uni.getStorageSync('merchantStatus')
	const sid = uni.getStorageSync('merchantStoreId')
	return st === 'approved' && !!sid
}

/** 刷新服务端商户状态（需已登录） */
export async function fetchMerchantMe() {
	const token = uni.getStorageSync('token')
	if (!token) {
		clearMerchantStorage()
		return null
	}
	try {
		const me = await request({ url: '/merchant/me', method: 'GET', silent: true })
		writeMerchantLocal(me)
		return me
	} catch (e) {
		return null
	}
}

/**
 * 商户专属页进入时校验；未通过审核则提示并返回上一页或我的
 */
export function gateApprovedMerchant() {
	if (isApprovedMerchant()) return true
	uni.showToast({ title: '无门店核销权限，请联系管理员在后台「用户管理」绑定商户店铺', icon: 'none' })
	setTimeout(() => {
		uni.navigateBack({
			fail: () => uni.switchTab({ url: '/pages/user/center' })
		})
	}, 400)
	return false
}
