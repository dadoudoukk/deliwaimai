<template>
	<view class="edit-address">
		<view class="form">
			<view class="form-item">
				<text class="label">联系人</text>
				<input v-model="form.contact" placeholder="请输入联系人" />
			</view>
			<view class="form-item">
				<text class="label">联系电话</text>
				<input v-model="form.phone" type="number" placeholder="请输入联系电话" />
			</view>
			<view class="form-item">
				<text class="label">详细地址</text>
				<textarea v-model="form.address" placeholder="请输入详细地址" />
			</view>
		</view>
		<button class="save-btn" @click="save">保存</button>
	</view>
</template>

<script>
import { saveAddress, getAddressDetail } from '@/api/user.js'

export default {
	data() {
		return {
			form: {
				id: '',
				contact: '',
				phone: '',
				address: ''
			}
		}
	},
	onLoad(options) {
		if (options.id) {
			this.form.id = options.id
			this.loadDetail()
		}
	},
	methods: {
		async loadDetail() {
			try {
				const d = await getAddressDetail(this.form.id)
				if (d) this.form = { ...this.form, ...d }
			} catch (e) {}
		},
		async save() {
			if (!this.form.contact || !this.form.phone || !this.form.address) {
				uni.showToast({ title: '请填写完整信息', icon: 'none' })
				return
			}
			await saveAddress(this.form)
			uni.showToast({ title: '保存成功' })
			uni.navigateBack()
		}
	}
}
</script>

<style lang="scss" scoped>
.edit-address {
	padding: 24rpx;
}
.form {
	background: #fff;
	border-radius: 16rpx;
	padding: 24rpx;
}
.form-item {
	display: flex;
	padding: 24rpx 0;
	border-bottom: 1rpx solid #eee;
	.label { width: 160rpx; }
	input, textarea { flex: 1; }
}
.save-btn {
	background: #FF6B35;
	color: #fff;
	margin-top: 48rpx;
	border-radius: 16rpx;
}
</style>
