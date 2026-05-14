<template>
	<view class="detail-page" :class="{ 'with-buy-bar': showBuyBar }">
		<view class="cover-wrap">
			<image class="cover" :src="coverImageDisplay" mode="aspectFit" />
		</view>
		<view class="info-card">
			<view class="price-row">
				<text class="price">¥{{ detail.price }}</text>
				<text class="activity-price" v-if="detail.activityPrice">¥{{ detail.activityPrice }}</text>
				<text class="sales">销量 {{ detail.sales }}</text>
			</view>
			<text class="name">{{ detail.name }}</text>
			<text class="desc">{{ detail.desc }}</text>
			<view class="spec-row" v-if="detail.spec">
				<text class="label">规格：</text>
				<text>{{ detail.spec }}</text>
			</view>
		</view>
		<view v-if="showBuyBar" class="buy-bar safe-bottom">
			<view class="buy-btn" @click="buyNow">购买</view>
		</view>
	</view>
</template>

<script>
import { getGoodsDetail } from '@/api/goods.js'
import { resolveImageUrl } from '@/utils/image.js'

export default {
	data() {
		return {
			detail: {},
			storeId: ''
		}
	},
	onLoad(options) {
		this.storeId = options.storeId || ''
		if (options.id) this.loadDetail(options.id)
	},
	computed: {
		coverImageDisplay() {
			return resolveImageUrl(this.detail?.image) || '/static/placeholder.png'
		},
		/** 后台「详情页购买按钮」关闭时为 false；缺省为显示（兼容旧数据） */
		showBuyBar() {
			const d = this.detail
			if (!d || d.id == null) return false
			if (d.showBuyButton === false || d.showBuyButton === 0 || d.showBuyButton === '0') return false
			return true
		}
	},
	methods: {
		async loadDetail(id) {
			try {
				this.detail = await getGoodsDetail(id) || {}
			} catch (e) {
				this.detail = {}
				uni.showToast({ title: e?.msg || '商品不可用', icon: 'none' })
			}
		},
		buyNow() {
			const storeId = this.storeId || this.detail.storeId
			uni.navigateTo({ url: '/pages/order/detail?type=buy&id=' + this.detail.id + (storeId ? '&storeId=' + storeId : '') })
		}
	}
}
</script>

<style lang="scss" scoped>
.detail-page {
	padding-bottom: 32rpx;
	background: #f8f8f8;
	&.with-buy-bar {
		padding-bottom: calc(128rpx + env(safe-area-inset-bottom));
	}
}
.cover-wrap {
	width: 100%;
	height: 480rpx;
	background: #f5f5f5;
	display: flex;
	align-items: center;
	justify-content: center;
}
.cover {
	width: 100%;
	height: 100%;
}
.info-card {
	background: #fff;
	padding: 32rpx;
	margin: 24rpx;
	border-radius: 20rpx;
	box-shadow: 0 2rpx 16rpx rgba(0,0,0,0.04);
	.price-row { margin-bottom: 16rpx; display: flex; align-items: baseline; flex-wrap: wrap; gap: 16rpx; }
	.price { font-size: 44rpx; color: #FF6B35; font-weight: bold; }
	.activity-price { color: #999; text-decoration: line-through; font-size: 26rpx; }
	.sales { font-size: 24rpx; color: #999; }
	.name { font-size: 36rpx; font-weight: bold; display: block; margin-top: 8rpx; }
	.desc { font-size: 28rpx; color: #666; margin-top: 16rpx; display: block; }
	.spec-row { margin-top: 16rpx; font-size: 26rpx; color: #888; }
}
.buy-bar {
	position: fixed;
	left: 0;
	right: 0;
	bottom: 0;
	background: #fff;
	padding: 16rpx 40rpx;
	box-shadow: 0 -4rpx 20rpx rgba(0,0,0,0.06);
	box-sizing: border-box;
}
.safe-bottom {
	padding-bottom: calc(16rpx + env(safe-area-inset-bottom));
}
.buy-btn {
	width: 100%;
	text-align: center;
	padding: 22rpx 24rpx;
	border-radius: 999rpx;
	font-size: 30rpx;
	font-weight: 600;
	color: #fff;
	background: linear-gradient(135deg, #FF6B35 0%, #FF8F5A 100%);
	box-sizing: border-box;
}
</style>
