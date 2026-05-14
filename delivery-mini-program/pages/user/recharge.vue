<template>
	<view class="recharge-page">
		<view class="balance-card">
			<view class="balance-card-head">
				<view class="balance-card-head-spacer" />
				<text class="balance-detail-link" @click="goBalanceRecord">余额明细</text>
			</view>
			<text class="label">当前余额</text>
			<text class="amount">¥{{ balance }}</text>
			<text class="tip">充值后可享受余额支付</text>
		</view>
		<view class="amount-section">
			<view class="section-header">
				<text class="section-title">充值金额</text>
				<text class="section-sub">选择或输入金额</text>
			</view>
			<view class="amount-options">
				<view v-for="a in amountOptions" :key="a" class="amount-item" :class="{ active: selectedAmount === a }" @click="selectAmount(a)">
					<text class="amount-num">¥{{ a }}</text>
					<text class="amount-tag" v-if="a >= 100">推荐</text>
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
		<view class="submit-bar">
			<button class="submit-btn" :disabled="paying" @click="doRecharge">{{ paying ? '处理中…' : ('立即充值 ¥' + displayAmount) }}</button>
		</view>
	</view>
</template>

<script>
import { getUserInfo } from '@/api/user.js'
import { recharge } from '@/api/user.js'

export default {
	data() {
		return {
			balance: '0.00',
			amountOptions: [10, 20, 50, 100, 200, 500],
			selectedAmount: 0,
			customAmount: '',
			paying: false
		}
	},
	computed: {
		displayAmount() {
			const c = parseFloat(this.customAmount)
			if (c && c > 0) return c.toFixed(0)
			return this.selectedAmount || '0'
		}
	},
	onShow() {
		this.loadBalance()
	},
	methods: {
		goBalanceRecord() {
			uni.navigateTo({ url: '/pages/user/balance-record' })
		},
		selectAmount(a) {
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
		async doRecharge() {
			if (this.paying) return
			let amount = (this.customAmount && parseFloat(this.customAmount)) || this.selectedAmount
			if (!amount || amount <= 0) {
				uni.showToast({ title: '请选择或输入充值金额', icon: 'none' })
				return
			}
			// #ifdef H5
			uni.showToast({ title: '请在微信小程序中充值', icon: 'none' })
			return
			// #endif
			this.paying = true
			try {
				const res = await recharge(amount)
				const p = res && res.payParams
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
				} else if (res && res.payParams == null && res.balance != null) {
					// 未配置微信支付时接口直接加余额，不返回 payParams
				} else {
					uni.showToast({
						title: (res && res.msg) || '充值失败，请稍后重试',
						icon: 'none'
					})
					this.paying = false
					return
				}
				this.selectedAmount = 0
				this.customAmount = ''
				uni.showToast({ title: '充值成功', icon: 'success', duration: 1500 })
				setTimeout(() => {
					uni.redirectTo({ url: '/pages/user/balance-record' })
				}, 400)
			} catch (e) {
				if (e.errMsg && e.errMsg.includes('cancel')) {
					this.paying = false
					return
				}
				uni.showToast({ title: e?.msg || e?.errMsg || '充值失败', icon: 'none' })
				this.paying = false
			}
		}
	}
}
</script>

<style lang="scss" scoped>
.recharge-page {
	min-height: 100vh;
	background: linear-gradient(180deg, #fff8f5 0%, #f5f5f5 100%);
	padding: 24rpx;
	padding-bottom: 140rpx;
}
.balance-card {
	background: linear-gradient(135deg, #FF6B35 0%, #FF8C42 50%, #FFB347 100%);
	border-radius: 28rpx;
	padding: 32rpx 40rpx 48rpx;
	text-align: center;
	margin-bottom: 32rpx;
	box-shadow: 0 12rpx 40rpx rgba(255, 107, 53, 0.25);
	.balance-card-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: 8rpx;
	}
	.balance-card-head-spacer {
		width: 1rpx;
		height: 1rpx;
	}
	.balance-detail-link {
		font-size: 26rpx;
		color: rgba(255, 255, 255, 0.95);
		text-decoration: underline;
		text-underline-offset: 4rpx;
		padding: 8rpx 0 8rpx 16rpx;
	}
	.label {
		font-size: 26rpx;
		color: rgba(255,255,255,0.85);
		display: block;
		letter-spacing: 2rpx;
	}
	.amount {
		font-size: 64rpx;
		font-weight: bold;
		color: #fff;
		letter-spacing: 4rpx;
		margin: 8rpx 0;
		display: block;
	}
	.tip {
		font-size: 24rpx;
		color: rgba(255,255,255,0.75);
	}
}
.amount-section {
	background: #fff;
	border-radius: 28rpx;
	padding: 36rpx 32rpx;
	box-shadow: 0 4rpx 24rpx rgba(0,0,0,0.04);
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
		justify-content: space-around;
		margin-bottom: 36rpx;
	}
	.amount-item {
		width: calc(33.33% - 14rpx);
		padding: 28rpx 16rpx;
		text-align: center;
		border: 2rpx solid #eee;
		border-radius: 20rpx;
		background: #fafafa;
		position: relative;
		transition: all 0.2s;
		&.active {
			border-color: #FF6B35;
			background: linear-gradient(135deg, #fff8f5 0%, #fff0eb 100%);
			box-shadow: 0 4rpx 16rpx rgba(255, 107, 53, 0.15);
			.amount-num { color: #FF6B35; font-weight: bold; }
		}
		.amount-num {
			font-size: 32rpx;
			color: #333;
		}
		.amount-tag {
			position: absolute;
			top: 4rpx;
			right: 8rpx;
			font-size: 20rpx;
			color: #FF6B35;
			background: rgba(255, 107, 53, 0.1);
			padding: 2rpx 10rpx;
			border-radius: 8rpx;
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
				border-color: #FF6B35;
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
.submit-bar {
	position: fixed;
	bottom: 0;
	left: 0;
	right: 0;
	padding: 24rpx 32rpx;
	padding-bottom: calc(24rpx + env(safe-area-inset-bottom));
	background: #fff;
	box-shadow: 0 -4rpx 20rpx rgba(0,0,0,0.06);
	.submit-btn {
		background: linear-gradient(135deg, #FF6B35 0%, #FF8C42 100%);
		color: #fff;
		border-radius: 48rpx;
		height: 96rpx;
		line-height: 96rpx;
		font-size: 32rpx;
		font-weight: 500;
		border: none;
		&[disabled] {
			opacity: 0.65;
		}
	}
}
</style>
