<template>
	<view class="center-page">
		<!-- 用户信息：未登录跳登录，已登录跳编辑资料 -->
		<view class="user-header" @click="goUserArea">
			<image class="avatar" :src="avatarDisplayUrl" mode="aspectFill" />
			<view class="user-info">
				<text class="nickname">{{ userInfo.nickName || '点击登录' }}</text>
				<text class="user-no" v-if="hasToken && (userInfo.userNo || userInfo.id)">{{ memberNoLabel }}</text>
				<text class="tip">{{ hasToken ? '点击编辑头像和昵称' : '登录后享受更多服务' }}</text>
			</view>
			<text class="arrow">›</text>
		</view>

		<!-- 出示会员码：弹层内为服务端签发的短时动态令牌，收银端原样提交扣款接口 -->
		<view
			class="member-code-card"
			v-if="hasToken"
			@click="openMemberQrPopup"
		>
			<text class="icon">▣</text>
			<view class="member-code-main">
				<text class="title">出示会员码</text>
				<text class="sub">向店员出示 · 点击展开二维码</text>
			</view>
			<text class="code-preview">{{ memberCodeDisplay }}</text>
			<text class="arrow">›</text>
		</view>

		<!-- 余额卡片 -->
		<view class="balance-card" v-if="hasToken" @click="goRecharge">
			<text class="balance-label">余额</text>
			<text class="balance-amount">¥{{ balance }}</text>
			<text class="recharge-tip">充值 ›</text>
		</view>

		<!-- 功能入口 -->
		<view class="menu-section">
			<view class="menu-item" @click="goOrders">
				<text class="icon">📋</text>
				<text>我的订单</text>
				<text class="arrow">›</text>
			</view>
			<view class="menu-item" @click="goAddress">
				<text class="icon">📍</text>
				<text>收货地址</text>
				<text class="arrow">›</text>
			</view>
			<view class="menu-item" v-if="hasToken" @click="goConsumption">
				<text class="icon">🧾</text>
				<text>消费记录</text>
				<text class="arrow">›</text>
			</view>
		</view>

		<view class="menu-section" v-if="showRiderEntry">
			<view class="section-title">骑手</view>
			<view class="menu-item" @click="goRider">
				<text class="icon">🏍️</text>
				<text>骑手入驻</text>
				<text class="arrow">›</text>
			</view>
			<view class="menu-item" v-if="isRider" @click="goRiderOrders">
				<text class="icon">📦</text>
				<text>骑手订单大厅</text>
				<text class="arrow">›</text>
			</view>
			<view class="menu-item" v-if="isRider" @click="goRiderStatistics">
				<text class="icon">📊</text>
				<text>骑手订单统计</text>
				<text class="arrow">›</text>
			</view>
		</view>

		<view class="menu-section" v-if="hasToken && approvedMerchant">
			<view class="section-title">门店核销</view>
			<view class="menu-item" @click="goMerchantOrders">
				<text class="icon">📦</text>
				<text>商户订单列表</text>
				<text class="arrow">›</text>
			</view>
			<view class="menu-item" @click="goMerchantStatistics">
				<text class="icon">📊</text>
				<text>商户订单统计</text>
				<text class="arrow">›</text>
			</view>
			<view class="menu-item" @click="goMerchantPickupScan">
				<text class="icon">📷</text>
				<text>自提扫码核销</text>
				<text class="arrow">›</text>
			</view>
		</view>

		<!-- 会员码二维码弹层 -->
		<view class="qr-mask" v-if="showMemberQrPopup" @click="closeMemberQrPopup">
			<view class="qr-panel" @click.stop>
				<text class="qr-panel-title">会员码</text>
				<text class="qr-panel-tip">{{ memberQrTip }}</text>
				<view
					class="qr-canvas-wrap"
					:style="{ width: qrCanvasCssPx + 'px', height: qrCanvasCssPx + 'px' }"
				>
					<canvas
						class="member-qr-canvas"
						canvas-id="memberQrCanvas"
						id="memberQrCanvas"
						:style="{ width: qrCanvasCssPx + 'px', height: qrCanvasCssPx + 'px' }"
					/>
					<view v-if="memberQrLoading" class="qr-loading-mask">
						<view class="qr-loading-spinner" />
						<text class="qr-loading-text">正在生成二维码…</text>
					</view>
				</view>
				<text class="qr-panel-code">{{ memberCodeDisplay }}</text>
				<view class="qr-close-btn" @click="closeMemberQrPopup">关闭</view>
			</view>
		</view>
	</view>
