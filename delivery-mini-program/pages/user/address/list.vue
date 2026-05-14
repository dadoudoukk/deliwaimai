<template>
	<view class="address-list">
		<view class="address-item" v-for="(item, index) in list" :key="index">
			<view class="info">
				<text class="name">{{ item.contact }}</text>
				<text class="phone">{{ item.phone }}</text>
			</view>
			<text class="addr">{{ item.address }}</text>
			<view class="actions">
				<text v-if="fromOrder" @click.stop="selectAddr(item)" class="select-btn">选择</text>
				<text @click.stop="edit(item)">编辑</text>
				<text @click.stop="del(item)" class="del">删除</text>
			</view>
		</view>
		<view class="add-btn" @click="add">
			<text>+ 新增收货地址</text>
		</view>
	</view>
</template>

<script>
import { getAddressList, delAddress } from '@/api/user.js'

export default {
	data() {
		return {
			list: [],
			fromOrder: false
		}
	},
	onLoad(options) {
		this.fromOrder = options.from === 'order'
	},
	onShow() {
		this.loadList()
	},
	methods: {
		async loadList() {
			try {
				this.list = await getAddressList() || []
			} catch (e) {
				this.list = []
			}
		},
		selectAddr(item) {
			uni.setStorageSync('orderSelectedAddress', item)
			uni.navigateBack()
		},
		add() {
			const url = this.fromOrder ? '/pages/user/address/edit?from=order' : '/pages/user/address/edit'
			uni.navigateTo({ url })
		},
		edit(item) {
			const url = this.fromOrder ? '/pages/user/address/edit?id=' + item.id + '&from=order' : '/pages/user/address/edit?id=' + item.id
			uni.navigateTo({ url })
		},
		del(item) {
			uni.showModal({
				title: '提示',
				content: '确定删除该地址？',
				success: async (res) => {
					if (res.confirm) {
						await delAddress(item.id)
						this.loadList()
					}
				}
			})
		}
	}
}
</script>

<style lang="scss" scoped>
.address-list {
	padding: 24rpx;
}
.address-item {
	background: #fff;
	padding: 32rpx;
	margin-bottom: 24rpx;
	border-radius: 16rpx;
	.info {
		display: flex;
		.name { font-weight: bold; margin-right: 24rpx; }
	}
	.addr { color: #666; font-size: 26rpx; margin-top: 16rpx; display: block; }
	.actions {
		margin-top: 24rpx;
		font-size: 26rpx;
		color: #FF6B35;
		.select-btn { margin-right: 24rpx; font-weight: bold; }
		.del { color: #f5222d; margin-left: 32rpx; }
	}
}
.add-btn {
	background: #FF6B35;
	color: #fff;
	text-align: center;
	padding: 28rpx;
	border-radius: 16rpx;
}
</style>
