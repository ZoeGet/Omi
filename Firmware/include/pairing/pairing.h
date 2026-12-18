#pragma once

#ifndef OMI_WIFI_PAIRING
#define OMI_WIFI_PAIRING 0
#endif

namespace Omi { namespace Pairing {
//  主循环仅做非阻塞维护，网络和密码运算留在服务线程 / The main loop only performs nonblocking maintenance; network and crypto stay on service threads
void updateWirelessPairing(bool connected);
#if OMI_WIFI_PAIRING
//  本机操作只提交请求，主循环不等待网络或密码运算 / Local input only queues a request without waiting for network or crypto
bool requestWirelessPairing();
#if OMI_PAIRING_UI
//  配对页的 Function 键操作仅在主循环调用 / Handle Function button input on the pairing page in the main loop only
bool pairingActive();
void cancelWirelessPairing();
#endif
#endif
} }  //  Pairing 模块 / Omi::Pairing namespace
