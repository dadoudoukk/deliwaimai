<template>
	<view class="login-page">
		<view class="logo-area">
			<image src="https://nsyhly.oss-cn-beijing.aliyuncs.com/upload/20260415/c95334e56be838878ac59823039ebd76.png" mode="widthFix"></image>
			<!-- <text class="title">外卖小程序</text> -->
		</view>
		<!-- <text class="subtitle">欢迎使用</text> -->
		<view class="btn-area">
			<!-- #ifdef MP-WEIXIN -->
			<button class="login-btn" @click="doWechatLogin">微信一键登录</button>
			<!-- #endif -->
			<!-- #ifdef H5 -->
			<button class="login-btn" @click="doH5Login">模拟登录</button>
			<!-- #endif -->
		</view>
	</view>
</template>

<script>
import { login } from '@/api/user.js'

export default {
	methods: {
		// 微信小程序：先 uni.login 获取 code，后端用 code 换 openid 作为唯一标识
		async doWechatLogin() {
			try {
				const loginRes = await new Promise((resolve, reject) => {
					uni.login({ provider: 'weixin', success: resolve, fail: reject })
				})
				const code = loginRes?.code || ''
				if (!code) {
					uni.showToast({ title: '获取登录凭证失败', icon: 'none' })
					return
				}
				let userInfo = {}
				try {
					const profileRes = await new Promise((resolve, reject) => {
						uni.getUserProfile({
							desc: '用于完善会员资料',
							success: (res) => resolve(res.userInfo),
							fail: reject
						})
					})
					userInfo = profileRes || {}
				} catch (e) {
					// 用户拒绝授权时仍可用 code 登录，昵称头像可后续完善
					if (e?.errMsg?.includes('auth deny')) {
						uni.showToast({ title: '已跳过昵称授权，可稍后完善', icon: 'none' })
					}
				}
				await this.submitLogin(userInfo.nickName, userInfo.avatarUrl, userInfo, code)
			} catch (err) {
				uni.showToast({ title: err?.errMsg || err?.msg || '登录失败', icon: 'none' })
			}
		},
		// H5 环境：模拟登录
		async doH5Login() {
			await this.submitLogin('H5用户', '', { nickName: 'H5用户', avatarUrl: '' })
		},
		async submitLogin(nickName, avatarUrl, userInfo, code) {
			try {
				// 传空时后端不覆盖已有昵称/头像，保留数据库中的值
				const res = await login({
					nickName: nickName || '',
					avatarUrl: avatarUrl || '',
					code: code || ''
				})
				if (res?.token) {
					uni.setStorageSync('token', res.token)
					// 优先用接口返回的 user（含后端存储的昵称头像）
					uni.setStorageSync('userInfo', res.user || { nickName: nickName || '用户', avatarUrl: avatarUrl || '' })
					uni.showToast({ title: '登录成功' })
					uni.navigateBack()
				} else {
					uni.showToast({ title: '登录失败', icon: 'none' })
				}
			} catch (err) {
				uni.showToast({ title: err?.msg || '登录失败', icon: 'none' })
			}
		}
	}
}
</script>

<style lang="scss" scoped>
.login-page {
	min-height: 100vh;
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	background: linear-gradient(180deg, #fff8f5 0%, #fff 50%);
}
.logo-area {
	text-align: center;
	margin-bottom: 80rpx;
	.logo {
		font-size: 120rpx;
		display: block;
		margin-bottom: 24rpx;
	}
	.title {
		font-size: 44rpx;
		font-weight: bold;
		color: #333;
	}
	.subtitle {
		font-size: 28rpx;
		color: #999;
		margin-top: 16rpx;
	}
}
.btn-area {
	width: 600rpx;
}
.login-btn {
	width: 100%;
	height: 96rpx;
	line-height: 96rpx;
	background: linear-gradient(135deg, #07c160 0%, #38cd7f 100%);
	color: #fff;
	border-radius: 48rpx;
	font-size: 32rpx;
	border: none;
	box-shadow: 0 8rpx 24rpx rgba(7, 193, 96, 0.3);
}
.login-btn::after { border: none; }
</style>
