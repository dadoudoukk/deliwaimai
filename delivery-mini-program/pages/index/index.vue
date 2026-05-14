<template>
	<view class="page">
		<!-- 轮播图：卡片式，两侧留白 + 圆角（与参考图一致） -->
		<view class="banner-section">
			<swiper
				v-if="banners.length"
				class="banner-swiper"
				:previous-margin="bannerSwiperMargin"
				:next-margin="bannerSwiperMargin"
				indicator-dots
				indicator-color="rgba(0,0,0,0.2)"
				indicator-active-color="#FF6B35"
				circular
				autoplay
			>
				<swiper-item v-for="(item, index) in banners" :key="index" class="banner-swiper-item">
					<view class="banner-card">
						<image :src="bannerImageDisplay(item)" mode="aspectFill" class="banner-img" />
					</view>
				</swiper-item>
			</swiper>
			<view v-else class="banner-empty">
				<view class="banner-card banner-card--placeholder">
					<view class="banner-placeholder">
						<text class="placeholder-icon">🍽️</text>
						<text class="placeholder-text">精彩推荐</text>
						<text class="placeholder-tip">在系统设置中上传轮播图</text>
					</view>
				</view>
			</view>
		</view>

		<!-- 首页快捷入口（店铺、我的订单；后台可关） -->
		<view class="home-shortcuts" v-if="showHomeShortcuts">
			<view class="shortcut-item" @click="goStoreTab">
				<view class="shortcut-icon-wrap shortcut-icon--store">🏪</view>
				<text class="shortcut-label">店铺</text>
			</view>
			<view class="shortcut-item" @click="goMyOrders">
				<view class="shortcut-icon-wrap shortcut-icon--order">📋</view>
				<text class="shortcut-label">我的订单</text>
			</view>
		</view>

		<!-- 首页公告 -->
		<view class="notice-wrap" v-if="notices.length">
			<view class="notice-item" v-for="(item, index) in notices" :key="index">
				<view class="notice-image-wrap">
					<image class="notice-image" :src="bannerImageDisplay(item.image)" mode="aspectFill" />
				</view>
				<view class="notice-text-wrap">
					<text class="notice-title">{{ item.title }}</text>
					<text class="notice-content" v-if="item.content">{{ item.content }}</text>
				</view>
			</view>
		</view>
		
		<!-- 底部装饰 -->
		<view class="page-footer">
			<text>— 用心做好每一餐 —</text>
		</view>
	</view>
</template>

<script>
import { getBanners, getNotices, getFeatures } from '@/api/common.js'
import { resolveImageUrl } from '@/utils/image.js'

export default {
	data() {
		return {
			banners: [],
			notices: [],
			showHomeShortcuts: true,
			/** 与下方公告 `.notice-wrap` 左右 24rpx 对齐，保证同宽 */
			bannerSwiperMargin: '24rpx'
		}
	},
	onLoad() {
		this.loadBanners()
		this.loadNotices()
		this.loadFeatures()
	},
	onShow() {
		this.loadFeatures()
	},
	methods: {
		bannerImageDisplay(url) {
			return resolveImageUrl(url) || '/static/placeholder.png'
		},
		async loadBanners() {
			try {
				const list = await getBanners()
				this.banners = list || []
			} catch (e) {}
		},
		async loadNotices() {
			try {
				const list = await getNotices()
				this.notices = Array.isArray(list) ? list : []
			} catch (e) {}
		},
		async loadFeatures() {
			try {
				const f = await getFeatures()
				this.showHomeShortcuts = f?.showHomeShortcuts !== false && f?.showHomeShortcuts !== 0 && f?.showHomeShortcuts !== '0'
			} catch (e) {
				this.showHomeShortcuts = true
			}
		},
		goStoreTab() {
			uni.switchTab({ url: '/pages/store/list' })
		},
		goMyOrders() {
			uni.navigateTo({ url: '/pages/order/list' })
		}
	}
}
</script>

