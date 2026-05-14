<template>
	<view class="page">
		<view v-if="loading" class="state">加载中…</view>
		<view v-else-if="!list.length" class="state empty">暂无余额明细</view>
		<view v-else class="list">
			<view class="item" v-for="(row, i) in list" :key="row.bizKey || row.orderNo || i" @click="goDetail(row)">
				<view class="row1">
					<text class="title">{{ row.title }}</text>
					<text class="amount" :class="{ deduct: row.amountSign === '-' }">{{ row.amountSign }}¥{{ formatMoney(row.amount) }}</text>
				</view>
				<view class="row2">
					<text class="status" :class="row.status">{{ statusText(row.status) }}</text>
					<text class="no">{{ row.orderNo || '—' }}</text>
				</view>
				<view class="row3" v-if="row.validUntil || row.createTime || row.createdAt">
					<text class="meta" v-if="row.validUntil">有效期至 {{ row.validUntil }}</text>
					<text class="meta" v-else>{{ formatCreatedDisplay(row) }}</text>
				</view>
			</view>
		</view>
	</view>
</template>

<script>
import { getRechargeList, getConsumptionList } from '@/api/user.js'
import { pickRecordConsumptionInstant, formatCreatedDisplay, parseToDate } from '@/utils/datetime.js'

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
		formatCreatedDisplay,
		formatMoney(v) {
			const n = parseFloat(v)
			if (!Number.isFinite(n)) return '0.00'
			return n.toFixed(2)
		},
		statusText(s) {
			if (s === 'paid') return '已到账'
			if (s === 'balance_paid') return '余额扣款'
			if (s === 'pending') return '待支付'
			return s || '—'
		},
		toTs(v) {
			const s = String(v || '').trim()
			if (!s) return 0
			if (/^\d+$/.test(s)) return Number(s)
			return Date.parse(s.replace(/-/g, '/')) || 0
		},
		async loadList() {
			this.loading = true
			try {
				const [rechargeRows, consumptionRows] = await Promise.all([
					getRechargeList(),
					getConsumptionList()
				])
				const recharge = (Array.isArray(rechargeRows) ? rechargeRows : []).map((row) => ({
					...row,
					bizKey: `rch_${row.orderNo || row.id || Math.random()}`,
					title: '余额充值',
					amountSign: '+',
					_sortTs: (() => {
						const d = parseToDate(row.createdAt) || parseToDate(row.createTime)
						return d ? d.getTime() : this.toTs(row.createTime || row.validUntil)
					})()
				}))
				const deduction = (Array.isArray(consumptionRows) ? consumptionRows : [])
					.filter((row) => String(row?.payType || '').trim().toLowerCase() === 'balance')
					.flatMap((row) => {
						const sortBase = (() => {
							const d = pickRecordConsumptionInstant(row)
							return d ? d.getTime() : this.toTs(row.createTime)
						})()
						const refunded = parseFloat(row.refundedAmount) || 0
						const consume = {
							...row,
							bizKey: `ord_${row.orderNo || row.id || Math.random()}`,
							title: `余额消费${row.storeName ? ` · ${row.storeName}` : ''}`,
							amount: row.total,
							amountSign: '-',
							status: 'balance_paid',
							_sortTs: sortBase
						}
						if (!(refunded > 0.004)) return [consume]
						const refundLine = {
							...row,
							bizKey: `rfd_${row.orderNo || row.id || Math.random()}`,
							title: `订单退款${row.storeName ? ` · ${row.storeName}` : ''}`,
							amount: refunded.toFixed(2),
							amountSign: '+',
							status: 'paid',
							_sortTs: sortBase + 1
						}
						return [refundLine, consume]
					})
				this.list = recharge.concat(deduction).sort((a, b) => (b._sortTs || 0) - (a._sortTs || 0))
			} catch (e) {
				this.list = []
			} finally {
				this.loading = false
			}
		},
		goDetail(row) {
			if (!row?.id) return
			if (row.amountSign !== '-' && !String(row.bizKey || '').startsWith('rfd_')) return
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
	padding: 28rpx 24rpx;
	box-shadow: 0 2rpx 12rpx rgba(0, 0, 0, 0.04);
}
.row1 {
	display: flex;
	justify-content: space-between;
	align-items: center;
	margin-bottom: 12rpx;
	.title {
		font-size: 30rpx;
		color: #333;
		font-weight: 500;
	}
	.amount {
		font-size: 32rpx;
		font-weight: 600;
		color: #FF6B35;
		&.deduct {
			color: #f56c6c;
		}
	}
}
.row2 {
	display: flex;
	justify-content: space-between;
	align-items: center;
	font-size: 24rpx;
	color: #999;
	.status {
		&.paid {
			color: #67c23a;
		}
		&.pending {
			color: #e6a23c;
		}
	}
	.no {
		max-width: 420rpx;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
}
.row3 {
	margin-top: 8rpx;
	.meta {
		font-size: 22rpx;
		color: #bbb;
	}
}
</style>
