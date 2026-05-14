<template>
	<view class="cart-page">
		<view class="cart-list" v-if="list.length">
			<view class="cart-item" v-for="(item, index) in list" :key="item.id || index">
				<checkbox :checked="item.checked" @click="toggleCheck(index)" />
				<image class="goods-img" :src="goodsImageDisplay(item.image)" mode="aspectFill" />
				<view class="goods-info">
					<text class="name">{{ item.name }}</text>
					<text class="spec" v-if="item.spec">{{ item.spec }}</text>
					<view class="price-row">
						<text class="price">¥{{ item.price }}</text>
						<view class="stepper">
							<text @click="minus(index)">-</text>
							<text class="num">{{ item.num }}</text>
							<text @click="plus(index)">+</text>
						</view>
					</view>
					<text class="del-btn" @click.stop="delItem(index)">删除</text>
				</view>
			</view>
		</view>
		<view class="empty-cart" v-else>
			<text class="empty-icon">🛒</text>
			<text class="empty-text">购物车空空如也</text>
			<text class="empty-tip">去点餐看看有什么好吃的吧</text>
			<view class="go-btn" @click="goCategory">去点餐</view>
		</view>
		<view class="cart-bar" v-if="list.length">
			<view class="select-all">
				<checkbox :checked="allChecked" @click="toggleAll" />
				<text>全选</text>
			</view>
			<view class="total">
				<text>合计：</text>
				<text class="price">¥{{ totalPrice }}</text>
			</view>
			<view class="submit-btn" @click="submit">去结算</view>
		</view>
	</view>
</template>

<script>
import { getCartList, updateCartNum, delCart } from '@/api/cart.js'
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
	computed: {
		allChecked() {
			return this.list.length && this.list.every(i => i.checked)
		},
		totalPrice() {
			return this.list.filter(i => i.checked).reduce((s, i) => s + i.price * i.num, 0).toFixed(2)
		}
	},
	methods: {
		goodsImageDisplay(url) {
			return resolveImageUrl(url) || '/static/placeholder.png'
		},
		async loadList() {
			try {
				this.list = (await getCartList() || []).map(i => ({ ...i, checked: i.checked !== false }))
			} catch (e) {
				this.list = []
			}
		},
		toggleCheck(index) {
			this.list[index].checked = !this.list[index].checked
		},
		toggleAll() {
			const checked = !this.allChecked
			this.list.forEach(i => i.checked = checked)
		},
		async minus(index) {
			if (this.list[index].num <= 1) return
			this.list[index].num--
			await updateCartNum(this.list[index].id, this.list[index].num)
		},
		async plus(index) {
			this.list[index].num++
			await updateCartNum(this.list[index].id, this.list[index].num)
		},
		async delItem(index) {
			const item = this.list[index]
			if (!item?.id) {
				this.list.splice(index, 1)
				return
			}
			try {
				await delCart(item.id)
				this.list.splice(index, 1)
				uni.showToast({ title: '已删除' })
			} catch (e) {
				uni.showToast({ title: e?.msg || '删除失败', icon: 'none' })
			}
		},
		submit() {
			const checked = this.list.filter(i => i.checked)
			if (!checked.length) {
				uni.showToast({ title: '请选择商品', icon: 'none' })
				return
			}
			const storeId = checked[0]?.storeId || ''
			let url = '/pages/order/detail?type=cart&cartIds=' + checked.map(i => i.id).join(',')
			if (storeId) url += '&storeId=' + storeId
			uni.navigateTo({ url })
		},
		goCategory() {
			uni.switchTab({ url: '/pages/store/list' })
		}
	}
}
</script>

<style lang="scss" scoped>
.cart-page {
	min-height: 100vh;
	background: linear-gradient(180deg, #fff8f5 0%, #f8f8f8 100%);
	padding-bottom: 120rpx;
}
.cart-list {
	padding: 24rpx;
}
.cart-item {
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
		margin: 0 24rpx;
	}
	.goods-info {
		flex: 1;
		.name { font-weight: bold; font-size: 30rpx; }
		.spec { font-size: 24rpx; color: #999; }
		.del-btn { font-size: 24rpx; color: #f5222d; margin-top: 8rpx; display: block; }
		.price-row { margin-top: 16rpx; display: flex; justify-content: space-between; align-items: center; }
		.price { color: #FF6B35; font-weight: bold; font-size: 32rpx; }
		.stepper {
			display: flex;
			align-items: center;
			border: 1rpx solid #eee;
			border-radius: 12rpx;
			overflow: hidden;
			text { padding: 8rpx 24rpx; }
			.num { min-width: 48rpx; text-align: center; }
		}
	}
}
.empty-cart {
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	padding: 120rpx 48rpx;
	.empty-icon { font-size: 120rpx; margin-bottom: 16rpx; opacity: 0.5; }
	.empty-text { font-size: 32rpx; color: #666; margin-bottom: 12rpx; }
	.empty-tip { font-size: 26rpx; color: #999; margin-bottom: 48rpx; }
	.go-btn {
		background: linear-gradient(135deg, #FF6B35 0%, #FFB347 100%);
		color: #fff;
		padding: 24rpx 64rpx;
		border-radius: 48rpx;
		font-size: 30rpx;
	}
}
.cart-bar {
	position: fixed;
	bottom: 0;
	left: 0;
	right: 0;
	display: flex;
	align-items: center;
	background: #fff;
	padding: 24rpx;
	box-shadow: 0 -4rpx 20rpx rgba(0,0,0,0.06);
	.select-all { display: flex; align-items: center; margin-right: 24rpx; }
	.total { flex: 1; font-size: 28rpx; }
	.price { color: #FF6B35; font-weight: bold; font-size: 36rpx; }
	.submit-btn {
		background: linear-gradient(135deg, #FF6B35 0%, #FFB347 100%);
		color: #fff;
		padding: 24rpx 48rpx;
		border-radius: 48rpx;
		font-size: 30rpx;
	}
}
</style>
