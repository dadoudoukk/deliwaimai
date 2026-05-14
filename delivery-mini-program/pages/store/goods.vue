<template>
	<view class="store-goods-page">
		<view class="store-header-card" v-if="store">
			<view class="store-header-main">
				<image
					class="store-cover"
					:src="storeImageDisplay"
					mode="aspectFill"
				/>
				<view class="store-header-info">
					<view class="store-header-meta">
						<text class="store-name">{{ store.name }}</text>
						<text class="store-addr" v-if="store.address">{{ store.address }}</text>
						<view class="store-phone-row" v-if="store.phone" @click.stop="callStore">
							<text class="store-phone">{{ store.phone }}</text>
							<text class="phone-action">拨打</text>
						</view>
					</view>
					<text class="store-fee">配送费 ¥{{ store.deliveryFee || 0 }}</text>
				</view>
				<!-- <button class="pay-now-btn" @click="goStorePay">立即支付</button> -->
			</view>
		</view>
		<view class="content-row">
			<view class="category-side">
				<view
					v-for="(item, index) in categories"
					:key="item.id"
					class="side-item"
					:class="{ active: currentIndex === index }"
					@click="switchCategory(index)"
				>
					<text class="side-text">{{ item.name }}</text>
				</view>
			</view>
			<scroll-view class="goods-list" scroll-y @scrolltolower="loadMore">
			<view class="goods-item" v-for="item in goodsList" :key="item.id" @click="goDetail(item)">
				<image class="goods-img" :src="goodsImageDisplay(item.image)" mode="aspectFill" />
				<view class="goods-info">
					<text class="name">{{ item.name }}</text>
					<text class="desc">{{ item.desc }}</text>
					<view class="price-row">
						<text class="price">¥{{ item.price }}</text>
						<text class="activity-price" v-if="item.activityPrice">¥{{ item.activityPrice }}</text>
						<text class="sales">已售{{ item.sales }}</text>
					</view>
				</view>
				<text class="arrow">›</text>
			</view>
			<view class="empty-tip" v-if="!goodsList.length && categories.length">暂无商品</view>
			</scroll-view>
		</view>
	</view>
</template>

<script>
import { getStoreDetail } from '@/api/store.js'
import { getGoodsList } from '@/api/goods.js'
import { resolveImageUrl } from '@/utils/image.js'

export default {
	data() {
		return {
			storeId: '',
			store: null,
			currentIndex: 0,
			categories: [],
			goodsList: []
		}
	},
	computed: {
		storeImageDisplay() {
			const u = this.store && this.store.image
			return resolveImageUrl(u) || '/static/placeholder.png'
		}
	},
	onLoad(options) {
		this.storeId = options.id || ''
		this.loadStore()
	},
	methods: {
		async loadStore() {
			if (!this.storeId) return
			try {
				const data = await getStoreDetail(this.storeId)
				this.store = data
				this.categories = data.categories || []
				if (this.categories.length) {
					this.currentIndex = 0
					this.loadGoods()
				}
			} catch (e) {
				this.store = null
				this.categories = []
				uni.showToast({ title: e?.msg || '店铺不可用', icon: 'none' })
			}
		},
		switchCategory(index) {
			this.currentIndex = index
			this.loadGoods()
		},
		async loadGoods() {
			const cat = this.categories[this.currentIndex]
			if (!cat) return
			try {
				const raw = await getGoodsList(cat.id, 1, 20, this.storeId) || []
				this.goodsList = raw.filter((g) => g.visible !== false && g.visible !== 0 && g.visible !== '0')
			} catch (e) {
				this.goodsList = []
			}
		},
		loadMore() {},
		goodsImageDisplay(url) {
			return resolveImageUrl(url) || '/static/placeholder.png'
		},
		goDetail(item) {
			uni.navigateTo({ url: '/pages/goods/detail?id=' + item.id + '&storeId=' + this.storeId })
		},
		callStore() {
			const p = this.store && this.store.phone
			if (!p) return
			uni.makePhoneCall({ phoneNumber: String(p).replace(/\s/g, '') })
		},
		goStorePay() {
			if (!this.storeId) return
			if (!uni.getStorageSync('token')) {
				uni.showToast({ title: '请先登录', icon: 'none' })
				uni.navigateTo({ url: '/pages/user/login' })
				return
			}
			const name = this.store && this.store.name ? encodeURIComponent(this.store.name) : ''
			uni.navigateTo({
				url: '/pages/store/pay?storeId=' + this.storeId + (name ? '&storeName=' + name : '')
			})
		}
	}
}
</script>