</template>

<script>
import UQRCode from 'uqrcodejs'
import { resolveImageUrl } from '@/utils/image.js'
import { getUserInfo, getMemberPayQrToken } from '@/api/user.js'
import { getFeatures } from '@/api/common.js'
import { fetchMerchantMe, clearMerchantStorage, isApprovedMerchant } from '@/utils/merchant.js'

export default {
	data() {
		return {
			userInfo: {},
			hasToken: false,
			isRider: false,
			showRiderEntry: true,
			approvedMerchant: false,
			balance: '0.00',
			showMemberQrPopup: false,
			memberQrToken: '',
			memberQrLoading: false,
			memberQrTip: '请对准扫描设备',
			memberQrRefreshTimer: null,
			/** 与 uQRCode qr.size 一致，使用 px 避免各端 rpx 与绘制尺寸不一致 */
			qrCanvasCssPx: 220
		}
	},
	computed: {
		memberNoLabel() {
			const u = this.userInfo || {}
			if (u.userNo) return '会员编号 ' + String(u.userNo).trim()
			if (u.id != null && String(u.id).trim() !== '') return '会员 id ' + String(u.id).trim()
			return ''
		},
		avatarDisplayUrl() {
			return resolveImageUrl(this.userInfo.avatarUrl) || '/static/placeholder.png'
		},
		memberCodeDisplay() {
			const u = this.userInfo || {}
			const n = u.userNo
			if (n !== undefined && n !== null && String(n).trim() !== '') {
				const s = String(n).replace(/\s/g, '')
				return s.replace(/(.{4})/g, '$1 ').trim()
			}
			if (u.id != null && String(u.id).trim() !== '') return 'id ' + String(u.id).trim()
			return ''
		},
	},
	onShow() {
		this.hasToken = !!uni.getStorageSync('token')
		this.isRider = !!uni.getStorageSync('riderId')
		this.loadFeatureSwitch()
		if (!this.hasToken) clearMerchantStorage()
		// 先读缓存快速展示，有 token 时从接口拉取最新数据（含昵称头像）
		this.userInfo = uni.getStorageSync('userInfo') || {}
		this.balance = (parseFloat(this.userInfo.balance) || 0).toFixed(2)
		if (this.hasToken) {
			this.approvedMerchant = isApprovedMerchant()
			this.loadUserInfo()
			fetchMerchantMe().then(() => {
				this.approvedMerchant = isApprovedMerchant()
			})
		} else {
			this.approvedMerchant = false
		}
	},
	onUnload() {
		this.closeMemberQrPopup()
	},
	methods: {
		async loadFeatureSwitch() {
			try {
				const features = await getFeatures()
				this.showRiderEntry = features?.showRider !== false
			} catch (e) {
				// 接口异常时默认展示，避免误伤线上入口
				this.showRiderEntry = true
			}
		},
		async loadUserInfo() {
			try {
				const u = await getUserInfo()
				if (u) {
					this.userInfo = { ...this.userInfo, ...u }
					this.balance = (parseFloat(u.balance) || 0).toFixed(2)
					uni.setStorageSync('userInfo', this.userInfo)
				}
			} catch (e) {}
		},
		goUserArea() {
			if (!this.hasToken) {
				uni.navigateTo({ url: '/pages/user/login' })
			} else {
				uni.navigateTo({ url: '/pages/user/profile' })
			}
		},
		goRecharge() {
			uni.navigateTo({ url: '/pages/user/recharge' })
		},
		goOrders() {
			uni.navigateTo({ url: '/pages/order/list' })
		},
		goAddress() {
			uni.navigateTo({ url: '/pages/user/address/list' })
		},
		goConsumption() {
			if (!this.hasToken) {
				uni.navigateTo({ url: '/pages/user/login' })
				return
			}
			uni.navigateTo({ url: '/pages/user/consumption-list' })
		},
		goRider() {
			uni.navigateTo({ url: '/pages/rider/register' })
		},
		goRiderOrders() {
			uni.navigateTo({ url: '/pages/rider/orders' })
		},
		goRiderStatistics() {
			uni.navigateTo({ url: '/pages/rider/statistics' })
		},
		goMerchantOrders() {
			uni.navigateTo({ url: '/pages/merchant/orders' })
		},
		goMerchantStatistics() {
			uni.navigateTo({ url: '/pages/merchant/statistics' })
		},
		goMerchantPickupScan() {
			uni.navigateTo({ url: '/pages/merchant/orders' })
		},
		openMemberQrPopup() {
			if (!this.hasToken) return
			this.memberQrLoading = true
			this.showMemberQrPopup = true
			this.refreshMemberQrTokenAndPaint(true)
		},
		closeMemberQrPopup() {
			this.showMemberQrPopup = false
			this.memberQrLoading = false
			if (this.memberQrRefreshTimer) {
				clearInterval(this.memberQrRefreshTimer)
				this.memberQrRefreshTimer = null
			}
		},
		async refreshMemberQrTokenAndPaint(initial) {
			if (!this.showMemberQrPopup || !this.hasToken) return
			this.memberQrLoading = true
			try {
				const r = await getMemberPayQrToken()
				const token = r && (r.token || r)
				if (!token || typeof token !== 'string') {
					throw new Error('无令牌')
				}
				const ttlSec = r && r.expiresInSec != null ? Number(r.expiresInSec) : 180
				this.memberQrToken = token
				const timeDesc = ttlSec >= 60 ? Math.round(ttlSec / 60) + ' 分钟' : Math.max(1, Math.round(ttlSec)) + ' 秒'
				this.memberQrTip = '请对准扫描设备（动态码约 ' + timeDesc + ' 内有效，将自动刷新）'
				this.$nextTick(() => {
					setTimeout(() => this.paintMemberQrCanvas(), 50)
				})
				if (initial) {
					if (this.memberQrRefreshTimer) clearInterval(this.memberQrRefreshTimer)
					const every = Math.max(45000, Math.min(120000, Math.floor((ttlSec * 1000) / 2)))
					this.memberQrRefreshTimer = setInterval(() => {
						if (this.showMemberQrPopup) this.refreshMemberQrTokenAndPaint(false)
					}, every)
				}
			} catch (e) {
				this.memberQrLoading = false
				if (initial) {
					this.showMemberQrPopup = false
					uni.showToast({ title: (e && e.msg) || '获取会员码失败', icon: 'none' })
				}
			}
		},
		async paintMemberQrCanvas() {
			const text = this.memberQrToken
			if (!text) {
				this.memberQrLoading = false
				return
			}
			const size = this.qrCanvasCssPx
			try {
				const qr = new UQRCode()
				qr.data = text
				qr.size = size
				// 留白区过小易被硬件解码器误判为 1D 条码而读出乱码；适当 margin 提高 QR 识别率
				qr.margin = 6
				qr.make()
				const ctx = uni.createCanvasContext('memberQrCanvas', this)
				qr.canvasContext = ctx
				await qr.drawCanvas()
				this.memberQrLoading = false
			} catch (e) {
				console.error(e)
				this.memberQrLoading = false
				uni.showToast({ title: '二维码生成失败', icon: 'none' })
			}
		}
	}
}
</script>

