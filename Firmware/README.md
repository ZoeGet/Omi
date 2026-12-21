# Omi 固件开发

本目录为 ESP32-S3 设备固件。项目概览与 Windows 使用指南见[仓库首页](../README.md)，USB/WSS 协议见[DeviceBridge](../Tools/DeviceBridge/README.md)。

已经装好设备时，直接阅读[开机、配网与操作说明](../Tools/Desktop/QUICK_START.md)。以下构建命令均从仓库根目录执行。

## 硬件与工具链

本项目面向 PCB_1。日常使用和发布选 `omi`，开发排障选 `omi-debug`。两者使用同一块 ESP32-S3-WROOM-1-N16R8 板、16 MB Flash、8 MB OPI PSRAM 和同一分区表。`esp32-s3-devkitc-1` 是 PlatformIO 板型标识。其他板需要先核对引脚、外设、供电和内存模式。

两版均有时钟与温湿度、电量估算、Function 键切页和配对、USB 与 Wi-Fi 控制、任务卡和每周剩余额度、灯光回读及五状态监控灯效。均使用 RMT 驱动 15 颗 LED，首屏显示后自动点亮 50% 亮度的彩虹（档位 16），无需连接电脑，上限为 100%（档位 32）。正式版支持持续点亮，诊断版首次点亮后 600 秒自动关灯。

| 项目 | 工具链版本 |
| --- | --- |
| PlatformIO 平台 | Espressif32 6.12.0，固定于 `platformio.ini` |
| 框架 | Arduino-ESP32 2.0.17，应用主频 160 MHz |
| Arduino 包 | `3.20017.241212+sha.dcc1105b`（包版本，不是核心语义版本） |

两版均通过 PlatformIO 的 `framework = arduino` 构建。Arduino 包提供预编译的 ESP32-S3 SDK。项目在构建目录生成带 SOF 计数和 USB 发送修正的 `HWCDC.cpp`，安装目录中的驱动保持原样。

### 随固件提供的源码

- [PairingCrypto](lib/PairingCrypto) 使用 Mbed TLS 2.28.7 的 `library/ecjpake.c`、`hkdf.c` 和 `common.h`，为六位码配对提供 EC-JPAKE 和 HKDF。文件来自 PlatformIO `framework-espidf` 3.40407.240606 的 `components/mbedtls/mbedtls`，按 [Apache-2.0](lib/PairingCrypto/LICENSE) 使用。
- [UART0 控制台](src/uart_only) 取自同一包中的 ESP-IDF 4.4.7，按 [Apache-2.0](src/uart_only/LICENSE) 使用。包含 `vfs/vfs_console.c`、`vfs/private_include/esp_vfs_private.h`、`esp_system/panic.c` 和 `esp_system/port/include/port/panic_funcs.h`。两个 C 文件在加载 SDK 配置后关闭 USB 副控制台，系统日志走 UART0，USB 留给 Omi 协议和应用诊断。

## 设备界面

- **仪表盘**使用黑底橘猫主题，显示橘猫、时钟、日期、星期、温湿度、网络状态和估算电量。
- **任务页**单独显示一项任务的标题和状态，多项任务按行排列，最多显示四项，等待操作的任务优先。任务结束后，其余任务依次上移。空闲时橘猫打盹，开启监控后仍可查看本周剩余额度。
- **配对页**显示设备地址、六位配对码和倒计时。联网后长按 Function 约 3 秒进入，短按取消。平时短按 Function 切换仪表盘和任务页。

[Omi UI 字模和橘猫插画](assets/fonts/README.md)随固件编译。电脑将单个活动会话的标题排成一至两行 20 像素大字，多会话时使用 160×16 位图。界面使用 20,600 字节静态缓冲区，按区域刷新变化的内容。

[仪表盘预览](../Docs/dashboard.png)与[任务页预览](../Docs/tasks.png)均由固件绘图代码生成，采用模拟数据。屏幕实际显示请以装配后的设备为准。

## 选择固件与烧录

当前固件版本为 `0.1.0`，由 [platformio.ini](platformio.ini) 定义。先安装 PlatformIO，使用下方命令编译需要的环境。构建过程会生成驱动副本，无需手工修改 SDK。

| 环境 | 仅编译 | 应用镜像 |
| --- | --- | --- |
| `omi`（默认） | `pio run -d Firmware` | `Firmware/.pio/build/omi/firmware.bin` |
| `omi-debug` | `pio run -d Firmware -e omi-debug` | `Firmware/.pio/build/omi-debug/firmware.bin` |

