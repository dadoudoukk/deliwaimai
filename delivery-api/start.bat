@echo off
cd /d %~dp0
echo 外卖 API 服务启动中...
echo API: http://localhost:3000/api
echo 管理后台: http://localhost:3000/admin
php -S localhost:3000 router.php
