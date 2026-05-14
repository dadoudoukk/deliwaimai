/**
 * 接口配置（前后端分离）
 * 后端独立项目：Q:\bank\delivery-api
 * 开发：cd delivery-api && npm start（Node）或 php -S localhost:3000 router.php（PHP）
 * 生产：将 baseUrl 改为实际 API 域名，如 https://api.xxx.com/api
 *
 * 重要：微信小程序正式版要求 request 和 图片域名 必须是 HTTPS！
 * 需在微信公众平台配置：开发 -> 开发管理 -> 服务器域名 -> request合法域名、uploadFile、downloadFile
 */
// 微信小程序要求请求域名必须 HTTPS
// 标准 API 基地址：后端路由以 `/api/...` 开头
const host = 'https://takeout.xinzijie.cn'
const baseUrl = host + '/api'
export default {
	baseUrl,
	// 图片/上传文件域名（固定到站点根，避免因 baseUrl 调整导致图片路径错误）
	uploadBase: host,
	timeout: 10000
}
