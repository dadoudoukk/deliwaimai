<?php
/**
 * 外卖小程序 API 入口
 */
// 加载 .env
$envFile = __DIR__ . '/.env';
if (file_exists($envFile)) {
    foreach (file($envFile, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) as $line) {
        $line = trim($line);
        if ($line === '' || $line[0] === '#') continue;
        if (preg_match('/^([^=]+)=(.*)$/', $line, $m)) {
            $k = trim($m[1]); $v = trim($m[2], " \t\n\r\"'");
            putenv("$k=$v"); $_ENV[$k] = $v;
        }
    }
}
if (!function_exists('getallheaders')) {
    function getallheaders() {
        $h = [];
        foreach ($_SERVER as $k => $v) {
            if (substr($k, 0, 5) === 'HTTP_') {
                $key = str_replace(' ', '-', ucwords(strtolower(str_replace('_', ' ', substr($k, 5)))));
                $h[$key] = $v;
            }
        }
        return $h;
    }
}
header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    exit(0);
}

require_once __DIR__ . '/Store.php';

$resOk = fn($d) => ['code' => 0, 'msg' => 'success', 'data' => $d];
$resErr = fn($m) => ['code' => -1, 'msg' => $m];
function toBoolFlag($v, $default = false) {
    if (is_bool($v)) return $v;
    if (is_int($v) || is_float($v)) return $v != 0;
    if (is_string($v)) {
        $s = strtolower(trim($v));
        if (in_array($s, ['1', 'true', 'yes', 'on'], true)) return true;
        if (in_array($s, ['0', 'false', 'no', 'off'], true)) return false;
    }
    return $default;
}
function getShowRiderSwitch($settings) {
    return toBoolFlag($settings['showRider'] ?? null, true);
}

$uri = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
$method = $_SERVER['REQUEST_METHOD'];

$input = [];
if ($method === 'POST' && strpos($_SERVER['CONTENT_TYPE'] ?? '', 'application/json') !== false) {
    $input = json_decode(file_get_contents('php://input'), true) ?: [];
} elseif ($method === 'POST') {
    $input = $_POST;
}

$get = $_GET;

// 管理后台鉴权（login/logout 除外）
$adminAuth = function () use ($resErr) {
    $h = getallheaders();
    $auth = $h['Authorization'] ?? $h['authorization'] ?? '';
    $token = preg_replace('/^Bearer\s+/i', '', $auth);
    if (!$token || !Store::hasAdminToken($token)) {
        http_response_code(401);
        echo json_encode(['code' => 401, 'msg' => '请先登录']);
        exit;
    }
};

// ========== 管理后台 ==========
if (preg_match('#^/api/admin/login$#', $uri) && $method === 'POST') {
    $username = $input['username'] ?? '';
    $password = $input['password'] ?? '';
    $settings = Store::get('settings') ?: [];
    $list = $settings['adminList'] ?? [['id' => 'admin', 'password' => 'admin123']];
    $admin = null;
    foreach ($list as $a) {
        if (($a['id'] ?? '') === $username && ($a['password'] ?? '') === $password) {
            $admin = $a;
            break;
        }
    }
    if ($admin) {
        $token = 'admin_' . time() . '_' . bin2hex(random_bytes(4));
        Store::addAdminToken($token);
        echo json_encode($resOk(['token' => $token, 'username' => $username]));
    } else {
        echo json_encode($resErr('账号或密码错误'));
    }
    exit;
}

if (preg_match('#^/api/admin/logout$#', $uri) && $method === 'POST') {
    $h = getallheaders();
    $auth = $h['Authorization'] ?? $h['authorization'] ?? '';
    $token = preg_replace('/^Bearer\s+/i', '', $auth);
    if ($token) Store::removeAdminToken($token);
    echo json_encode($resOk(null));
    exit;
}

if (preg_match('#^/api/admin/#', $uri) && !preg_match('#/(login|logout)$#', $uri)) {
    $adminAuth();
}

// 管理后台修改密码
if (preg_match('#^/api/admin/changePassword$#', $uri) && $method === 'POST') {
    $username = $input['username'] ?? '';
    $oldPassword = $input['oldPassword'] ?? '';
    $newPassword = $input['newPassword'] ?? '';
    $d = Store::all();
    $list = $d['settings']['adminList'] ?? [['id' => 'admin', 'password' => 'admin123']];
    $admin = null;
    foreach ($list as $i => $a) {
        if (($a['id'] ?? '') === $username) {
            $admin = &$list[$i];
            break;
        }
    }
    if (!$admin) { echo json_encode($resErr('账号不存在')); exit; }
    if (($admin['password'] ?? '') !== $oldPassword) { echo json_encode($resErr('原密码错误')); exit; }
    if (strlen($newPassword) < 6) { echo json_encode($resErr('新密码至少6位')); exit; }
    $admin['password'] = $newPassword;
    $d['settings']['adminList'] = $list;
    Store::set('settings', $d['settings']);
    echo json_encode($resOk(null));
    exit;
}

// 管理后台上传
if (preg_match('#^/api/admin/upload$#', $uri) && $method === 'POST') {
    $base64 = $input['base64'] ?? '';
    if (!$base64) { echo json_encode($resErr('无图片')); exit; }
    if (preg_match('/data:image\/(\w+);/', $base64, $m)) $ext = $m[1];
    else $ext = 'png';
    $dir = __DIR__ . '/uploads';
    if (!is_dir($dir)) mkdir($dir, 0755, true);
    $name = 'img_' . time() . '.' . $ext;
    $buf = base64_decode(preg_replace('/^data:image\/\w+;base64,/', '', $base64));
    file_put_contents($dir . '/' . $name, $buf);
    $host = $_SERVER['HTTP_HOST'] ?? 'localhost:3000';
    $url = 'http://' . $host . '/uploads/' . $name;
    echo json_encode($resOk($url));
    exit;
}

// 公共上传
if (preg_match('#^/api/upload$#', $uri) && $method === 'POST') {
    $base64 = $input['base64'] ?? '';
    if (!$base64) { echo json_encode($resErr('无图片')); exit; }
    if (preg_match('/data:image\/(\w+);/', $base64, $m)) $ext = $m[1];
    else $ext = 'png';
    $dir = __DIR__ . '/uploads';
    if (!is_dir($dir)) mkdir($dir, 0755, true);
    $name = 'img_' . time() . '.' . $ext;
    $buf = base64_decode(preg_replace('/^data:image\/\w+;base64,/', '', $base64));
    file_put_contents($dir . '/' . $name, $buf);
    $host = $_SERVER['HTTP_HOST'] ?? 'localhost:3000';
    $url = 'http://' . $host . '/uploads/' . $name;
    echo json_encode($resOk($url));
    exit;
}

