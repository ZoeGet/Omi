# Omi UI 字模

`Firmware/include/omi_ui_font.h` 提供设备界面的固定中文、ASCII 和大号数字。字模采用 4 位覆盖率，在 RGB565 区域缓冲中混合。14 像素中文使用 FreeType 单色栅格化，ASCII 和大号文字使用抗锯齿。任务标题由电脑单独生成 160×16 单色位图。

来源：[Noto Sans CJK SC Regular](https://github.com/notofonts/noto-cjk/blob/f8d157532fbfaeda587e826d4cd5b21a49186f7c/Sans/OTF/SimplifiedChinese/NotoSansCJKsc-Regular.otf)，版本由提交 `f8d157532fbfaeda587e826d4cd5b21a49186f7c` 固定。源文件 SHA256：`2c76254f6fc379fddfce0a7e84fb5385bb135d3e399294f6eeb6680d0365b74b`。

源字体与派生字模采用 [SIL Open Font License 1.1](OFL.txt)，版权与字体内嵌声明见 [NOTICE.txt](NOTICE.txt)。分发字模时保留这两个文件。字模许可独立于项目代码许可。

## 生成字模

常规固件构建直接使用仓库中的头文件。维护字模时，准备上述版本的源字体、Python 3.10+ 和 Pillow 12.3.0，在仓库根目录运行以下命令。

```powershell
python Firmware/scripts/generate_ui_font.py <本地字体路径>
python Firmware/scripts/generate_ui_font.py <本地字体路径> --check
```

生成器先核对源字体的 SHA256。`LABELS` 包含“每周限额·剩余”“短按取消”等固定文案，`SIZES` 定义各字号的字符集。修改文案后，请同步更新字符集并重新生成头文件。
