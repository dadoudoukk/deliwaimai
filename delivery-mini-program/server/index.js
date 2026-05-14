/**
 * 外卖小程序后端 API
 * 运行: node index.js 或 npm start
 * 端口: 3000
 */
const express = require('express')
const cors = require('cors')
const fs = require('fs')
const path = require('path')
const app = express()

app.use(cors())
app.use(express.json({ limit: '10mb' }))
app.use('/uploads', express.static(path.join(__dirname, 'uploads')))
// 管理后台页面（优先匹配，确保 /admin 可访问）
app.get(['/admin', '/admin/'], (req, res) => {
	res.sendFile(path.join(__dirname, 'admin', 'index.html'))
})
app.use('/admin', express.static(path.join(__dirname, 'admin')))

// 内存存储（生产环境请替换为数据库）
const store = {
	users: {},
	addresses: {},
	categories: [
		{ id: 1, name: '热销' },
		{ id: 2, name: '主食' },
		{ id: 3, name: '小吃' },
		{ id: 4, name: '饮品' }
	],
	goods: [
		{ id: 1, categoryId: 1, name: '招牌牛肉饭', desc: '精选牛肉', price: 28, activityPrice: 25, sales: 999, image: '', spec: '大份' },
		{ id: 2, categoryId: 1, name: '鸡排饭', desc: '酥脆鸡排', price: 22, activityPrice: '', sales: 666, image: '', spec: '' },
		{ id: 3, categoryId: 2, name: '蛋炒饭', desc: '家常味道', price: 15, activityPrice: '', sales: 333, image: '', spec: '' },
		{ id: 4, categoryId: 4, name: '珍珠奶茶', desc: '经典奶茶', price: 12, activityPrice: 10, sales: 888, image: '', spec: '大/中/小' }
	],
	carts: {},
	orders: {},
	riders: [],
	settings: {
		banners: [],
		homeEntries: [
			{ id: 'store', text: '店铺', icon: '', emoji: '🍔', url: '/pages/store/list', openType: 'switchTab' },
			{ id: 'order', text: '我的订单', icon: '', emoji: '📋', url: '/pages/order/list', openType: 'navigateTo' }
		],
		merchant: { name: '', address: '', phone: '' },
		adminList: [{ id: 'admin', password: 'admin123' }]
	},
	orderId: 1,
	cartId: 1
}

// 生成订单号
const genOrderNo = () => 'ORD' + Date.now() + Math.random().toString(36).slice(2, 8)

// 统一响应
const resOk = (data) => ({ code: 0, msg: 'success', data })
const resErr = (msg) => ({ code: -1, msg })

// 管理后台账号（支持多个管理员）
const adminTokens = new Set()
const getAdminList = () => {
	if (!store.settings.adminList || !store.settings.adminList.length) {
		return [{ id: 'admin', password: 'admin123' }]
	}
	return store.settings.adminList
}
const findAdmin = (username, password) => getAdminList().find(a => a.id === username && a.password === password)

// 管理后台登录
app.post('/api/admin/login', (req, res) => {
	const { username, password } = req.body || {}
	const admin = findAdmin(username, password)
	if (admin) {
		const token = 'admin_' + Date.now() + '_' + Math.random().toString(36).slice(2)
		adminTokens.add(token)
		res.json(resOk({ token, username }))
	} else {
		res.json(resErr('账号或密码错误'))
	}
})

// 管理后台登出
app.post('/api/admin/logout', (req, res) => {
	const token = req.headers.authorization?.replace('Bearer ', '')
	if (token) adminTokens.delete(token)
	res.json(resOk(null))
})

// 管理后台修改密码
app.post('/api/admin/changePassword', (req, res) => {
	const { username, oldPassword, newPassword } = req.body || {}
	const list = getAdminList()
	if (!store.settings.adminList) store.settings.adminList = list
	const admin = store.settings.adminList.find(a => a.id === username)
	if (!admin) return res.json(resErr('账号不存在'))
	if (admin.password !== oldPassword) return res.json(resErr('原密码错误'))
	if (!newPassword || newPassword.length < 6) return res.json(resErr('新密码至少6位'))
	admin.password = newPassword
	res.json(resOk(null))
})