// ========== 公共 ==========
if (preg_match('#^/api/common/banners$#', $uri) && $method === 'GET') {
    $s = Store::get('settings') ?: [];
    echo json_encode($resOk($s['banners'] ?? []));
    exit;
}
if (preg_match('#^/api/common/features$#', $uri) && $method === 'GET') {
    $s = Store::get('settings') ?: [];
    echo json_encode($resOk(['showRider' => getShowRiderSwitch($s)]));
    exit;
}

// 调试：检查微信登录是否已配置
if (preg_match('#^/api/debug/wx-login$#', $uri) && $method === 'GET') {
    $appid = getenv('WECHAT_APPID') ?: ($_ENV['WECHAT_APPID'] ?? '');
    $secret = getenv('WECHAT_SECRET') ?: ($_ENV['WECHAT_SECRET'] ?? '');
    $configured = !empty($appid) && !empty($secret);
    echo json_encode($resOk(['configured' => $configured, 'message' => $configured ? '已配置，同一用户会识别' : '未配置，每次登录会创建新用户']));
    exit;
}

// ========== 用户 ==========
if (preg_match('#^/api/user/login$#', $uri) && $method === 'POST') {
    $nickName = $input['nickName'] ?? '用户';
    $avatarUrl = $input['avatarUrl'] ?? '';
    $code = $input['code'] ?? '';
    $openid = '';
    $appid = getenv('WECHAT_APPID') ?: ($_ENV['WECHAT_APPID'] ?? '');
    $secret = getenv('WECHAT_SECRET') ?: ($_ENV['WECHAT_SECRET'] ?? '');
    if ($code && $appid && $secret) {
        $url = 'https://api.weixin.qq.com/sns/jscode2session?appid=' . urlencode($appid) . '&secret=' . urlencode($secret) . '&js_code=' . urlencode($code) . '&grant_type=authorization_code';
        $res = @file_get_contents($url);
        $json = $res ? json_decode($res, true) : null;
        if ($json && empty($json['errcode']) && !empty($json['openid'])) {
            $openid = $json['openid'];
        } else {
            echo json_encode($resErr($json['errmsg'] ?? '微信登录失败'));
            exit;
        }
    } elseif ($code) {
        $openid = 'dev_' . substr(preg_replace('/\D/', '', $code) ?: (string)time(), -12);
    } else {
        $openid = 'h5_' . time();
    }
    $d = Store::all();
    $users = $d['users'] ?? [];
    if (isset($users[$openid])) {
        $user = &$users[$openid];
        if ($nickName !== '') $user['nickName'] = $nickName;
        if ($avatarUrl !== '') $user['avatarUrl'] = $avatarUrl;
    } else {
        $user = ['id' => $openid, 'openid' => $openid, 'nickName' => $nickName ?: '用户', 'avatarUrl' => $avatarUrl ?: '', 'balance' => 0];
        $users[$openid] = $user;
    }
    Store::set('users', $users);
    echo json_encode($resOk(['token' => 'tk_' . $openid, 'user' => $user]));
    exit;
}

if (preg_match('#^/api/user/info$#', $uri) && $method === 'GET') {
    $h = getallheaders();
    $auth = $h['Authorization'] ?? $h['authorization'] ?? '';
    $uid = trim(preg_replace('/^Bearer\s+tk_/i', '', $auth)) ?: 'u1';
    $users = Store::get('users') ?: [];
    $user = $users[$uid] ?? ['id' => $uid, 'nickName' => '用户', 'avatarUrl' => '', 'balance' => 0];
    if (!isset($user['balance'])) $user['balance'] = 0;
    echo json_encode($resOk($user));
    exit;
}

if (preg_match('#^/api/user/update$#', $uri) && $method === 'POST') {
    $h = getallheaders();
    $auth = $h['Authorization'] ?? $h['authorization'] ?? '';
    $uid = trim(preg_replace('/^Bearer\s+tk_/i', '', $auth));
    if (!$uid) {
        echo json_encode($resErr('请先登录'));
        exit;
    }
    $d = Store::all();
    $users = $d['users'] ?? [];
    if (!isset($users[$uid])) {
        $users[$uid] = ['id' => $uid, 'nickName' => '用户', 'avatarUrl' => ''];
    }
    $user = &$users[$uid];
    if (isset($input['nickName'])) $user['nickName'] = $input['nickName'];
    if (isset($input['avatarUrl'])) $user['avatarUrl'] = $input['avatarUrl'];
    Store::set('users', $users);
    echo json_encode($resOk($user));
    exit;
}

if (preg_match('#^/api/user/address/list$#', $uri) && $method === 'GET') {
    $h = getallheaders();
    $auth = $h['Authorization'] ?? $h['authorization'] ?? '';
    $uid = trim(preg_replace('/^Bearer\s+tk_/i', '', $auth)) ?: 'u1';
    $addrs = Store::get('addresses') ?: [];
    $list = array_values(array_filter($addrs, fn($a) => ($a['userId'] ?? '') === $uid));
    echo json_encode($resOk($list));
    exit;
}

if (preg_match('#^/api/user/address/save$#', $uri) && $method === 'POST') {
    $h = getallheaders();
    $auth = $h['Authorization'] ?? $h['authorization'] ?? '';
    $uid = trim(preg_replace('/^Bearer\s+tk_/i', '', $auth)) ?: 'u1';
    $id = $input['id'] ?? ('addr' . time());
    $item = ['id' => $id, 'userId' => $uid, 'contact' => $input['contact'] ?? '', 'phone' => $input['phone'] ?? '', 'address' => $input['address'] ?? ''];
    $d = Store::all();
    $d['addresses'][$id] = $item;
    Store::set('addresses', $d['addresses']);
    echo json_encode($resOk($item));
    exit;
}

if (preg_match('#^/api/user/address/del$#', $uri) && $method === 'POST') {
    $id = $input['id'] ?? '';
    $d = Store::all();
    unset($d['addresses'][$id]);
    Store::set('addresses', $d['addresses']);
    echo json_encode($resOk(null));
    exit;
}

