<template>
	<view class="page">
		<view v-if="loading" class="state">加载中…</view>
		<view v-else-if="!list.length" class="state empty">暂无消费记录</view>
		<view v-else class="list">
			<view class="item" v-for="row in list" :key="row.id" @click="goDetail(row)">
				<view class="row1">
					<text class="title">{{ rowTitle(row) }}</text>
					<text class="amount">¥{{ formatMoney(row.total) }}</text>
				</view>
				<view class="row2">
					<text class="time">消费时间 {{ formatRecordConsumptionTime(row) }}</text>
					<text class="pay">{{ payTypeText(row.payType) }}</text>
				</view>
				<view class="row3">
					<text class="no">单号 {{ row.orderNo }}</text>
					<text class="arrow">›</text>
				</view>
			</view>
		</view>
	</view>
</template>

<script>
import { getConsumptionList } from '@/api/user.js'
import { formatRecordConsumptionTime } from '@/utils/datetime.js'

export default {
	data() {
		return {
			loading: true,
			list: []
		}
	},
	onShow() {
		this.loadList()
	},
	methods: {
		formatRecordConsumptionTime,
		rowTitle(row) {
			const n = String(row.storeName || '').trim()
			return n || '消费订单'
		},
		formatMoney(v) {
			const n = parseFloat(v)
			if (!Number.isFinite(n)) return '0.00'
			return n.toFixed(2)
		},
		payTypeText(p) {
			if (p === 'balance') return '余额支付'
			if (p === 'online') return '在线支付'
			return p || '—'
		},
		async loadList() {
			this.loading = true
			try {
				const data = await getConsumptionList()
				this.list = Array.isArray(data) ? data : []
			} catch (e) {
				this.list = []
			} finally {
				this.loading = false
			}
		},
		goDetail(row) {
			if (!row?.id) return
			uni.navigateTo({ url: '/pages/order/detail?id=' + encodeURIComponent(row.id) })
		}
	}
}
</script>

<style lang="scss" scoped>
.page {
	min-height: 100vh;
	background: #f5f5f5;
	padding: 24rpx;
	padding-bottom: 48rpx;
}
.state {
	text-align: center;
	color: #999;
	font-size: 28rpx;
	padding: 120rpx 32rpx;
	&.empty {
		color: #bbb;
	}
}
.list {
	display: flex;
	flex-direction: column;
	gap: 20rpx;
}
.item {
	background: #fff;
	border-radius: 16rpx;
	padding: 28rpx 24rpx 24rpx;
	box-shadow: 0 2rpx 12rpx rgba(0, 0, 0, 0.04);
}
.row1 {
	display: flex;
	justify-content: space-between;
	align-items: flex-start;
	margin-bottom: 12rpx;
	.title {
		flex: 1;
		font-size: 30rpx;
		color: #333;
		font-weight: 500;
		padding-right: 16rpx;
	}
	.amount {
		font-size: 30rpx;
		font-weight: 600;
		color: #333;
	}
}
.row2 {
	display: flex;
	justify-content: space-between;
	align-items: center;
	font-size: 24rpx;
	margin-bottom: 10rpx;
	.time {
		color: #666;
		font-variant-numeric: tabular-nums;
	}
	.pay {
		color: #999;
	}
}
.row3 {
	display: flex;
	justify-content: space-between;
	align-items: center;
	padding-top: 8rpx;
	border-top: 1rpx solid #f0f0f0;
	.no {
		font-size: 22rpx;
		color: #bbb;
		flex: 1;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.arrow {
		color: #ccc;
		font-size: 32rpx;
		margin-left: 12rpx;
	}
}
</style>