// 管理后台上传图片（需登录）
app.post('/api/admin/upload', (req, res) => {
	const { base64 } = req.body
	if (!base64) return res.json(resErr('无图片'))
	const dir = path.join(__dirname, 'uploads')
	if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
	const ext = base64.match(/data:image\/(\w+);/)?.[1] || 'png'
	const name = 'img_' + Date.now() + '.' + ext
	const filePath = path.join(dir, name)
	const buf = Buffer.from(base64.replace(/^data:image\/\w+;base64,/, ''), 'base64')
	fs.writeFileSync(filePath, buf)
	res.json(resOk(buildUploadUrl(req, name)))
})

// 构建上传文件完整 URL（Host 无端口时补上，避免 404）
const PORT = 3000
const buildUploadUrl = (req, name) => {
	const host = req.get('host') || 'localhost:3000'
	const hasPort = host.includes(':')
	const base = hasPort ? `${req.protocol}://${host}` : `${req.protocol}://${host}:${PORT}`
	return `${base}/uploads/${name}`
}

// 管理后台接口鉴权中间件（login/logout 除外）
const adminAuth = (req, res, next) => {
	const token = req.headers.authorization?.replace('Bearer ', '')
	if (!token || !adminTokens.has(token)) {
		return res.status(401).json({ code: 401, msg: '请先登录' })
	}
	next()
}
app.use((req, res, next) => {
	if (req.path.startsWith('/api/admin') && !req.path.endsWith('/login') && !req.path.endsWith('/logout')) {
		return adminAuth(req, res, next)
	}
	next()
})

// 上传图片（base64）
app.post('/api/upload', (req, res) => {
	const { base64 } = req.body
	if (!base64) return res.json(resErr('无图片'))
	const dir = path.join(__dirname, 'uploads')
	if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
	const ext = base64.match(/data:image\/(\w+);/)?.[1] || 'png'
	const name = 'img_' + Date.now() + '.' + ext
	const filePath = path.join(dir, name)
	const buf = Buffer.from(base64.replace(/^data:image\/\w+;base64,/, ''), 'base64')
	fs.writeFileSync(filePath, buf)
	res.json(resOk(buildUploadUrl(req, name)))
})

// ========== 公共 ==========
app.get('/api/common/banners', (req, res) => {
	const banners = store.settings.banners || []
	res.json(resOk(banners))
})
app.get('/api/common/homeEntries', (req, res) => {
	const homeEntries = store.settings.homeEntries || []
	res.json(resOk(homeEntries))
})

// ========== 用户 ==========
app.post('/api/user/login', (req, res) => {
	const { nickName, avatarUrl } = req.body || {}
	const user = { id: 'u' + Date.now(), nickName: nickName || '用户', avatarUrl: avatarUrl || '' }
	store.users[user.id] = user
	res.json(resOk({ token: 'tk_' + user.id, user }))
})

app.get('/api/user/info', (req, res) => {
	const auth = req.headers.authorization || ''
	const uid = (auth.replace('Bearer ', '').replace('tk_', '') || 'u1')
	const user = store.users[uid] || { id: uid, nickName: '用户', avatarUrl: '' }
	res.json(resOk(user))
})
app.post('/api/user/update', (req, res) => {
	const auth = req.headers.authorization || ''
	const uid = auth.replace('Bearer ', '').replace('tk_', '').trim()
	if (!uid) return res.json(resErr('请先登录'))
	let user = store.users[uid]
	if (!user) {
		user = { id: uid, nickName: '用户', avatarUrl: '' }
		store.users[uid] = user
	}
	const { nickName, avatarUrl } = req.body || {}
	if (nickName !== undefined) user.nickName = nickName
	if (avatarUrl !== undefined) user.avatarUrl = avatarUrl
	res.json(resOk(user))
})

app.get('/api/user/address/list', (req, res) => {
	const list = Object.values(store.addresses).filter(a => a.userId === 'u1')
	res.json(resOk(list))
})

app.post('/api/user/address/save', (req, res) => {
	const { id, contact, phone, address } = req.body
	const item = { id: id || 'addr' + Date.now(), userId: 'u1', contact, phone, address }
	store.addresses[item.id] = item
	res.json(resOk(item))
})