if (preg_match('#^/api/user/address/detail$#', $uri) && $method === 'GET') {
    $id = $get['id'] ?? '';
    $addrs = Store::get('addresses') ?: [];
    $item = $addrs[$id] ?? null;
    echo json_encode($resOk($item));
    exit;
}

// ========== 商品 ==========
if (preg_match('#^/api/goods/category/list$#', $uri) && $method === 'GET') {
    echo json_encode($resOk(Store::get('categories') ?: []));
    exit;
}

if (preg_match('#^/api/goods/list$#', $uri) && $method === 'GET') {
    $cid = $get['categoryId'] ?? null;
    $goods = Store::get('goods') ?: [];
    if ($cid) $goods = array_values(array_filter($goods, fn($g) => ($g['categoryId'] ?? 0) == $cid));
    echo json_encode($resOk($goods));
    exit;
}

if (preg_match('#^/api/goods/detail$#', $uri) && $method === 'GET') {
    $id = $get['id'] ?? '';
    $goods = Store::get('goods') ?: [];
    $item = null;
    foreach ($goods as $g) { if (($g['id'] ?? '') == $id) { $item = $g; break; } }
    echo json_encode($resOk($item));
    exit;
}

// ========== 购物车 ==========
if (preg_match('#^/api/cart/list$#', $uri) && $method === 'GET') {
    $carts = Store::get('carts') ?: [];
    $list = array_map(fn($c) => array_merge($c, ['checked' => true]), $carts['u1'] ?? []);
    echo json_encode($resOk($list));
    exit;
}

if (preg_match('#^/api/cart/add$#', $uri) && $method === 'POST') {
    $goodsId = $input['goodsId'] ?? null;
    $num = (int)($input['num'] ?? 1);
    $spec = $input['spec'] ?? '';
    $goods = Store::get('goods') ?: [];
    $g = null;
    foreach ($goods as $x) { if (($x['id'] ?? '') == $goodsId) { $g = $x; break; } }
    if (!$g) { echo json_encode($resErr('商品不存在')); exit; }
    $d = Store::all();
    if (!isset($d['carts']['u1'])) $d['carts']['u1'] = [];
    $exist = null;
    foreach ($d['carts']['u1'] as $i => $c) {
        if (($c['goodsId'] ?? '') == $goodsId && ($c['spec'] ?? '') === $spec) { $exist = $i; break; }
    }
    if ($exist !== null) {
        $d['carts']['u1'][$exist]['num'] += $num;
        $item = $d['carts']['u1'][$exist];
    } else {
        $cartId = $d['cartId']++;
        $item = array_merge($g, ['id' => 'c' . $cartId, 'userId' => 'u1', 'goodsId' => $goodsId, 'num' => $num, 'spec' => $spec]);
        $d['carts']['u1'][] = $item;
    }
    Store::set('carts', $d['carts']);
    Store::set('cartId', $d['cartId']);
    echo json_encode($resOk($item));
    exit;
}

if (preg_match('#^/api/cart/update$#', $uri) && $method === 'POST') {
    $cartId = $input['cartId'] ?? '';
    $num = (int)($input['num'] ?? 0);
    $d = Store::all();
    foreach (($d['carts']['u1'] ?? []) as $i => $c) {
        if (($c['id'] ?? '') == $cartId) { $d['carts']['u1'][$i]['num'] = $num; break; }
    }
    Store::set('carts', $d['carts']);
    echo json_encode($resOk(null));
    exit;
}

if (preg_match('#^/api/cart/del$#', $uri) && $method === 'POST') {
    $cartId = $input['cartId'] ?? '';
    $d = Store::all();
    if (isset($d['carts']['u1'])) {
        $d['carts']['u1'] = array_values(array_filter($d['carts']['u1'], fn($c) => ($c['id'] ?? '') != $cartId));
        Store::set('carts', $d['carts']);
    }
    echo json_encode($resOk(null));
    exit;
}

// ========== 订单 ==========
if (preg_match('#^/api/order/list$#', $uri) && $method === 'GET') {
    $status = $get['status'] ?? '';
    $orders = Store::get('orders') ?: [];
    $h = getallheaders();
    $auth = $h['Authorization'] ?? $h['authorization'] ?? '';
    $uid = trim(preg_replace('/^Bearer\s+tk_/i', '', $auth)) ?: 'u1';
    $list = array_values(array_filter($orders, fn($o) => ($o['userId'] ?? '') === $uid));
    if ($status === 'pending') $list = array_values(array_filter($list, fn($o) => in_array($o['status'] ?? '', ['paid', 'delivering'])));
    if ($status === 'done') $list = array_values(array_filter($list, fn($o) => ($o['status'] ?? '') === 'done'));
    $list = array_reverse($list);
    echo json_encode($resOk($list));
    exit;
}

if (preg_match('#^/api/order/detail$#', $uri) && $method === 'GET') {
    $id = $get['id'] ?? '';
    $orders = Store::get('orders') ?: [];
    $item = $orders[$id] ?? null;
    echo json_encode($resOk($item));
    exit;
}

if (preg_match('#^/api/order/create$#', $uri) && $method === 'POST') {
    $addressId = $input['addressId'] ?? '';
    $cartIds = $input['cartIds'] ?? [];
    $items = $input['items'] ?? [];
    $addrs = Store::get('addresses') ?: [];
    $addr = $addrs[$addressId] ?? null;
    if (!$addr) { echo json_encode($resErr('请选择收货地址')); exit; }
    $d = Store::all();
    $goods = [];
    if (!empty($items)) {
        foreach ($items as $i) {
            $gid = $i['goodsId'] ?? '';
            $g = null;
            foreach ($d['goods'] as $x) { if (($x['id'] ?? '') == $gid) { $g = $x; break; } }
            if (!$g) $g = $i;
            $goods[] = array_merge($g, ['num' => $i['num'] ?? 1, 'spec' => $i['spec'] ?? '']);
        }
    } else {
        $ids = is_array($cartIds) ? $cartIds : (strpos($cartIds, ',') !== false ? explode(',', $cartIds) : [$cartIds]);
        $carts = array_filter($d['carts']['u1'] ?? [], fn($c) => empty($ids) || in_array((string)($c['id'] ?? ''), $ids));
        if (empty($carts)) { echo json_encode($resErr('请选择商品')); exit; }
        $goods = array_map(fn($c) => array_merge($c, ['image' => $c['image'] ?? '']), $carts);
        $d['carts']['u1'] = array_values(array_filter($d['carts']['u1'] ?? [], fn($c) => empty($ids) || !in_array((string)($c['id'] ?? ''), $ids)));
        Store::set('carts', $d['carts']);
    }
    $total = 0;
    foreach ($goods as $g) $total += ($g['price'] ?? 0) * ($g['num'] ?? 1);
    $total = number_format($total, 2, '.', '');
    $orderId = 'ord' . ($d['orderId']++);
    $orderNo = 'ORD' . time() . substr(bin2hex(random_bytes(4)), 0, 6);
    $order = [
        'id' => $orderId,
        'orderNo' => $orderNo,
        'userId' => 'u1',
        'address' => $addr,
        'goods' => $goods,
        'total' => $total,
        'status' => 'paid',
        'createTime' => date('Y-m-d H:i:s'),
        'riderId' => null,
        'riderName' => null
    ];
    $d['orders'][$orderId] = $order;
    Store::set('orders', $d['orders']);
    Store::set('orderId', $d['orderId']);
    echo json_encode($resOk($order));
    exit;
}

