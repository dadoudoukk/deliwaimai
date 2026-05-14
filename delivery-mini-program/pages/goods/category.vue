<template>
	<view class="category-page">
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
</template>

<script>
import { getCategoryList, getGoodsList } from '@/api/goods.js'
import { resolveImageUrl } from '@/utils/image.js'

export default {
	data() {
		return {
			currentIndex: 0,
			categories: [],
			goodsList: []
		}
	},
	onLoad() {
		this.loadCategories()
	},
	methods: {
		goodsImageDisplay(url) {
			return resolveImageUrl(url) || '/static/placeholder.png'
		},
		async loadCategories() {
			try {
				this.categories = await getCategoryList() || []
				if (this.categories.length) {
					this.currentIndex = 0
					this.loadGoods()
				}
			} catch (e) {
				this.categories = []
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
				const raw = await getGoodsList(cat.id) || []
				this.goodsList = raw.filter((g) => g.visible !== false && g.visible !== 0 && g.visible !== '0')
			} catch (e) {
				this.goodsList = []
			}
		},
		loadMore() {},
		goDetail(item) {
			uni.navigateTo({ url: '/pages/goods/detail?id=' + item.id })
		}
	}
}
</script>

<style lang="scss" scoped>
.category-page {
	display: flex;
	height: 100vh;
	background: #f8f8f8;
}
.category-side {
	width: 180rpx;
	background: #fff;
	border-right: 1rpx solid #f0f0f0;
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
			.side-text { color: #FF6B35; }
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
