/**
 * 存储适配器：DB 优先，未配置则用 JSON 文件
 */
const db = require('./db')
const { nowChinaDateTime } = require('./lib/datetime')
const { formatUserNo, parseUserNoSuffix, AUTO_MIN_SUFFIX } = require('./user-no')
const fs = require('fs')
const path = require('path')

const STORE_FILE = path.join(__dirname, 'data', 'store.json')
const defaultStore = {
	users: {}, addresses: {}, stores: [], categories: [], goods: [], carts: {}, orders: {}, riders: [], merchantApplications: [], userCompanies: [],
	rechargeOrders: {},
	settings: {
		banners: [],
		notices: [],
		merchant: { name: '', address: '', phone: '', deliveryFee: 3 },
		adminList: [{ id: 'admin', password: 'admin123' }],
		showRider: true,
		showHomeShortcuts: true
	},
	orderId: 1, cartId: 1, storeId: 2, categoryId: 10, userCompanyId: 1,
	userNoSeq: 0
}
let store = JSON.parse(JSON.stringify(defaultStore))
let saveTimer = null

function loadFile() {
	if (!fs.existsSync(STORE_FILE)) return
	try {
		const loaded = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'))
		Object.keys(loaded).forEach(k => { if (loaded[k] !== undefined) store[k] = loaded[k] })
	} catch (e) {}
}
function saveFile() {
	if (saveTimer) clearTimeout(saveTimer)
	saveTimer = setTimeout(() => {
		try {
			const dir = path.dirname(STORE_FILE)
			if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
			fs.writeFileSync(STORE_FILE, JSON.stringify(store, null, 2), 'utf8')
		} catch (e) {}
	}, 300)
}
/** 店铺等关键数据立即落盘，避免 debounce 期间或其它进程读到旧文件 */
function saveFileSyncNow() {
	if (saveTimer) {
		clearTimeout(saveTimer)
		saveTimer = null
	}
	try {
		const dir = path.dirname(STORE_FILE)
		if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
		fs.writeFileSync(STORE_FILE, JSON.stringify(store, null, 2), 'utf8')
	} catch (e) {}
}
loadFile()

const useDb = () => db.useDb()

/** 管理端可据此提示：file 时数据在 data/store.json，Navicat 看不到 */
function getStorageBackend() {
	return useDb() ? 'mysql' : 'file'
}