// ========== 门店当面付（仅金额：钱包/微信）==========
if (preg_match('#^/api/order/store-counter$#', $uri) && $method === 'POST') {
    $h = getallheaders();
    $auth = $h['Authorization'] ?? $h['authorization'] ?? '';
    $uid = trim(preg_replace('/^Bearer\s+tk_/i', '', $auth)) ?: 'u1';

    $storeId = $input['storeId'] ?? '';
    $amount = floatval($input['amount'] ?? 0);
    $payType = ($input['payType'] ?? '') === 'balance' ? 'balance' : 'online';

    if (!$storeId) { echo json_encode($resErr('请选择店铺')); exit; }
    if (!$amount || $amount <= 0) { echo json_encode($resErr('请输入有效金额')); exit; }

    // 钱包支付：扣减余额
    if ($payType === 'balance') {
        $d = Store::all();
        if (!isset($d['users'][$uid])) {
            // 没登录/用户不存在时，按默认用户处理
            $d['users'][$uid] = ['id' => $uid, 'nickName' => '用户', 'avatarUrl' => '', 'balance' => 0];
        }
        $bal = floatval($d['users'][$uid]['balance'] ?? 0);
        if ($bal < $amount) { echo json_encode($resErr('余额不足，请充值或选择在线支付')); exit; }
        $d['users'][$uid]['balance'] = number_format($bal - $amount, 2, '.', '');
        Store::set('users', $d['users']);
    }

    $d = Store::all();
    $goodsTotal = number_format($amount, 2, '.', '');
    $total = $goodsTotal;
    $orderId = 'ord' . ($d['orderId']++);
    $orderNo = 'ORD' . time() . substr(bin2hex(random_bytes(4)), 0, 6);

    $order = [
        'id' => $orderId,
        'orderNo' => $orderNo,
        'userId' => $uid,
        'storeId' => $storeId,
        'storeName' => '店铺',
        'pickupType' => 'store_counter',
        'address' => ['contact' => '到店自提', 'phone' => '', 'address' => '到店消费'],
        'goods' => [[
            'storeId' => $storeId,
            'name' => '门店当面付',
            'price' => $amount,
            'num' => 1,
            'image' => '',
            'desc' => '',
            'spec' => ''
        ]],
        'total' => $total,
        'status' => $payType === 'balance' ? 'paid' : 'pending',
        'createTime' => date('Y-m-d H:i:s'),
        'riderId' => null,
        'riderName' => null,
        'payType' => $payType
    ];

    $d['orders'][$orderId] = $order;
    Store::set('orders', $d['orders']);
    Store::set('orderId', $d['orderId']);

    echo json_encode($resOk($order));
    exit;
}

// ========== 订单支付（须由 Node 服务配置微信支付；PHP 版不再模拟直付）==========
if (preg_match('#^/api/order/pay$#', $uri) && $method === 'POST') {
    $orderId = $input['orderId'] ?? ($input['id'] ?? '');
    if (!$orderId) { echo json_encode($resErr('订单ID缺失')); exit; }

    $d = Store::all();
    $order = $d['orders'][$orderId] ?? null;
    if (!$order) { echo json_encode($resErr('订单不存在')); exit; }

    echo json_encode($resErr('当前 PHP 入口不支持微信下单，请使用已配置微信支付的 Node 服务（index.js）或部署完整支付能力。'));
    exit;
}

// 支付成功兜底（须走 Node + 已配置微信支付；PHP 入口不再代标已付）
if (preg_match('#^/api/order/force-paid$#', $uri) && $method === 'POST') {
    echo json_encode($resErr('请使用已配置微信支付的 Node 服务（index.js）处理在线订单支付确认。'));
    exit;
}

if (preg_match('#^/api/order/confirm$#', $uri) && $method === 'POST') {
    $id = $input['id'] ?? '';
    $d = Store::all();
    if (isset($d['orders'][$id])) $d['orders'][$id]['status'] = 'done';
    Store::set('orders', $d['orders']);
    echo json_encode($resOk(null));
    exit;
}

// ========== 骑手 ==========
if (preg_match('#^/api/rider/register$#', $uri) && $method === 'POST') {
    $name = $input['name'] ?? '';
    $phone = $input['phone'] ?? '';
    $d = Store::all();
    $rider = ['id' => 'r' . time(), 'name' => $name, 'phone' => $phone, 'status' => 'pending'];
    $d['riders'][] = $rider;
    Store::set('riders', $d['riders']);
    echo json_encode($resOk($rider));
    exit;
}

if (preg_match('#^/api/rider/orders$#', $uri) && $method === 'GET') {
    $status = $get['status'] ?? '';
    $orders = Store::get('orders') ?: [];
    $list = array_values(array_filter($orders, fn($o) => in_array($o['status'] ?? '', ['paid', 'delivering', 'done'])));
    if ($status === 'delivering') $list = array_values(array_filter($list, fn($o) => ($o['status'] ?? '') === 'delivering'));
    if ($status === 'done') $list = array_values(array_filter($list, fn($o) => ($o['status'] ?? '') === 'done'));
    $map = ['paid' => '待接单', 'delivering' => '配送中', 'done' => '已完成'];
    foreach ($list as $i => $o) $list[$i]['statusText'] = $map[$o['status'] ?? ''] ?? $o['status'];
    $list = array_reverse($list);
    echo json_encode($resOk($list));
    exit;
}

