module.exports = {
	apps: [
		{
			name: 'delivery-api',
			cwd: '/www/wwwroot/delivery-api',
			script: 'index.js',
			instances: 1,
			exec_mode: 'fork',
			autorestart: true,
			watch: false,
			max_memory_restart: '512M',
			env: {
				NODE_ENV: 'production',
				PORT: 8081
			}
		}
	]
}
