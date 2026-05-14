<?php
/**
 * 数据存储（JSON 文件，生产环境可替换为 MySQL）
 */
class Store {
    private static $file;
    private static $data;

    private static function path() {
        if (!self::$file) {
            self::$file = __DIR__ . '/data/store.json';
        }
        return self::$file;
    }

    private static function load() {
        if (self::$data === null) {
            $p = self::path();
            if (file_exists($p)) {
                self::$data = json_decode(file_get_contents($p), true) ?: [];
            } else {
                self::$data = [
                    'users' => [],
                    'addresses' => [],
                    'categories' => [
                        ['id' => 1, 'name' => '热销'],
                        ['id' => 2, 'name' => '主食'],
                        ['id' => 3, 'name' => '小吃'],
                        ['id' => 4, 'name' => '饮品']
                    ],
                    'goods' => [
                        ['id' => 1, 'categoryId' => 1, 'name' => '招牌牛肉饭', 'desc' => '精选牛肉', 'price' => 28, 'activityPrice' => 25, 'sales' => 999, 'image' => '', 'spec' => '大份'],
                        ['id' => 2, 'categoryId' => 1, 'name' => '鸡排饭', 'desc' => '酥脆鸡排', 'price' => 22, 'activityPrice' => '', 'sales' => 666, 'image' => '', 'spec' => ''],
                        ['id' => 3, 'categoryId' => 2, 'name' => '蛋炒饭', 'desc' => '家常味道', 'price' => 15, 'activityPrice' => '', 'sales' => 333, 'image' => '', 'spec' => ''],
                        ['id' => 4, 'categoryId' => 4, 'name' => '珍珠奶茶', 'desc' => '经典奶茶', 'price' => 12, 'activityPrice' => 10, 'sales' => 888, 'image' => '', 'spec' => '大/中/小']
                    ],
                    'carts' => [],
                    'orders' => [],
                    'riders' => [],
                    'settings' => ['banners' => [], 'merchant' => ['name' => '', 'address' => '', 'phone' => ''], 'adminList' => [['id' => 'admin', 'password' => 'admin123']], 'showRider' => true],
                    'orderId' => 1,
                    'cartId' => 1,
                    'adminTokens' => []
                ];
            }
        }
        return self::$data;
    }

    public static function save() {
        $dir = dirname(self::path());
        if (!is_dir($dir)) mkdir($dir, 0755, true);
        file_put_contents(self::path(), json_encode(self::$data, JSON_UNESCAPED_UNICODE));
    }

    public static function get($key) {
        $d = self::load();
        return $d[$key] ?? null;
    }

    public static function set($key, $val) {
        self::load();
        self::$data[$key] = $val;
        self::save();
    }

    public static function all() {
        return self::load();
    }

    public static function addAdminToken($token) {
        self::load();
        if (!isset(self::$data['adminTokens'])) self::$data['adminTokens'] = [];
        self::$data['adminTokens'][] = $token;
        self::save();
    }

    public static function removeAdminToken($token) {
        self::load();
        if (isset(self::$data['adminTokens'])) {
            self::$data['adminTokens'] = array_values(array_filter(self::$data['adminTokens'], fn($t) => $t !== $token));
            self::save();
        }
    }

    public static function hasAdminToken($token) {
        $d = self::load();
        return in_array($token, $d['adminTokens'] ?? []);
    }
}
