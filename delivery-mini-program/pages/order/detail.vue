<template>
	<view class="order-detail-page">
		<view class="status-bar">
			<text class="status">{{ statusText }}</text>
		</view>
		<view v-if="isDetail && orderDetailLoading" class="detail-loading"><text>订单加载中…</text></view>
		<view v-if="isDetail && orderDetailError" class="detail-error">{{ orderDetailError }}</view>
		<!-- 自提/配送选择 -->
		<view class="pickup-section" v-if="!isDetail">
			<view class="section-title">取餐方式</view>
			<view class="pickup-options">
				<view v-if="showRiderEntry" class="pickup-item" :class="{ active: pickupType === 'delivery' }" @click="pickupType = 'delivery'">
					<text class="icon">🚚</text>
					<text>配送</text>
					<text class="fee" v-if="deliveryFee > 0">配送费 ¥{{ deliveryFee }}</text>
				</view>
				<view class="pickup-item" :class="{ active: pickupType === 'pickup' }" @click="pickupType = 'pickup'">
					<text class="icon">🏪</text>
					<text>自提</text>
					<text class="fee">免配送费</text>
				</view>
			</view>
		</view>
		<view class="addr-card" v-if="address && (pickupType === 'delivery' || isDetail)" @click="!isDetail && pickupType === 'delivery' && goChooseAddress()">
			<text class="contact">{{ address.contact }} {{ address.phone }}</text>
			<text class="addr">{{ address.address }}</text>
			<text v-if="!isDetail && pickupType === 'delivery'" class="change-tip">点击更换地址 ›</text>
		</view>
		<view v-else-if="!isDetail && pickupType === 'delivery'" class="addr-card addr-empty" @click="goChooseAddress">
			<text class="change-tip">+ 请添加收货地址</text>
		</view>
		<view class="addr-card" v-else-if="pickupType === 'pickup' && !isDetail">
			<text class="contact">{{ storeInfo.name || '到店自提' }} {{ storeInfo.phone || '' }}</text>
			<text class="addr">{{ storeInfo.address || '请到商家地址取餐（商家需在后台完善店铺信息）' }}</text>
		</view>
		<view class="goods-list">
			<view class="goods-item" v-for="(item, gIdx) in goods" :key="item.id != null ? 'g' + item.id : 'gi' + gIdx">
				<image :src="getGoodsImage(item.image)" class="goods-img" />
				<view class="goods-info">
					<text class="name">{{ item.name }}</text>
					<text class="spec" v-if="item.spec">{{ item.spec }}</text>
					<view class="price-row">
						<text class="price">¥{{ item.price }}</text>
						<text class="num">x{{ item.num }}</text>
					</view>
				</view>
			</view>
		</view>
		<view class="total-row" v-if="!isDetail && pickupType === 'delivery' && deliveryFee > 0">
			<text>商品小计：¥{{ goodsTotal }}</text>
		</view>
		<view class="total-row" v-if="!isDetail && canUseStoreDiscount && storeDiscount < 99.99">
			<text>公司折扣 {{ storeDiscount }}%（仅商品标价合计，配送费不打折）</text>
		</view>
		<view class="total-row" v-if="!isDetail && !canUseStoreDiscount && discountHint">
			<text>{{ discountHint }}</text>
		</view>
		<view class="total-row" v-if="!isDetail && pickupType === 'delivery' && deliveryFee > 0">
			<text>配送费：¥{{ deliveryFee }}</text>
		</view>
		<view class="total-row">
			<text>合计：</text>
			<text class="price">¥{{ total }}</text>
		</view>
		<view class="pickup-qr-card" v-if="showPickupQrBlock">
			<text class="section-title">到店取餐码</text>
			<text class="pickup-qr-tip">到店后请向店员出示下方二维码，店员在「商家订单」页点击「扫码核销」扫描</text>
			<image
				v-if="pickupQrSrc"
				:key="'pq_' + orderId + '_' + _pickupQrSeq"
				:src="pickupQrSrc"
				class="pickup-qr-img"
				mode="aspectFit"
				:show-menu-by-longpress="true"
				@error="onPickupQrImageError"
			/>
			<view v-else-if="pickupQrLoading" class="pickup-qr-loading"><text>取餐码加载中…</text></view>
			<view v-else class="pickup-qr-fail">
				<text class="fail-text">取餐码未能显示，请检查网络或稍后重试</text>
				<button class="retry-btn" size="mini" @click="loadOrderDetail">刷新取餐码</button>
			</view>
		</view>
		<!-- 支付方式 -->
		<view class="pay-section" v-if="!isDetail">
			<view class="section-title">支付方式</view>
			<view class="pay-options">
				<view
					v-if="storePayBalance"
					class="pay-item"
					:class="{ active: payType === 'balance' }"
					@click="payType = 'balance'"
				>
					<text class="icon">💰</text>
					<text>余额支付</text>
					<text class="balance-tip">余额 ¥{{ userBalance }}</text>
				</view>
				<view
					v-if="storePayWechat"
					class="pay-item"
					:class="{ active: payType === 'online' }"
					@click="payType = 'online'"
				>
					<text class="icon">💳</text>
					<text>在线支付</text>
				</view>
			</view>
		</view>
		<view class="submit-bar" v-if="!isDetail && (type === 'cart' || type === 'buy')">
			<button class="submit-btn" @click="submitOrder">提交订单</button>
		</view>
		<view class="submit-bar" v-if="isDetail && status === 'pending'">
			<button class="submit-btn" @click="doPay">去支付</button>
		</view>
	</view>