async function getUser(uid) {
	if (useDb()) return db.getUser(uid)
	return Promise.resolve(store.users[uid] || null)
}
function allocateNextUserNoJson() {
	let maxZwf = AUTO_MIN_SUFFIX - 1
	for (const u of Object.values(store.users || {})) {
		const s = parseUserNoSuffix(u.userNo)
		if (s != null) maxZwf = Math.max(maxZwf, s)
	}
	if (!store.userNoSeq || store.userNoSeq <= maxZwf) store.userNoSeq = maxZwf + 1
	if (store.userNoSeq < AUTO_MIN_SUFFIX) store.userNoSeq = AUTO_MIN_SUFFIX
	const no = formatUserNo(store.userNoSeq)
	store.userNoSeq++
	return no
}
async function getUserByUserNo(no) {
	if (!no) return null
	const key = String(no).trim()
	if (useDb()) return db.getUserByUserNo(key)
	const keyU = key.toUpperCase()
	for (const u of Object.values(store.users || {})) {
		if (String(u.userNo || '').trim().toUpperCase() === keyU) return u
	}
	const suf = parseUserNoSuffix(key)
	if (suf != null && suf >= 0 && suf <= 9999999) {
		for (const u of Object.values(store.users || {})) {
			const us = parseUserNoSuffix(String(u.userNo || '').trim())
			if (us === suf) return u
		}
	}
	return null
}
async function getUserByOpenidOrId(key) {
	if (!key) return null
	const k = String(key).trim()
	if (useDb()) return db.getUserByOpenidOrId(k)
	for (const u of Object.values(store.users || {})) {
		if (String(u.id || '') === k || String(u.openid || '') === k) return u
	}
	return null
}
async function getOrCreateUser(uid, defaults = {}) {
	if (useDb()) {
		let u = await db.getUser(uid)
		if (!u) u = await db.saveUser({ id: uid, openid: uid, ...defaults })
		return u
	}
	let u = store.users[uid]
	if (!u) {
		const userNo = allocateNextUserNoJson()
		u = { id: uid, userNo, nickName: '用户', avatarUrl: '', balance: 0, ...defaults }
		store.users[uid] = u
		saveFile()
	} else if (!u.userNo || !String(u.userNo).trim()) {
		u.userNo = allocateNextUserNoJson()
		saveFile()
	}
	return u
}
async function saveUser(user) {
	if (useDb()) return db.saveUser(user)
	const prev = store.users[user.id] || {}
	const merged = { ...prev, ...user }
	if (!merged.userNo || !String(merged.userNo).trim()) merged.userNo = allocateNextUserNoJson()
	store.users[user.id] = merged
	saveFile()
	return store.users[user.id]
}
async function updateUser(uid, updates) {
	if (useDb()) return db.updateUser(uid, updates)
	const u = store.users[uid]
	if (u) { Object.assign(u, updates); saveFile(); return u }
	return null
}
async function deductUserBalanceIfEnough(userId, amount) {
	const amt = parseFloat(amount)
	if (!(amt > 0)) return { ok: false, reason: 'invalid_amount' }
	if (useDb()) return db.deductUserBalanceIfEnough(userId, amt)
	const u = store.users[userId]
	if (!u) return { ok: false, reason: 'no_user', balance: 0 }
	const bal = parseFloat(u.balance) || 0
	if (bal + 1e-9 < amt) return { ok: false, reason: 'insufficient', balance: bal }
	u.balance = (bal - amt).toFixed(2)
	saveFileSyncNow()
	return { ok: true, balance: parseFloat(u.balance) }
}
async function creditUserBalance(userId, amount) {
	const amt = parseFloat(amount)
	if (!(amt > 0)) return { ok: false, reason: 'invalid_amount', balance: 0 }
	if (useDb()) return db.creditUserBalance(userId, amt)
	const u = store.users[userId]
	if (!u) return { ok: false, reason: 'no_user', balance: 0 }
	u.balance = ((parseFloat(u.balance) || 0) + amt).toFixed(2)
	saveFileSyncNow()
	return { ok: true, balance: parseFloat(u.balance) }
}
async function getAllUsers() {
	if (useDb()) return db.getAllUsers()
	return Promise.resolve(store.users)
}
async function backfillMissingUserNos() {
	if (useDb()) return db.backfillMissingUserNos()
	let changed = false
	for (const id of Object.keys(store.users || {})) {
		const u = store.users[id]
		if (!u.userNo || !String(u.userNo).trim()) {
			u.userNo = allocateNextUserNoJson()
			changed = true
		}
	}
	if (changed) saveFileSyncNow()
}

async function getAddresses(uid) {
	if (useDb()) return db.getAddressesByUser(uid)
	return Promise.resolve(Object.values(store.addresses).filter(a => a.userId === uid))
}
async function getAddress(id) {
	if (useDb()) return db.getAddress(id)
	return Promise.resolve(store.addresses[id] || null)
}
async function saveAddress(addr) {
	if (useDb()) return db.saveAddress(addr)
	store.addresses[addr.id] = addr
	saveFile()
	return addr
}
async function delAddress(id) {
	if (useDb()) return db.delAddress(id)
	delete store.addresses[id]
	saveFile()
}