if (preg_match('#^/api/rider/accept$#', $uri) && $method === 'POST') {
    $orderId = $input['orderId'] ?? '';
    $riderId = $input['riderId'] ?? '';
    $riderName = $input['riderName'] ?? '';
    $d = Store::all();
    if (isset($d['orders'][$orderId])) {
        $d['orders'][$orderId]['status'] = 'delivering';
        if ($riderId) $d['orders'][$orderId]['riderId'] = $riderId;
        if ($riderName) $d['orders'][$orderId]['riderName'] = $riderName;
        Store::set('orders', $d['orders']);
    }
    echo json_encode($resOk(null));
    exit;
}

if (preg_match('#^/api/rider/complete$#', $uri) && $method === 'POST') {
    $orderId = $input['orderId'] ?? '';
    $d = Store::all();
    if (isset($d['orders'][$orderId])) {
        $d['orders'][$orderId]['status'] = 'done';
        Store::set('orders', $d['orders']);
    }
    echo json_encode($resOk(null));
    exit;
}

if (preg_match('#^/api/rider/statistics$#', $uri) && $method === 'GET') {
    $orders = Store::get('orders') ?: [];
    $list = array_values(array_filter($orders, fn($o) => ($o['status'] ?? '') === 'done'));
    $amount = 0;
    foreach ($list as $o) $amount += floatval($o['total'] ?? 0);
    echo json_encode($resOk(['count' => count($list), 'amount' => number_format($amount, 2, '.', ''), 'list' => $list]));
    exit;
}

// ========== 商家 ==========
if (preg_match('#^/api/merchant/orders$#', $uri) && $method === 'GET') {
    $status = $get['status'] ?? '';
    $orders = Store::get('orders') ?: [];
    $map = ['paid' => '待确认', 'delivering' => '配送中', 'done' => '已完成'];
    $list = array_map(fn($o) => array_merge($o, ['statusText' => $map[$o['status'] ?? ''] ?? $o['status']]), $orders);
    if ($status === 'pending') $list = array_values(array_filter($list, fn($o) => ($o['status'] ?? '') === 'paid'));
    if ($status === 'done') $list = array_values(array_filter($list, fn($o) => ($o['status'] ?? '') === 'done'));
    $list = array_reverse($list);
    echo json_encode($resOk($list));
    exit;
}

if (preg_match('#^/api/merchant/order/confirm$#', $uri) && $method === 'POST') {
    $orderId = $input['orderId'] ?? '';
    $d = Store::all();
    if (isset($d['orders'][$orderId])) {
        $d['orders'][$orderId]['status'] = 'delivering';
        Store::set('orders', $d['orders']);
    }
    echo json_encode($resOk(null));
    exit;
}

if (preg_match('#^/api/merchant/statistics/today$#', $uri) && $method === 'GET') {
    $today = date('Y-m-d');
    $orders = Store::get('orders') ?: [];
    $list = array_values(array_filter($orders, fn($o) => strpos($o['createTime'] ?? '', $today) === 0));
    $amount = 0;
    foreach ($list as $o) $amount += floatval($o['total'] ?? 0);
    echo json_encode($resOk(['count' => count($list), 'amount' => number_format($amount, 2, '.', '')]));
    exit;
}

if (preg_match('#^/api/merchant/statistics$#', $uri) && $method === 'GET') {
    $orders = Store::get('orders') ?: [];
    $amount = 0;
    foreach ($orders as $o) $amount += floatval($o['total'] ?? 0);
    echo json_encode($resOk(['count' => count($orders), 'amount' => number_format($amount, 2, '.', ''), 'list' => array_reverse($orders)]));
    exit;
}

// ========== 管理后台 API ==========
if (preg_match('#^/api/admin/category/list$#', $uri) && $method === 'GET') {
    echo json_encode($resOk(Store::get('categories') ?: []));
    exit;
}

if (preg_match('#^/api/admin/category/save$#', $uri) && $method === 'POST') {
    $id = $input['id'] ?? null;
    $name = $input['name'] ?? '';
    $d = Store::all();
    $cats = $d['categories'] ?? [];
    if ($id) {
        foreach ($cats as $i => $c) {
            if (($c['id'] ?? '') == $id) { $cats[$i]['name'] = $name; break; }
        }
    } else {
        $cats[] = ['id' => count($cats) + 1, 'name' => $name];
    }
    Store::set('categories', $cats);
    echo json_encode($resOk(null));
    exit;
}

if (preg_match('#^/api/admin/category/del$#', $uri) && $method === 'POST') {
    $id = $input['id'] ?? '';
    $d = Store::all();
    $cats = array_values(array_filter($d['categories'] ?? [], fn($c) => ($c['id'] ?? '') != $id));
    Store::set('categories', $cats);
    echo json_encode($resOk(null));
    exit;
}

if (preg_match('#^/api/admin/goods/detail$#', $uri) && $method === 'GET') {
    $id = $get['id'] ?? '';
    $goods = Store::get('goods') ?: [];
    $item = [];
    foreach ($goods as $g) { if (($g['id'] ?? '') == $id) { $item = $g; break; } }
    echo json_encode($resOk($item ?: []));
    exit;
}

if (preg_match('#^/api/admin/goods/save$#', $uri) && $method === 'POST') {
    $data = $input;
    $d = Store::all();
    $goods = $d['goods'] ?? [];
    if (!empty($data['id'])) {
        foreach ($goods as $i => $g) {
            if (($g['id'] ?? '') == $data['id']) {
                $goods[$i] = array_merge($g, $data);
                break;
            }
        }
    } else {
        $maxId = 0;
        foreach ($goods as $g) $maxId = max($maxId, (int)($g['id'] ?? 0));
        $goods[] = array_merge($data, ['id' => $maxId + 1, 'sales' => $data['sales'] ?? 0]);
    }
    Store::set('goods', $goods);
    echo json_encode($resOk(null));
    exit;
}

if (preg_match('#^/api/admin/goods/del$#', $uri) && $method === 'POST') {
    $id = $input['id'] ?? '';
    $d = Store::all();
    $goods = array_values(array_filter($d['goods'] ?? [], fn($g) => ($g['id'] ?? '') != $id));
    Store::set('goods', $goods);
    echo json_encode($resOk(null));
    exit;
}

