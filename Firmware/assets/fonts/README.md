# Omi UI 字模

`Firmware/include/display/font.h` 提供设备界面的固定中文、ASCII 和大号数字。字模采用 4 位灰度抗锯齿，在 RGB565 区域缓冲中混合。生成器会加深 14、16、18 像素字模的细笔画，保留原字宽和间距。电脑单独生成任务标题。单会话采用 20 像素字号，每行 200×20 像素，四级灰度，最多两行。多会话采用 160×16 单色位图。

来源：[Noto Sans CJK SC Regular](https://github.com/notofonts/noto-cjk/blob/f8d157532fbfaeda587e826d4cd5b21a49186f7c/Sans/OTF/SimplifiedChinese/NotoSansCJKsc-Regular.otf)，版本由提交 `f8d157532fbfaeda587e826d4cd5b21a49186f7c` 固定。源文件 SHA256：`2c76254f6fc379fddfce0a7e84fb5385bb135d3e399294f6eeb6680d0365b74b`。

源字体与派生字模采用 [SIL Open Font License 1.1](OFL.txt)，版权与字体内嵌声明见 [NOTICE.txt](NOTICE.txt)。分发字模时保留这两个文件。字模许可独立于项目代码许可。

## 生成字模

常规固件构建直接使用仓库中的头文件。维护字模时，准备上述版本的源字体、Python 3.10+ 和 Pillow 12.3.0，在仓库根目录运行以下命令。

```powershell
python Firmware/scripts/generate_ui_font.py <本地字体路径>
python Firmware/scripts/generate_ui_font.py <本地字体路径> --check
```

生成器先核对源字体的 SHA256。`LABELS` 包含“每周限额·剩余”“短按 Function 取消”等固定文案，`SIZES` 定义各字号的字符集。修改文案后，请同步更新字符集并重新生成头文件。

## 黑底橘猫主题

仪表盘、任务页和配对页共用纯黑底色。颜色和字模混合逻辑见 [ui.cpp](../../src/display/ui.cpp)，图标、任务列表和配对页布局见 [orange.inc](../../src/display/orange.inc)。调整插画时请复核猫爪、星星和图标的边缘，避免旧背景色残留。桌面预览使用独立的 [SVG](../../../Tools/Desktop/src/orange-clock.svg)，修改设备插画后需要同步核对。

时钟使用 74 像素数字，配对码使用 46 像素数字。字模生成器为这两个字号增加描边。配对页的 IP 标签和地址共用 24 像素字模和同一条基线。

橘猫表情和图标由 `Firmware/scripts/generate_orange_art.cjs` 绘制，并按行压缩为 RGB565 数据。固件直接读取 `Firmware/include/display/sprites.h`，只解码当前刷新区涉及的行。修改插画后，在安装了 Node.js、Playwright 和 Chrome 的环境中，从仓库根目录运行 `node Firmware/scripts/generate_orange_art.cjs` 重新生成。