</template>

<script>
import {
	getOrderDetail,
	getOrderPickupQrcode,
	getOrderPickupQrcodeFileRequestUrl,
	createOrder,
	payOrder,
	forcePaidOrder
} from '@/api/order.js'
import { getAddressList, getUserInfo, getUserDiscountContext } from '@/api/user.js'
import { getCartList } from '@/api/cart.js'
import { getGoodsDetail } from '@/api/goods.js'
import { getDeliveryFee, getFeatures } from '@/api/common.js'
import { getStoreDetail } from '@/api/store.js'
import { resolveImageUrl, resolvePickupQrFileUrl } from '@/utils/image.js'

export default {
	data() {
		return {
			type: '',
			orderId: '',
			cartIds: '',
			address: null,
			addressList: [],
			goods: [],
			goodsTotal: '0.00',
			total: '0.00',
			deliveryFee: 0,
			showRiderEntry: true,
			pickupType: 'delivery',
			payType: 'online',
			storePayBalance: true,
			storePayWechat: true,
			/** 下单页生效的折扣百分比（来自公司入驻）：100 原价，80 八折 */
			storeDiscount: 100,
			/** 是否应用公司折扣（与 /user/discount-context 一致） */
			canUseStoreDiscount: false,
			discountHint: '',
			userBalance: '0.00',
			status: '',
			storeId: '',
			storeInfo: {},
			isDetail: false,
			pickupQrSrc: '',
			pickupQrLoading: false,
			_pickupQrSeq: 0,
			_detailDebounceT: null,
			/** onLoad 已拉过详情时跳过一次 onShow，避免连续两次加载把 pickupQrSrc 清空后竞态失败 */
			_skipOneDetailShowReload: false,
			orderDetailLoading: false,
			orderDetailError: '',
			// 门店在线支付兜底：避免一直显示待支付
			_forcePaidTried: false
		}
	},
	computed: {
		showPickupQrBlock() {
			return (
				this.isDetail &&
				this.pickupType === 'pickup' &&
				(this.status === 'paid' || this.status === 'delivering')
			)
		},
		statusText() {
			const isStoreCounter =
				this.pickupType === 'store_counter' ||
				(this.goods || []).some((g) => String(g?.name || '') === '门店当面付')

			if (this.pickupType === 'pickup') {
				const map = { pending: '待支付', paid: '待取餐', delivering: '待取餐', done: '已完成' }
				return map[this.status] || (this.isDetail ? '订单详情' : '确认订单')
			}

			if (isStoreCounter) {
				const map = { pending: '待支付', paid: '已支付', delivering: '已支付', done: '已完成' }
				return map[this.status] || (this.isDetail ? '订单详情' : '确认订单')
			}
			const map = { pending: '待支付', paid: '待配送', delivering: '配送中', done: '已完成' }
			return map[this.status] || (this.isDetail ? '订单详情' : '确认订单')
		}
	},
	watch: {
		pickupType() {
			if (!this.isDetail && this.goods.length) {
				const fee = this.pickupType === 'delivery' ? this.deliveryFee : 0
				const gt = this.goods.reduce((s, i) => s + (i.price || 0) * (i.num || 1), 0)
				const d = this.discountMultiplier(this.canUseStoreDiscount ? this.storeDiscount : 100)
				this.total = (gt * d + fee).toFixed(2)
			}
		}
	},
	onLoad(options) {
		this.type = options.type || ''
		this.orderId = options.id || ''
		this.cartIds = options.cartIds || ''
		this.storeId = options.storeId || ''
		// 下单界面（cart/buy）需先登录
		if ((this.type === 'cart' || this.type === 'buy') && !uni.getStorageSync('token')) {
			uni.showToast({ title: '请先登录', icon: 'none' })
			uni.navigateTo({ url: '/pages/user/login' })
			return
		}
		if (this.orderId && !this.type) {
			this.isDetail = true
			this.pickupQrSrc = ''
			this._skipOneDetailShowReload = true
			this.loadOrderDetail()
		} else {
			this.loadCheckout()
		}
	},
	onShow() {
		const selected = uni.getStorageSync('orderSelectedAddress')
		if (selected) {
			this.address = selected
			uni.removeStorageSync('orderSelectedAddress')
		}
		// 从登录页返回后需加载下单数据（进入时未登录会跳转登录，返回后需加载）
		if (!this.isDetail && this.type && !this.goods.length && uni.getStorageSync('token')) {
			this.loadCheckout()
		}
		if (this.isDetail && this.orderId && uni.getStorageSync('token')) {
			if (this._skipOneDetailShowReload) {
				this._skipOneDetailShowReload = false
			} else {
				this.loadOrderDetail()
			}
		}
	},
	methods: {
		/** 与后端一致：100=原价，80=八折；兼容旧接口返回的系数 ≤1 */
		normalizeDiscountPercent(raw) {
			if (raw === undefined || raw === null || raw === '') return 100
			const n = typeof raw === 'number' ? raw : parseFloat(String(raw).trim())
			if (!Number.isFinite(n) || n <= 0) return 100
			if (n <= 1) return Math.min(100, Math.max(1, Math.round(n * 100)))
			if (n <= 100) return Math.round(n * 100) / 100
			return 100
		},
		discountMultiplier(percentOrRaw) {
			return this.normalizeDiscountPercent(percentOrRaw) / 100
		},
		getGoodsImage(rawUrl) {
			const u = resolveImageUrl(rawUrl || '')
			if (!u) return '/static/placeholder.png'
			if (/^https?:\/\//i.test(u) || u.startsWith('data:') || u.startsWith('/static')) return u
			// 兼容后端仅返回 /uploads/... 或 uploads/... 的场景
			return resolveImageUrl('http://localhost' + (u.startsWith('/') ? u : '/' + u))
		},
		recalcCheckoutTotal() {
			if (this.isDetail) return
			const gt = this.goods.reduce((s, i) => s + (i.price || 0) * (i.num || 1), 0)
			this.goodsTotal = gt.toFixed(2)
			const fee = this.pickupType === 'delivery' ? this.deliveryFee : 0
			const d = this.discountMultiplier(this.canUseStoreDiscount ? this.storeDiscount : 100)
			this.total = (gt * d + fee).toFixed(2)
		},
		async loadFeatureSwitch() {
			try {
				const f = await getFeatures()
				this.showRiderEntry = f?.showRider !== false
			} catch (e) {
				// 接口异常时默认展示，避免影响下单
				this.showRiderEntry = true
			}
		},
		loadOrderDetail() {
			if (this.isDetail && this.orderId) {
				clearTimeout(this._detailDebounceT)
				this._detailDebounceT = setTimeout(() => {
					this._detailDebounceT = null
					this._loadOrderDetailNow()
				}, 100)
				return
			}
			this._loadOrderDetailNow()
		},
		async _loadOrderDetailNow() {
			if (this.isDetail && !this.orderId) {
				this.orderDetailError = '缺少订单编号'
				return
			}
			if (this.isDetail && !uni.getStorageSync('token')) {
				this.orderDetailError = '请先登录后查看订单'
				return
			}
			this.orderDetailLoading = true
			this.orderDetailError = ''
			try {
				const o = await getOrderDetail(this.orderId)
				if (!o) {
					console.warn('[order-detail] 订单详情为空', this.orderId, 'raw=', o)
					this.orderDetailError = '未获取到订单数据，请下拉刷新或重新进入'
				}
				if (o) {
					this.address = o.address
					this.goods = o.goods || []
					console.log('[order-detail] 订单', this.orderId, '商品行图片字段', (this.goods || []).map((g, i) => ({
						行: i,
						id: g.id,
						goodsId: g.goodsId,
						image: g.image,
						是否有图: !!(g.image && String(g.image).trim()),
						行内字段: Object.keys(g || {})
					})))
					console.log('[order-detail] 订单', this.orderId, '取餐 pickupQrDataUrl', o.pickupQrDataUrl
						? `有, 长度=${String(o.pickupQrDataUrl).length}, 含base64=${String(o.pickupQrDataUrl).includes('base64,')}`
						: '无/空')
					console.log('[order-detail] 订单', this.orderId, '取餐 pickupQrFileUrl', o.pickupQrFileUrl || '无/空')
					this.goodsTotal = o.goodsTotal || o.total || '0.00'
					this.total = o.total || '0.00'
					this.deliveryFee = parseFloat(o.deliveryFee) || 0
					const pt = (o.pickupType != null ? String(o.pickupType) : '').toLowerCase()
					this.pickupType = pt === 'pickup' ? 'pickup' : 'delivery'
					this.status = (o.status != null ? String(o.status) : '').trim() || ''

					// 如果是门店当面付的在线支付，且后端状态还没更新到 paid，
					// 则尝试调用兜底接口 force-paid，并重新拉取详情。
					const isStoreCounter = (this.goods || []).some((g) => String(g?.name || '') === '门店当面付')
					if (
						isStoreCounter &&
						!this._forcePaidTried &&
						this.status === 'pending'
					) {
						// 1) 本地存储兜底：支付成功页会写入 storeCounterPaid_orderId
						const key = 'storeCounterPaid_' + String(this.orderId)
						const ts = uni.getStorageSync(key)
						const now = Date.now()
						const maxAge = 24 * 60 * 60 * 1000 // 24h
						if (ts && now - Number(ts) <= maxAge) {
							this.status = 'paid'
							this.pickupType = 'store_counter'
							this._forcePaidTried = true
						} else {
							// 2) 后端兜底：若后端已部署 force-paid 接口，再尝试触发一次
							this._forcePaidTried = true
							await forcePaidOrder(this.orderId).catch(() => {})
							const o2 = await getOrderDetail(this.orderId)
							if (o2) {
								this.address = o2.address
								this.goods = o2.goods || []
								this.goodsTotal = o2.goodsTotal || o2.total || '0.00'
								this.total = o2.total || '0.00'
								this.deliveryFee = parseFloat(o2.deliveryFee) || 0
								const pt2 = (o2.pickupType != null ? String(o2.pickupType) : '').toLowerCase()
								this.pickupType = pt2 === 'pickup' ? 'pickup' : 'delivery'
								this.status = (o2.status != null ? String(o2.status) : '').trim() || ''
							}
						}
					}

					await this.$nextTick()
					try {
						await this.resolvePickupQrImage(o.pickupQrDataUrl || '', o.pickupQrFileUrl || '')
					} catch (qrE) {
						console.error('[order-detail] 取餐码处理异常', this.orderId, qrE)
						const du = o.pickupQrDataUrl || ''
						if (du && String(du).includes('base64,')) this.pickupQrSrc = String(du)
					}
				}
			} catch (e) {
				console.error('[order-detail] getOrderDetail 失败', this.orderId, e)
				const msg = (e && (e.msg || e.message)) || (e && e.data && e.data.msg) || ''
				this.orderDetailError = msg ? String(msg) : '订单加载失败，请检查网络或登录状态'
			} finally {
				this.orderDetailLoading = false
			}
		},
		/**
		 * 微信端：downloadFile 在开发者工具里有时网络已完成却不回调 success，await 永不结束则一直「加载中」。
		 * 使用超时 + uni.request(arraybuffer) 写入本地文件作为兜底。
		 */
		async resolvePickupQrImage(dataUrlFromDetail, pickupQrFileUrl) {
			// 用 orderId 快照判断仍是当前单；勿再用会递增的序号与 await 组合判断是否赋值
			const oidSnap = this.orderId
			this._pickupQrSeq++
			await this.$nextTick()
			if (!this.showPickupQrBlock) {
				this.pickupQrLoading = false
				console.log('[order-detail] 取餐码区块不展示', {
					orderId: this.orderId,
					isDetail: this.isDetail,
					pickupType: this.pickupType,
					status: this.status
				})
				return
			}
			this.pickupQrLoading = true
			const stillThisOrder = () => this.orderId === oidSnap
			try {
				const du0 =
					dataUrlFromDetail && String(dataUrlFromDetail).includes('base64,') ? dataUrlFromDetail : ''
				if (du0) {
					await this.applyPickupQrFromDataUrl(du0, oidSnap)
					if (stillThisOrder() && this.pickupQrSrc) return
				}

				let fileUrl = pickupQrFileUrl || ''
				if (!fileUrl || !du0) {
					try {
						const extra = await getOrderPickupQrcode(this.orderId)
						fileUrl = fileUrl || (extra && extra.pickupQrFileUrl) || ''
						if (!du0 && extra && extra.pickupQrDataUrl) {
							await this.applyPickupQrFromDataUrl(extra.pickupQrDataUrl, oidSnap)
							if (stillThisOrder() && this.pickupQrSrc) return
						}
					} catch (e) {
						fileUrl = fileUrl || ''
					}
				}

				// #ifdef MP-WEIXIN
				try {
					const localPath = await this.fetchPickupQrPngToLocalPath()
					if (stillThisOrder() && localPath) {
						this.pickupQrSrc = localPath
						return
					}
				} catch (e) {}
				// #endif
				const rebuilt = resolvePickupQrFileUrl(this.orderId, fileUrl)
				const direct = rebuilt || (fileUrl ? resolveImageUrl(fileUrl) : '')
				if (direct && stillThisOrder()) {
					this.pickupQrSrc = direct
					return
				}
				await this.applyPickupQrFromDataUrl(dataUrlFromDetail || '', oidSnap)
			} catch (err) {
				console.error('[order-detail] resolvePickupQrImage', this.orderId, err)
				const du = dataUrlFromDetail && String(dataUrlFromDetail).includes('base64,') ? String(dataUrlFromDetail) : ''
				if (du && this.orderId === oidSnap) this.pickupQrSrc = du
			} finally {
				this.pickupQrLoading = false
				if (!this.pickupQrSrc && dataUrlFromDetail && String(dataUrlFromDetail).includes('base64,') && this.orderId === oidSnap) {
					this.pickupQrSrc = String(dataUrlFromDetail)
				}
				const s = this.pickupQrSrc
				const short = !s ? '(空)' : s.length > 120 ? s.slice(0, 120) + '…' : s
				console.log('[order-detail] 订单', this.orderId, '取餐码最终 pickupQrSrc', short, 'showBlock=', this.showPickupQrBlock)
			}
		},
		// #ifdef MP-WEIXIN
		async fetchPickupQrPngToLocalPath() {
			const url = getOrderPickupQrcodeFileRequestUrl(this.orderId)
			const token = uni.getStorageSync('token') || ''
			const header = token ? { Authorization: 'Bearer ' + token } : {}
			const toArrayBuffer = (buf) => {
				if (!buf) return null
				if (buf instanceof ArrayBuffer) return buf.byteLength ? buf : null
				if (buf.buffer instanceof ArrayBuffer && typeof buf.byteLength === 'number') {
					const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf)
					return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength)
				}
				return null
			}
			const writeBufToUserDir = async (buf) => {
				const ab = toArrayBuffer(buf)
				if (!ab || ab.byteLength < 32) throw new Error('invalid png buffer')
				const sig = new Uint8Array(ab, 0, 4)
				if (sig[0] !== 0x89 || sig[1] !== 0x50 || sig[2] !== 0x4e || sig[3] !== 0x47) {
					throw new Error('response not png')
				}
				let userPath = ''
				try {
					if (typeof wx !== 'undefined' && wx.env && wx.env.USER_DATA_PATH) {
						userPath = wx.env.USER_DATA_PATH
					}
				} catch (e) {}
				if (!userPath && typeof uni !== 'undefined' && uni.env && uni.env.USER_DATA_PATH) {
					userPath = uni.env.USER_DATA_PATH
				}
				if (!userPath) throw new Error('no USER_DATA_PATH')
				const fp = `${userPath}/pickup_qr_${this.orderId}_${Date.now()}.png`
				const fs = uni.getFileSystemManager()
				const writeOnce = (opts) =>
					new Promise((resolve, reject) => {
						fs.writeFile({ ...opts, success: resolve, fail: reject })
					})
				try {
					await writeOnce({ filePath: fp, data: ab })
				} catch (e1) {
					const toB64 =
						typeof wx !== 'undefined' && typeof wx.arrayBufferToBase64 === 'function'
							? (b) => wx.arrayBufferToBase64(b)
							: null
					if (!toB64) throw e1
					const b64 = toB64(ab)
					await writeOnce({ filePath: fp, data: b64, encoding: 'base64' })
				}
				return fp
			}
			const viaRequest = async () => {
				const buf = await new Promise((resolve, reject) => {
					uni.request({
						url,
						header,
						responseType: 'arraybuffer',
						success: (r) => {
							if (r.statusCode !== 200) {
								reject(new Error('request png status'))
								return
							}
							const raw = r.data
							if (raw instanceof ArrayBuffer && raw.byteLength) {
								resolve(raw)
								return
							}
							if (raw && raw.buffer) {
								resolve(raw)
								return
							}
							if (typeof raw === 'string' && raw.length > 32) {
								const u8 = new Uint8Array(raw.length)
								for (let i = 0; i < raw.length; i++) u8[i] = raw.charCodeAt(i) & 0xff
								resolve(u8.buffer)
								return
							}
							reject(new Error('request png empty'))
						},
						fail: reject
					})
				})
				return writeBufToUserDir(buf)
			}
			const viaDownload = () =>
				new Promise((resolve, reject) => {
					const timer = setTimeout(() => reject(new Error('downloadFile timeout')), 8000)
					uni.downloadFile({
						url,
						header,
						success: (r) => {
							clearTimeout(timer)
							const path = r.tempFilePath || r.apFilePath
							const sc = r.statusCode
							const ok =
								sc === undefined ||
								sc === null ||
								sc === 200 ||
								sc === '200'
							if (path && ok) resolve(path)
							else reject(new Error('downloadFile bad response'))
						},
						fail: (err) => {
							clearTimeout(timer)
							reject(err)
						}
					})
				})
			// 开发者工具里 arraybuffer + writeFile 偶发失败；Network 里 preview 正常时 downloadFile 往往更稳
			try {
				return await viaDownload()
			} catch (e1) {
				return await viaRequest()
			}
		},
		// #endif
		async applyPickupQrFromDataUrl(dataUrlFromDetail, oidSnap) {
			const stillThisOrder = () => this.orderId === oidSnap
			let dataUrl = dataUrlFromDetail
			if (!dataUrl || !String(dataUrl).includes('base64,')) {
				try {
					const extra = await getOrderPickupQrcode(this.orderId)
					dataUrl = (extra && extra.pickupQrDataUrl) || ''
				} catch (e) {
					dataUrl = ''
				}
			}
			if (!dataUrl) return
			const raw = String(dataUrl)
			const idx = raw.indexOf('base64,')
			if (idx < 0) return
			const base64 = raw.slice(idx + 7)
			// #ifdef MP-WEIXIN
			try {
				const fs = uni.getFileSystemManager()
				let userPath = ''
				try {
					if (typeof wx !== 'undefined' && wx.env && wx.env.USER_DATA_PATH) userPath = wx.env.USER_DATA_PATH
				} catch (e) {}
				if (!userPath && typeof uni !== 'undefined' && uni.env && uni.env.USER_DATA_PATH) {
					userPath = uni.env.USER_DATA_PATH
				}
				if (userPath && fs) {
					const filePath = `${userPath}/pickup_qr_${this.orderId}_${Date.now()}.png`
					await new Promise((resolve, reject) => {
						fs.writeFile({
							filePath,
							data: base64,
							encoding: 'base64',
							success: resolve,
							fail: reject
						})
					})
					if (stillThisOrder()) this.pickupQrSrc = filePath
					return
				}
			} catch (e) {}
			if (stillThisOrder()) this.pickupQrSrc = raw
			// #endif
			// #ifndef MP-WEIXIN
			if (stillThisOrder()) this.pickupQrSrc = raw
			// #endif
		},
		onPickupQrImageError() {
			// #ifdef MP-WEIXIN
			const oidSnap = this.orderId
			this.pickupQrSrc = ''
			this.fetchPickupQrPngToLocalPath()
				.then(async (p) => {
					if (p && this.orderId === oidSnap) {
						this.pickupQrSrc = p
						return
					}
					await this.applyPickupQrFromDataUrl('', oidSnap)
					if (this.orderId === oidSnap && !this.pickupQrSrc) {
						uni.showToast({ title: '二维码加载失败，点击刷新重试', icon: 'none' })
					}
				})
				.catch(async () => {
					await this.applyPickupQrFromDataUrl('', oidSnap)
					if (this.orderId === oidSnap && !this.pickupQrSrc) {
						uni.showToast({ title: '二维码加载失败，点击刷新重试', icon: 'none' })
					}
				})
			return
			// #endif
			this.pickupQrSrc = ''
			uni.showToast({ title: '二维码加载失败，点击刷新重试', icon: 'none' })
		},
		async loadCheckout() {
			try {
				await this.loadFeatureSwitch()
				if (!this.showRiderEntry && this.pickupType === 'delivery') this.pickupType = 'pickup'
				if (this.type === 'cart') {
					const ids = this.cartIds ? this.cartIds.split(',') : []
					const cartList = await getCartList() || []
					this.goods = ids.length ? cartList.filter(c => ids.includes(String(c.id))) : cartList
					this.storeId = this.goods[0]?.storeId || this.storeId
				} else if (this.type === 'buy' && this.orderId) {
					const g = await getGoodsDetail(this.orderId)
					this.goods = g ? [{ ...g, num: 1 }] : []
					this.storeId = this.storeId || g?.storeId || ''
				}
				const gt = this.goods.reduce((s, i) => s + (i.price || 0) * (i.num || 1), 0)
				this.goodsTotal = gt.toFixed(2)
				const df = await getDeliveryFee(this.storeId).catch(() => 0)
				this.deliveryFee = typeof df === 'number' ? df : (parseFloat(df) || 0)
				this.storeDiscount = 100
				if (this.storeId) {
					const shop = await getStoreDetail(this.storeId).catch(() => null)
					this.storeInfo = shop || {}
					const sdf = parseFloat(shop?.deliveryFee)
					if (Number.isFinite(sdf)) this.deliveryFee = sdf
					const b = shop?.payBalance
					const w = shop?.payWechat
					this.storePayBalance = b !== false && b !== 0 && b !== '0'
					this.storePayWechat = w !== false && w !== 0 && w !== '0'
					if (!this.storePayBalance && this.storePayWechat) this.payType = 'online'
					else if (this.storePayBalance && !this.storePayWechat) this.payType = 'balance'
				} else {
					this.storeInfo = {}
					this.storePayBalance = true
					this.storePayWechat = true
				}
				const addrs = await getAddressList() || []
				this.addressList = addrs
				this.address = addrs[0] || null
				const u = await getUserInfo().catch(() => null)
				this.userBalance = (parseFloat(u?.balance) || 0).toFixed(2)
				const dc = await getUserDiscountContext(this.storeId).catch(() => null)
				if (dc && dc.source === 'company' && dc.applied) {
					this.canUseStoreDiscount = true
					this.storeDiscount = this.normalizeDiscountPercent(dc.discountPercent)
					this.discountHint = ''
				} else if (dc) {
					this.canUseStoreDiscount = false
					this.storeDiscount = 100
					this.discountHint = dc.hint || ''
				} else {
					this.canUseStoreDiscount = false
					this.storeDiscount = 100
					this.discountHint = ''
				}
				this.recalcCheckoutTotal()
			} catch (e) {
				this.goods = []
				this.addressList = []
				this.address = null
				this.canUseStoreDiscount = false
				this.discountHint = ''
			}
		},
		goChooseAddress() {
			uni.navigateTo({ url: '/pages/user/address/list?from=order' })
		},
		async submitOrder() {
			if (!this.showRiderEntry && this.pickupType === 'delivery') {
				this.pickupType = 'pickup'
			}
			if (this.pickupType === 'delivery' && !this.address) {
				uni.showToast({ title: '请选择收货地址', icon: 'none' })
				return
			}
			if (this.isDetail) {
				uni.navigateBack()
				return
			}
			if (this.payType === 'balance' && !this.storePayBalance) {
				uni.showToast({ title: '该店铺未开启余额支付', icon: 'none' })
				return
			}
			if (this.payType === 'online' && !this.storePayWechat) {
				uni.showToast({ title: '该店铺未开启在线支付', icon: 'none' })
				return
			}
			if (this.payType === 'balance' && parseFloat(this.userBalance) < parseFloat(this.total)) {
				uni.showToast({ title: '余额不足，请充值', icon: 'none' })
				return
			}
			// #ifdef H5
			if (this.payType === 'online') {
				uni.showToast({ title: '请在微信小程序中支付', icon: 'none' })
				return
			}
			// #endif
			try {
				const fee = this.pickupType === 'delivery' ? this.deliveryFee : 0
				const gt = this.goods.reduce((s, i) => s + (i.price || 0) * (i.num || 1), 0)
				const d = this.discountMultiplier(this.canUseStoreDiscount ? this.storeDiscount : 100)
				const total = (gt * d + fee).toFixed(2)
				let data = { pickupType: this.pickupType, payType: this.payType }
				if (this.pickupType === 'delivery') data.addressId = this.address.id
				if (this.type === 'cart' && this.cartIds) {
					data.cartIds = this.cartIds.split(',')
				} else if (this.type === 'buy' && this.goods.length) {
					data.items = this.goods.map(g => ({ goodsId: g.id, num: g.num || 1, spec: g.spec || '' }))
				}
				const order = await createOrder(data)
				if (this.payType === 'online') {
					const res = await payOrder(order.id)
					const p = res && res.payParams
					if (p && p.package && p.paySign) {
						await new Promise((resolve, reject) => {
							uni.requestPayment({
								provider: 'wxpay',
								timeStamp: String(p.timeStamp || ''),
								nonceStr: String(p.nonceStr || ''),
								package: String(p.package),
								signType: p.signType || 'RSA',
								paySign: String(p.paySign),
								success: () => resolve(),
								fail: (err) => reject(err)
							})
						})
					} else if (res && res.status === 'paid' && res.payType === 'online') {
						// 未配置微信支付时后端直接记已付，无 payParams
					} else {
						uni.showToast({
							title: (res && res.msg) || '无法完成在线支付，请稍后重试或联系客服',
							icon: 'none'
						})
						return
					}
					uni.showToast({ title: '支付成功' })
				} else {
					uni.showToast({ title: '支付成功' })
				}
				uni.reLaunch({ url: '/pages/order/list' })
			} catch (e) {
				if (e.errMsg && e.errMsg.includes('cancel')) return
				uni.showToast({ title: e?.msg || e?.errMsg || '提交失败', icon: 'none' })
			}
		},
		async doPay() {
			// #ifdef H5
			uni.showToast({ title: '请在微信小程序中支付', icon: 'none' })
			return
			// #endif
			try {
				const res = await payOrder(this.orderId)
				const p = res && res.payParams
				if (p && p.package && p.paySign) {
					await new Promise((resolve, reject) => {
						uni.requestPayment({
							provider: 'wxpay',
							timeStamp: String(p.timeStamp || ''),
							nonceStr: String(p.nonceStr || ''),
							package: String(p.package),
							signType: p.signType || 'RSA',
							paySign: String(p.paySign),
							success: () => resolve(),
							fail: (err) => reject(err)
						})
					})
				} else if (res && res.status === 'paid' && res.payType === 'online') {
					// 服务端未配置微信时直接记已付
				} else {
					uni.showToast({
						title: (res && res.msg) || '无法完成在线支付，请稍后重试或联系客服',
						icon: 'none'
					})
					return
				}
				uni.showToast({ title: '支付成功' })
				this.loadOrderDetail()
			} catch (e) {
				if (e.errMsg && e.errMsg.includes('cancel')) return
				uni.showToast({ title: e?.msg || e?.errMsg || '支付失败', icon: 'none' })
			}
		}
	}
}
</script>

