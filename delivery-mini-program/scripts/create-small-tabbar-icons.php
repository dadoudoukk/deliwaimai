<?php
/**
 * 创建小于 40KB 的 tabBar 图标（微信小程序限制）
 * 运行: php scripts/create-small-tabbar-icons.php
 */
$dir = __DIR__ . '/../static/tabbar';
if (!is_dir($dir)) mkdir($dir, 0755, true);

$icons = [
    ['home.png', [153, 153, 153]],
    ['home-active.png', [255, 107, 53]],
    ['order.png', [153, 153, 153]],
    ['order-active.png', [255, 107, 53]],
    ['cart.png', [153, 153, 153]],
    ['cart-active.png', [255, 107, 53]],
    ['my.png', [153, 153, 153]],
    ['my-active.png', [255, 107, 53]],
];

$size = 81;
foreach ($icons as [$name, $color]) {
    $img = imagecreatetruecolor($size, $size);
    if (!$img) die("GD not available\n");
    $transparent = imagecolorallocatealpha($img, 0, 0, 0, 127);
    imagefill($img, 0, 0, $transparent);
    imagesavealpha($img, true);
    $c = imagecolorallocate($img, $color[0], $color[1], $color[2]);
    imagefilledellipse($img, $size/2, $size/2, $size-4, $size-4, $c);
    $path = $dir . '/' . $name;
    imagepng($img, $path, 9);
    imagedestroy($img);
    $kb = round(filesize($path) / 1024, 1);
    echo "Created: $name ({$kb}KB)\n";
}
echo "Done! All icons under 40KB.\n";
