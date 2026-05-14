<template>
	<view class="store-pay-page">
		<view class="store-tip" v-if="storeName">
			<text class="name">{{ storeName }}</text>
			<text class="sub">输入金额后选择支付方式</text>
		</view>
		<view class="fixed-amount" v-if="hasFixedAmount">
			<text class="fixed-label">商家应付金额</text>
			<text class="fixed-value">¥{{ Number(requiredAmount).toFixed(2) }}</text>
		</view>
		<view class="balance-card">
			<text class="label">当前余额</text>
			<text class="amount">¥{{ balance }}</text>
		</view>
		<view class="amount-section">
			<view class="section-header">
				<text class="section-title">支付金额</text>
				<text class="section-sub">{{ hasFixedAmount ? '输入应付金额' : '选择或输入金额' }}</text>
			</view>
			<view class="amount-options" v-if="!hasFixedAmount">
				<view
					v-for="a in amountOptions"
					:key="a"
					class="amount-item"
					:class="{ active: selectedAmount === a }"
					@click="selectAmount(a)"
				>
					<text class="amount-num">¥{{ a }}</text>
				</view>
			</view>
			<view class="custom-amount">
				<text class="custom-label">自定义金额</text>
				<view class="input-wrap">
					<text class="input-prefix">¥</text>
					<input type="digit" v-model="customAmount" placeholder="请输入" @input="onCustomInput" />
				</view>
			</view>
		</view>
		<view class="pay-section">
			<view class="section-title">支付方式</view>
			<view class="pay-options">
				<view
					v-if="storePayBalance"
					class="pay-item"
					:class="{ active: payType === 'balance' }"
					@click="payType = 'balance'"
				>
					<text class="icon">💰</text>
					<text>钱包支付</text>
					<text class="balance-tip">余额 ¥{{ balance }}</text>
				</view>
				<view
					v-if="storePayWechat"
					class="pay-item"
					:class="{ active: payType === 'online' }"
					@click="payType = 'online'"
				>
					<text class="icon">💳</text>
					<text>微信支付</text>
				</view>
			</view>
		</view>
		<view class="submit-bar">
			<button class="submit-btn" @click="submitPay">立即支付 ¥{{ displayAmount }}</button>
		</view>

		<!-- 钱包支付成功弹窗 -->
		<view v-if="walletSuccessVisible" class="wallet-modal-mask">
			<view class="wallet-modal compact-wallet-modal">
				<view class="success-top">
					<view class="success-icon">
						<image style="width: 100%;" src="https://takeout.xinzijie.cn/uploads/img_1775123499526.png" mode="widthFix"></image>
					</view>
					<text class="success-title">支付成功</text>
				</view>

				<view class="compact-info">
					<text class="compact-store">{{ walletStoreName || '商家名称' }}</text>
					<text class="compact-time">支付日期时间：{{ walletTimeText }}</text>
					<text class="compact-amount">¥{{ walletPaidAmount }}</text>
				</view>

				<view class="modal-bottom">
					<button class="complete-btn" @click="completeWalletPay">完成</button>
				</view>
			</view>
		</view>
	</view>
</template>

<script>
import { getUserInfo } from '@/api/user.js'
import { createStoreCounterOrder, payOrder, forcePaidOrder } from '@/api/order.js'
import { getStoreDetail } from '@/api/store.js'

