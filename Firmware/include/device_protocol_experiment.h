#pragma once

#include "protocol_experiment_config.h"
#if OMIPET_PROTOCOL_USB
#include "device_protocol_session.h"
#endif

#if OMIPET_PROTOCOL_EXPERIMENT
namespace OmiPetProtocol {

//  有界处理完整串口协议帧，忽略无关输入 / Process complete serial frames within a budget and ignore other input
void pollSerialExperiment(bool localLightAllowed = true, const char* reason = "monitor-mode-active");

#if OMIPET_PROTOCOL_USB
//  串口 begin 前设置实验缓冲，启动后只读汇报运行状态 / Configure experimental buffers before serial begin and report runtime state afterward
bool configureUsbExperiment();
void reportUsbExperiment();
//  提供当前逻辑状态供隔离灯光仲裁读取 / Expose the current logical state for isolated LED arbitration
SessionView usbExperimentView();
//  读取当前USB快照的任务屏数据，仅在主循环调用 / Read task-screen data from the current USB snapshot on the main loop only
const TaskScreen* usbTaskScreen();
LocalLightCommand usbLocalLightCommand();
MonitorOutput usbMonitorOutput();
bool takeUsbLocalSelection();
#endif

}  //  协议命名空间 / Protocol namespace
#endif
