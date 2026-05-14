# 外卖小程序

基于 uni-app 开发的外卖点餐配送小程序，支持微信小程序、H5 等多端。

## 项目结构（前后端分离）

**本目录为前端**，后端在 `Q:\bank\delivery-api`。

```
delivery-mini-program/     # 前端（uni-app）
├── pages/                 # 页面
├── api/                   # 接口封装
├── static/                # 静态资源
├── config/                # 配置（baseUrl 指向后端）
└── package.json

delivery-api/              # 后端（独立项目）
├── index.js               # Node 入口
├── api.php, router.php    # PHP 入口
├── admin/                 # 管理后台
└── package.json
```

## 功能模块

### 客户端
- 微信登录
- 收货地址管理（联系人、电话、详细地址）
- 商品分类浏览、列表、详情（名称、销量、描述、价格、活动价、规格）
- 购物车
- 订单管理（全部、待收货、已完成）

### 骑手端
- 骑手入驻（姓名、手机号）
- 订单大厅（全部、配送中、已完成）
- 订单统计（按时间段筛选、数量金额汇总）

### 商家端
- 订单列表（全部、待确认、已完成）
- 订单统计（今日汇总、按时间段筛选）

### 管理后台
- 商品分类管理、商品编辑
- 骑手入驻审核、骑手信息列表
- 订单管理（列表、确认、小票打印、筛选汇总）
- 用户管理（列表、订单数、订单金额）
- 其它设置（商家信息、轮播图、管理员ID）

## 开发说明

**前后端分离**：前端（本目录）与后端（`Q:\bank\delivery-api`）独立部署。

### 1. 安装依赖

```bash
cd delivery-mini-program
npm install
```

### 2. 启动后端 API 服务（独立项目，前后端分离）

后端在 **Q:\bank\delivery-api**，与前端完全分离。

**Node.js：**
```bash
cd Q:\bank\delivery-api
npm install
npm start
```

**PHP：**
```bash
cd Q:\bank\delivery-api
php -S localhost:3000 router.php
```

后端运行在 http://localhost:3000，管理后台 http://localhost:3000/admin（默认 admin/admin123）。

**管理后台**（Web 端）：访问 http://localhost:3000/admin
- 默认账号：admin / admin123
- 深色侧边栏导航：主页、商品分类、商品管理、骑手管理、订单管理、用户管理、系统设置

### 3. 运行前端项目

```bash
# H5 开发
npm run dev:h5

# 微信小程序开发（需先配置 manifest.json 中的 mp-weixin.appid）
npm run dev:mp-weixin
```

### 4. 微信小程序配置

在 `manifest.json` 的 `mp-weixin.appid` 中填入你的微信小程序 AppID。

**头像昵称能力**：使用 `chooseAvatar`、`type="nickname"` 需在微信公众平台配置隐私声明：
- 登录 [微信公众平台](https://mp.weixin.qq.com) → 设置 → 服务内容声明 → 用户隐私保护指引
- 添加「收集你的昵称、头像」相关隐私类型，提交审核通过后即可使用

## 注意事项

- 本项目与 retirement（养老积分）项目完全独立，互不影响
- 后端 API 需自行对接，页面中 TODO 标记处为待实现的接口调用
