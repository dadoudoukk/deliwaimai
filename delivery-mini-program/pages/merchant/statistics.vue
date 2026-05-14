<template>
	<view class="merchant-stat-page">
		<view class="card today">
			<text class="label">今日</text>
			<text class="num">{{ today.count }} 单</text>
			<text class="amt">¥{{ today.amount }}</text>
			<button type="default" size="mini" class="reload" @click="loadToday">刷新</button>
		</view>
		<view class="card range">
			<text class="title">按日期统计</text>
			<view class="row">
				<text>开始</text>
				<picker mode="date" :value="startDate" @change="onStartDateChange">
					<view class="picker">{{ startDate }}</view>
				</picker>
			</view>
			<view class="row">
				<text>结束</text>
				<picker mode="date" :value="endDate" @change="onEndDateChange">
					<view class="picker">{{ endDate }}</view>
				</picker>
			</view>
			<button type="primary" class="query" @click="loadRange">查询</button>
			<view class="sum" v-if="rangeLoaded">
				<text>{{ range.count }} 单 · ¥{{ range.amount }}</text>
			</view>
		</view>
	</view>
</template>

<script>
import { fetchMerchantMe, gateApprovedMerchant } from '@/utils/merchant.js'
import { getTodayStatistics, getMerchantStatistics } from '@/api/merchant.js'

function todayStr() {
	const d = new Date()
	const y = d.getFullYear()
	const m = String(d.getMonth() + 1).padStart(2, '0')
	const day = String(d.getDate()).padStart(2, '0')
	return `${y}-${m}-${day}`
}

export default {
	data() {
		const t = todayStr()
		return {
			today: { count: 0, amount: '0.00' },
			startDate: t,
			endDate: t,
			range: { count: 0, amount: '0.00' },
			rangeLoaded: false
		}
	},
	async onShow() {
		await fetchMerchantMe()
		if (!gateApprovedMerchant()) return
		this.loadToday()
	},
	methods: {
		onStartDateChange(e) {
			this.startDate = (e.detail && e.detail.value) || this.startDate
		},
		onEndDateChange(e) {
			this.endDate = (e.detail && e.detail.value) || this.endDate
		},
		async loadToday() {
			try {
				const r = await getTodayStatistics()
				this.today = {
					count: r?.count ?? 0,
					amount: r?.amount != null ? String(r.amount) : '0.00'
				}
			} catch (e) {
				uni.showToast({ title: e.msg || e.message || '加载失败', icon: 'none' })
			}
		},
		async loadRange() {
			try {
				const r = await getMerchantStatistics(this.startDate, this.endDate)
				this.range = {
					count: r?.count ?? 0,
					amount: r?.amount != null ? String(r.amount) : '0.00'
				}
				this.rangeLoaded = true
			} catch (e) {
				uni.showToast({ title: e.msg || e.message || '查询失败', icon: 'none' })
			}
		}
	}
}
</script>

<style lang="scss" scoped>
.merchant-stat-page {
	min-height: 100vh;
	background: #f5f6fa;
	padding: 24rpx;
}
.card {
	background: #fff;
	border-radius: 16rpx;
	padding: 28rpx;
	margin-bottom: 24rpx;
}
.today {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 16rpx;
	.label {
		width: 100%;
		font-size: 28rpx;
		color: #666;
	}
	.num {
		font-size: 32rpx;
		font-weight: 600;
	}
	.amt {
		font-size: 36rpx;
		font-weight: bold;
		color: #ff6b35;
	}
	.reload {
		margin-left: auto;
	}
}
.range {
	.title {
		font-size: 30rpx;
		font-weight: 600;
		margin-bottom: 20rpx;
		display: block;
	}
	.row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: 16rpx;
		font-size: 28rpx;
	}
	.picker {
		padding: 12rpx 24rpx;
		background: #f5f6fa;
		border-radius: 8rpx;
		min-width: 200rpx;
		text-align: center;
	}
	.query {
		margin-top: 16rpx;
		width: 100%;
		background: #ff6b35;
	}
	.sum {
		margin-top: 20rpx;
		font-size: 28rpx;
		color: #333;
	}
}
</style>