<style lang="scss" scoped>
.center-page {
	min-height: 100vh;
	background: #f5f5f5;
}
.member-code-card {
	display: flex;
	align-items: center;
	background: #fff;
	margin: 24rpx 24rpx 0;
	padding: 28rpx 32rpx;
	border-radius: 16rpx;
	box-shadow: 0 2rpx 12rpx rgba(0, 0, 0, 0.04);
	.icon {
		font-size: 40rpx;
		margin-right: 20rpx;
		color: #FF6B35;
	}
	.member-code-main {
		flex: 1;
		display: flex;
		flex-direction: column;
		.title {
			font-size: 30rpx;
			font-weight: 600;
			color: #333;
		}
		.sub {
			font-size: 24rpx;
			color: #999;
			margin-top: 6rpx;
		}
	}
	.code-preview {
		font-size: 26rpx;
		color: #666;
		font-family: ui-monospace, monospace;
		margin-right: 12rpx;
		max-width: 240rpx;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.arrow {
		color: #ccc;
		font-size: 36rpx;
	}
}
.qr-mask {
	position: fixed;
	left: 0;
	right: 0;
	top: 0;
	bottom: 0;
	background: rgba(0, 0, 0, 0.55);
	z-index: 999;
	display: flex;
	align-items: center;
	justify-content: center;
	padding: 48rpx;
	box-sizing: border-box;
}
.qr-panel {
	width: 100%;
	max-width: 600rpx;
	background: #fff;
	border-radius: 24rpx;
	padding: 40rpx 32rpx 36rpx;
	display: flex;
	flex-direction: column;
	align-items: center;
	box-shadow: 0 8rpx 40rpx rgba(0, 0, 0, 0.12);
}
.qr-panel-title {
	font-size: 34rpx;
	font-weight: bold;
	color: #333;
}
.qr-panel-tip {
	font-size: 24rpx;
	color: #999;
	margin-top: 12rpx;
	margin-bottom: 24rpx;
}
.qr-canvas-wrap {
	position: relative;
	margin: 0 auto;
}
.member-qr-canvas {
	display: block;
	background: #fff;
}
.qr-loading-mask {
	position: absolute;
	left: 0;
	top: 0;
	right: 0;
	bottom: 0;
	background: rgba(255, 255, 255, 0.96);
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	border-radius: 12rpx;
}
.qr-loading-spinner {
	width: 56rpx;
	height: 56rpx;
	border: 5rpx solid #eee;
	border-top-color: #ff6b35;
	border-radius: 50%;
	animation: member-qr-spin 0.85s linear infinite;
}
.qr-loading-text {
	margin-top: 20rpx;
	font-size: 24rpx;
	color: #999;
}
@keyframes member-qr-spin {
	to {
		transform: rotate(360deg);
	}
}
.qr-panel-code {
	margin-top: 28rpx;
	font-size: 30rpx;
	color: #333;
	letter-spacing: 4rpx;
	font-family: ui-monospace, monospace;
	text-align: center;
	word-break: break-all;
}
.qr-close-btn {
	margin-top: 36rpx;
	width: 100%;
	text-align: center;
	padding: 22rpx 0;
	border-radius: 999rpx;
	background: #f5f5f5;
	color: #666;
	font-size: 28rpx;
}
.balance-card {
	display: flex;
	align-items: center;
	background: #fff;
	margin: 24rpx;
	padding: 32rpx;
	border-radius: 16rpx;
	box-shadow: 0 2rpx 12rpx rgba(0,0,0,0.04);
	.balance-label { font-size: 28rpx; color: #666; margin-right: 16rpx; }
	.balance-amount { flex: 1; font-size: 36rpx; font-weight: bold; color: #FF6B35; }
	.recharge-tip { font-size: 26rpx; color: #FF6B35; }
}
.user-header {
	display: flex;
	align-items: center;
	padding: 48rpx 32rpx;
	background: linear-gradient(135deg, #FF6B35 0%, #FFB347 100%);
	.avatar {
		width: 120rpx;
		height: 120rpx;
		border-radius: 60rpx;
		background: #fff;
		margin-right: 24rpx;
	}
	.user-info {
		flex: 1;
		display: flex;
		flex-direction: column;
		.nickname {
			font-size: 36rpx;
			font-weight: bold;
			color: #fff;
		}
		.user-no {
			font-size: 24rpx;
			color: rgba(255,255,255,0.92);
			margin-top: 6rpx;
			letter-spacing: 1rpx;
		}
		.tip {
			font-size: 24rpx;
			color: rgba(255,255,255,0.8);
			margin-top: 8rpx;
		}
	}
	.arrow {
		color: rgba(255,255,255,0.8);
		font-size: 40rpx;
	}
}
.menu-section {
	background: #fff;
	margin-top: 24rpx;
	padding: 0 32rpx;
	border-radius: 16rpx;
	margin-left: 24rpx;
	margin-right: 24rpx;
	.section-title {
		font-size: 28rpx;
		color: #999;
		padding: 24rpx 0 16rpx;
	}
	.menu-item {
		display: flex;
		align-items: center;
		padding: 28rpx 0;
		border-bottom: 1rpx solid #f5f5f5;
		font-size: 30rpx;
		&:last-child { border-bottom: none; }
		.icon {
			font-size: 40rpx;
			margin-right: 24rpx;
		}
		.arrow {
			margin-left: auto;
			color: #999;
			font-size: 36rpx;
		}
	}
}
</style>