<style lang="scss" scoped>
.order-detail-page {
	padding-bottom: calc(140rpx + env(safe-area-inset-bottom));
}
.status-bar {
	background: #FF6B35;
	color: #fff;
	padding: 40rpx;
	margin-bottom: 20rpx;
	.status { font-size: 36rpx; font-weight: bold; }
}
.detail-loading, .detail-error {
	margin: 0 24rpx 20rpx;
	padding: 24rpx;
	border-radius: 12rpx;
	font-size: 26rpx;
}
.detail-loading {
	background: #f5f5f5;
	color: #666;
}
.detail-error {
	background: #fff3f0;
	color: #c00;
	line-height: 1.5;
}
.addr-card {
	background: #fff;
	padding: 32rpx;
	margin-bottom: 20rpx;
	.contact { display: block; font-weight: bold; }
	.addr { font-size: 26rpx; color: #666; margin-top: 8rpx; display: block; }
	.change-tip { font-size: 24rpx; color: #FF6B35; margin-top: 8rpx; display: block; }
	&.addr-empty { border: 2rpx dashed #FF6B35; }
}
.goods-list {
	background: #fff;
	padding: 24rpx;
}
.goods-item {
	display: flex;
	padding: 24rpx 0;
	border-bottom: 1rpx solid #eee;
	.goods-img {
		width: 120rpx;
		height: 120rpx;
		background: #eee;
		border-radius: 8rpx;
	}
	.goods-info {
		flex: 1;
		margin-left: 24rpx;
		.name { font-weight: bold; }
		.spec { font-size: 24rpx; color: #999; }
		.price-row { margin-top: 16rpx; }
		.price { color: #FF6B35; }
		.num { float: right; color: #999; }
	}
}
.total-row {
	background: #fff;
	padding: 24rpx;
	text-align: right;
	.price { font-size: 36rpx; font-weight: bold; color: #FF6B35; }
}
.pickup-section, .pay-section {
	background: #fff;
	padding: 24rpx;
	margin-bottom: 20rpx;
	.section-title { font-size: 28rpx; color: #666; margin-bottom: 16rpx; display: block; }
	.pickup-options, .pay-options { display: flex; gap: 24rpx; }
	.pickup-item, .pay-item {
		flex: 1;
		padding: 24rpx;
		border: 2rpx solid #eee;
		border-radius: 16rpx;
		text-align: center;
		&.active { border-color: #FF6B35; background: #fff8f5; }
		.icon { display: block; font-size: 40rpx; margin-bottom: 8rpx; }
		.fee, .balance-tip { font-size: 22rpx; color: #999; display: block; margin-top: 4rpx; }
	}
}
.pickup-qr-card {
	background: #fff;
	margin: 20rpx 0;
	padding: 32rpx;
	text-align: center;
	.section-title { font-size: 30rpx; font-weight: bold; display: block; margin-bottom: 12rpx; }
	.pickup-qr-tip { font-size: 24rpx; color: #888; display: block; margin-bottom: 24rpx; line-height: 1.5; }
	.pickup-qr-img { width: 400rpx; max-width: 100%; height: 400rpx; margin: 0 auto; display: block; }
	.pickup-qr-loading, .pickup-qr-fail {
		padding: 40rpx 0;
		font-size: 26rpx;
		color: #999;
	}
	.fail-text { display: block; margin-bottom: 20rpx; line-height: 1.5; }
	.retry-btn { background: #FF6B35; color: #fff; }
}
.submit-bar {
	position: fixed;
	bottom: 0;
	left: 0;
	right: 0;
	padding: 24rpx 32rpx;
	padding-bottom: calc(24rpx + env(safe-area-inset-bottom));
	background: #fff;
	box-shadow: 0 -4rpx 20rpx rgba(0,0,0,0.06);
	.submit-btn {
		background: #FF6B35;
		color: #fff;
		border-radius: 40rpx;
	}
}
</style>
