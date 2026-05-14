# 外卖小程序后端 API（前后端分离，独立部署）

与前端 `delivery-mini-program` 完全分离，可独立部署到服务器。

## 项目结构

```
delivery-api/
├── index.js          # Node.js 入口（推荐）
├── package.json
├── api.php           # PHP 入口
├── router.php
├── Store.php
├── admin/            # 管理后台
├── uploads/          # 上传文件
└── data/             # PHP 数据存储
```

## 启动方式

### Node.js（推荐）

```bash
cd Q:\bank\delivery-api
npm install
npm start
```

### PHP

```bash
cd Q:\bank\delivery-api
php -S localhost:3000 router.php
```

- API：http://localhost:3000/api
- 管理后台：http://localhost:3000/admin
- 默认账号：admin / admin123

## 服务器部署（宝塔，推荐）

### 1) 安装运行环境

- 安装 Node.js（建议 18/20）与 npm
- 安装 pm2：`npm i -g pm2`

### 2) 上传并安装依赖

```bash
cd /www/wwwroot/delivery-api
npm install --production
```

### 3) 配置环境变量

复制 `.env.example` 为 `.env` 并至少设置：

```env
PORT=8081
BASE_URL=http://101.43.141.29:8081
```

> 说明：当同一台服务器上 `80` 已被其他站点占用时，推荐直接用 `8081` 访问本项目。

### 4) 使用 pm2 启动

```bash
cd /www/wwwroot/delivery-api
pm2 start ecosystem.config.js
pm2 save
```

重启后生效：

```bash
pm2 startup
```

### 5) 防火墙/安全组放行

- 放行 `8081/tcp`（宝塔防火墙 + 云安全组）

### 6) 访问地址

- 管理后台：`http://101.43.141.29:8081/admin`
- API：`http://101.43.141.29:8081/api`

## 数据持久化

数据自动保存到 `data/store.json`，**无需配置数据库**。重启服务后会自动加载，用户、订单、购物车等数据不会丢失。确保 `data` 目录有写权限（宝塔部署时一般无需额外配置）。

## 环境变量

- `PORT`：端口，默认 3000
- `WECHAT_APPID`：微信小程序 AppID（用户 code 登录必需）
- `WECHAT_SECRET`：微信小程序 AppSecret（用户 code 登录必需）
- `BASE_URL`：公网访问地址，用于上传图片链接（如 `https://你的域名`）。**小程序正式版必须用 HTTPS**
- `DB_HOST`、`DB_USER`、`DB_PASSWORD`、`DB_NAME`：配置后使用 MySQL，否则用 data/store.json

微信登录流程：前端 `uni.login` 获取 code → 后端用 code 调微信 jscode2session 换 openid → 以 openid 作为用户唯一标识存储。未配置 AppID/Secret 时，开发环境会使用 mock openid。

**常见问题**：
- 数据库无 openid：确认生产服务器 `.env` 已配置 `WECHAT_APPID`、`WECHAT_SECRET`、`DB_HOST`、`DB_NAME`，访问 `/api/debug/wx-login` 可检查
- 图片不显示：① 小程序正式版需 HTTPS；② 微信公众平台 → 开发管理 → 服务器域名 → 配置 request、uploadFile、downloadFile 合法域名
