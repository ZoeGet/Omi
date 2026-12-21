# Omi 的 Codex 任务监控 / Codex lifecycle monitor

Windows 主机端工具，读取 Codex Hook 的生命周期 JSON，按会话、轮次和工具调用 ID 保存状态。源码采集器只使用 Python 标准库，开发运行需 Python 3.10+；Windows 便携包已内置运行环境，终端用户无需安装 Python。

## 开启监控

1. 在 [Windows 控制中心](../Desktop/QUICK_START.md#开启-codex-任务监控)断开设备，选择实际运行的 Codex 程序并安装监控组件。
2. 在 Codex 中审查并信任 Omi Hook。执行一次普通工具操作，再回到 Omi 点击“重新检查”。
3. 连接设备并开启“Codex 监控”。短按 Function 可查看任务页。

安装只负责写入配置。看到“已收到 Codex 的状态更新”后，再核对任务页。若启动时出现“Codex 监控需要确认”，请点击“查看监控设置”，核对程序路径并重新确认 Hook。检测不到新事件时，先让 Codex 执行一次工具操作。

切回本地灯光或退出控制中心会停止向设备发送任务。若还希望停止本机采集，请断开设备，在“设置”→“Codex 接入”中选择“卸载监控组件”。卸载保留历史状态和配置备份。

## 从事件到设备显示

1. 采集器记录 Hook 事件与各轮次状态。桌面端校验事件与宿主进程的关联后，再决定用户看到的状态。
2. 当前任务有选项待回复时，任务卡和灯效可以显示“等待操作”，即使原始记录仍为 `working`。回答后重新判断。
3. [通信层](../DeviceBridge/README.md#业务快照--business-snapshots)将待操作任务优先放进最多四张卡片，任务结束后连续补位。

**周额度独立于任务事件。** [桌面后台](../Desktop/weekly_quota.py)通过本机 Codex 查询周窗口。没有活动任务时仍可显示本周剩余。缺少额度时先检查[桌面端与固件能力](../Desktop/QUICK_START.md#常见问题)，不必先重装 Hook。

## 状态与边界 / States and limits

下表为采集器写入的原始状态。

| 状态 | 含义 |
| --- | --- |
| `working` | 当前用户任务正在执行，且没有优先显示的同步输入或真实审批 |
| `waitingApproval` | 存在真实审批/同步输入，或当前任务已停止而仍有本任务的异步待回复问题 |
| `idle` | 当前用户任务结束/中断，且没有仍参与显示判定的运行或等待项 |
| `offline` | 收到 `SessionEnd` |
| `unknown` | 来源不足、关联不明或缺失必要标识 |

`PermissionRequest` 提供调用 ID 时，只允许同一轮次、同一调用的 `PostToolUse` 清除对应项。普通工具的开始、其他工具的完成、其他轮次的结束均不会清除它。

桌面端按轮次和调用 ID 匹配待选问题与答复。当前轮次还有待选问题时，`displayStatus` 优先显示 `waitingApproval`。新的用户任务接替后，上一轮的异步问题只保留在本机记录中。真实权限审批、同步输入及其他聊天的等待仍参与判断。

## 会话容量

| 范围 | 规则 |
| --- | --- |
| 设备屏幕 | 最多同时显示四张卡片，超出时提示额外数量 |
| 当前监控视图 | 最多 16 条会话，包括运行、等待、来源未知和保留的最新结束记录。超限时提示来源异常 |
| 本地记录 | 按会话存储，容量受电脑资源限制。累计聊天数量与当前视图分别计算 |

`LifecycleReader` 接纳近期事件时，核对宿主进程和对应的事件记录。接纳后，运行或等待中的任务可在同一生命周期内延续。宿主退出、绑定失效或来源不可读时，监控重新判断状态。若结束事件丢失且宿主仍在运行，任务可能继续显示运行或等待。

## 监控诊断

在“连接诊断”中运行“连接与监控自检”，分别查看设备握手、组件完整性、Hook 事件和任务数据。若收到事件但任务状态异常，请核对实际运行的 Codex 路径和宿主关联。若路径有变，在设置中重新选择程序、更新监控组件，并按 Codex 提示审查信任。

在仓库根目录可用以下命令查看本机状态。输出可能包含会话标识和个人路径，分享前请先脱敏。`--source-unavailable` 用于明确标记来源不可用。

```powershell
python Tools/CodexMonitor/state_view.py
python Tools/CodexMonitor/state_view.py --source-unavailable
```

## 本地数据与隐私 / Local data and privacy

默认数据目录为 `%LOCALAPPDATA%/Omi/codex-monitor-probe-v2`。可通过环境变量 `OMIPET_CODEX_MONITOR_DIR` 指定独立目录。

- `events.jsonl`：收到的生命周期元数据及处理结果。
- `sessions/*.json`：各会话的轮次和工具关联状态。
- `snapshot.json`：已观测会话的汇总。
- `collector-error-<PID>.json`：失败时间和异常类型，不写原始输入或异常中的敏感内容。

采集器保存会话、轮次和工具 ID，工作目录、权限模式、事件、宿主关联和派生状态。提示词、工具入参、回复和凭证不写入采集记录。请妥善保管本机元数据、配置备份和安装收据。

任务屏会收到电脑根据本机标题索引生成的**可识读标题位图**。请留意设备摆放位置。采集器只负责记录事件，审批由用户在 Codex 中完成。

## 文件 / Files

| 文件 | 职责 |
| --- | --- |
| `collector.py` | UTF-8 输入、Windows 互斥锁、审批关联及原子快照写入 |
| `make_hooks.py` | 只向标准输出生成配置，不修改用户设置 |
| `audit.py` | 只读诊断与按会话、轮次检查 |
| `state_view.py` | CLI 只读视图及桌面实际使用的 `LifecycleReader`，不作为 Hook 入口 |
| `process_probe.py` | 只读核对 Windows 进程身份及退出信号，不推断会话状态 |
| `host_observer.py` | 从 Hook 进程的父进程链采集独立宿主证据 |
| `host_sample_collector.py` | 临时采样包装器，先执行原生命周期采集再隔离记录证据 |
| `host_bindings.py` | 按同会话/轮次/调用的 Pre/Post 配对生成候选绑定 |
| `bound_collector.py`、`host_binding_sidecar.py` | 共享事件关联与原子发布；桌面与独立采集器共用同一入口，关联失败不阻断生命周期采集 |
