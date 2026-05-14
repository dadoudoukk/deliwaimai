<template>
	<view class="statistics-page">
		<view class="filter-bar">
			<picker mode="date" :value="startDate" @change="onStartChange">
				<view class="picker">{{ startDate || '开始日期' }}</view>
			</picker>
			<text>至</text>
			<picker mode="date" :value="endDate" @change="onEndChange">
				<view class="picker">{{ endDate || '结束日期' }}</view>
			</picker>
		</view>
		<view class="summary-card">
			<view class="summary-item">
				<text class="label">订单数量</text>
				<text class="value">{{ summary.count }}</text>
			</view>
			<view class="summary-item">
				<text class="label">订单金额</text>
				<text class="value">¥{{ summary.amount }}</text>
			</view>
		</view>
		<view class="list-title">已完成订单列表</view>
		<view class="order-list">
			<view class="order-item" v-for="item in list" :key="item.id">
				<text>订单号：{{ item.orderNo }}</text>
				<text>金额：¥{{ item.total }}</text>
			</view>
		</view>
	</view>
</template>

<script>
import { getRiderStatistics } from '@/api/rider.js'

export default {
	data() {
		return {
			startDate: '',
			endDate: '',
			summary: { count: 0, amount: '0.00' },
			list: []
		}
	},
	methods: {
		onStartChange(e) {
			this.startDate = e.detail.value
			this.loadData()
		},
		onEndChange(e) {
			this.endDate = e.detail.value
			this.loadData()
		},
		async loadData() {
			try {
				const res = await getRiderStatistics(this.startDate, this.endDate)
				this.summary = { count: res?.count || 0, amount: res?.amount || '0.00' }
				this.list = res?.list || []
			} catch (e) {
				this.summary = { count: 0, amount: '0.00' }
				this.list = []
			}
		}
	}
}
</script>

<style lang="scss" scoped>
.statistics-page {
	padding: 24rpx;
}
.filter-bar {
	display: flex;
	align-items: center;
	justify-content: center;
	background: #fff;
	padding: 24rpx;
	border-radius: 16rpx;
	margin-bottom: 24rpx;
	.picker {
		padding: 12rpx 24rpx;
		border: 1rpx solid #eee;
		border-radius: 8rpx;
		margin: 0 16rpx;
	}
}
.summary-card {
	display: flex;
	background: #fff;
	padding: 40rpx;
	border-radius: 16rpx;
	margin-bottom: 24rpx;
	.summary-item {
		flex: 1;
		text-align: center;
		.label { display: block; color: #999; font-size: 26rpx; }
		.value { font-size: 40rpx; font-weight: bold; color: #FF6B35; }
	}
}
.list-title {
	font-weight: bold;
	padding: 24rpx 0;
}
.order-list {
	background: #fff;
	border-radius: 16rpx;
	padding: 24rpx;
}
.order-item {
	display: flex;
	justify-content: space-between;
	padding: 24rpx 0;
	border-bottom: 1rpx solid #eee;
}
</style>
