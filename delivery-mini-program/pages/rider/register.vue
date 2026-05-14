<template>
	<view class="register-page">
		<view class="form">
			<view class="form-item">
				<text class="label">姓名</text>
				<input v-model="form.name" placeholder="请输入姓名" />
			</view>
			<view class="form-item">
				<text class="label">手机号码</text>
				<input v-model="form.phone" type="number" placeholder="请输入手机号码" />
			</view>
		</view>
		<button class="submit-btn" @click="submit">提交入驻申请</button>
		<!-- <view class="links">
			<text @click="goOrders">订单大厅</text>
			<text @click="goStatistics">订单统计</text>
		</view> -->
	</view>
</template>

<script>
import { riderRegister } from '@/api/rider.js'

export default {
	data() {
		return {
			form: { name: '', phone: '' }
		}
	},
	methods: {
		async submit() {
			if (!this.form.name || !this.form.phone) {
				uni.showToast({ title: '请填写完整信息', icon: 'none' })
				return
			}
			try {
				const res = await riderRegister(this.form)
				if (res?.id) {
					uni.setStorageSync('riderId', res.id)
					uni.setStorageSync('riderName', res.name)
				}
				uni.showToast({ title: '提交成功，等待审核' })
			} catch (e) {
				uni.showToast({ title: e?.msg || '提交失败', icon: 'none' })
			}
		},
		goOrders() {
			uni.navigateTo({ url: '/pages/rider/orders' })
		},
		goStatistics() {
			uni.navigateTo({ url: '/pages/rider/statistics' })
		}
	}
}
</script>

<style lang="scss" scoped>
.register-page {
	padding: 48rpx;
}
.form {
	background: #fff;
	border-radius: 16rpx;
	padding: 24rpx;
	margin-bottom: 48rpx;
}
.form-item {
	display: flex;
	padding: 24rpx 0;
	border-bottom: 1rpx solid #eee;
	.label { width: 160rpx; }
	input { flex: 1; }
}
.submit-btn {
	background: #FF6B35;
	color: #fff;
	border-radius: 16rpx;
	margin-bottom: 48rpx;
}
.links {
	display: flex;
	justify-content: space-around;
	color: #FF6B35;
}
</style>