app.post('/api/user/address/del', (req, res) => {
	const { id } = req.body
	delete store.addresses[id]
	res.json(resOk(null))
})

app.get('/api/user/address/detail', (req, res) => {
	const { id } = req.query
	res.json(resOk(store.addresses[id] || null))
})

// ========== 商品 ==========
app.get('/api/goods/category/list', (req, res) => {
	res.json(resOk(store.categories))
})

app.get('/api/goods/list', (req, res) => {
	const { categoryId } = req.query
	let list = store.goods
	if (categoryId) {
		list = list.filter(g => g.categoryId == categoryId)
	}
	res.json(resOk(list))
})

app.get('/api/goods/detail', (req, res) => {
	const { id } = req.query
	const item = store.goods.find(g => g.id == id)
	res.json(resOk(item || null))
})

// ========== 购物车 ==========
app.get('/api/cart/list', (req, res) => {
	const list = (store.carts['u1'] || []).map((c, i) => ({ ...c, checked: true }))
	res.json(resOk(list))
})

app.post('/api/cart/add', (req, res) => {
	const { goodsId, num = 1, spec } = req.body
	const goods = store.goods.find(g => g.id == goodsId)
	if (!goods) return res.json(resErr('商品不存在'))
	if (!store.carts['u1']) store.carts['u1'] = []
	const exist = store.carts['u1'].find(c => c.goodsId == goodsId && c.spec === (spec || ''))
	if (exist) {
		exist.num += num
		res.json(resOk(exist))
	} else {
		const item = { id: 'c' + store.cartId++, userId: 'u1', goodsId, num, spec: spec || '', ...goods }
		store.carts['u1'].push(item)
		res.json(resOk(item))
	}
})

app.post('/api/cart/update', (req, res) => {
	const { cartId, num } = req.body
	const item = store.carts['u1']?.find(c => c.id == cartId)
	if (item) item.num = num
	res.json(resOk(null))
})

app.post('/api/cart/del', (req, res) => {
	const { cartId } = req.body
	if (store.carts['u1']) store.carts['u1'] = store.carts['u1'].filter(c => c.id != cartId)
	res.json(resOk(null))
})

// ========== 订单 ==========
app.get('/api/order/list', (req, res) => {
	const { status } = req.query
	let list = Object.values(store.orders).filter(o => o.userId === 'u1')
	if (status === 'pending') list = list.filter(o => o.status === 'paid' || o.status === 'delivering')
	if (status === 'done') list = list.filter(o => o.status === 'done')
	res.json(resOk(list.reverse()))
})

app.get('/api/order/detail', (req, res) => {
	const { id } = req.query
	res.json(resOk(store.orders[id] || null))
})

app.post('/api/order/create', (req, res) => {
	const { addressId, cartIds, items } = req.body
	const addr = store.addresses[addressId]
	if (!addr) return res.json(resErr('请选择收货地址'))
	let goods = []
	if (items && items.length) {
		goods = items.map(i => {
			const g = store.goods.find(x => x.id == i.goodsId) || i
			return { ...g, num: i.num || 1, spec: i.spec || '' }
		})
	} else {
		const ids = Array.isArray(cartIds) ? cartIds : (cartIds ? String(cartIds).split(',') : [])
		const carts = (store.carts['u1'] || []).filter(c => !ids.length || ids.includes(String(c.id)))
		if (!carts.length) return res.json(resErr('请选择商品'))
		goods = carts.map(c => ({ ...c, image: c.image || '' }))
		store.carts['u1'] = store.carts['u1'].filter(c => !ids.length || !ids.includes(String(c.id)))
	}
	const total = goods.reduce((s, c) => s + (c.price || 0) * (c.num || 1), 0).toFixed(2)
	const order = {
		id: 'ord' + store.orderId++,
		orderNo: genOrderNo(),
		userId: 'u1',
		address: addr,
		goods,
		total,
		status: 'paid',
		createTime: new Date().toISOString().slice(0, 19).replace('T', ' '),
		riderId: null,
		riderName: null
	}
	store.orders[order.id] = order
	res.json(resOk(order))
})