function fileStoreVisible(s) {
	if (!s || typeof s !== 'object') return true
	return !(s.visible === false || s.visible === 0 || s.visible === '0' || String(s.visible).toLowerCase() === 'false')
}
async function getStores() {
	if (useDb()) return db.getStores()
	return Promise.resolve((store.stores || []).map((s) => ({ ...s, visible: fileStoreVisible(s) })))
}
async function getStore(id) {
	if (useDb()) return db.getStore(id)
	const s = (store.stores || []).find((x) => x.id == id) || null
	return s ? { ...s, visible: fileStoreVisible(s) } : null
}
async function getStoresBySpeakerSn(sn) {
	const k = String(sn || '').trim().toUpperCase().slice(0, 64)
	if (!k) return []
	if (useDb()) return db.getStoresBySpeakerSn(k)
	return (store.stores || []).filter((s) => {
		const sn0 = String(s.speakerSn || '').trim().toUpperCase().slice(0, 64)
		return sn0 && sn0 === k
	})
}
async function getStoresByPosDeviceSn(sn) {
	const k = String(sn || '').trim().toUpperCase().slice(0, 64)
	if (!k) return []
	if (useDb()) return db.getStoresByPosDeviceSn(k)
	return (store.stores || []).filter((s) => {
		const sn0 = String(s.posDeviceSn || '').trim().toUpperCase().slice(0, 64)
		return sn0 && sn0 === k
	})
}
async function saveStoreData(data) {
	if (useDb()) return db.saveStore(data)
	if (data.id) {
		const i = store.stores.findIndex(s => s.id == data.id)
		if (i >= 0) {
			let vis = store.stores[i].visible !== false && store.stores[i].visible !== 0 && store.stores[i].visible !== '0'
			if (Object.prototype.hasOwnProperty.call(data, 'visible')) {
				vis = !(data.visible === false || data.visible === 0 || data.visible === '0' || String(data.visible).toLowerCase() === 'false')
			}
			store.stores[i] = { ...store.stores[i], ...data, discount: 100, visible: !!vis }
			saveFileSyncNow()
			return store.stores[i]
		}
		return null
	}
	const sid = 's' + (store.storeId || Date.now())
	const payBalance = data.payBalance === false || data.payBalance === 0 || data.payBalance === '0' ? false : true
	const payWechat = data.payWechat === false || data.payWechat === 0 || data.payWechat === '0' ? false : true
	const row = {
		...data,
		id: sid,
		name: data.name || '',
		address: data.address || '',
		phone: data.phone || '',
		image: data.image || '',
		deliveryFee: data.deliveryFee != null ? data.deliveryFee : 3,
		discount: 100,
		speakerSn: String(data.speakerSn == null ? '' : data.speakerSn).trim().slice(0, 64),
		posDeviceSn: String(data.posDeviceSn == null ? '' : data.posDeviceSn).trim().slice(0, 64),
		payBalance,
		payWechat,
		visible: !(data.visible === false || data.visible === 0 || data.visible === '0' || String(data.visible).toLowerCase() === 'false')
	}
	store.stores.push(row)
	store.storeId = (store.storeId || 1) + 1
	saveFileSyncNow()
	return row
}
async function delStore(id) {
	if (useDb()) return db.delStore(id)
	store.stores = store.stores.filter(s => s.id != id)
	store.categories = store.categories.filter(c => c.storeId != id)
	store.goods = store.goods.filter(g => g.storeId != id)
	saveFile()
}

async function getCategories(storeId) {
	if (useDb()) return db.getCategories(storeId)
	let list = store.categories || []
	if (storeId) list = list.filter(c => c.storeId == storeId)
	return Promise.resolve(list)
}
async function saveCategory(c) {
	if (useDb()) return db.saveCategory(c)
	if (c.id) {
		const x = store.categories.find(cat => cat.id == c.id)
		if (x) { x.name = c.name; x.storeId = c.storeId }
	} else {
		store.categoryId = (store.categoryId || 9) + 1
		store.categories.push({ id: store.categoryId, storeId: c.storeId, name: c.name })
	}
	saveFile()
}
async function delCategory(id) {
	if (useDb()) return db.delCategory(id)
	store.categories = store.categories.filter(c => c.id != id)
	saveFile()
}

