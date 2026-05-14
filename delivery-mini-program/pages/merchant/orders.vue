<template>
	<view class="merchant-orders-page">
		<view class="top-bar">
			<button type="default" class="scan-btn" @click="scanPickup">扫码核销</button>
			<text class="store-hint" v-if="storeName">当前店铺：{{ storeName }}</text>
		</view>
		<view class="tabs">
			<view
				v-for="(tab, index) in tabs"
				:key="index"
				class="tab"
				:class="{ active: currentTab === index }"
				@click="switchTab(index)"
			>
				{{ tab }}
			</view>
		</view>
		<view class="list" v-if="list.length">
			<view class="card" v-for="o in list" :key="o.id">
				<view class="row head">
					<text class="no">订单号 {{ o.orderNo }}</text>
					<text class="st">{{ o.statusText || o.status }}</text>
				</view>
				<view class="row goods">
					<image
						v-for="(g, i) in (o.goods || []).slice(0, 4)"
						:key="i"
						class="g-img"
						:src="goodsImage(g.image)"
						mode="aspectFill"
					/>
				</view>
				<view class="row foot">
					<text class="total">¥{{ o.total }}</text>
					<button
						v-if="o.status === 'paid' && o.pickupType === 'delivery'"
						type="primary"
						size="mini"
						@click="confirm(o)"
					>
						确认接单
					</button>
				</view>
			</view>
		</view>
		<view class="empty" v-else>
			<text>暂无订单</text>
		</view>
	</view>
</template>

<script>
import { fetchMerchantMe, gateApprovedMerchant } from '@/utils/merchant.js'
import { getMerchantOrders, confirmMerchantOrder, verifyMerchantPickup } from '@/api/merchant.js'
import { resolveImageUrl } from '@/utils/image.js'

export default {
	data() {
		return {
			currentTab: 0,
			tabs: ['全部', '待处理', '已完成'],
			statusKeys: ['all', 'pending', 'done'],
			list: [],
			storeName: ''
		}
	},
	async onShow() {
		await fetchMerchantMe()
		if (!gateApprovedMerchant()) return
		this.storeName = uni.getStorageSync('merchantName') || ''
		this.loadList()
	},
	methods: {
		goodsImage(url) {
			return resolveImageUrl(url) || '/static/placeholder.png'
		},
		switchTab(i) {
			this.currentTab = i
			this.loadList()
		},
		async loadList() {
			try {
				const status = this.statusKeys[this.currentTab]
				this.list = (await getMerchantOrders(status)) || []
			} catch (e) {
				this.list = []
				uni.showToast({ title: e.msg || e.message || '加载失败', icon: 'none' })
			}
		},
		async confirm(o) {
			try {
				await confirmMerchantOrder(o.id)
				uni.showToast({ title: '已确认', icon: 'success' })
				this.loadList()
			} catch (e) {
				uni.showToast({ title: e.msg || e.message || '操作失败', icon: 'none' })
			}
		},
		scanPickup() {
			uni.scanCode({
				onlyFromCamera: false,
				success: async (res) => {
					const raw = (res && res.result) || ''
					if (!raw) return
					try {
						await verifyMerchantPickup(raw)
						uni.showToast({ title: '核销成功', icon: 'success' })
						this.loadList()
					} catch (e) {
						uni.showToast({ title: e.msg || e.message || '核销失败', icon: 'none' })
					}
				},
				fail: () => {}
			})
		}
	}
}
</script>

<style lang="scss" scoped>
.merchant-orders-page {
	min-height: 100vh;
	background: #f5f6fa;
	padding-bottom: 32rpx;
}
.top-bar {
	padding: 24rpx;
	background: #fff;
	border-bottom: 1rpx solid #eee;
}
.scan-btn {
	width: 100%;
	background: #ff6b35;
	color: #fff;
	font-size: 30rpx;
}
.store-hint {
	display: block;
	margin-top: 16rpx;
	font-size: 24rpx;
	color: #909399;
}
.tabs {
	display: flex;
	background: #fff;
	padding: 0 16rpx;
	border-bottom: 1rpx solid #eee;
}
.tab {
	flex: 1;
	text-align: center;
	padding: 24rpx 0;
	font-size: 28rpx;
	color: #666;
	&.active {
		color: #ff6b35;
		font-weight: 600;
		border-bottom: 4rpx solid #ff6b35;
	}
}
.list {
	padding: 16rpx 24rpx;
}
.card {
	background: #fff;
	border-radius: 16rpx;
	padding: 24rpx;
	margin-bottom: 20rpx;
}
.row {
	display: flex;
	align-items: center;
	&.head {
		justify-content: space-between;
		margin-bottom: 16rpx;
	}
	&.goods {
		gap: 12rpx;
		margin-bottom: 16rpx;
	}
	&.foot {
		justify-content: space-between;
	}
}
.no {
	font-size: 26rpx;
	color: #333;
}
.st {
	font-size: 24rpx;
	color: #ff6b35;
}
.g-img {
	width: 96rpx;
	height: 96rpx;
	border-radius: 8rpx;
}
.total {
	font-size: 30rpx;
	font-weight: 600;
	color: #333;
}
.empty {
	text-align: center;
	padding: 120rpx 32rpx;
	color: #999;
	font-size: 28rpx;
}
</style>
