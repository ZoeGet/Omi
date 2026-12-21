# Omi Windows 控制中心

**Windows x64 · 1.0.2**　[快速开始](QUICK_START.md) · [更新日志](CHANGELOG.md) · [源码构建](#源码结构与构建)

控制中心通过 USB 或已配对的局域网连接 Omi。灯光可以单独使用。要把 Codex 任务送到设备，还需要本机运行的 Codex 和已经确认的监控组件。

## 使用与连接

- **已有便携包**　完整解压后运行 `Omi.exe`，保留相邻的 `omi-device/`。在“设备概览”选择 USB 串口，点击“连接设备”。连接后可核对固件名称和版本，点击“设备信息”查看回读详情。
- **准备无线连接**　先[让设备接入路由器](QUICK_START.md#首次配网)，再按[无线配对步骤](QUICK_START.md#无线连接与重新配对)授权电脑。配对页打开时会断开旧无线连接。短按 Function 可取消。
- **只体验界面**　在便携包的 `Omi` 文件夹中运行 `./Omi.exe --demo`。演示模式使用模拟设备，安装监控组件和实机验证请切回正常模式。

### 页面导航

| 页面 | 常用操作 |
| --- | --- |
| 设备概览 | 连接设备，选择本地灯光或 Codex 监控，查看设备输出、活动会话和通信往返时间 |
| 灯光与灯效 | 选择灯效、颜色和亮度，预览后应用 |
| 监控灯效 | 编辑五种状态的灯光规则并保存到设备 |
| 无线配对 | 配对、验证连接、更新设备地址或移除本机记录 |
| 连接诊断 | 分别检查设备连接、监控组件、Hook 事件、任务来源和通信统计 |
| 设置 | 调整主题、窗口行为、Codex 接入和状态来源 |

### 连接与配对管理

- 首页“设备连接”统一切换 USB / Wi-Fi。USB 选择与刷新串口；Wi-Fi 选择与刷新已保存设备，只有一台可用设备时自动选中，多台时手选。
- 断开后可从已保存设备的“更多操作”选择“从本机移除”。核对地址并确认后，当前电脑会忘记该地址的配对和待确认凭据，清除对应的自动连接偏好。Omi 端绑定保持不变，以后需重新配对。
- 更换网络后使用“重新查找”。“更多操作”提供完整地址和手动修改入口。请在地址或设备身份变化时核对实物。
- “检测配对状态”会读取设备状态并核对本机凭据。若配对结果待确认，点击“验证连接”。重新配对成功后，原电脑的凭据失效。
- 软件记住上次连接成功的设备和方式。连接中断时，按 2、4、8、16、30 秒的间隔最多重试五次。手动断开或取消后，需主动连接。恢复连接后，监控重新获取状态，手动灯光需重新应用。
- 在“连接诊断”中查看设备连接、监控组件、Hook 事件、任务监控、通信统计和最近 200 条操作结果。

### 灯光与设备输出

- 在“设备概览”中拖动滑杆预览亮度，松手时自动调光。0% 熄灯，调高即可点亮。亮度稳定约 1 秒后，设备保存设置。选择新灯效后，点击“应用灯光”切换灯效。灯光开关直接开关设备灯光，打开时应用当前设置。黑底橘猫模型使用电脑时间，点击“设备信息”可查看回读详情。
- **本地灯光**支持常亮、彩虹、呼吸、往返跑马、中心扩散和关闭。彩虹自动变色，切回单色灯效时恢复手选颜色。监控期间由任务状态控制灯效。
- **编辑预览**模拟 15 颗灯的效果。切页保留草稿，点击应用后发送至设备。命令确认表示设备已接收设置。
- **当前灯效**在概览和灯光与灯效页约每秒刷新，显示控制来源、灯效、基础颜色、有效亮度、保护倒计时或关灯原因。数据来自固件，实际发光和温度需观察实物。
- **亮度与定时**由固件控制。两版固件每次开机都会自动点亮 50% 亮度的彩虹，无需连接电脑。开机彩虹不覆盖已保存的灯光设置。设备记住上次应用的本地灯效、颜色和亮度，关灯保留偏好。Codex 独立使用设备保存的规则，默认运行红、等待黄、完成绿，均为 50% 亮度的扩散灯。桌面端以设备允许的最大亮度为 100%，按设备支持的档位调节。正式版 `omi` 支持持续点亮。诊断版 `omi-debug` 在点亮时显示 10 分钟保护倒计时，到时自动关灯。重新点亮前请在本地模式应用“关闭灯光”。正式版隐藏倒计时。

## 外观、窗口与托盘

设置提供浅色、深色和跟随系统三种主题。可拖动侧栏边缘调整宽度。按 Ctrl+K 搜索页面与功能。应用图标的来源与使用范围见[图标说明](https://github.com/ZoeGet/Omi/blob/main/Tools/Desktop/src-tauri/icons/README.md)。

默认点击关闭按钮会隐藏到系统托盘，保持连接和监控。单击托盘图标恢复窗口，右键选择“退出软件”会释放设备并退出后台。也可以在设置中选择关闭窗口时直接退出。

## 首次监控配置

首页提供三步向导，也可以在“设置”→“Codex 接入”中检查监控状态。安装、修复或卸载组件前请先断开设备。

1. 先断开设备连接并退出演示模式，核对运行中的 Codex 程序，或手动选择桌面/CLI 的 `Codex.exe`，安装采集组件。
2. 在 Codex 中审查并信任 Omi Hook；定义变化后按 Codex 提示重新审查。安装不自动授予信任。
3. 让 Codex 执行普通操作，再检测；只有本次安装收到真实事件且宿主关联正常才显示就绪。

采集器独立安装在 `%LOCALAPPDATA%/Omi/monitor-runtime/<安装ID>/`。安装程序备份并合并用户级 Hook，保留其他工具的配置。`CODEX_HOME` 默认使用 `~/.codex`。

启动时，Omi 检查所选 Codex 程序的路径。同一安装位置只有一个可识别的新版本时，程序会在校验通过后更新路径。若出现琥珀色的“Codex 监控需要确认”，点击“查看监控设置”，按提示在 Codex 中审查 Hook，执行一次普通工具操作后点击“重新检查”。详见[监控诊断](https://github.com/ZoeGet/Omi/blob/main/Tools/CodexMonitor/README.md#监控诊断)。

## 监控状态与灯效

**任务卡**　开启监控后，在 PCB_1 上短按 Function 进入任务页。单个会话的标题用大字显示，最多两行。多个会话按行排列，最多同时显示四项，等待操作的会话优先入选。任务结束后，其余项依次上移，新任务排在末尾。超过四个时提示额外数量。切回本地或监控断开后清空任务卡，PCB_1 保留所选页面。标题以可识读的位图发给设备，详见[任务屏协议](https://github.com/ZoeGet/Omi/blob/main/Tools/DeviceBridge/README.md#业务快照--business-snapshots)。

**本周剩余**　监控开启且固件声明 `weeklyQuota` 时，后台通过选中的本机 Codex 程序查询 `codex` 的 10080 分钟窗口。首次开启和此后约每 5 分钟刷新。刷新期间沿用上次有效值，查询超时等临时故障下最多显示至上次成功后 10 分钟。额度重置、来源失效或退出监控时清空。没有活动任务时仍能显示。电脑按本地时区显示重置时间，设备仅接收剩余百分比。查询结果仅缓存在内存中。`--%` 表示本次无有效数据，`0%` 表示已用尽。换账号后重新开启监控可立即刷新。

- 默认运行红、等待操作黄、完成/空闲绿；来源异常/无事件及会话离线默认绿，协议仍分别保留 unknown、idle、offline，不伪造完成。
- 当前任务有待选问题时，即使 Codex 仍在工作，任务卡和灯效也优先显示“等待操作”。收到对应回复后，若当前任务还有问题则继续等待。新任务接替后，旧问题仅保留记录。同步输入、权限审批和其他聊天的等待仍优先。
- 监控灯效页可分别修改五种状态的颜色、动效、亮度。设备全局 NVS `omi-monitor/profiles` 保存完整版本，USB/WSS 共用；ACK 确认后提示成功，重启加载后下一次监控沿用。保存不启动监控，也不改变开机灯光。
- 有效 USB 监控优先。USB 释放后仍有效的无线监控可接续，所有监控来源断联或超时后关灯。
- 当前监控视图最多 16 条会话，详见[会话容量](https://github.com/ZoeGet/Omi/blob/main/Tools/CodexMonitor/README.md#会话容量)。

## 版本与升级

桌面版本取自 `package.json`、Cargo 和 Tauri 的版本配置。本文对应 1.0.2 源码。仓库中的 1.1.0-rc.1 说明保留作历史候选版记录。历史发行附件可能使用不同的界面或数据目录。升级前请从托盘退出旧版，保留旧目录并备份 `%LOCALAPPDATA%/Omi/`。从旧名称 `OmiPet` 迁移时，请按[本地数据与隐私](QUICK_START.md#本地数据与隐私)中的步骤处理。升级软件不会写入设备固件。

## 源码结构与构建

桌面界面使用 Tauri 2、React 和 Fluent UI React。[Tools 分层](https://github.com/ZoeGet/Omi/blob/main/Tools/README.md) 按界面、状态来源、设备传输拆分。`App.tsx` 负责导航。`Overview.tsx` 和 `ConnectionDock.tsx` 负责首页和连接。`Pairing.tsx`、`Activity.tsx`、`Settings.tsx` 分别负责无线配对、连接诊断和设置。灯光、主题、窗口设置和监控向导分别使用独立组件。

Rust 只启动固定相邻路径 `omi-device/omi-device.exe` 并串行转发 JSON；请求与管道读写不阻塞界面。隐藏窗口保留后台，真正退出统一释放设备。原生命令仅接受主窗口调用；原生对话框只用于选择文件/目录，不开放任意程序执行或远程网络接口。

### 代码入口

- `src/backend.ts` 与后台通信，`src/deviceEvents.ts` 处理连接状态、指令回执和设备回读。
- `src/lighting.ts` 统一换算亮度和颜色，`src/useLocalLight.ts` 管理本次连接的灯光草稿和松手后发送的亮度。
- `backend.py` 分发命令，`worker.py` 负责连接和重试，`controller.py` 管理设备会话。USB 和 Wi-Fi 共用 `Tools/DeviceBridge/host_session.py`。配对、验证和设备查找由 `pairing_task.py` 在独立线程中执行。

`monitor_setup.py` 管安装，冻结后台 `--collect-hook` 调用 `bound_collector.collect_hook`，共享原生命周期与宿主关联逻辑。仅保存状态/关联元数据，不保存对话、工具参数或回复；设备传输使用连接内别名；支持任务屏的设备还接收本机标题索引生成的文字位图，不传正文。

### 构建 Windows 便携包

构建需要 Windows x64、Git、Node.js 24.12.0 或更高版本、Rust MSVC、Microsoft C++ Build Tools（使用 C++ 的桌面开发与 Windows SDK）、WebView2、Python 3.10+、CMake 和 Ninja。`node`、`npm`、`cargo`、`python`、`cmake`、`ninja` 需要在 PATH；Python 应使用 x64 解释器。从 Git 克隆仓库并保留 `.git`，打包时用它记录源码提交；请使用带 Git 元数据的工作目录。依赖版本由 npm/Cargo 锁文件、原生构建版本检查和 `requirements-build.txt` 管理。

Windows 配对组件需要单独准备 **Mbed TLS 2.28.7 完整源码**，目录中应包含 `CMakeLists.txt`、`include`、`library` 和 `LICENSE`。单独构建 DLL 时给下方 Python 命令加上 `--source <源码目录>`，打包时给 PowerShell 命令加上 `-MbedTlsSource <源码目录>`。默认路径为用户目录下的 `.platformio/packages/framework-espidf/components/mbedtls/mbedtls`。仅编译 Arduino 固件不一定会安装这份源码。

以下命令从仓库根目录开始，假定已准备好默认路径的 Mbed TLS。若使用其他位置，请在构建 DLL 和打包两步中分别指定源码目录。

```powershell
cd Tools/Desktop
python -m venv .venv
./.venv/Scripts/Activate.ps1
npm ci
python -m pip install -r requirements-build.txt
python ../DeviceBridge/native/build_windows.py
python -m unittest discover -s tests -v
npm test
npm run build
./build_windows.ps1 -Python python
```

前端测试放在 `tests/frontend/`，用 `npm test` 运行。后端测试放在 `tests/backend/`，用 `python -m unittest discover -s tests` 运行。同目录的 `verify_*.py` 用于手动连接 USB 设备验证，自动测试不会运行这些脚本。验证打包后的后台程序时使用 `tests/backend/verify_packaged_usb.py`。

打包默认输出到 `release/<版本>/`，包括 `Omi/` 和 `Omi-Windows-<版本>.zip`。再次打包同一版本时，用 `-OutputRoot` 指向新的目录，保留原包。脚本核对 npm、Cargo 和 Tauri 版本并输出 ZIP 的 SHA256。单独复制内部程序不能运行。浏览器预览 `npm run dev` 仅监听本机，不能操作设备。运行 `Omi.exe --demo` 可使用模拟设备。Tauri 开发模式需先把 `build/helper/omi-device/` 复制至 `src-tauri/target/debug/`。

便携包包含 Python、串口与 WSS 依赖、原生 PAKE DLL、`LICENSE.txt` 和第三方许可。根目录提供 `使用说明.md`，`docs/CHANGELOG.md` 按版本从新到旧排列，`licenses/` 收录许可与图标说明。`docs/SOURCE_VERSION.txt` 记录构建时的 Git 基线提交、源码链接和工作树状态。依赖及许可见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
