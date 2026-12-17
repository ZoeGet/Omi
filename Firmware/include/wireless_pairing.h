#pragma once

#ifndef OMIPET_WIFI_PAIRING
#define OMIPET_WIFI_PAIRING 0
#endif

namespace OmiPetPairing {
//  主循环仅做非阻塞维护，网络和密码运算留在服务线程 / The main loop only performs nonblocking maintenance; network and crypto stay on service threads
void updateWirelessPairing(bool connected);
#if OMIPET_WIFI_PAIRING
//  本机操作只提交请求，主循环不等待网络或密码运算 / Local input only queues a request without waiting for network or crypto
bool requestWirelessPairing();
#if OMIPET_PCB1_WIRELESS
//  配对页按键操作，仅在主循环调用 / Handle pairing page input from the main loop only
bool pairingActive();
void cancelWirelessPairing();
#endif
#endif
}
