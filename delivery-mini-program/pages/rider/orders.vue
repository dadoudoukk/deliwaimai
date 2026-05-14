<template>
	<view class="rider-orders-page">
		<view class="tabs">
			<view
				v-for="(tab, index) in tabs"
				:key="index"
				class="tab-item"
				:class="{ active: currentTab === index }"
				@click="switchTab(index)"
			>
				{{ tab }}
			</view>
		</view>
		<view class="order-list">
			<view class="order-item" v-for="item in list" :key="item.id">
				<view class="order-header">
					<text>订单号：{{ item.orderNo }}</text>
					<text class="status">{{ item.statusText }}</text>
				</view>
				<view class="order-info">
					<text>收货：{{ (item.address && item.address.contact) || '-' }} {{ (item.address && item.address.phone) || '' }}</text>
					<text>地址：{{ (item.address && item.address.address) || '-' }}</text>
					<text>金额：¥{{ item.total }}</text>
				</view>
				<view class="order-actions">
					<text v-if="item.status === 'paid'" class="btn" @click="accept(item)">接单</text>
					<text v-if="item.status === 'delivering'" class="btn" @click="complete(item)">完成配送</text>
				</view>
			</view>
		</view>
	</view>
</template>

<script>
import { getRiderOrders, acceptOrder, completeDelivery } from '@/api/rider.js'

export default {
	data() {
		return {
			currentTab: 0,
			tabs: ['全部订单', '配送中', '已完成'],
			statusMap: ['all', 'delivering', 'done'],
			list: []
		}
	},
	onShow() {
		this.loadList()
	},
	methods: {
		switchTab(index) {
			this.currentTab = index
			this.loadList()
		},
		async loadList() {
			try {
				const status = this.statusMap[this.currentTab]
				this.list = await getRiderOrders(status) || []
			} catch (e) {
				this.list = []
			}
		},
		async accept(item) {
			const riderId = uni.getStorageSync('riderId')
			const riderName = uni.getStorageSync('riderName')
			if (!riderId || !riderName) {
				uni.showToast({ title: '请先完成骑手入驻', icon: 'none' })
				return
			}
			try {
				await acceptOrder(item.id, riderId, riderName)
				uni.showToast({ title: '接单成功' })
				this.loadList()
			} catch (e) {
				uni.showToast({ title: e?.msg || '接单失败', icon: 'none' })
			}
		},
		async complete(item) {
			try {
				await completeDelivery(item.id)
				uni.showToast({ title: '配送完成' })
				this.loadList()
			} catch (e) {
				uni.showToast({ title: e?.msg || '操作失败', icon: 'none' })
			}
		}
	}
}
</script>

<style lang="scss" scoped>
.rider-orders-page {
	background: #f5f5f5;
	min-height: 100vh;
}
.tabs {
	display: flex;
	background: #fff;
	.tab-item {
		flex: 1;
		text-align: center;
		padding: 28rpx;
		&.active {
			color: #FF6B35;
			font-weight: bold;
			border-bottom: 4rpx solid #FF6B35;
		}
	}
}
.order-list {
	padding: 24rpx;
}
.order-item {
	background: #fff;
	padding: 24rpx;
	margin-bottom: 24rpx;
	border-radius: 16rpx;
	.order-header {
		display: flex;
		justify-content: space-between;
		padding-bottom: 16rpx;
		border-bottom: 1rpx solid #eee;
		.status { color: #FF6B35; }
	}
	.order-info {
		padding: 16rpx 0;
		font-size: 26rpx;
		color: #666;
		text { display: block; margin-bottom: 8rpx; }
	}
	.order-actions {
		padding-top: 16rpx;
		border-top: 1rpx solid #eee;
		.btn {
			color: #FF6B35;
			padding: 12rpx 32rpx;
			border: 1rpx solid #FF6B35;
			border-radius: 8rpx;
		}
	}
}
</style>