export default {
	data() {
		return {
			storeId: '',
			storeName: '',
			requiredAmount: 0,
			allowCustomAmount: false,

			balance: '0.00',
			amountOptions: [10, 20, 50, 100, 200],
			selectedAmount: 0,
			customAmount: '',
			payType: 'balance',
			/** 与后台店铺设置一致，默认均为开启 */
			storePayBalance: true,
			storePayWechat: true,

			// 钱包支付成功弹窗
			walletSuccessVisible: false,
			walletOrderId: '',
			walletStoreName: '',
			walletPaidAmount: '0.00',
			walletTimeText: '',

			submitting: false
		}
	},
	computed: {
		hasFixedAmount() {
			const v = parseFloat(this.requiredAmount)
			return !!(v && v > 0)
		},
		displayAmount() {
			const c = parseFloat(this.customAmount)
			if (c && c > 0) return Number(c).toFixed(2)
			const a = this.selectedAmount
			return a ? String(a) : '0.00'
		}
	},
	onLoad(options) {
		// 测试兜底：未传店铺参数时默认使用 s1，便于直接在开发者工具中打开本页联调
		this.storeId = options.storeId || options.id || 's1'
		this.storeName = options.storeName ? decodeURIComponent(options.storeName) : ''

		// 商家传入“应付金额”，用于默认填入并可选校验
		const fixed = parseFloat(options.payAmount || options.amount || options.shouldPay || options.totalAmount || 0)
		this.requiredAmount = fixed && fixed > 0 ? fixed : 0
		const allow = options.allowCustomAmount === true || options.allowCustomAmount === 'true' || options.allowCustomAmount === '1'
		this.allowCustomAmount = allow

		if (this.requiredAmount > 0) {
			// 固定金额场景：默认填入应付金额
			this.customAmount = Number(this.requiredAmount).toFixed(2)
			this.selectedAmount = 0
		}

		if (!uni.getStorageSync('token')) {
			uni.showToast({ title: '请先登录', icon: 'none' })
			setTimeout(() => {
				uni.navigateTo({ url: '/pages/user/login' })
			}, 400)
			return
		}
		this.loadBalance()
		if (this.storeId) {
			getStoreDetail(this.storeId)
				.then((d) => {
					if (d?.name) this.storeName = d.name
					this.applyStorePayFlags(d)
				})
				.catch(() => {})
		}
	},
	onShow() {
		if (uni.getStorageSync('token')) this.loadBalance()
	},
	methods: {
		applyStorePayFlags(d) {
			const b = d?.payBalance
			const w = d?.payWechat
			this.storePayBalance = b !== false && b !== 0 && b !== '0'
			this.storePayWechat = w !== false && w !== 0 && w !== '0'
			if (!this.storePayBalance && this.storePayWechat) this.payType = 'online'
			else if (this.storePayBalance && !this.storePayWechat) this.payType = 'balance'
		},
		selectAmount(a) {
			// 固定金额场景且不允许自定义时，不允许切换预设档位
			if (this.hasFixedAmount && !this.allowCustomAmount) return
			this.selectedAmount = this.selectedAmount === a ? 0 : a
			this.customAmount = ''
		},
		onCustomInput() {
			this.selectedAmount = 0
		},
		async loadBalance() {
			try {
				const u = await getUserInfo()
				this.balance = (parseFloat(u?.balance) || 0).toFixed(2)
			} catch (e) {
				this.balance = '0.00'
			}
		},
		parseAmount() {
			const c = parseFloat(this.customAmount)
			if (c && c > 0) return c
			if (this.selectedAmount > 0) return this.selectedAmount
			return 0
		},
		formatDateTime(d) {
			const pad = (n) => String(n).padStart(2, '0')
			const yyyy = d.getFullYear()
			const mm = pad(d.getMonth() + 1)
			const dd = pad(d.getDate())
			const hh = pad(d.getHours())
			const mi = pad(d.getMinutes())
			return `${yyyy}-${mm}-${dd} ${hh}:${mi}`
		},
		openWalletSuccess(orderId, amount) {
			const start = new Date()
			// 以前展示「开始 ~ 结束」区间；这里改为只展示支付时间一个点
			// const end = new Date(Date.now() + 15 * 60 * 1000) // 默认 15 分钟有效期展示

			this.walletOrderId = String(orderId || '')
			this.walletStoreName = this.storeName
			this.walletPaidAmount = Number(amount).toFixed(2)
			this.walletTimeText = this.formatDateTime(start)
			this.walletSuccessVisible = true
		},
		completeWalletPay() {
			this.walletSuccessVisible = false
			this.loadBalance()
			uni.redirectTo({ url: '/pages/order/list' })
		},
		async submitPay() {
			if (this.submitting) return
			this.submitting = true

			const amount = this.parseAmount()
			if (!amount || amount <= 0) {
				uni.showToast({ title: '请选择或输入金额', icon: 'none' })
				this.submitting = false
				return
			}

			if (this.hasFixedAmount && !this.allowCustomAmount) {
				const fixed = Number(this.requiredAmount)
				// 允许极小浮点误差
				if (Math.abs(amount - fixed) > 0.01) {
					uni.showToast({ title: `金额需等于应付金额 ¥${fixed.toFixed(2)}`, icon: 'none' })
					this.submitting = false
					return
				}
			}

			if (!this.storeId) {
				uni.showToast({ title: '店铺信息缺失', icon: 'none' })
				this.submitting = false
				return
			}
			if (this.payType === 'balance' && !this.storePayBalance) {
				uni.showToast({ title: '该店铺未开启钱包支付', icon: 'none' })
				this.submitting = false
				return
			}
			if (this.payType === 'online' && !this.storePayWechat) {
				uni.showToast({ title: '该店铺未开启微信支付', icon: 'none' })
				this.submitting = false
				return
			}
			if (this.payType === 'balance' && parseFloat(this.balance) < amount) {
				uni.showToast({ title: '余额不足，请选择在线支付', icon: 'none' })
				this.submitting = false
				return
			}
			// #ifdef H5
			if (this.payType === 'online') {
				uni.showToast({ title: '请在微信小程序中支付', icon: 'none' })
				this.submitting = false
				return
			}
			// #endif
			try {
				// 门店当面付必须走专用接口，避免触发购物车商品上下架校验
				const order = await createStoreCounterOrder({
					storeId: this.storeId,
					amount,
					payType: this.payType
				})
				if (this.payType === 'online') {
					const res = await payOrder(order?.id)
					const p = res && res.payParams
					const paidId = order?.id || res?.id
					if (p && p.package && p.paySign) {
						await new Promise((resolve, reject) => {
							uni.requestPayment({
								provider: 'wxpay',
								timeStamp: String(p.timeStamp || ''),
								nonceStr: String(p.nonceStr || ''),
								package: String(p.package),
								signType: p.signType || 'RSA',
								paySign: String(p.paySign),
								success: () => resolve(),
								fail: (err) => reject(err)
							})
						})
					} else if (res && res.status === 'paid' && res.payType === 'online') {
						// 服务端未启用微信支付时：/order/pay 会直接记为已付（历史行为），不返回 payParams
					} else {
						uni.showToast({
							title: (res && res.msg) || '无法完成在线支付，请稍后重试或联系客服',
							icon: 'none'
						})
						return
					}
					// 微信支付成功，或服务端已确认在线支付成功
					// 兜底：微信回调偶发延迟/失败时，主动把在线订单标记为已支付，确保触发门店播报
					if (paidId) {
						try {
							await forcePaidOrder(paidId)
						} catch (_) {}
					}
					if (paidId) {
						uni.setStorageSync('storeCounterPaid_' + String(paidId), Date.now())
					}
					uni.showToast({ title: '支付成功' })
					this.loadBalance()
					uni.redirectTo({ url: '/pages/order/list' })
				} else {
					// 钱包/余额支付：后端创建订单后直接展示成功弹窗
					// uni.showToast({ title: '支付处理中...' })
					this.loadBalance()
					this.openWalletSuccess(order?.id, amount)
				}
			} catch (e) {
				if (e.errMsg && e.errMsg.includes('cancel')) return
				uni.showToast({ title: e?.msg || e?.errMsg || '支付失败', icon: 'none' })
			} finally {
				this.submitting = false
			}
		}
	}
}
</script>

