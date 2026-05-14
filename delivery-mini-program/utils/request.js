/**
 * 请求封装 - 基于 uni.request
 */
import config from '@/config/index.js'

const request = (options = {}) => {
	return new Promise((resolve, reject) => {
		const token = uni.getStorageSync('token') || ''
		uni.request({
			url: config.baseUrl + (options.url || ''),
			method: options.method || 'GET',
			data: options.data || {},
			header: {
				'Content-Type': 'application/json',
				'Authorization': token ? 'Bearer ' + token : '',
				...options.header
			},
			timeout: options.timeout || config.timeout,
			success: (res) => {
				const { statusCode, data } = res
				// 304 可能被当作「成功但无 body」；与 2xx 同样按 JSON 解析；无包体时仍依赖业务层带 _t 等跳过缓存
				if (statusCode >= 200 && statusCode < 300 || statusCode === 304) {
					if (data && data.code !== undefined && data.code !== 0) {
						if (!options.silent) {
							uni.showToast({ title: data.msg || '请求失败', icon: 'none' })
						}
						reject(data)
					} else {
						resolve('data' in (data || {}) ? data.data : data)
					}
				} else if (statusCode === 401) {
					uni.removeStorageSync('token')
					uni.removeStorageSync('userInfo')
					uni.showToast({ title: '请先登录', icon: 'none' })
					reject(res)
				} else {
					if (!options.silent) {
						const bodyMsg =
							(data && typeof data === 'string') ? data :
							(data && typeof data === 'object' ? (data.msg || data.message || data.error) : null)
						uni.showToast({ title: bodyMsg ? ('网络错误: ' + bodyMsg) : '网络错误', icon: 'none' })
					}
					reject(res)
				}
			},
			fail: (err) => {
				if (!options.silent) {
					const detail = err?.errMsg ? String(err.errMsg) : (err?.message ? String(err.message) : '')
					uni.showToast({ title: detail ? ('网络请求失败: ' + detail) : '网络请求失败', icon: 'none' })
					console.error('[request] fail:', err)
				}
				reject(err)
			}
		})
	})
}

export default request
