<div align="center">

<h1>Omi</h1>

<p>桌面时钟 · 温湿度 · 可编程灯光 · Codex 任务与周额度</p>

<p><em>An ESP32-S3 desktop companion with a clock, environmental sensors,<br>15 RGB LEDs and a live Codex task display.</em></p>

<p>
  <img src="https://img.shields.io/badge/platform-Windows-0078D4" alt="桌面软件平台 Windows">
  <img src="https://img.shields.io/badge/hardware-ESP32--S3-orange" alt="硬件 ESP32-S3">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--2.0-green" alt="软件许可 GPL-2.0"></a>
</p>

<p>
  <a href="Tools/Desktop/QUICK_START.md">使用指南</a> ·
  <a href="#可以做什么--features">功能介绍</a> ·
  <a href="Firmware/README.md">固件开发</a> ·
  <a href="#硬件资料--hardware-resources">硬件资料</a> ·
  <a href="CONTRIBUTING.md">参与贡献</a>
</p>

</div>

---

**Omi 是一款基于 ESP32-S3 的桌面摆件。** 长按 Power 开机，短按 Function 在时钟和 Codex 任务页之间切换。使用 USB 或局域网连接电脑，就能控制灯光、查看任务和本周剩余额度。

本文介绍 PCB_1、配套固件和仓库中的 [Windows 控制中心 1.0.2](Tools/Desktop/README.md)。

## 可以做什么 / Features

| 功能 | 当前支持与条件 |
| --- | --- |
| 仪表盘 | 联网校时后显示时间和日期。两页均显示估算电量，闪电表示外接供电。温湿度来自 AHT20 |
| 任务页 | 单个会话的标题用大字显示，最多两行。多个会话按行排列，最多显示四项，结束后自动补位。当前任务有选项待回答时优先提示“等待操作” |
| 本周剩余 | 监控开启时，电脑显示 Codex 周额度和重置时间，设备显示剩余百分比。没有活动任务时仍可显示 |
| 灯光 | 15 颗 RGB 灯支持常亮、彩虹、呼吸、往返跑马、中心扩散及关闭。彩虹自动变色，其他灯效可选颜色 |
| Windows 控制 | USB 或已配对的 Wi-Fi 控制、固件版本显示、监控灯效配置、设备输出回读、主题和托盘 |
| 无线配对 | Omi 联网后长按 Function 约 3 秒，按屏幕地址和六位码配对。短按取消，电脑端可移除本机记录 |