async function getGoods(storeId, categoryId, opts) {
	if (useDb()) return db.getGoods(storeId, categoryId, opts || {})
	let list = store.goods || []
	if (storeId) list = list.filter(g => g.storeId == storeId)
	if (categoryId) list = list.filter(g => g.categoryId == categoryId)
	if (!(opts && opts.includeHidden)) {
		list = list.filter(g => g.visible !== false && g.visible !== 0 && g.visible !== '0')
	}
	return Promise.resolve(list)
}
async function getGood(id) {
	if (useDb()) return db.getGood(id)
	const g = (store.goods || []).find(x => x.id == id) || null
	if (!g) return null
	const visible = !(g.visible === false || g.visible === 0 || g.visible === '0')
	return { ...g, visible }
}
async function saveGood(g) {
	if (useDb()) return db.saveGood(g)
	const vis = !(g.visible === false || g.visible === 0 || g.visible === '0' || String(g.visible).toLowerCase() === 'false')
	if (g.id) {
		const i = store.goods.findIndex(x => x.id == g.id)
		if (i >= 0) {
			const merged = { ...store.goods[i], ...g }
			if (Object.prototype.hasOwnProperty.call(g, 'visible')) merged.visible = vis
			else merged.visible = !(store.goods[i].visible === false || store.goods[i].visible === 0 || store.goods[i].visible === '0')
			store.goods[i] = merged
		}
	} else {
		const id = (store.goods.length ? Math.max(...store.goods.map(x => x.id)) : 0) + 1
		store.goods.push({ ...g, id, sales: g.sales || 0, visible: vis })
	}
	saveFile()
}
async function delGood(id) {
	if (useDb()) return db.delGood(id)
	store.goods = store.goods.filter(g => g.id != id)
	saveFile()
}

async function getCart(uid) {
	if (useDb()) {
		const rows = await db.getCartByUser(uid)
		return rows.map(r => ({ ...r, checked: true }))
	}
	const rows = (store.carts[uid] || []).map(c => ({ ...c, checked: true }))
	return Promise.resolve(rows.filter((c) => {
		const g = (store.goods || []).find((x) => String(x.id) === String(c.goodsId))
		if (!g) return true
		return !(g.visible === false || g.visible === 0 || g.visible === '0')
	}))
}
async function addOrUpdateCart(uid, item) {
	if (useDb()) {
		await db.saveCartItem(item)
		return item
	}
	if (!store.carts[uid]) store.carts[uid] = []
	const exist = store.carts[uid].find(c => c.goodsId == item.goodsId && c.spec === (item.spec || ''))
	if (exist) { exist.num = item.num; saveFile(); return exist }
	store.carts[uid].push(item)
	saveFile()
	return item
}
async function clearUserCart(uid) {
	if (useDb()) return db.clearUserCart(uid)
	store.carts[uid] = []
	saveFile()
}
async function updateCartNum(uid, cartId, num) {
	if (useDb()) {
		// cart update - we'd need an update method. For now carts store full item, we can update via saveCartItem with new num
		const rows = await db.getCartByUser(uid)
		const item = rows.find(r => r.id == cartId)
		if (item) { item.num = num; await db.saveCartItem(item) }
		return
	}
	const item = store.carts[uid]?.find(c => c.id == cartId)
	if (item) { item.num = num; saveFile() }
}
async function delCartItem(uid, cartId) {
	if (useDb()) return db.delCartItem(cartId)
	if (store.carts[uid]) store.carts[uid] = store.carts[uid].filter(c => c.id != cartId)
	saveFile()
}
async function nextCartId() {
	if (useDb()) return 'c' + (await db.nextSeq('cartId'))
	return 'c' + (store.cartId++)
}
async function nextOrderId() {
	if (useDb()) return 'ord' + (await db.nextSeq('orderId'))
	return 'ord' + (store.orderId++)
}

