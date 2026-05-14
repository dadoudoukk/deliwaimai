<?php
/**
 * PHP 内置服务器路由
 * 启动: php -S localhost:3000 router.php
 */
$uri = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
$queryString = parse_url($_SERVER['REQUEST_URI'], PHP_URL_QUERY);
$base = __DIR__;

// 管理后台
if (preg_match('#^/admin/?$#', $uri)) {
    header('Content-Type: text/html; charset=utf-8');
    readfile($base . '/admin/index.html');
    return true;
}

// API 请求
// 兼容反向代理可能“剥掉”请求路径中的 `/api` 前缀
if (!preg_match('#^/api#', $uri)) {
    $prefixes = [
        '/order', '/user', '/store', '/goods', '/cart', '/merchant', '/rider', '/common', '/pay', '/pos'
    ];
    foreach ($prefixes as $p) {
        if ($uri === $p || strpos($uri, $p . '/') === 0) {
            // 补回 /api 前缀，确保 api.php 内的路由正则能匹配到
            $_SERVER['REQUEST_URI'] = '/api' . $uri . ($queryString ? ('?' . $queryString) : '');
            $uri = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
            break;
        }
    }
}

if (preg_match('#^/api#', $uri)) {
    include $base . '/api.php';
    return true;
}

// 静态文件（uploads 等）- 交给内置服务器处理
return false;
