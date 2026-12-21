# Omi 共用通信协议

本目录提供 [Windows 控制中心](../Desktop/README.md)与 PCB_1 之间的 USB/WSS 协议、状态桥接和模拟器。无线连接支持六位码配对、凭据保存及重连认证。

| 文件 | 职责 |
| --- | --- |
| `protocol.py` | 有界解码、信封/快照校验、会话别名及有效期转换 |
| `host_session.py` | USB、Wi-Fi 和模拟连接共用的握手、能力协商与应答校验 |
| `simulator.py`、`demo.py` | 无设备模拟与重试/过期验证 |
| `usb_client.py`、`bridge.py` | 共用串口配置与重开、请求确认和 Hook 状态桥接 |
| `wss_stream.py` | 已认证 WSS 字节流适配，复用 USB 的确认、重试及状态桥接 |

`omi`（默认）和 `omi-debug` 均支持 USB 任务与灯光控制、20 ms 短信号过滤、Function 键配对、认证 WSS、`lightOutput` 和 `weeklyQuota`。USB 有效监控优先，释放后可由无线接续。诊断版多出的串口日志保持独立，不改变协议。

主机根据 `welcome.body` 选择功能。两版固件开机均自动点亮彩虹，亮度为 50%（档位 16），最高 100%（档位 32）。握手和心跳中的 `localPreset` 是设备保存的本地灯效，实际发光指令见 `lightOutput`。`omi` 支持持续点亮，`omi-debug` 从首个非黑帧起 600 秒后自动关灯。

## 传输与信封 / Transport and envelope

- USB：`@OMI ` + 一个紧凑 UTF-8 JSON 对象 + `\n`；兼容 `\r\n`。
- WebSocket：相同 JSON 对象作为一条文本消息，没有串口前缀；设备在 TLS 身份校验及日常双向 HMAC 认证后接受 `?` 探测及协议消息。
- 串口只将行首完全匹配前缀的内容交给协议解析。其他日志不执行为命令；前缀出现在日志中间也不会成为协议帧。
- JSON 大小上限计算 UTF-8 字节数，串口前缀/换行不计入。接收缓冲有界，超长帧丢至换行后重新同步；截断不执行，重复 JSON 键、非有限数常量、错误版本和非法标识均拒绝。

共同信封字段如下，所有字段必需，不接受额外顶层字段：

| 字段 | 类型与含义 |
| --- | --- |
| `v` | 整数 `1`，布尔值不等同版本号 |
| `boot` | 设备每次启动生成的 32 位小写十六进制标识 |
| `channel` | 每次连接生成的新标识，同上格式 |
| `session` | 主机为该连接生成的新标识；welcome 中为空字符串 |
| `seq` | uint32；welcome 为 0，主机命令从 1 严格递增，溢出前重新连接 |
| `type` | welcome、hello、heartbeat、snapshot、release、可选 light/monitorProfile 或 ack |
| `body` | 对象，由消息类型约束 |

三个标识分别防止设备重启、连接替换和主机会话混淆；无线配对与认证由独立的 PAKE、证书指纹和双向 HMAC 实现，详见 [PAIRING.md](PAIRING.md)。

## 握手与确认 / Handshake and acknowledgements

1. USB 通过 `\n@OMI ?\n` 发起探测，设备返回 welcome。模拟器调用 `open()` 创建连接。
2. PCB_1 在 `welcome.body` 中提供 `firmware`（`omi` 或 `omi-debug`）和 `firmwareVersion`（[platformio.ini](../../Firmware/platformio.ini) 中的 `OMI_FIRMWARE_VERSION`）。每次重新连接时，桌面端从本次握手读取固件信息。welcome 返回 `operations`、`maxJsonBytes`、`maxSessions`、`leaseMs`。主机取双方资源上限的较小值。PCB_1 支持 hello、heartbeat、snapshot、release、light 和 monitorProfile。`monitorLights=true` 表示支持监控灯效，`monitorGreenOff=true` 表示使用绿色回退和监控断联关灯策略。
   `brightnessLimit` 为 0–255 的整数，约束本地和监控输出亮度。
3. 主机发送序号 1 的 hello，正文严格为 `{"protocol":1}`，确认后才能发送其他操作。
4. 每条 ack 回显 boot/channel/session/seq 和 `command`，包含 `ok`、`code`、`duplicate`、`state`。主机检查关联标识与状态结构，不接受其他连接的确认。