async function getOrdersByUser(uid, status) {
	if (useDb()) return db.getOrdersByUser(uid, status)
	let list = Object.values(store.orders || {}).filter(o => o.userId === uid)
	if (status === 'pending') list = list.filter(o => ['paid', 'delivering'].includes(o.status))
	else if (status === 'done') list = list.filter(o => o.status === 'done')
	return list.reverse()
}
async function getOrder(id) {
	if (useDb()) return db.getOrder(id)
	return Promise.resolve(store.orders[id] || null)
}
async function getOrderByOrderNo(orderNo) {
	if (useDb()) return db.getOrderByOrderNo(orderNo)
	const list = Object.values(store.orders || {})
	return Promise.resolve(list.find(o => o.orderNo === orderNo) || null)
}
async function saveOrder(order) {
	if (useDb()) return db.saveOrder(order)
	store.orders[order.id] = order
	saveFile()
}
async function updateOrder(id, updates) {
	if (useDb()) return db.updateOrderStatus(id, updates)
	const o = store.orders[id]
	if (o) { Object.assign(o, updates); saveFile() }
}
async function getAllOrders() {
	if (useDb()) return db.getAllOrders()
	return Promise.resolve(Object.values(store.orders || {}))
}

async function getRiders() {
	if (useDb()) return db.getRiders()
	return Promise.resolve(store.riders || [])
}
async function saveRider(r) {
	if (useDb()) return db.saveRider(r)
	store.riders.push(r)
	saveFile()
	return r
}
async function updateRider(id, updates) {
	if (useDb()) return db.updateRider(id, updates)
	const r = store.riders.find(x => x.id === id)
	if (r) { Object.assign(r, updates); saveFile() }
}

async function getUserCompanies() {
	if (useDb()) return db.getUserCompanies()
	const list = store.userCompanies || []
	return Promise.resolve(list.slice().sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))))
}
async function getUserCompany(id) {
	if (useDb()) return db.getUserCompany(id)
	return Promise.resolve((store.userCompanies || []).find(c => String(c.id) === String(id)) || null)
}
async function saveUserCompany(c) {
	if (useDb()) return db.saveUserCompany(c)
	if (!store.userCompanies) store.userCompanies = []
	if (c.id) {
		const i = store.userCompanies.findIndex(x => String(x.id) === String(c.id))
		if (i >= 0) {
			store.userCompanies[i] = { ...store.userCompanies[i], ...c }
			saveFile()
			return store.userCompanies[i]
		}
	}
	const id = c.id ? String(c.id) : ('cp' + (store.userCompanyId || Date.now()))
	store.userCompanyId = (store.userCompanyId || 1) + 1
	const row = { id, name: c.name || '', storeId: c.storeId || null, discount: c.discount != null ? c.discount : 100, createdAt: c.createdAt || nowChinaDateTime() }
	store.userCompanies.push(row)
	saveFile()
	return row
}
async function delUserCompany(id) {
	if (useDb()) return db.delUserCompany(id)
	store.userCompanies = (store.userCompanies || []).filter(c => String(c.id) !== String(id))
	Object.keys(store.users || {}).forEach((uid) => {
		if (String(store.users[uid]?.companyId || '') === String(id)) store.users[uid].companyId = null
	})
	saveFile()
}

