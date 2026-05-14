<script>
export default {
	onLaunch: function() {
		console.log('App Launch')
	},
	onShow: function() {
		console.log('App Show')
	},
	onHide: function() {
		console.log('App Hide')
	}
}
</script>

<style lang="scss">
@import './uni.scss';

/* 全局样式与设计系统 */
page {
	background: linear-gradient(180deg, #fff8f5 0%, #f5f5f5 20%);
	font-size: 28rpx;
	color: #333;
}
/* 通用卡片阴影 */
.card-shadow {
	box-shadow: 0 4rpx 20rpx rgba(255, 107, 53, 0.08);
}
/* 主色渐变 */
.gradient-primary {
	background: linear-gradient(135deg, #FF6B35 0%, #FF8F5A 50%, #FFB347 100%);
}
</style>
