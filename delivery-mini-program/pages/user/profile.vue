<template>
	<view class="profile-page">
		<view class="form-card">
			<!-- 头像：微信小程序用 chooseAvatar -->
			<view class="form-item">
				<text class="label">头像</text>
				<!-- #ifdef MP-WEIXIN -->
				<button class="avatar-btn" open-type="chooseAvatar" @chooseavatar="onChooseAvatar">
					<image class="avatar" :src="avatarDisplayUrl" mode="aspectFill" />
					<text class="avatar-tip">点击选择头像</text>
				</button>
				<!-- #endif -->
				<!-- #ifdef H5 -->
				<label class="avatar-wrap" for="profile-avatar-input">
					<image class="avatar" :src="avatarDisplayUrl" mode="aspectFill" />
					<text class="avatar-tip">点击选择头像</text>
				</label>
				<input id="profile-avatar-input" type="file" accept="image/*" class="hidden-file" @change="onH5FileChange" />
				<!-- #endif -->
			</view>

			<!-- 昵称：微信小程序 type="nickname" 可点击「使用微信昵称」 -->
			<view class="form-item">
				<text class="label">昵称</text>
				<!-- #ifdef MP-WEIXIN -->
				<input class="input" type="nickname" :value="form.nickName" placeholder="请输入昵称或点击使用微信昵称" @blur="onNicknameBlur" @change="onNicknameChange" />
				<!-- #endif -->
				<!-- #ifdef H5 -->
				<input class="input" v-model="form.nickName" placeholder="请输入昵称" />
				<!-- #endif -->
			</view>
		</view>

		<button class="save-btn" @click="save">保存</button>
	</view>
</template>

<script>
import { updateUserInfo } from '@/api/user.js'
import { uploadBase64 } from '@/api/upload.js'
import { resolveImageUrl } from '@/utils/image.js'

export default {
	data() {
		return {
			form: { nickName: '', avatarUrl: '' }
		}
	},
	computed: {
		avatarDisplayUrl() {
			return resolveImageUrl(this.form.avatarUrl) || '/static/placeholder.png'
		}
	},
	onLoad() {
		if (!uni.getStorageSync('token')) {
			uni.navigateTo({ url: '/pages/user/login' })
			return
		}
		const userInfo = uni.getStorageSync('userInfo') || {}
		this.form.nickName = userInfo.nickName || ''
		this.form.avatarUrl = userInfo.avatarUrl || ''
	},
	methods: {
		// 微信小程序：选择头像
		async onChooseAvatar(e) {
			const { avatarUrl, errMsg } = e.detail || {}
			if (!avatarUrl) {
				// 用户取消不提示；chooseAvatar:fail 多为未配置隐私声明
				if (errMsg && errMsg.includes('fail') && !errMsg.includes('cancel')) {
					uni.showToast({ title: '需在微信公众平台配置「收集昵称、头像」隐私声明', icon: 'none', duration: 3000 })
				}
				return
			}
			uni.showLoading({ title: '上传中...' })
			try {
				const url = await this.uploadTempFile(avatarUrl)
				this.form.avatarUrl = url
			} catch (err) {
				uni.showToast({ title: '上传失败', icon: 'none' })
			}
			uni.hideLoading()
		},
		// 将临时文件转为 base64 并上传
		uploadTempFile(tempFilePath) {
			return new Promise((resolve, reject) => {
				uni.getFileSystemManager().readFile({
					filePath: tempFilePath,
					encoding: 'base64',
					success: async (res) => {
						try {
							const ext = tempFilePath.match(/\.(\w+)$/)?.[1] || 'jpg'
							const base64 = 'data:image/' + ext + ';base64,' + res.data
							const url = await uploadBase64(base64)
							resolve(url)
						} catch (e) {
							reject(e)
						}
					},
					fail: reject
				})
			})
		},
		// H5：文件选择
		async onH5FileChange(e) {
			const file = e.target?.files?.[0]
			if (!file) return
			uni.showLoading({ title: '上传中...' })
			try {
				const base64 = await this.fileToBase64(file)
				const url = await uploadBase64(base64)
				this.form.avatarUrl = url
			} catch (err) {
				uni.showToast({ title: '上传失败', icon: 'none' })
			}
			e.target.value = ''
			uni.hideLoading()
		},
		fileToBase64(file) {
			return new Promise((resolve, reject) => {
				const reader = new FileReader()
				reader.onload = () => resolve(reader.result)
				reader.onerror = reject
				reader.readAsDataURL(file)
			})
		},
		onNicknameBlur(e) {
			const v = e.detail?.value
			if (v !== undefined) this.form.nickName = v
		},
		// 用户点击「使用微信昵称」时，change 事件更可靠
		onNicknameChange(e) {
			const v = e.detail?.value
			if (v !== undefined) this.form.nickName = v
		},
		async save() {
			if (!this.form.nickName?.trim()) {
				uni.showToast({ title: '请输入昵称', icon: 'none' })
				return
			}
			try {
				const user = await updateUserInfo({
					nickName: this.form.nickName.trim(),
					avatarUrl: this.form.avatarUrl || undefined
				})
				uni.setStorageSync('userInfo', { ...uni.getStorageSync('userInfo') || {}, ...user })
				uni.showToast({ title: '保存成功' })
				setTimeout(() => uni.navigateBack(), 500)
			} catch (err) {
				uni.showToast({ title: err?.msg || '保存失败', icon: 'none' })
			}
		}
	}
}
</script>

<style lang="scss" scoped>
.profile-page {
	min-height: 100vh;
	background: #f8f8f8;
	padding: 24rpx;
}
.form-card {
	background: #fff;
	border-radius: 20rpx;
	padding: 32rpx;
	box-shadow: 0 2rpx 16rpx rgba(0,0,0,0.04);
}
.form-item {
	margin-bottom: 40rpx;
	.label {
		display: block;
		font-size: 28rpx;
		color: #666;
		margin-bottom: 16rpx;
	}
}
.avatar-btn {
	display: flex;
	flex-direction: column;
	align-items: center;
	background: none;
	border: none;
	padding: 0;
	&::after { border: none; }
}
.avatar-wrap {
	display: flex;
	flex-direction: column;
	align-items: center;
}
.avatar {
	width: 160rpx;
	height: 160rpx;
	border-radius: 80rpx;
	background: #f5f5f5;
	display: block;
}
.avatar-tip {
	font-size: 24rpx;
	color: #999;
	margin-top: 12rpx;
}
.hidden-file {
	display: none;
}
.input {
	width: 100%;
	height: 88rpx;
	line-height: 88rpx;
	padding: 0 24rpx;
	background: #f8f8f8;
	border-radius: 16rpx;
	font-size: 30rpx;
}
.save-btn {
	width: 100%;
	height: 96rpx;
	line-height: 96rpx;
	background: linear-gradient(135deg, #FF6B35 0%, #FFB347 100%);
	color: #fff;
	border-radius: 48rpx;
	font-size: 32rpx;
	margin-top: 48rpx;
	border: none;
}
.save-btn::after { border: none; }
</style>
