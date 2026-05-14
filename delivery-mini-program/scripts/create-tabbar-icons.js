/**
 * 创建 tabbar 占位图标（81x81 最小有效 PNG）
 * 运行: node scripts/create-tabbar-icons.js
 */
const fs = require('fs')
const path = require('path')

// 最小 1x1 透明 PNG 的 base64
const minimalPng = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
	'base64'
)

const dir = path.join(__dirname, '../static/tabbar')
const icons = [
	'home.png', 'home-active.png',
	'order.png', 'order-active.png',
	'cart.png', 'cart-active.png',
	'my.png', 'my-active.png'
]

if (!fs.existsSync(dir)) {
	fs.mkdirSync(dir, { recursive: true })
}

icons.forEach(name => {
	fs.writeFileSync(path.join(dir, name), minimalPng)
	console.log('Created:', name)
})

console.log('Done! TabBar 占位图标已创建。')