`omi-debug` 继承 `omi`，启用串口诊断 `OMI_DIAGNOSTICS=1` 和定时关灯 `OMI_LED_TEST_TIMER=1`。两版共用屏幕读数、温湿度补偿、通信协议和桌面软件。每次 USB 或 Wi-Fi 握手都会报告固件名称和版本号，版本号来自 `platformio.ini` 中的 `OMI_FIRMWARE_VERSION`。

### 串口诊断

原生 USB CDC 的监视速率为 115200，DTR/RTS 关闭。串口监视器和桌面端分开使用。下表中的值用于识别版本和排查故障。

| 记录 | 使用方法 |
| --- | --- |
| `[BOOT] firmware=omi` 或 `firmware=omi-debug` | 两版均输出 `boot=rainbow brightness=16` 和 `cap=32`。正式版输出 `timer=disabled`，诊断版计时任务就绪时输出 `timer=ready limit_ms=600000` |
| `[Function]` | 短按切换 `page=tasks` 和 `page=dashboard`。联网后长按约 3 秒打开六位码配对页，短按取消 |
| `[SYS]`、`[NET]`、`[PROTO]` | 检查心跳、网络状态、各段最长耗时及串口通信。系统日志使用 UART0，避免与 USB 协议争用 |
| `[PWR]`、`[BAT-STATE]`、`[BAT-CAL]` | 查看供电状态、电池采样和滤波，见[电源说明](#pcb_1-电源信号) |
| `[AHT20] offsets=enclosure` | 查看补偿结果和原始码值。温湿度每 5 秒采样 |
| `[AHT20-RAW]`（仅诊断版） | 同一次有效定时测量的补偿前摄氏温度和相对湿度，与上一行 `[AHT20]` 对照，无需切换固件 |
| `[DIAG]`（仅诊断版） | 随约 2 秒一次的心跳输出可用堆、启动以来最低可用堆和可用 PSRAM（字节），以及 AHT20 错误码、连续失败次数和数据过期标志 |

联网任务运行在 CPU0，CPU1 主循环负责屏幕、Function 键、USB 和灯效。`[NET] worker=failed` 表示网络任务启动失败。

正式版的本地和监控灯效均可持续运行。仅诊断版从首个非黑帧开始计时。呼吸过零、调光、切换亮灯效果或切页不会重置计时。到期后应看到 `timeout` 和 `black_tx=1`，并另行确认 15 颗灯熄灭。再次使用前先明确应用“关闭灯光”。亮度调到零或选择黑色不会解除锁定。

两版在监控断联且没有其他有效监控来源时都会关灯。本地灯光设置可能在拔线后保留。出现异常发热或灯光失控时立即断电停止使用。

### 分区与升级

[分区表](partitions.csv)为 16 MB Flash 设计。`app0` 与 `app1` 各占 5 MiB。当前固件不使用语音模型，仍保留从 `0xA10000` 开始的 5 MiB `model` 分区。升级时请保留该区，不要按旧版语音项目的说明写入模型。

`firmware.bin` 是单个应用镜像。下方 PlatformIO 上传目标还可能写入引导程序、分区表和启动数据。升级已有设备时，若只允许更新应用，请先核对板上分区表、启动分区和回退方案，不要直接执行完整上传。全片擦除会丢失 NVS 中的网络、配对和偏好数据。

### 烧录模板

先备份 Flash 和 NVS，妥善保管含有设备凭据的回退镜像。请从托盘退出控制中心并关闭串口监视器，再用 `pio device list` 核对设备。下列上传命令会写入设备，替换端口占位符并确认板型后再执行。诊断版将环境参数替换为 `-e omi-debug`。

```powershell
pio device list
pio run -d Firmware -e omi -t upload --upload-port <实际串口>
pio device monitor -p <实际串口> -b 115200
```

### 上电自检

1. 检查 `[BOOT]` 的固件名、版本与 `[LCD]` 的 `size=428x142`。观察首屏和 15 颗灯的彩虹效果。
2. 短按 Function 两次，核对 `[Function]` 记录与实际页面。观察 `[SYS] alive ms=` 是否持续递增，检查是否反复重启或出现 `task_wdt`。
3. 联网后核对 `wifi=connected`、`[NET]` 的同步状态及屏幕时间。关闭监视器后，在桌面端连接并核对固件版本。设备握手与灯光回读不能替代实物观察。

## 引脚与供电

| 模块 | 当前连接 |
| --- | --- |
| NV3007 SPI | MOSI 11、SCK 12、DC 9、RES 14、CS 10、背光 21；142×428，横屏 428×142。PCB_1 以 8 MHz 初始化和发送命令，20 MHz 批量写入 RGB565 像素，开背光前调用 `setRotation(2)` |
| AHT20 I²C | SDA 39、SCL 38，地址 `0x38`，100 kHz，外部上拉至 3.3 V |
| WS2812B-2020-V6 | 15 颗，数据 GPIO47，经 330 Ω 到首颗，GRB/800 kHz，电源为 +3V3 |
| Function | GPIO15，外部上拉，低有效。短按切页，长按约 3 秒进入配对页 |
| Power | 长按开机，由硬件电源电路控制 |
| 外接电源与充电指示 | GPIO45 低时显示闪电，GPIO48 仅供串口诊断 |
| 电池 ADC | GPIO13；VBAT 经 100 kΩ/150 kΩ 分压，比例 0.6，100 nF 对地 |
| 无源蜂鸣器 | GPIO4 经 1 kΩ 驱动 S8050，10 kΩ 基极下拉，正端 3.3 V；保留 D1 续流二极管 |

最终版引脚以立创 EDA 的 PCB_1 和关联原理图为准。LCD 的 SDA/SCL 是 SPI MOSI/SCK；背光当前为高电平开启。蜂鸣器负端不能直连 GPIO，D1 阳极接集电极、阴极接 3.3 V；三极管脚序与器件电流需按实物核验。

电池百分比来自单节锂电电压估算，带载或充电时仅供参考；ADC 连续失败会使旧值过期并显示占位符。

## Wi-Fi、时间与离线运行

无已存网络时，开机约 5 秒后启动配网热点。仪表盘显示“配网中”，门户地址见串口 `[WIFI]` 的 `ap_ip`。热点参数与超时时间定义在 [wifi.h](include/network/wifi.h)，手机操作见[首次配网](../Tools/Desktop/QUICK_START.md#首次配网)。单次门户开放约 180 秒。

设备在 NVS 中保存最近成功连接的 5 个不同 SSID，同名网络更新密码。第 6 个网络会替换最久没有使用的记录。开机优先连接最近使用的网络，每组最多尝试 20 秒。运行中断线有 60 秒宽限期，配网门户开启期间及超时后都会继续重试。

联网后通过 `ntp.aliyun.com`、`pool.ntp.org` 和 `time.nist.gov` 校时，按 UTC+8 显示。首次同步失败时每 10 秒重试，成功后每小时复校。离线或尚未同步时，时钟显示 `--:--`，日期区域显示“配网中”或“等待联网校时”。USB 本地控制无需等待校时。

## PCB_1 电源信号

两版都将 GPIO45（VIN_PRESENT_N）和 GPIO48（CHG_STAT_N）配置为普通输入，使用板上 R19、R14 上拉。电压来自 GPIO13 分压采样，上电先采一次，此后约每 30 秒更新一次。

两版均启用电池采样滤波。每轮采 5 次，有效值至少 3 个时各去掉一个最高值和最低值，对剩余值求平均。再对连续两轮的结果取平均，用于串口电压和屏幕电量。启动、采样失败或数据过期后的首次有效读数直接使用本轮结果。持续变化可能多等一轮才完全反映出来。滤波可减小读数波动，固定偏差需单独校准。

两页都显示估算电量和电池图标。GPIO45 低时显示青色小闪电，表示外部供电。GPIO48 仅用于串口诊断。短时读取失败沿用最近有效值，无有效值或超过 120 秒未成功采样时显示 `--%`。

串口 115200、DTR/RTS 低。观察 `[PWR]` 中的 `gpio45`、`gpio48` 和从本次上电开始的累计 `counts`，顺序为 00、01、10、11，前一位是 GPIO45。主循环每隔至少 20 ms 采样一次，次数不代表精确持续时间，也不能排除更短的脉冲。仅当 `ok=1` 时使用最近一次 `bat_mv`，`age_ms` 是距上次成功采样的毫秒数。没有有效数据时 `bat_mv=-1`。

### 电池采样与校准

切换外接供电时，GPIO45 的变化会重置跨轮滤波。电压仅通过串口输出，屏幕显示估算百分比。充电由硬件管理。

串口保留 `[PWR]` 的原始电平和计数。`[BAT-STATE]` 每个系统心跳报告当前状态，`batch_valid=0` 表示没有可供对照的本轮样本。

| state | GPIO45 | GPIO48 | 含义 |
| --- | --- | --- | --- |
| `battery` | 高 | 任意 | 未检测到外接输入，按电池供电显示 |
| `external_stat_low` | 低 | 低 | 外接输入存在，充电指示被拉低 |
| `external_stat_high` | 低 | 高 | 外接输入存在，未观察到充电指示拉低 |

两种外接状态都显示同一个青色小闪电。[ETA6003 手册第 4 页](https://www.eta-semi.com/wp-content/uploads/2022/03/ETA6003_V2.7.pdf#page=4)将 STAT 定义为开漏状态输出。固件不根据该电平判断充满、电池是否在位或实际充电电流。

每轮成功采样后，`[BAT-CAL]` 记录启动以来的 `ms`、去极值后的 ADC 端电压 `adc_mv`、分压还原值 `batch_mv`、用于百分比估算的 `filtered_mv`、去极值前的有效样本数 `samples`、`percent` 和 `state`。电压校准需对照同一时刻、同一供电与负载下的电池端万用表读数和 `batch_mv`。记录多个不同电压点，保留独立的复核点。单次读数及充电过程的电压上升不能用于标定容量百分比。

## 温湿度补偿说明 / Sensor Compensation

AHT20 每 5 秒采样一次。读取或 CRC 校验失败时，固件保留最近有效值并标记过期。传感器靠近板上热源，装壳运行时读数可能偏暖，相对湿度随之偏低。

### 温度不准时怎么调

将 Omi 和参考温湿度计并排放置，保持日常供电和灯效，等读数稳定后比较多组数据。在 [aht20.h](include/drivers/aht20.h#L34) 中搜索 `kTemperatureCalibrationOffsetC`，按[编译环境](platformio.ini)选择对应分支。

| 编译环境 | 代码分支 | 温度和湿度处理 |
|---|---|---|
| 默认 `omi`、`omi-debug` | `OMI_AHT20_ENCLOSURE` | 温度 −7.0°C，调整温度也会改变湿度 |
| 测试版 `omi-fixed` | `OMI_AHT20_FIXED` | 温度 −8.8°C，湿度独立加 6.8 个百分点，串口显示 `offsets=fixed` |
| 对照版 `omi-raw` | `OMI_AHT20_NO_OFFSETS` | 无整机补偿，串口显示 `offsets=none` |

**新温度补偿值 = 当前补偿值 + 参考温度 − 屏幕温度**。显示偏高就减小补偿值，偏低就增大。例如使用 `omi-fixed` 时，若显示比参考高 0.5°C，将 `-8.8F` 改成 `-9.3F`。湿度可单独调整同一分支的 `kHumidityCalibrationOffsetPercent`。这组固定值仅依据一台装壳样机在电池供电、低湿度下的两次对照估算，其他环境需复测。

从仓库根目录运行 `pio run -d Firmware -e omi-fixed`，再烧录对应版本的应用镜像。若修改的是默认版，请将环境名换为 `omi`。只修改源码不会改变设备读数。

### 默认版和诊断版的换算方式

`omi` 和 `omi-debug` 均使用装壳补偿。诊断版可在串口对照同一帧的补偿前后读数。

每次有效测量都从传感器温度减去 `7 °C`。假定机内外水汽分压相近，按 [Magnus 公式](https://www.weather.gov/media/epz/mesonet/CWOP-WMO8.pdf#page=119) 用传感器温度与估算室温的饱和水汽压比折算相对湿度，结果限于 0–100 %RH，不叠加固定湿度偏移。例如 31.91 °C、19.38 %RH 约对应 24.91 °C、29.11 %RH。串口 `[AHT20] offsets=enclosure` 的 `t_c`、`rh_pct` 为补偿后结果，`raw_t`、`raw_rh` 保留原始码值。

补偿针对室内稳定运行的设备。刚开机时可能低估温度、高估湿度。供电、灯效和外壳通风也会影响估算。比较读数时，请将设备与参考表放在同一环境中，等两者读数稳定。

> **English** — The temperature and humidity offsets are device-specific field calibration values, not sensor-datasheet constants. Recalibrate them if the thermal layout, load, lighting, power source, or enclosure changes.