async function getMerchantApplications() {
	if (useDb()) return db.getMerchantApplications()
	const list = store.merchantApplications || []
	return Promise.resolve(list.slice().sort((a, b) => (b.createTime || '').localeCompare(a.createTime || '')))
}
async function getMerchantApplication(id) {
	if (useDb()) return db.getMerchantApplication(id)
	return Promise.resolve((store.merchantApplications || []).find(a => a.id === id) || null)
}
async function getMerchantApplicationsByUserId(userId) {
	if (useDb()) return db.getMerchantApplicationsByUserId(userId)
	if (!userId) return Promise.resolve([])
	const list = (store.merchantApplications || []).filter(a => String(a.userId || '') === String(userId))
	return Promise.resolve(list.slice().sort((a, b) => (b.createTime || '').localeCompare(a.createTime || '')))
}
async function saveMerchantApplication(m) {
	if (useDb()) return db.saveMerchantApplication(m)
	if (!store.merchantApplications) store.merchantApplications = []
	store.merchantApplications.push(m)
	saveFile()
	return m
}
async function updateMerchantApplication(id, updates) {
	if (useDb()) return db.updateMerchantApplication(id, updates)
	const i = (store.merchantApplications || []).findIndex(a => a.id === id)
	if (i >= 0) {
		store.merchantApplications[i] = { ...store.merchantApplications[i], ...updates }
		saveFile()
	}
}

async function getSettings() {
	if (useDb()) return db.getSettings()
	const s = store.settings || defaultStore.settings
	return Promise.resolve({
		...defaultStore.settings,
		...s,
		showRider: s?.showRider !== undefined ? !!s.showRider : true,
		showHomeShortcuts: s?.showHomeShortcuts !== undefined ? !!s.showHomeShortcuts : true
	})
}
async function saveSettings(s) {
	if (useDb()) return db.saveSettings(s)
	store.settings = { ...store.settings, ...s }
	saveFile()
}

async function saveRechargeOrder(ro) {
	if (useDb()) return db.saveRechargeOrder(ro)
	if (!store.rechargeOrders) store.rechargeOrders = {}
	store.rechargeOrders[ro.orderNo] = ro
	saveFile()
	return ro
}
async function getRechargeOrderByNo(orderNo) {
	if (useDb()) return db.getRechargeOrderByNo(orderNo)
	return Promise.resolve((store.rechargeOrders || {})[orderNo] || null)
}
async function updateRechargeOrder(orderNo, updates) {
	if (useDb()) return db.updateRechargeOrder(orderNo, updates)
	const ro = (store.rechargeOrders || {})[orderNo]
	if (ro) { Object.assign(ro, updates); saveFile(); return ro }
	return null
}
async function markRechargeOrderPaidIfPending(orderNo) {
	if (useDb()) return db.markRechargeOrderPaidIfPending(orderNo)
	const ro = (store.rechargeOrders || {})[orderNo]
	if (!ro || ro.status !== 'pending') return false
	ro.status = 'paid'
	saveFile()
	return true
}
async function getRechargeOrdersByUser(userId) {
	if (!userId) return []
	if (useDb()) return db.getRechargeOrdersByUser(userId)
	const list = Object.values(store.rechargeOrders || {}).filter((r) => String(r.userId) === String(userId))
	return list.sort((a, b) => String(b.orderNo || '').localeCompare(String(a.orderNo || '')))
}

module.exports = { useDb, getStorageBackend, getUser, getUserByUserNo, getUserByOpenidOrId, getOrCreateUser, saveUser, updateUser, deductUserBalanceIfEnough, creditUserBalance, getAllUsers, backfillMissingUserNos, getAddresses, getAddress, saveAddress, delAddress, getStores, getStore, getStoresBySpeakerSn, getStoresByPosDeviceSn, saveStoreData, delStore, getCategories, saveCategory, delCategory, getGoods, getGood, saveGood, delGood, getCart, addOrUpdateCart, clearUserCart, updateCartNum, delCartItem, nextCartId, nextOrderId, getOrdersByUser, getOrder, getOrderByOrderNo, saveOrder, updateOrder, getAllOrders, getRiders, saveRider, updateRider, getUserCompanies, getUserCompany, saveUserCompany, delUserCompany, getMerchantApplications, getMerchantApplication, getMerchantApplicationsByUserId, saveMerchantApplication, updateMerchantApplication, getSettings, saveSettings, saveRechargeOrder, getRechargeOrderByNo, updateRechargeOrder, markRechargeOrderPaidIfPending, getRechargeOrdersByUser }