主机一次只有一条待确认命令，没有隐藏发送队列。`retry()` 返回同一条规范化命令；调用方决定何时重试，没有预设重试间隔、次数或后台循环。设备只缓存最近一条命令的内容/结果：同序号同内容返回去重确认，同序号不同内容拒绝，缺号或旧号拒绝。去重确认复用原命令的成功/错误结果，但 state 反映回复时的当前状态，防止重试恢复已经过期的显示；重试不重复应用，也不延长租约或业务有效期。

握手后的正文/业务错误会消费该命令序号并返回失败确认，保留已应用状态；连接、会话或序号错误不消费序号。连接到期要求新握手，不能通过重试或迟到快照重新获得控制。

## 业务快照 / Business snapshots

### 任务卡

USB 和 Wi-Fi 共用快照解析。固件按槽位从小到大排列卡片，跳过空位，标题与状态一起移动。例如只收到 `slot=1` 时，唯一的卡片显示在左上角 01。固件拒绝重复槽位、越界值和重复会话。

支持设备任务屏的固件声明 `welcome.body.taskCards=true`；主机只向声明此能力的设备在 snapshot 中附加 `taskCards`。常规格式为 `{active,cards,labels?}`。最多四张卡，每项严格为 `slot/id/bitmap`：slot 为不重复的 0–3，id 必须对应本快照内 working/waitingApproval 会话，bitmap 为 160×16、逐行高位在前的单色标题图（320 字节，规范 Base64 428 字符）。可选 labels 为两个64×16单色中文状态标签（等待操作/正在处理，合计256字节、规范Base64 344字符）；缺失时使用固件内置中文状态。active 必须等于快照全部活动会话数，不截断灯光聚合。等待优先入选四卡。仍在显示的会话按原顺序向前补位，新入选会话排在末尾，slot 从 0 连续编号。超四个在设备提示额外数量。完整消息仍受 4096 字节及深度限制。

设备在握手时声明 `soloTitle=true` 且只有一个活动会话时，主机可发送 `taskCards={active,cards,soloRows}`。单张卡的 `bitmap` 为一行或两行 200×20 像素的标题，`soloRows` 标明行数。每个像素占两位，从高位到低位依次编码，每行 1000 字节，合并后使用标准 Base64。设备在两行之间留出 5 像素。两行超出消息容量时，主机用省略号把标题缩至一行。

任务标题仅从本机 `CODEX_HOME/session_index.jsonl`（默认 `~/.codex`）按会话 ID 读取，使用 Windows 系统字体栅格化并省略长标题；不读取聊天正文、提示词或工具内容，不写入采集记录，不在设备日志或桥接报告保存标题。标题索引缺失、损坏或超过 2 MiB 时回退为连接内会话编号；字体生成失败显示标题不可用。位图本身可被识读，包含标题信息，仅经已有 USB/可信 WSS 发给用户设备。

任务页为 428×142 横屏。黑底橘猫界面为单任务显示大字标题，多项任务从上到下排列。任务与快照同时生效并共用有效期。无活动任务时显示“暂无活动任务”，来源失效时清空列表并显示“无任务”。断开监控后设备保留所选页面。配对页优先显示。

### 会话状态

snapshot 正文包含：

| 字段 | 含义 |
| --- | --- |
| `revision` | 当前连接内递增的 uint32 快照版本；仅递增时可续期 |
| `validForMs` | uint32，显示状态的剩余有效期；未知快照可为 0 |
| `sourceLiveness` | 固定为 `unverified`，心跳仅表示通信状态 |
| `overallStatus` | 按各会话 display 计算的汇总 |
| `sessions` | 当前监控视图的完整会话集合。条目数超出协商容量时拒绝整帧 |

每个会话只有 `id`、`observed`、`display`、`host`：

- id 是本次主机连接内稳定的 s1、s2 等别名，不发送真实 Codex 会话 ID、路径、提示词、工具内容或回复。
- observed 保留最后业务观测；display 表示候选显示状态。工作、等待操作、空闲、离线及未知分别用 working、waitingApproval、idle、offline、unknown 表示。当前轮次有异步选项待回复时，允许 `observed=working` 与 `display=waitingApproval` 同时出现。任务卡和灯效遵循 display。
- host 表示进程查询结果，running 之外的结果不能支持非未知显示。running 本身也不证明聊天仍然存活。
- 汇总优先级：waitingApproval → working → unknown → idle → offline；空集合为 unknown。

