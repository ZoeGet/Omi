#pragma once

#include "protocol_experiment_config.h"
#include "device_protocol_session.h"

namespace OmiPetProtocol {

#if OMIPET_PROTOCOL_EXPERIMENT
void pollSerial(bool localLightAllowed = true, const char* reason = "monitor-mode-active");
#endif
#if OMIPET_PROTOCOL_USB
//  只在 Serial.begin 前设置缓冲 / Configure buffers only before Serial.begin
void configureUsb();
void reportUsb();
ControlInput takeUsbInput();
#endif
#if OMIPET_WIFI_CONTROL
//  网络线程只投递已认证的请求，由主循环更新会话 / The network thread queues authenticated requests. Only the loop updates sessions.
bool exchangeWirelessControl(uint32_t connection, const char* data, size_t size, char* reply);
void closeWirelessControl(uint32_t connection);
bool wirelessMonitorActive();
void pollWirelessControl(bool connected, bool localAllowed, const char* reason);
ControlInput takeWirelessInput();
#endif

}  //  协议命名空间 / Protocol namespace
