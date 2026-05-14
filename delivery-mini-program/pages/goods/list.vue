<template>
	<view class="goods-list-page">
		<view class="goods-item" v-for="item in list" :key="item.id" @click="goDetail(item)">
			<image class="goods-img" :src="goodsImageDisplay(item.image)" mode="aspectFill" />
			<view class="goods-info">
				<text class="name">{{ item.name }}</text>
				<text class="desc">{{ item.desc }}</text>
				<view class="price-row">
					<text class="price">¥{{ item.price }}</text>
					<text class="activity-price" v-if="item.activityPrice">¥{{ item.activityPrice }}</text>
					<text class="sales">销量 {{ item.sales }}</text>
				</view>
				<view class="spec" v-if="item.spec">规格: {{ item.spec }}</view>
			</view>
		</view>
	</view>
</template>

<script>
import { getGoodsList } from '@/api/goods.js'
import { resolveImageUrl } from '@/utils/image.js'

export default {
	data() {
		return {
			list: []
		}
	},
	onLoad(options) {
		const categoryId = options.categoryId || ''
		this.loadList(categoryId)
	},
	methods: {
		goodsImageDisplay(url) {
			return resolveImageUrl(url) || '/static/placeholder.png'
		},
		async loadList(categoryId) {
			try {
				const raw = await getGoodsList(categoryId) || []
				this.list = raw.filter((g) => g.visible !== false && g.visible !== 0 && g.visible !== '0')
			} catch (e) {
				this.list = []
			}
		},
		goDetail(item) {
			uni.navigateTo({ url: '/pages/goods/detail?id=' + item.id })
		}
	}
}
</script>

<style lang="scss" scoped>
.goods-list-page {
	padding: 24rpx;
	background: #f8f8f8;
}
.goods-item {
	display: flex;
	background: #fff;
	padding: 24rpx;
	margin-bottom: 20rpx;
	border-radius: 20rpx;
	box-shadow: 0 2rpx 16rpx rgba(0,0,0,0.04);
	.goods-img {
		width: 200rpx;
		height: 200rpx;
		background: #f5f5f5;
		border-radius: 16rpx;
	}
	.goods-info {
		flex: 1;
		margin-left: 24rpx;
		.name { font-weight: bold; font-size: 30rpx; }
		.desc { font-size: 24rpx; color: #999; margin-top: 8rpx; }
		.price-row { margin-top: 16rpx; display: flex; align-items: baseline; flex-wrap: wrap; gap: 12rpx; }
		.price { color: #FF6B35; font-weight: bold; font-size: 32rpx; }
		.activity-price { color: #999; text-decoration: line-through; font-size: 24rpx; }
		.sales { font-size: 24rpx; color: #999; }
		.spec { font-size: 24rpx; color: #666; margin-top: 8rpx; }
	}
}
</style>