`SnapshotMapper` 接收 [CodexMonitor](../CodexMonitor/README.md) 的状态视图。只有来源可读、进程 running、显式观测策略有效且年龄未过期时才保留非未知显示；会扣除视图生成后经过的时间，防止重复读取旧文件重启有效期。多个非未知会话使用最短剩余有效期；到期后整个快照显示未知，不伪造 Stop。

当前视图与连接内的会话别名分别受容量限制。别名或快照版本耗尽时需重新连接并创建新的 mapper。当前视图超限时，主机拒绝发送。

## 控制与故障 / Control and failure behavior

- `hello` 完成握手，有效 `snapshot` 进入监控模式。`heartbeat` 只续通信租约，业务快照单独计时。
- `release {}` 主动切回本地，恢复保存的本地效果。`release {"disconnect":true}` 用于退出监控连接。监控断联或租约到期时关灯，有其他有效监控来源时按优先级接续。
- ACK 的 `state` 包含 `mode`、`displayStatus`、`sourceLiveness`、`leaseActive` 和 `monitorOutput`。`monitorOutput` 的取值为 `local`、`connected` 或 `disconnected`。本连接的协议状态和板端实际采用的输出可分别读取。
- 默认监控灯效为 `working` 红色、`waitingApproval` 黄色，`idle`、`unknown`、`offline` 和空集合使用绿色。状态灯效可通过 `monitorProfile` 配置。

### 本地灯光

`light` 正文严格包含 `effect/red/green/blue/brightness`。`effect` 可选 `solid`、`rainbow`、`breathe`、`sweep`、`centerExpand` 或 `off`，四个数值字段为 0–255 整数。设备按输出上限限制亮度并自行播放动画。监控中返回 `monitor-mode-active`。同序号重试不会重新启动动画。本地设置可在断开连接后保留。诊断版定时关灯后，请先应用 `off` 再选择灯效。

### 监控快照中的周额度

固件通过 `welcome.body.weeklyQuota=true` 请求监控快照的可选字段 `weeklyRemaining`（整数 0–100）。未协商、读取失败或帧空间不足时省略。缺失即清除读数，0 为已用尽。设备按当前监控来源取值，任务标题失效时，有效的额度读数仍可显示。快照中断后至多保留一个连接租约，退出监控或断联清除。重置时间仅在电脑显示。

### 灯光输出回读

`omi` 和 `omi-debug` 在 `welcome.body` 宣告 `lightOutput: true` 和 `brightnessLimit`。只有成功的 `heartbeat` ACK 携带 `body.lightOutput`。USB 和认证 WSS 读取同一份板端输出，可能与当前会话的监控状态不同。快照引发的灯效变化在后续心跳可见。

| 字段 | 定义 |
| --- | --- |
| `owner` / `source` | `local` 本地设置、`monitor` 监控或 `off` 监控断联。来源为本地设置最后写入方或监控仲裁选中的 `usb`、`wifi`，初始为 `none` |
| `status` | 监控使用的五状态之一，其他情况为空字符串 |
| `effect` / `red` / `green` / `blue` / `brightness` | 生效灯效、基础 RGB 和限亮后的全局亮度。彩虹没有固定颜色，RGB 置零。呼吸暗帧保留灯效。关灯时灯效为 `off`，RGB 和亮度均为零 |
| `reason` | `active`、`boot`、`manual`、`profile`、`disconnect`、`zero-brightness`、`black` 或 `timeout` |
| `remainingSeconds` | `omi` 始终为 −1。`omi-debug` 计时前为 −1，计时中为向上取整的剩余秒数，超时锁定为 0。调光不重置计时。握手未标明版本时，桌面端根据正数剩余秒数显示倒计时 |

开机彩虹回读为 `owner=local`、`source=none`、`reason=active`、`effect=rainbow`、`brightness=16`。诊断版未接收本地命令就到期时，来源仍为 `none`，关灯原因为 `timeout`。旧版开机熄灯的回读仍可识别。

读取忙、RMT 不可用或关灯操作进行中时，`lightOutput` 为 `null`。主机清除显示值，等待新心跳。桌面端记录电脑接收时间 `lightOutputAt`，单位为 Unix 毫秒。

## 持久化监控灯效（monitorProfile）