app.post('/api/order/confirm', (req, res) => {
	const { id } = req.body
	const order = store.orders[id]
	if (order) order.status = 'done'
	res.json(resOk(null))
})

// ========== 骑手 ==========
app.post('/api/rider/register', (req, res) => {
	const { name, phone } = req.body
	const rider = { id: 'r' + Date.now(), name, phone, status: 'pending' }
	store.riders.push(rider)
	res.json(resOk(rider))
})

app.get('/api/rider/orders', (req, res) => {
	const { status } = req.query
	let list = Object.values(store.orders).filter(o => o.status === 'paid' || o.status === 'delivering' || o.status === 'done')
	if (status === 'delivering') list = list.filter(o => o.status === 'delivering')
	if (status === 'done') list = list.filter(o => o.status === 'done')
	list = list.map(o => ({ ...o, statusText: { paid: '待接单', delivering: '配送中', done: '已完成' }[o.status] }))
	res.json(resOk(list.reverse()))
})

app.post('/api/rider/accept', (req, res) => {
	const { orderId, riderId, riderName } = req.body
	const order = store.orders[orderId]
	if (order) {
		order.status = 'delivering'
		if (riderId) order.riderId = riderId
		if (riderName) order.riderName = riderName
	}
	res.json(resOk(null))
})

app.post('/api/rider/complete', (req, res) => {
	const { orderId } = req.body
	const order = store.orders[orderId]
	if (order) order.status = 'done'
	res.json(resOk(null))
})

app.get('/api/rider/statistics', (req, res) => {
	const { startDate, endDate } = req.query
	let list = Object.values(store.orders).filter(o => o.status === 'done')
	res.json(resOk({
		count: list.length,
		amount: list.reduce((s, o) => s + parseFloat(o.total), 0).toFixed(2),
		list
	}))
})

// ========== 商家 ==========
app.post('/api/merchant/register', (req, res) => {
	const { name, phone, address } = req.body || {}
	const merchant = { id: 'm' + Date.now(), name: name || '商户', phone: phone || '', address: address || '', status: 'pending' }
	if (!store.merchants) store.merchants = []
	store.merchants.push(merchant)
	res.json(resOk(merchant))
})
app.get('/api/merchant/orders', (req, res) => {
	const { status } = req.query
	const statusMap = { paid: '待确认', delivering: '配送中', done: '已完成' }
	let list = Object.values(store.orders).map(o => ({ ...o, statusText: statusMap[o.status] || o.status }))
	if (status === 'pending') list = list.filter(o => o.status === 'paid')
	if (status === 'done') list = list.filter(o => o.status === 'done')
	res.json(resOk(list.reverse()))
})

app.post('/api/merchant/order/confirm', (req, res) => {
	const { orderId } = req.body
	const order = store.orders[orderId]
	if (order) order.status = 'delivering'
	res.json(resOk(null))
})

app.get('/api/merchant/statistics/today', (req, res) => {
	const today = new Date().toISOString().slice(0, 10)
	const list = Object.values(store.orders).filter(o => o.createTime?.startsWith?.(today) || o.status)
	res.json(resOk({ count: list.length, amount: list.reduce((s, o) => s + parseFloat(o.total || 0), 0).toFixed(2) }))
})

app.get('/api/merchant/statistics', (req, res) => {
	let list = Object.values(store.orders)
	const total = list.reduce((s, o) => s + parseFloat(o.total || 0), 0).toFixed(2)
	res.json(resOk({ count: list.length, amount: total, list: list.reverse() }))
})

// ========== 管理后台 ==========
app.get('/api/admin/category/list', (req, res) => res.json(resOk(store.categories)))
app.post('/api/admin/category/save', (req, res) => {
	const { id, name } = req.body
	if (id) {
		const c = store.categories.find(x => x.id == id)
		if (c) c.name = name
	} else {
		store.categories.push({ id: store.categories.length + 1, name })
	}
	res.json(resOk(null))
})
app.post('/api/admin/category/del', (req, res) => {
	const { id } = req.body
	store.categories = store.categories.filter(c => c.id != id)
	res.json(resOk(null))
})