<style lang="scss" scoped>
.page {
	min-height: 100vh;
	background: linear-gradient(180deg, #fff8f5 0%, #faf5f2 30%, #f5f5f5 100%);
	padding-bottom: 60rpx;
}
.banner-section {
	padding: 20rpx 0 8rpx;
	box-sizing: border-box;
}
.banner-swiper {
	height: 340rpx;
	width: 100%;
	box-sizing: border-box;
}
.banner-swiper-item {
	height: 100%;
	box-sizing: border-box;
}
/* 单页卡片：圆角 + 裁切，悬浮于浅底上 */
.banner-card {
	height: 100%;
	border-radius: 12rpx;
	overflow: hidden;
	background: #eee;
	box-shadow: 0 10rpx 36rpx rgba(0, 0, 0, 0.08);
	box-sizing: border-box;
}
.banner-img {
	width: 100%;
	height: 100%;
	display: block;
}
.banner-empty {
	padding: 0 24rpx;
	box-sizing: border-box;
	height: 340rpx;
}
.banner-empty .banner-card {
	height: 100%;
}
.banner-card--placeholder {
	box-shadow: 0 10rpx 36rpx rgba(255, 107, 53, 0.12);
}
.banner-placeholder {
	width: 100%;
	height: 100%;
	background: linear-gradient(135deg, #FF6B35 0%, #FF8F5A 50%, #FFB347 100%);
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	color: #fff;
	.placeholder-icon { font-size: 80rpx; margin-bottom: 16rpx; opacity: 0.9; }
	.placeholder-text { font-size: 36rpx; font-weight: bold; }
	.placeholder-tip { font-size: 24rpx; opacity: 0.8; margin-top: 12rpx; }
}
.home-shortcuts {
	margin: 20rpx 24rpx 0;
	padding: 28rpx 12rpx 32rpx;
	background: #fff;
	border-radius: 12rpx;
	box-shadow: 0 4rpx 20rpx rgba(0, 0, 0, 0.06);
	display: flex;
	justify-content: space-around;
	align-items: flex-start;
	box-sizing: border-box;
}
.shortcut-item {
	flex: 1;
	max-width: 50%;
	display: flex;
	flex-direction: column;
	align-items: center;
	gap: 14rpx;
}
.shortcut-icon-wrap {
	width: 96rpx;
	height: 96rpx;
	border-radius: 20rpx;
	display: flex;
	align-items: center;
	justify-content: center;
	font-size: 52rpx;
	line-height: 1;
}
.shortcut-icon--store {
	background: #ffe8dc;
}
.shortcut-icon--order {
	background: #e3eefc;
}
.shortcut-label {
	font-size: 26rpx;
	color: #333;
}
.notice-wrap {
	margin: 32rpx 24rpx 0;
	display: flex;
	flex-direction: column;
	gap: 20rpx;
}
.notice-item {
	background: #fff;
	border-radius: 12rpx;
	overflow: hidden;
	box-shadow: 0 4rpx 20rpx rgba(0, 0, 0, 0.06);
}
/* 公告图横向占满卡片（与参考图一致）；固定高度 + aspectFill，上圆角与卡片一致 */
.notice-image-wrap {
	width: 100%;
	height: 240rpx;
	overflow: hidden;
	background: #e8ecf0;
	border-radius: 12rpx 12rpx 0 0;
}
.notice-image {
	width: 100%;
	height: 100%;
	display: block;
}
.notice-text-wrap {
	padding: 18rpx 20rpx 22rpx;
	display: flex;
	flex-direction: column;
	gap: 8rpx;
}
.notice-title {
	font-size: 30rpx;
	color: #222;
	font-weight: 600;
}
.notice-content {
	font-size: 24rpx;
	color: #666;
	line-height: 1.6;
}
.page-footer {
	text-align: center;
	padding: 48rpx 0;
	font-size: 24rpx;
	color: #bbb;
}
</style>
