<template>
	<view class="order-list-page">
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
		<view class="order-list" v-if="list.length">
			<view class="order-item" v-for="item in list" :key="item.id" @click="goDetail(item)">
				<view class="order-header">
					<view class="order-header-main">
						<text class="order-no">订单号：{{ item.orderNo }}</text>
						<text class="consume-time">消费时间：{{ formatOrderConsumptionTime(item) }}</text>
					</view>
					<text class="status">{{ statusText(item) }}</text>
				</view>
				<view class="order-goods">
					<image :src="goodsImageDisplay(g.image)" v-for="(g, i) in item.goods" :key="i" class="goods-img" />
				</view>
				<view class="order-footer">
					<text class="total">合计：¥{{ item.total }}</text>
					<view class="btns">
						<text v-if="item.status === 'pending'" @click.stop="goPay(item)">去支付</text>
						<text v-if="(item.status === 'paid' || item.status === 'delivering') && item.pickupType === 'delivery'" @click.stop="confirm(item)">确认收货</text>
					</view>
				</view>
			</view>
		</view>
		<view class="empty-order" v-if="!list.length">
			<text class="empty-icon">📋</text>
			<text class="empty-text">暂无订单</text>
			<text class="empty-tip">快去点餐吧</text>
		</view>
	</view>
</template>

<script>
import { getOrderList, confirmOrder } from '@/api/order.js'
import { resolveImageUrl } from '@/utils/image.js'
import { formatOrderConsumptionTime } from '@/utils/datetime.js'

export default {
	data() {
		return {
			currentTab: 0,
			tabs: ['全部订单', '待收货', '已完成'],
			statusMap: ['all', 'pending', 'done'],
			list: []
		}
	},
	onShow() {
		this.loadList()
	},
	methods: {
		formatOrderConsumptionTime,
		goodsImageDisplay(url) {
			return resolveImageUrl(url) || '/static/placeholder.png'
		},
		switchTab(index) {
			this.currentTab = index
			this.loadList()
		},
		async loadList() {
			try {
				const status = this.statusMap[this.currentTab]
				this.list = await getOrderList(status) || []

				// 门店在线支付本地兜底：如果支付成功页写入了 storeCounterPaid_orderId，
				// 则把 pending 视为 paid，避免“实际已付但列表仍显示待支付”
				const now = Date.now()
				const maxAge = 24 * 60 * 60 * 1000 // 24h
				this.list = this.list.map((item) => {
					const isStoreCounter =
						item?.pickupType === 'store_counter' ||
						(item?.goods || []).some((g) => String(g?.name || '') === '门店当面付')
					if (!isStoreCounter || item?.status !== 'pending') return item
					const key = 'storeCounterPaid_' + String(item?.id || '')
					const ts = uni.getStorageSync(key)
					if (ts && now - Number(ts) <= maxAge) {
						return { ...item, status: 'paid', pickupType: 'store_counter' }
					}
					return item
				})
			} catch (e) {
				this.list = []
			}
		},
		statusText(item) {
			const status = item.status
			const isStoreCounter =
				item.pickupType === 'store_counter' ||
				(item.goods || []).some((g) => String(g?.name || '') === '门店当面付')

			if (item.pickupType === 'pickup') {
				const map = { pending: '待支付', paid: '待取餐', delivering: '待取餐', done: '已完成' }
				return map[status] || status
			}

			if (isStoreCounter) {
				const map = { pending: '待支付', paid: '已支付', delivering: '已支付', done: '已完成' }
				return map[status] || status
			}
			const map = { pending: '待支付', paid: '待配送', delivering: '配送中', done: '已完成' }
			return map[status] || status
		},
		goDetail(item) {
			uni.navigateTo({ url: '/pages/order/detail?id=' + item.id })
		},
		async goPay(item) {
			uni.navigateTo({ url: '/pages/order/detail?id=' + item.id })
		},
		confirm(item) {
			uni.showModal({
				title: '确认收货',
				content: '确定已收到商品？',
				success: async (res) => {
					if (res.confirm) {
						await confirmOrder(item.id)
						this.loadList()
					}
				}
			})
		}
	}
}
</script>

<style lang="scss" scoped>
.order-list-page {
	background: linear-gradient(180deg, #fff8f5 0%, #f8f8f8 100%);
	min-height: 100vh;
}
.tabs {
	display: flex;
	background: #fff;
	padding: 0 24rpx;
	box-shadow: 0 2rpx 12rpx rgba(0,0,0,0.04);
	.tab-item {
		flex: 1;
		text-align: center;
		padding: 28rpx;
		font-size: 28rpx;
		color: #666;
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
	margin-bottom: 20rpx;
	border-radius: 20rpx;
	box-shadow: 0 2rpx 16rpx rgba(0,0,0,0.04);
	.order-header {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 16rpx;
		padding-bottom: 16rpx;
		border-bottom: 1rpx solid #f5f5f5;
		.order-header-main {
			flex: 1;
			min-width: 0;
			display: flex;
			flex-direction: column;
			gap: 8rpx;
		}
		.order-no {
			font-size: 26rpx;
			color: #333;
			word-break: break-all;
		}
		.consume-time {
			font-size: 24rpx;
			color: #999;
			font-variant-numeric: tabular-nums;
		}
		.status { color: #FF6B35; font-weight: 500; flex-shrink: 0; font-size: 26rpx; }
	}
	.order-goods {
		display: flex;
		padding: 16rpx 0;
		.goods-img {
			width: 100rpx;
			height: 100rpx;
			background: #f5f5f5;
			border-radius: 12rpx;
			margin-right: 16rpx;
		}
	}
	.order-footer {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding-top: 16rpx;
		border-top: 1rpx solid #f5f5f5;
		.total { font-weight: bold; font-size: 30rpx; }
		.btns text { color: #FF6B35; margin-left: 24rpx; font-size: 28rpx; }
	}
}
.empty-order {
	display: flex;
	flex-direction: column;
	align-items: center;
	padding: 120rpx 48rpx;
	.empty-icon { font-size: 100rpx; margin-bottom: 16rpx; opacity: 0.5; }
	.empty-text { font-size: 32rpx; color: #666; margin-bottom: 12rpx; }
	.empty-tip { font-size: 26rpx; color: #999; }
}
</style>
