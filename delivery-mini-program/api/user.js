/**
 * 用户相关接口
 */
import request from '@/utils/request.js'

// 微信登录（传入 code 或 userInfo，后端换取 token）
export const login = (data) => request({ url: '/user/login', method: 'POST', data })

// 获取当前用户信息
export const getUserInfo = () => request({ url: '/user/info' })

/** 动态会员付款码（短时有效，供收银扫码扣余额；内容非静态会员号） */
export const getMemberPayQrToken = () => request({ url: '/user/member-pay-qr-token' })

// 获取当前用户在指定店铺的折扣上下文（仅公司入驻折扣；店铺不再单独配置折扣）
export const getUserDiscountContext = (storeId) => request({ url: '/user/discount-context', data: { storeId } })

// 更新用户信息（昵称、头像）
export const updateUserInfo = (data) => request({ url: '/user/update', method: 'POST', data })

// 收货地址列表
export const getAddressList = () => request({ url: '/user/address/list' })

// 新增/编辑收货地址
export const saveAddress = (data) => request({ url: '/user/address/save', method: 'POST', data })

// 删除收货地址
export const delAddress = (id) => request({ url: '/user/address/del', method: 'POST', data: { id } })

// 获取地址详情
export const getAddressDetail = (id) => request({ url: '/user/address/detail', data: { id } })

// 用户充值
export const recharge = (amount) => request({ url: '/user/recharge', method: 'POST', data: { amount } })

// 充值记录（余额明细）
export const getRechargeList = () => request({ url: '/user/recharge/list' })

// 个人消费记录（已支付及之后状态的订单）
export const getConsumptionList = () => request({ url: '/user/consumption/list' })