if (preg_match('#^/api/admin/rider/list$#', $uri) && $method === 'GET') {
    echo json_encode($resOk(Store::get('riders') ?: []));
    exit;
}

if (preg_match('#^/api/admin/rider/approve$#', $uri) && $method === 'POST') {
    $id = $input['id'] ?? '';
    $d = Store::all();
    foreach (($d['riders'] ?? []) as $i => $r) {
        if (($r['id'] ?? '') === $id) { $d['riders'][$i]['status'] = 'approved'; break; }
    }
    Store::set('riders', $d['riders']);
    echo json_encode($resOk(null));
    exit;
}

if (preg_match('#^/api/admin/rider/reject$#', $uri) && $method === 'POST') {
    $id = $input['id'] ?? '';
    $d = Store::all();
    foreach (($d['riders'] ?? []) as $i => $r) {
        if (($r['id'] ?? '') === $id) { $d['riders'][$i]['status'] = 'rejected'; break; }
    }
    Store::set('riders', $d['riders']);
    echo json_encode($resOk(null));
    exit;
}

if (preg_match('#^/api/admin/dashboard/stats$#', $uri) && $method === 'GET') {
    $storeId = trim((string)($get['storeId'] ?? ''));
    $now = new DateTimeImmutable('now');
    $year = (int)($get['year'] ?? $now->format('Y'));
    $month = (int)($get['month'] ?? $now->format('n'));
    if ($year < 2000 || $year > 2100 || $month < 1 || $month > 12) {
        echo json_encode($resErr('year 或 month 参数无效'));
        exit;
    }
    $lastDay = (int) (new DateTimeImmutable(sprintf('%04d-%02d-01', $year, $month)))->format('t');
    $rangeStart = sprintf('%04d-%02d-01', $year, $month);
    $rangeEnd = sprintf('%04d-%02d-%02d', $year, $month, $lastDay);
    $d = Store::all();
    $stores = $d['stores'] ?? [];
    $storeNameMap = [];
    foreach ($stores as $s) {
        $storeNameMap[(string)($s['id'] ?? '')] = $s['name'] ?? '';
    }
    $ordersRaw = $d['orders'] ?? [];
    $allOrders = [];
    foreach ($ordersRaw as $o) {
        $allOrders[] = $o;
    }
    $isPaid = fn($o) => in_array($o['status'] ?? '', ['paid', 'delivering', 'done'], true);
    $inStore = fn($o) => $storeId === '' || (string)($o['storeId'] ?? '') === $storeId;
    $inMonth = function ($o) use ($rangeStart, $rangeEnd) {
        $dt = substr($o['createTime'] ?? '', 0, 10);
        return $dt !== '' && $dt >= $rangeStart && $dt <= $rangeEnd;
    };
    $filtered = array_values(array_filter($allOrders, fn($o) => $inStore($o) && $inMonth($o)));
    $paidOrders = array_values(array_filter($filtered, $isPaid));
    $revenue = 0.0;
    foreach ($paidOrders as $o) {
        $revenue += floatval($o['total'] ?? 0);
    }
    $pendingCount = count(array_filter($filtered, fn($o) => ($o['status'] ?? '') === 'pending'));
    $todayStr = $now->format('Y-m-d');
    $todayOrders = array_values(array_filter($allOrders, fn($o) => $inStore($o) && substr($o['createTime'] ?? '', 0, 10) === $todayStr));
    $todayPaid = array_values(array_filter($todayOrders, $isPaid));
    $todayRevenue = 0.0;
    foreach ($todayPaid as $o) {
        $todayRevenue += floatval($o['total'] ?? 0);
    }
    $byDay = [];
    for ($day = 1; $day <= $lastDay; $day++) {
        $ds = sprintf('%04d-%02d-%02d', $year, $month, $day);
        $dayOrders = array_values(array_filter($filtered, fn($o) => substr($o['createTime'] ?? '', 0, 10) === $ds));
        $dayPaid = array_values(array_filter($dayOrders, $isPaid));
        $dayRev = 0.0;
        foreach ($dayPaid as $o) {
            $dayRev += floatval($o['total'] ?? 0);
        }
        $byDay[] = ['date' => $ds, 'day' => $day, 'revenue' => round($dayRev, 2), 'count' => count($dayPaid)];
    }
    $byPayType = ['balance' => 0.0, 'online' => 0.0, 'other' => 0.0];
    foreach ($paidOrders as $o) {
        $p = (string)($o['payType'] ?? 'online');
        $t = floatval($o['total'] ?? 0);
        if ($p === 'balance') {
            $byPayType['balance'] += $t;
        } elseif ($p === 'online') {
            $byPayType['online'] += $t;
        } else {
            $byPayType['other'] += $t;
        }
    }
    $byPickup = ['delivery' => 0, 'pickup' => 0, 'store_counter' => 0, 'other' => 0];
    foreach ($paidOrders as $o) {
        $t = (string)($o['pickupType'] ?? 'delivery');
        if ($t === 'delivery') {
            $byPickup['delivery']++;
        } elseif ($t === 'pickup') {
            $byPickup['pickup']++;
        } elseif ($t === 'store_counter') {
            $byPickup['store_counter']++;
        } else {
            $byPickup['other']++;
        }
    }
    $orderCount = count($paidOrders);
    echo json_encode($resOk([
        'storeId' => $storeId,
        'storeName' => $storeId !== '' ? ($storeNameMap[$storeId] ?? '未知店铺') : '全部门店',
        'year' => $year,
        'month' => $month,
        'rangeStart' => $rangeStart,
        'rangeEnd' => $rangeEnd,
        'summary' => [
            'revenue' => number_format($revenue, 2, '.', ''),
            'orderCount' => $orderCount,
            'avgOrderAmount' => $orderCount ? number_format($revenue / $orderCount, 2, '.', '') : '0.00',
            'pendingCount' => $pendingCount,
        ],
        'today' => [
            'revenue' => number_format($todayRevenue, 2, '.', ''),
            'count' => count($todayPaid),
        ],
        'byDay' => $byDay,
        'byPayType' => [
            'balance' => number_format($byPayType['balance'], 2, '.', ''),
            'online' => number_format($byPayType['online'], 2, '.', ''),
            'other' => number_format($byPayType['other'], 2, '.', ''),
        ],
        'byPickup' => $byPickup,
    ]));
    exit;
}