<style lang="scss" scoped>
.store-pay-page {
	min-height: 100vh;
	background: linear-gradient(180deg, #fff8f5 0%, #f5f5f5 100%);
	padding: 24rpx;
	padding-bottom: 180rpx;
}
.fixed-amount {
	background: #fff;
	border-radius: 20rpx;
	padding: 24rpx 32rpx;
	margin-bottom: 24rpx;
	box-shadow: 0 4rpx 20rpx rgba(0, 0, 0, 0.04);
	.fixed-label {
		font-size: 26rpx;
		color: #999;
		display: block;
		margin-bottom: 10rpx;
	}
	.fixed-value {
		font-size: 44rpx;
		font-weight: bold;
		color: #ff6b35;
		display: block;
	}
}
.store-tip {
	background: #fff;
	border-radius: 20rpx;
	padding: 28rpx 32rpx;
	margin-bottom: 24rpx;
	box-shadow: 0 4rpx 20rpx rgba(0, 0, 0, 0.04);
	.name {
		font-size: 32rpx;
		font-weight: bold;
		color: #333;
		display: block;
	}
	.sub {
		font-size: 24rpx;
		color: #999;
		margin-top: 8rpx;
		display: block;
	}
}
.balance-card {
	background: linear-gradient(135deg, #ff6b35 0%, #ff8c42 50%, #ffb347 100%);
	border-radius: 28rpx;
	padding: 36rpx 40rpx;
	margin-bottom: 24rpx;
	box-shadow: 0 12rpx 40rpx rgba(255, 107, 53, 0.25);
	.label {
		font-size: 26rpx;
		color: rgba(255, 255, 255, 0.85);
		display: block;
	}
	.amount {
		font-size: 48rpx;
		font-weight: bold;
		color: #fff;
		margin-top: 8rpx;
		display: block;
	}
}
.amount-section {
	background: #fff;
	border-radius: 28rpx;
	padding: 36rpx 32rpx;
	box-shadow: 0 4rpx 24rpx rgba(0, 0, 0, 0.04);
	margin-bottom: 24rpx;
	.section-header {
		margin-bottom: 28rpx;
		.section-title {
			font-size: 32rpx;
			font-weight: bold;
			color: #333;
			display: block;
		}
		.section-sub {
			font-size: 24rpx;
			color: #999;
			margin-top: 8rpx;
			display: block;
		}
	}
	.amount-options {
		display: flex;
		flex-wrap: wrap;
		gap: 20rpx;
		margin-bottom: 36rpx;
	}
	.amount-item {
		width: calc(33.33% - 14rpx);
		padding: 28rpx 16rpx;
		text-align: center;
		border: 2rpx solid #eee;
		border-radius: 20rpx;
		background: #fafafa;
		&.active {
			border-color: #ff6b35;
			background: linear-gradient(135deg, #fff8f5 0%, #fff0eb 100%);
			.amount-num {
				color: #ff6b35;
				font-weight: bold;
			}
		}
		.amount-num {
			font-size: 32rpx;
			color: #333;
		}
	}
	.custom-amount {
		.custom-label {
			font-size: 28rpx;
			color: #666;
			margin-bottom: 16rpx;
			display: block;
		}
		.input-wrap {
			display: flex;
			align-items: center;
			border: 2rpx solid #eee;
			border-radius: 20rpx;
			background: #fafafa;
			padding: 0 28rpx;
			&:focus-within {
				border-color: #ff6b35;
				background: #fff;
			}
			.input-prefix {
				font-size: 36rpx;
				color: #999;
				margin-right: 12rpx;
			}
			input {
				flex: 1;
				height: 88rpx;
				font-size: 32rpx;
				color: #333;
			}
		}
	}
}
.pay-section {
	background: #fff;
	border-radius: 28rpx;
	padding: 28rpx 32rpx 36rpx;
	box-shadow: 0 4rpx 24rpx rgba(0, 0, 0, 0.04);
	.section-title {
		font-size: 30rpx;
		font-weight: bold;
		color: #333;
		margin-bottom: 20rpx;
		display: block;
	}
	.pay-options {
		display: flex;
		gap: 20rpx;
	}
	.pay-item {
		flex: 1;
		padding: 24rpx 16rpx;
		border: 2rpx solid #eee;
		border-radius: 16rpx;
		text-align: center;
		font-size: 26rpx;
		color: #666;
		&.active {
			border-color: #ff6b35;
			background: #fff8f5;
			color: #333;
			font-weight: 500;
		}
		.icon {
			display: block;
			font-size: 36rpx;
			margin-bottom: 8rpx;
		}
		.balance-tip {
			display: block;
			font-size: 22rpx;
			color: #ff6b35;
			margin-top: 6rpx;
		}
	}
}
.submit-bar {
	position: fixed;
	bottom: 0;
	left: 0;
	right: 0;
	padding: 24rpx 32rpx;
	padding-bottom: calc(24rpx + env(safe-area-inset-bottom));
	background: #fff;
	box-shadow: 0 -4rpx 20rpx rgba(0, 0, 0, 0.06);
	.submit-btn {
		background: linear-gradient(135deg, #ff6b35 0%, #ff8c42 100%);
		color: #fff;
		border-radius: 48rpx;
		height: 96rpx;
		line-height: 96rpx;
		font-size: 32rpx;
		font-weight: 500;
		border: none;
	}
}

/* 钱包支付成功弹窗 */
.wallet-modal-mask {
	position: fixed;
	z-index: 9999;
	left: 0;
	right: 0;
	top: 0;
	bottom: 0;
	background: rgba(0, 0, 0, 0.25);
	display: flex;
	align-items: center;
	justify-content: center;
	padding: 24rpx;
}
.wallet-modal {
	width: 100%;
	max-width: 620rpx;
	background: #fff;
	border-radius: 28rpx;
	overflow: hidden;
	padding: 32rpx 24rpx 18rpx;
	display: flex;
	flex-direction: column;
	align-items: center;
}
.compact-wallet-modal {
	max-width: 560rpx;
}
.success-top {
	display: flex;
	align-items: center;
	justify-content: center;
	flex-direction: column;
	margin-bottom: 12rpx;
	.success-title {
		margin-top: 16rpx;
		font-size: 32rpx;
		font-weight: bold;
		color: #333;
	}
}
.success-icon {
	position: relative;
	width: 92rpx;
	height: 92rpx;
	border-radius: 50%;
	background: #19be6b;
}
// .success-icon::before {
// 	content: '';
// 	position: absolute;
// 	left: 26rpx;
// 	top: 42rpx;
// 	width: 22rpx;
// 	height: 12rpx;
// 	border-right: 8rpx solid #fff;
// 	border-bottom: 8rpx solid #fff;
// 	transform: rotate(45deg);
// }
.wallet-info {
	padding: 0 8rpx;
	.row {
		display: flex;
		gap: 22rpx;
		margin-bottom: 18rpx;
		.red-box {
			flex: 1;
			border: 4rpx solid #ff4b3a;
			border-radius: 14rpx;
			padding: 18rpx 12rpx;
			display: flex;
			align-items: center;
			justify-content: center;
		}
		.red-name {
			min-height: 72rpx;
		}
		.red-amount {
			min-height: 72rpx;
		}
		.red-text {
			font-size: 30rpx;
			color: #333;
			font-weight: 600;
			word-break: break-all;
			text-align: center;
		}
		.big {
			font-size: 40rpx;
		}
	}
	.time-label {
		display: block;
		font-size: 26rpx;
		color: #ff4b3a;
		margin-bottom: 14rpx;
	}
	.time-box {
		border: 4rpx solid #ff4b3a;
		border-radius: 14rpx;
		padding: 18rpx 12rpx;
	}
	.time-text {
		font-size: 28rpx;
		color: #333;
		font-weight: 600;
		text-align: center;
		word-break: break-all;
	}
}
.compact-info {
	text-align: center;
	padding: 0 12rpx;
	.compact-store {
		display: block;
		font-size: 28rpx;
		color: #333;
		font-weight: 600;
	}
	.compact-time {
		display: block;
		margin-top: 10rpx;
		font-size: 22rpx;
		color: #999;
	}
	.compact-amount {
		display: block;
		margin-top: 14rpx;
	font-size: 52rpx;
		font-weight: 700;
		color: #ff6b35;
		line-height: 1;
	}
}
.modal-bottom {
	padding-top: 14rpx;
	display: flex;
	align-items: center;
	justify-content: center;
	width: 100%;
}
.complete-btn {
	width: 320rpx;
	height: 78rpx;
	line-height: 78rpx;
	// background: #f2f2f2;
	color: #333;
	// border-radius: 40rpx;
	border: none;
	font-size: 30rpx;
	font-weight: 600;
}
</style>