app.get('/api/admin/goods/detail', (req, res) => {
	const { id } = req.query
	const item = store.goods.find(g => g.id == id)
	res.json(resOk(item || {}))
})
app.post('/api/admin/goods/save', (req, res) => {
	const data = req.body
	if (data.id) {
		const idx = store.goods.findIndex(g => g.id == data.id)
		if (idx >= 0) store.goods[idx] = { ...store.goods[idx], ...data }
	} else {
		const maxId = store.goods.length ? Math.max(...store.goods.map(g => g.id)) : 0
		store.goods.push({ ...data, id: maxId + 1, sales: data.sales || 0 })
	}
	res.json(resOk(null))
})
app.post('/api/admin/goods/del', (req, res) => {
	const { id } = req.body
	store.goods = store.goods.filter(g => g.id != id)
	res.json(resOk(null))
})

app.get('/api/admin/rider/list', (req, res) => res.json(resOk(store.riders)))
app.post('/api/admin/rider/approve', (req, res) => {
	const { id } = req.body
	const r = store.riders.find(x => x.id === id)
	if (r) r.status = 'approved'
	res.json(resOk(null))
})
app.post('/api/admin/rider/reject', (req, res) => {
	const { id } = req.body
	const r = store.riders.find(x => x.id === id)
	if (r) r.status = 'rejected'
	res.json(resOk(null))
})

app.get('/api/admin/order/list', (req, res) => {
	const { status, startDate, endDate, riderId } = req.query
	const statusMap = { paid: '待确认', delivering: '配送中', done: '已完成' }
	let list = Object.values(store.orders).map(o => {
		const rider = store.riders.find(r => r.id === o.riderId)
		return { ...o, statusText: statusMap[o.status] || o.status, userName: '用户', riderName: o.riderName || (rider ? rider.name : '-') }
	})
	if (status) list = list.filter(o => o.status === status)
	if (startDate) list = list.filter(o => (o.createTime || '').slice(0, 10) >= startDate)
	if (endDate) list = list.filter(o => (o.createTime || '').slice(0, 10) <= endDate)
	if (riderId) list = list.filter(o => o.riderId === riderId)
	const count = list.length
	const amount = list.reduce((s, o) => s + parseFloat(o.total || 0), 0).toFixed(2)
	res.json(resOk({ list: list.reverse(), count, amount }))
})
app.post('/api/admin/order/confirm', (req, res) => {
	const { orderId } = req.body
	const order = store.orders[orderId]
	if (order) order.status = 'delivering'
	res.json(resOk(null))
})
app.post('/api/admin/order/assignRider', (req, res) => {
	const { orderId, riderId } = req.body
	const order = store.orders[orderId]
	const rider = store.riders.find(r => r.id === riderId)
	if (order && rider) {
		order.riderId = riderId
		order.riderName = rider.name
	}
	res.json(resOk(null))
})

app.get('/api/admin/user/list', (req, res) => {
	const users = Object.values(store.users).length ? Object.values(store.users) : [{ id: 'u1', nickName: '默认用户', avatarUrl: '' }]
	const list = users.map(u => ({
		...u,
		orderCount: Object.values(store.orders).filter(o => o.userId === u.id).length,
		orderAmount: Object.values(store.orders).filter(o => o.userId === u.id).reduce((s, o) => s + parseFloat(o.total || 0), 0).toFixed(2)
	}))
	res.json(resOk(list))
})

app.get('/api/admin/settings', (req, res) => res.json(resOk(store.settings)))
app.post('/api/admin/settings/save', (req, res) => {
	const { banners, homeEntries, merchant, adminList } = req.body
	if (banners) store.settings.banners = banners
	if (Array.isArray(homeEntries)) {
		store.settings.homeEntries = homeEntries
	}
	if (merchant) store.settings.merchant = { ...store.settings.merchant, ...merchant }
	if (adminList && Array.isArray(adminList)) {
		const filtered = adminList.filter(a => a && a.id && a.password)
		if (filtered.length) store.settings.adminList = filtered
	}
	res.json(resOk(null))
})

// 启动
app.listen(PORT, () => {
	console.log(`外卖 API 服务已启动: http://localhost:${PORT}`)
	console.log(`管理后台: http://localhost:${PORT}/admin`)
})