PCB_1 的两版固件都支持上述功能。日常使用选 **`omi`**，开发排障选 **`omi-debug`**。诊断版通过串口额外输出补偿前的温湿度、传感器故障和内存状态。两版屏幕均显示[装壳补偿后的读数](Firmware/README.md#温湿度补偿说明--sensor-compensation)。

## 开始使用 / Getting started

### 已有 Omi 设备

1. 在 Windows x64 上安装 WebView2 Runtime，按[构建说明](Tools/Desktop/README.md#源码结构与构建)准备便携包。解压整个目录，运行 `Omi/Omi.exe`。
2. 按[使用指南](Tools/Desktop/QUICK_START.md)通过 USB 连接，或在同一局域网内配对。电脑可以接网线，Omi 使用 Wi-Fi。
3. 在“本地灯光”中选择灯效并应用。要查看任务，先安装并信任监控组件，再开启“Codex 监控”。

两版固件每次开机都会自动点亮 50% 亮度的彩虹，无需连接电脑。开机彩虹不覆盖已保存的灯光设置。设备记住上次应用的本地灯效、颜色和亮度，关灯保留偏好。Codex 独立使用设备保存的规则，默认运行红、等待黄、完成绿，均为 50% 亮度的扩散灯。桌面端以设备允许的最高亮度为 100%。正式版 `omi` 支持持续点亮。诊断版 `omi-debug` 从首次点亮起计时，10 分钟后自动熄灭。诊断版到时后，先应用“关闭灯光”再重新点亮。

### 从源码开发

```powershell
git clone https://github.com/ZoeGet/Omi.git
cd Omi
pio run -d Firmware
```

先安装 PlatformIO。以上命令构建默认固件 `omi`。构建诊断版请运行 `pio run -d Firmware -e omi-debug`。工具链、引脚和烧录步骤见[固件开发](Firmware/README.md)。

## 监控状态与隐私 / Monitoring and privacy

默认灯色为运行红、等待操作黄、完成或空闲绿。五种状态的颜色、亮度和灯效均可配置。来源异常也可能显示绿色，判断任务结果请查看 Codex。监控断联或租约到期后关灯。

固件通过 USB 和 Wi-Fi 心跳报告固件选中的控制来源、灯效、限亮后的亮度、关灯原因和保护剩余时间。桌面端的“当前灯效”与编辑预览分开显示。回读无法检测灯珠的实际发光、温度或供电。

周额度由桌面端通过本机 Codex 查询，约每 5 分钟刷新。`0%` 表示已用尽，`--%` 表示没有有效读数。设备只接收剩余百分比。

监控根据本机收到的事件和宿主进程判断任务状态。结束事件丢失时，屏幕可能继续显示上一次状态。详见 [CodexMonitor](Tools/CodexMonitor/README.md)。

开启任务屏后，软件会读取本机标题索引，把**可识读的聊天标题位图发送到 Omi 设备并显示**。不传聊天正文、提示词、工具参数或回复正文；采集器仍会在本地保存会话/轮次/调用标识、工作目录、事件和宿主关联等元数据。这些信息及配对凭据应留在本机，不要随 Issue 或仓库公开。协议边界见[任务屏说明](Tools/DeviceBridge/README.md#业务快照--business-snapshots)。

### 监控会话数量限制

| 范围 | 限制 |
| --- | --- |
| 设备屏幕 | 最多四张活动任务卡；超过四个提示额外数量 |
| 当前监控视图 | 最多 16 条会话，包含运行、等待、未知及保留的最新结束记录。超限时提示来源异常 |
| 本机事件记录 | 独立存储，容量取决于磁盘空间。详见[会话容量](Tools/CodexMonitor/README.md#会话容量) |

## 硬件资料 / Hardware Resources

PCB_1 使用 **ESP32-S3-WROOM-1-N16R8**、NV3007 `142×428` LCD、AHT20、15 颗 WS2812B-2020-V6、Function 和 Power 两个按键及无源蜂鸣器。引脚及供电见[固件接线表](Firmware/README.md#引脚与供电)。

**下表为参考样板资料。原理图与 PCB_1 的接线有差异，请勿直接用于 PCB_1 投板。**

| 已公开资料 | 用途 |
| --- | --- |
| [原理图 PDF](Hardware/Schematic/Omi_Schematic.pdf) | 查看参考样板的电路连接 |
| [焊接照片](Hardware/Images/Welding.jpg) | 查看元件布局和安装方向 |

<details>
<summary>查看参考样板焊接照片</summary>

<img src="Hardware/Images/Welding.jpg" alt="Omi 参考样板 PCB 正反面焊接照片" width="520">

</details>

### 外壳模型 / Enclosure

| 零件 | STEP 文件 | 外形尺寸（X × Y × Z，单位 mm） |
| --- | --- | --- |
| 前盖 | [Omi_Front.step](Hardware/Enclosure/Omi_Front.step) | 89.00 × 44.29 × 14.90 |
| 后盖 | [Omi_Back.step](Hardware/Enclosure/Omi_Back.step) | 85.10 × 40.12 × 18.60 |

表中尺寸按单个零件在模型坐标轴上的最大跨度计算。打印或加工前，请结合实际电路板和屏幕复核开孔位置及装配间隙。

## 目录与贡献 / Repository and contributions

| 目录 | 内容 |
| --- | --- |
| [Firmware](Firmware/README.md) | 正式版和诊断版固件、硬件驱动及构建说明 |
| [Hardware](Hardware/) | 原理图、参考样板照片和[前盖、后盖的 STEP 模型](Hardware/Enclosure/) |
| [Tools/Desktop](Tools/Desktop/README.md) | Windows 界面、后台与便携包构建 |
| [Tools/CodexMonitor](Tools/CodexMonitor/README.md) | Hook 采集、宿主关联和状态判断 |
| [Tools/DeviceBridge](Tools/DeviceBridge/README.md) | USB/WSS 协议、配对、模拟及验证工具 |
| [Tools/Repository](Tools/Repository/) | 源码发布检查 |

欢迎通过 Issue 报告问题或提交 Pull Request。请提供版本、设备/环境、复现步骤与预期结果，并对日志脱敏。测试、注释格式和提交范围见[贡献指南](CONTRIBUTING.md)。

## 许可与素材 / License and assets

项目软件许可见 [GPL-2.0 LICENSE](LICENSE)。第三方组件适用各自许可，详见[第三方说明](Tools/Desktop/THIRD_PARTY_NOTICES.md)。软件许可不涵盖角色形象的使用权。使用或分发相关图案与应用图标前，请单独核对授权，详见[图标说明](Tools/Desktop/src-tauri/icons/README.md)。
