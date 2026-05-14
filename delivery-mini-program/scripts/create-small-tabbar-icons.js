/**
 * 创建小于 40KB 的 tabBar 占位图标（微信小程序限制）
 * 运行: node scripts/create-small-tabbar-icons.js
 */
const fs = require('fs');
const path = require('path');

// 最小有效 1x1 透明 PNG (约 70 字节)
const minimalPng = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

const dir = path.join(__dirname, '../static/tabbar');
const icons = [
  'home.png', 'home-active.png',
  'order.png', 'order-active.png',
  'cart.png', 'cart-active.png',
  'my.png', 'my-active.png'
];

if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

icons.forEach(name => {
  fs.writeFileSync(path.join(dir, name), minimalPng);
  console.log('Created:', name, '(' + minimalPng.length + ' bytes)');
});

console.log('Done! All icons under 40KB.');