只有 `welcome.body.operations` 声明 `monitorProfile` 时使用。`monitorProfile {}` 读取；写入正文为 `{"revision":当前版本,"profiles":{"working":Light,"waitingApproval":Light,"idle":Light,"unknown":Light,"offline":Light}}`，五项必须齐全且无多余字段；Light 与 `light` 的 effect/red/green/blue/brightness 约束相同。写入是设备全局配置，保留当前控制模式。实际改变时版本递增，先确认完整 ACK 能生成，再提交单键 NVS 存储并发布；同序号重试或相同配置不重复写入。

每条 ACK 正文包含 `monitorProfile={revision,profiles}`，包括冲突和失败回复。USB 与 WSS 共用版本。版本冲突返回 `monitor-profile-conflict`，存储失败返回 `monitor-profile-save-failed`，版本耗尽返回 `monitor-profile-revision-exhausted`。设备启动时从 NVS 加载配置，保持本地模式和关灯状态。

## 状态来源与运行参数

桌面端通过 `LifecycleReader` 核对事件和宿主进程。每轮评估的有效期预算为 30 秒，预留 8 秒传输时间，并扣除心跳到快照的耗时。通信心跳与业务状态独立。等待操作包含权限审批与当前任务的待选问题，详见 [CodexMonitor](../CodexMonitor/README.md#会话容量)。

PCB_1 协议上限为 JSON 4096 字节、16 条会话、深度 8。每轮接收 64 字节，USB TX 缓冲为 8192 字节，写等待 1 ms，租约 5000 ms。桌面端通信周期 1 秒，超时 2 秒，最多重试 1 次。

### 命令行桥接

日常使用无需单独运行桥接脚本。桌面端和脚本不能同时占用同一串口。

CLI 默认只传 `unknown`。使用实际状态需指定有效期、宿主绑定和 `--monitor-lights`。以下示例会占用串口并控制实体灯光。请先退出桌面端、核对端口和绑定文件，确认灯光可安全开启，在仓库根目录执行。

```powershell
New-Item -ItemType Directory -Force tmp | Out-Null
python Tools/DeviceBridge/bridge.py --port <实际串口> --max-json-bytes 4096 --max-sessions 16 --interval-seconds 1 --timeout-seconds 2 --retries 1 --duration-seconds 60 --max-age-seconds 30 --process-bindings <本机绑定文件> --monitor-lights --stop-file tmp/codex-bridge.stop --report tmp/codex-bridge-report.json
```

端口先重新枚举，report 选尚不存在的新路径；已有 stop 文件会阻止打开串口。Ctrl+C 或 stop 文件结束时尝试 release，只有匹配 ACK 才能报告释放确认；异常退出依靠设备租约。耗时超出周期不补发旧观测，租约到期重新握手。

## 构建与验证

Python 3.10+；先安装 `Tools/Desktop/requirements.txt` 中的依赖，涉及原生 PAKE 的测试需先按 [PAIRING.md](PAIRING.md) 准备 DLL。无设备测试：

```powershell
python -m unittest discover -s Tools/DeviceBridge/tests -v
python Tools/DeviceBridge/demo.py --max-json-bytes 4096 --max-sessions 16 --lease-ms 1000
```

模拟器示例使用 1000 ms 租约。原生检查 `tests/run_firmware_native.py` 需指定本机 cJSON 源码目录，Windows 还需指定 WSL 发行版。PCB_1 的[固件构建命令](../../Firmware/README.md#选择固件与烧录)适用于两个环境。

### USB 实机检查

本目录下的 `verify_*.py` 会向设备发送模拟任务，可能点亮灯带。运行前请断开桌面端连接，使用 `--help` 查看所需参数。

- `verify_challenge.py` 检查设备能否拒绝缺少心跳序号或重复使用旧序号的任务。
- `verify_lights.py` 检查运行、等待、空闲三种灯效和切回本地的日志。加上 `--check-lease` 后，还会单独检查通信超时后的灯光状态。当前固件会关灯，旧固件按握手声明的策略检查。灯效和亮度仍需目视确认。
- `verify_usb.py` 和 `verify_fallback.py` 用于未启用心跳挑战的协议测试固件。

## 隐私与配对

传输使用连接内别名和状态，任务卡包含可识读的标题位图。配对码仅在设备端主动打开配对页时显示。设备凭据存放在未加密的 NVS 分区。请保护设备、Flash 备份、配对密钥、日志和本机报告。
