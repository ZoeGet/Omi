#pragma once

#include <cstdint>
#include <cstring>
#include "protocol/config.h"
#include "protocol/session.h"

namespace Omi { namespace Protocol {

#if OMI_PROTOCOL_EXPERIMENT
void pollSerial(bool localLightAllowed = true, const char* reason = "monitor-mode-active");
#endif
#if OMI_PROTOCOL_USB
//  只在 Serial.begin 前设置缓冲 / Configure buffers only before Serial.begin
void configureUsb();
void reportUsb();
ControlInput takeUsbInput();
#endif
#if OMI_WIFI_CONTROL
//  网络线程只投递已认证的请求，由主循环更新会话 / The network thread queues authenticated requests. Only the loop updates sessions.
bool exchangeWirelessControl(uint32_t connection, const char* data, size_t size, char* reply);
void closeWirelessControl(uint32_t connection);
bool wirelessMonitorActive();
void pollWirelessControl(bool connected, bool localAllowed, const char* reason);
ControlInput takeWirelessInput();
#endif

enum class MonitorTransport : uint8_t { None, Usb, Wifi };

//  只将仍有有效租约的监控会话视为控制候选 / Consider only monitor sessions with active leases as control candidates
inline bool monitorSessionActive(const SessionView& view) {
  return view.mode != nullptr && std::strcmp(view.mode, "monitor") == 0 &&
         view.leaseActive;
}

//  USB 活动会话优先；无线必须先完成与本连接绑定的身份认证 / Prefer an active USB session; Wi-Fi requires identity authentication bound to this same connection
inline MonitorTransport selectMonitorTransport(const SessionView& usb,
                                               const SessionView& wifi,
                                               bool wifiAuthenticated) {
  if (monitorSessionActive(usb)) return MonitorTransport::Usb;
  if (wifiAuthenticated && monitorSessionActive(wifi)) {
    return MonitorTransport::Wifi;
  }
  return MonitorTransport::None;
}

//  无活动监控时保留上次归属，让断联关灯与显式本地选择正确延续 / Preserve ownership without active monitoring so disconnect-off and explicit local choices persist
class MonitorTransportSelection {
 public:
  void local(MonitorTransport transport) { selected_ = transport; }
  MonitorTransport select(const SessionView& usb, const SessionView& wifi, bool authenticated) {
    const auto active = selectMonitorTransport(usb, wifi, authenticated);
    if (active != MonitorTransport::None) selected_ = active;
    return selected_;
  }
  //  同轮命令都记为已读，只应用 USB，避免下一轮重放无线命令 / Consume both revisions on a tie so Wi-Fi cannot replay after USB wins
  MonitorTransport takeCommand(uint32_t usb, uint32_t wifi) {
    const bool usbChanged = usb && usb != usbRevision_;
    const bool wifiChanged = wifi && wifi != wifiRevision_;
    usbRevision_ = usb;
    wifiRevision_ = wifi;
    if (usbChanged) return MonitorTransport::Usb;
    return wifiChanged ? MonitorTransport::Wifi : MonitorTransport::None;
  }

 private:
  uint32_t usbRevision_ = 0, wifiRevision_ = 0;
  MonitorTransport selected_ = MonitorTransport::Usb;
};

} }  //  Protocol 模块 / Omi::Protocol namespace