if (preg_match('#^/api/admin/order/list$#', $uri) && $method === 'GET') {
    $status = $get['status'] ?? '';
    $startDate = $get['startDate'] ?? '';
    $endDate = $get['endDate'] ?? '';
    $riderId = $get['riderId'] ?? '';
    $d = Store::all();
    $orders = $d['orders'] ?? [];
    $riders = $d['riders'] ?? [];
    $map = ['paid' => '待确认', 'delivering' => '配送中', 'done' => '已完成'];
    $list = [];
    foreach ($orders as $o) {
        $rider = null;
        foreach ($riders as $r) { if (($r['id'] ?? '') === ($o['riderId'] ?? '')) { $rider = $r; break; } }
        $list[] = array_merge($o, [
            'statusText' => $map[$o['status'] ?? ''] ?? $o['status'],
            'userName' => '用户',
            'riderName' => $o['riderName'] ?? ($rider ? $rider['name'] : '-')
        ]);
    }
    if ($status) $list = array_values(array_filter($list, fn($o) => ($o['status'] ?? '') === $status));
    if ($startDate) $list = array_values(array_filter($list, fn($o) => substr($o['createTime'] ?? '', 0, 10) >= $startDate));
    if ($endDate) $list = array_values(array_filter($list, fn($o) => substr($o['createTime'] ?? '', 0, 10) <= $endDate));
    if ($riderId) $list = array_values(array_filter($list, fn($o) => ($o['riderId'] ?? '') === $riderId));
    $count = count($list);
    $amount = 0;
    foreach ($list as $o) $amount += floatval($o['total'] ?? 0);
    $list = array_reverse($list);
    echo json_encode($resOk(['list' => $list, 'count' => $count, 'amount' => number_format($amount, 2, '.', '')]));
    exit;
}

if (preg_match('#^/api/admin/order/confirm$#', $uri) && $method === 'POST') {
    $orderId = $input['orderId'] ?? '';
    $d = Store::all();
    if (isset($d['orders'][$orderId])) {
        $d['orders'][$orderId]['status'] = 'delivering';
        Store::set('orders', $d['orders']);
    }
    echo json_encode($resOk(null));
    exit;
}

if (preg_match('#^/api/admin/order/assignRider$#', $uri) && $method === 'POST') {
    $orderId = $input['orderId'] ?? '';
    $riderId = $input['riderId'] ?? '';
    $d = Store::all();
    $rider = null;
    foreach ($d['riders'] ?? [] as $r) { if (($r['id'] ?? '') === $riderId) { $rider = $r; break; } }
    if (isset($d['orders'][$orderId]) && $rider) {
        $d['orders'][$orderId]['riderId'] = $riderId;
        $d['orders'][$orderId]['riderName'] = $rider['name'];
        Store::set('orders', $d['orders']);
    }
    echo json_encode($resOk(null));
    exit;
}

/**
 * 余额订单退款（JSON 存储 / php -S 场景）。在线支付退款需走 Node + 微信。
 */
if (preg_match('#^/api/admin/order/refund$#', $uri) && $method === 'POST') {
    $orderId = $input['orderId'] ?? $input['id'] ?? '';
    $d = Store::all();
    $orders = $d['orders'] ?? [];
    if ($orderId === '' || !isset($orders[$orderId])) {
        echo json_encode($resErr('订单不存在'));
        exit;
    }
    $o = $orders[$orderId];
    $st = (string)($o['status'] ?? '');
    if (!in_array($st, ['paid', 'delivering', 'done'], true)) {
        echo json_encode($resErr('仅待确认、配送中、已完成订单可退款'));
        exit;
    }
    $total = floatval($o['total'] ?? 0);
    $already = floatval($o['refundedAmount'] ?? 0);
    $remain = max(0, round($total - $already, 2));
    if ($remain < 0.01) {
        echo json_encode($resErr('该订单已无可退金额'));
        exit;
    }
    $rawAmt = $input['amount'] ?? null;
    if ($rawAmt === null || $rawAmt === '') {
        $reqAmt = $remain;
    } else {
        $reqAmt = round(floatval(str_replace(',', '', (string)$rawAmt)), 2);
    }
    if (!($reqAmt > 0)) {
        echo json_encode($resErr('退款金额无效'));
        exit;
    }
    $reqAmt = min($reqAmt, $remain);
    if ($reqAmt < 0.01) {
        echo json_encode($resErr('退款金额至少 0.01 元'));
        exit;
    }
    $payType = strtolower(trim((string)($o['payType'] ?? 'online')));
    $newRefunded = round($already + $reqAmt, 2);
    $fully = $newRefunded >= $total - 0.001;
    $nextStatus = $fully ? 'refunded' : $st;
    if ($payType !== 'balance') {
        echo json_encode($resErr('PHP 存储模式下仅支持余额订单退款；在线支付请使用 Node 服务并配置微信'));
        exit;
    }
    $rawUid = trim((string)($o['userId'] ?? ''));
    if ($rawUid === '') {
        echo json_encode($resErr('订单缺少用户，无法退回余额'));
        exit;
    }
    $users = $d['users'] ?? [];
    $userKey = null;
    if (isset($users[$rawUid])) {
        $userKey = $rawUid;
    } else {
        foreach ($users as $k => $u) {
            if (!is_array($u)) {
                continue;
            }
            $id = (string)($u['id'] ?? '');
            $oid = (string)($u['openid'] ?? '');
            $uno = strtoupper(trim((string)($u['userNo'] ?? '')));
            if ($id === $rawUid || $oid === $rawUid || ($uno !== '' && strtoupper($rawUid) === $uno)) {
                $userKey = is_string($k) && $k !== '' ? $k : $id;
                break;
            }
        }
    }
    if ($userKey === null || !isset($users[$userKey])) {
        echo json_encode($resErr('下单用户不存在，无法退回余额'));
        exit;
    }
    $bal = floatval($users[$userKey]['balance'] ?? 0);
    $users[$userKey]['balance'] = number_format($bal + $reqAmt, 2, '.', '');
    $o['refundedAmount'] = $newRefunded;
    $o['status'] = $nextStatus;
    $orders[$orderId] = $o;
    Store::set('users', $users);
    Store::set('orders', $orders);
    echo json_encode($resOk([
        'refundAmount' => $reqAmt,
        'refundedAmount' => $newRefunded,
        'refundableRemain' => max(0, round($total - $newRefunded, 2)),
        'status' => $nextStatus,
        'payType' => 'balance',
        'userBalance' => $users[$userKey]['balance'],
    ]));
    exit;
}

