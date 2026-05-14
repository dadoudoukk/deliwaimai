<template>
	<view class="store-list-page">
		<view class="store-item" v-for="s in list" :key="s.id" @click="goStore(s)">
			<image class="store-img" :src="storeImageDisplay(s.image)" mode="aspectFill" />
			<view class="store-info">
				<text class="store-name">{{ s.name }}</text>
				<text class="store-addr">{{ s.address }}</text>
				<text class="store-fee">配送费 ¥{{ s.deliveryFee || 0 }}</text>
			</view>
			<text class="arrow">›</text>
		</view>
		<view class="empty-tip" v-if="!list.length">暂无店铺</view>
	</view>
</template>

<script>
import { getStoreList } from '@/api/store.js'
import { resolveImageUrl } from '@/utils/image.js'

export default {
	data() {
		return {
			list: []
		}
	},
	onShow() {
		this.loadList()
	},
	methods: {
		storeImageDisplay(url) {
			return resolveImageUrl(url) || '/static/placeholder.png'
		},
		async loadList() {
			try {
				const raw = await getStoreList() || []
				this.list = raw.filter((s) => s.visible !== false && s.visible !== 0 && s.visible !== '0')
			} catch (e) {
				this.list = []
			}
		},
		goStore(s) {
			uni.navigateTo({ url: '/pages/store/goods?id=' + s.id })
		}
	}
}
</script>

<style lang="scss" scoped>
.store-list-page {
	min-height: 100vh;
	background: #f5f5f5;
	padding: 24rpx;
}
.store-item {
	display: flex;
	align-items: center;
	background: #fff;
	padding: 24rpx;
	margin-bottom: 20rpx;
	border-radius: 20rpx;
	box-shadow: 0 2rpx 16rpx rgba(0,0,0,0.04);
	.store-img {
		width: 160rpx;
		height: 160rpx;
		background: #f5f5f5;
		border-radius: 16rpx;
		flex-shrink: 0;
	}
	.store-info {
		flex: 1;
		margin-left: 24rpx;
		min-width: 0;
		.store-name { font-weight: bold; font-size: 32rpx; display: block; margin-bottom: 8rpx; }
		.store-addr { font-size: 24rpx; color: #999; display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
		.store-fee { font-size: 24rpx; color: #FF6B35; margin-top: 8rpx; display: block; }
	}
	.arrow { color: #ccc; font-size: 36rpx; margin-left: 12rpx; }
}
.empty-tip {
	text-align: center;
	padding: 120rpx 0;
	color: #999;
	font-size: 28rpx;
}
</style>