<style lang="scss" scoped>
.store-goods-page {
	display: flex;
	flex-direction: column;
	height: 100vh;
	background: #f8f8f8;
}
.store-header-card {
	flex-shrink: 0;
	background: linear-gradient(135deg, #fff8f5 0%, #fff 100%);
	padding: 24rpx 24rpx 20rpx;
	border-bottom: 1rpx solid #f0f0f0;
	box-shadow: 0 4rpx 16rpx rgba(255, 107, 53, 0.08);
}
.store-header-main {
	position: relative;
	display: flex;
	align-items: flex-start;
	min-height: 160rpx;
}
.store-cover {
	width: 160rpx;
	height: 160rpx;
	border-radius: 16rpx;
	background: #f5f5f5;
	flex-shrink: 0;
}
.store-header-info {
	flex: 1;
	margin-left: 24rpx;
	min-width: 0;
	display: flex;
	flex-direction: column;
	justify-content: flex-start;
	align-items: stretch;
	align-self: stretch;
	width: 0;
	gap: 8rpx;
	padding-right: 200rpx;
	box-sizing: border-box;
}
.store-header-meta {
	display: flex;
	flex-direction: column;
	gap: 6rpx;
	flex-shrink: 0;
}
.store-name {
	font-size: 32rpx;
	font-weight: bold;
	color: #333;
}
.store-addr {
	font-size: 24rpx;
	color: #666;
	line-height: 1.45;
}
.store-phone-row {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: 12rpx;
}
.store-phone {
	font-size: 26rpx;
	color: #FF6B35;
}
.phone-action {
	font-size: 22rpx;
	color: #999;
	padding: 4rpx 12rpx;
	border: 1rpx solid #eee;
	border-radius: 8rpx;
}
.store-fee {
	font-size: 24rpx;
	color: #999;
	line-height: 1.35;
	margin-top: 4rpx;
}
.pay-now-btn {
	position: absolute;
	right: 0;
	bottom: 0;
	z-index: 2;
	width: auto !important;
	min-width: 168rpx;
	padding: 0 28rpx;
	margin: 0 !important;
	height: 60rpx;
	line-height: 60rpx;
	font-size: 26rpx;
	font-weight: 500;
	color: #fff;
	background: linear-gradient(135deg, #FF6B35 0%, #FF8C42 100%);
	border-radius: 30rpx;
	border: none;
	box-sizing: border-box;
}
.pay-now-btn::after {
	border: none;
}
.content-row {
	display: flex;
	flex: 1;
	min-height: 0;
}
.category-side {
	width: 180rpx;
	background: #fff;
	border-right: 1rpx solid #f0f0f0;
	flex-shrink: 0;
	.side-item {
		padding: 36rpx 24rpx;
		text-align: center;
		font-size: 28rpx;
		color: #666;
		position: relative;
		&.active {
			background: linear-gradient(90deg, #fff5f0 0%, transparent 100%);
			color: #FF6B35;
			font-weight: bold;
		}
		&.active::before {
			content: '';
			position: absolute;
			left: 0;
			top: 50%;
			transform: translateY(-50%);
			width: 6rpx;
			height: 32rpx;
			background: #FF6B35;
			border-radius: 0 4rpx 4rpx 0;
		}
	}
}
.goods-list {
	flex: 1;
	padding: 20rpx;
}
.goods-item {
	display: flex;
	align-items: center;
	background: #fff;
	padding: 24rpx;
	margin-bottom: 20rpx;
	border-radius: 20rpx;
	box-shadow: 0 2rpx 16rpx rgba(0,0,0,0.04);
	.goods-img {
		width: 160rpx;
		height: 160rpx;
		background: #f5f5f5;
		border-radius: 16rpx;
		flex-shrink: 0;
	}
	.goods-info {
		flex: 1;
		margin-left: 24rpx;
		min-width: 0;
		.name { font-weight: bold; font-size: 30rpx; margin-bottom: 8rpx; display: block; }
		.desc { font-size: 24rpx; color: #999; display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
		.price-row { margin-top: 16rpx; display: flex; align-items: baseline; flex-wrap: wrap; gap: 12rpx; }
		.price { color: #FF6B35; font-weight: bold; font-size: 32rpx; }
		.activity-price { color: #999; text-decoration: line-through; font-size: 24rpx; }
		.sales { font-size: 22rpx; color: #bbb; }
	}
	.arrow { color: #ccc; font-size: 36rpx; margin-left: 12rpx; }
}
.empty-tip {
	text-align: center;
	padding: 80rpx 0;
	color: #999;
	font-size: 28rpx;
}
</style>