/** 修正累计已退款 + 余额联动（JSON 存储） */
if (preg_match('#^/api/admin/order/correct-refund$#', $uri) && $method === 'POST') {
    $orderId = $input['orderId'] ?? $input['id'] ?? '';
    $targetRaw = $input['refundedAmount'] ?? $input['correctRefundedAmount'] ?? null;
    $d = Store::all();
    $orders = $d['orders'] ?? [];
    if ($orderId === '' || !isset($orders[$orderId])) {
        echo json_encode($resErr('订单不存在'));
        exit;
    }
    if ($targetRaw === null || $targetRaw === '') {
        echo json_encode($resErr('请指定修正后的累计已退款金额'));
        exit;
    }
    $o = $orders[$orderId];
    $total = floatval($o['total'] ?? 0);
    $oldRef = round(floatval($o['refundedAmount'] ?? 0), 2);
    $target = round(floatval(str_replace(',', '', (string)$targetRaw)), 2);
    if ($target < 0 || $target > $total + 0.001) {
        echo json_encode($resErr('累计已退款须在 0～订单实付之间'));
        exit;
    }
    $delta = round($target - $oldRef, 2);
    if (abs($delta) < 0.005) {
        echo json_encode($resOk(['skipped' => true, 'message' => '与当前已退金额一致', 'refundedAmount' => $oldRef]));
        exit;
    }
    $payType = strtolower(trim((string)($o['payType'] ?? 'online')));
    $nextStatus = (string)($o['status'] ?? 'paid');
    if ($target >= $total - 0.001) {
        $nextStatus = 'refunded';
    } else {
        $rs = strtolower(trim((string)($input['restoreStatus'] ?? '')));
        if (in_array($rs, ['paid', 'delivering', 'done'], true)) {
            $nextStatus = $rs;
        } elseif ($nextStatus === 'refunded') {
            $nextStatus = 'paid';
        }
    }
    if ($payType !== 'balance') {
        if ($delta > 0) {
            echo json_encode($resErr('在线支付不可在本接口调高已退金额'));
            exit;
        }
        $o['refundedAmount'] = $target;
        $o['status'] = $nextStatus;
        $orders[$orderId] = $o;
        Store::set('orders', $orders);
        echo json_encode($resOk(['refundedAmount' => $target, 'status' => $nextStatus, 'payType' => 'online', 'delta' => $delta]));
        exit;
    }
    $rawUid = trim((string)($o['userId'] ?? ''));
    $users = $d['users'] ?? [];
    $userKey = null;
    if (isset($users[$rawUid])) {
        $userKey = $rawUid;
    } else {
        foreach ($users as $k => $u) {
            if (!is_array($u)) {
                continue;
            }
            $id = (string)($u['id'] ?? '');
            $oid = (string)($u['openid'] ?? '');
            $uno = strtoupper(trim((string)($u['userNo'] ?? '')));
            if ($id === $rawUid || $oid === $rawUid || ($uno !== '' && strtoupper($rawUid) === $uno)) {
                $userKey = is_string($k) && $k !== '' ? $k : $id;
                break;
            }
        }
    }
    if ($userKey === null || !isset($users[$userKey])) {
        echo json_encode($resErr('无法解析下单用户'));
        exit;
    }
    $bal = floatval($users[$userKey]['balance'] ?? 0);
    if ($delta > 0) {
        $users[$userKey]['balance'] = number_format($bal + $delta, 2, '.', '');
    } else {
        $take = -$delta;
        if ($bal + 0.0001 < $take) {
            echo json_encode($resErr('收回多退失败：用户余额不足'));
            exit;
        }
        $users[$userKey]['balance'] = number_format($bal - $take, 2, '.', '');
    }
    $o['refundedAmount'] = $target;
    $o['status'] = $nextStatus;
    $orders[$orderId] = $o;
    Store::set('users', $users);
    Store::set('orders', $orders);
    echo json_encode($resOk([
        'refundedAmount' => $target,
        'status' => $nextStatus,
        'payType' => 'balance',
        'delta' => $delta,
        'userBalance' => $users[$userKey]['balance'],
    ]));
    exit;
}

if (preg_match('#^/api/admin/user/list$#', $uri) && $method === 'GET') {
    $d = Store::all();
    $users = $d['users'] ?? [];
    if (empty($users)) $users = [['id' => 'u1', 'nickName' => '默认用户', 'avatarUrl' => '']];
    $orders = $d['orders'] ?? [];
    $list = [];
    foreach ($users as $u) {
        $uid = $u['id'] ?? '';
        $oc = 0;
        $oa = 0;
        foreach ($orders as $o) {
            if (($o['userId'] ?? '') === $uid) { $oc++; $oa += floatval($o['total'] ?? 0); }
        }
        $list[] = array_merge($u, ['orderCount' => $oc, 'orderAmount' => number_format($oa, 2, '.', '')]);
    }
    echo json_encode($resOk($list));
    exit;
}

if (preg_match('#^/api/admin/settings$#', $uri) && $method === 'GET') {
    $s = Store::get('settings') ?: [];
    $s['showRider'] = getShowRiderSwitch($s);
    echo json_encode($resOk($s));
    exit;
}

if (preg_match('#^/api/admin/settings/save$#', $uri) && $method === 'POST') {
    $banners = $input['banners'] ?? null;
    $merchant = $input['merchant'] ?? null;
    $adminList = $input['adminList'] ?? null;
    $showRider = $input['showRider'] ?? null;
    $d = Store::all();
    $s = $d['settings'] ?? ['banners' => [], 'merchant' => ['name' => '', 'address' => '', 'phone' => ''], 'adminList' => [['id' => 'admin', 'password' => 'admin123']], 'showRider' => true];
    if ($banners !== null) $s['banners'] = $banners;
    if ($merchant !== null) $s['merchant'] = array_merge($s['merchant'] ?? [], $merchant);
    if (is_array($adminList)) {
        $filtered = array_values(array_filter($adminList, fn($a) => !empty($a['id']) && !empty($a['password'])));
        if (!empty($filtered)) $s['adminList'] = $filtered;
    }
    if ($showRider !== null) $s['showRider'] = toBoolFlag($showRider, true);
    Store::set('settings', $s);
    echo json_encode($resOk(null));
    exit;
}

http_response_code(404);
echo json_encode(['code' => 404, 'msg' => 'Not Found']);
