#pragma once

#include <cstdint>

namespace Omi { namespace Protocol {
//  最多四个槽位的状态，标题存入共享缓存 / Up to four slot states with titles in shared storage
struct TaskCard {
  bool used = false;
  bool waiting = false;
};
struct TaskScreen {
#if OMI_WEEKLY_QUOTA
  int8_t weeklyRemaining = -1;  //  未知与额度已用尽分开 / Distinguish unknown from exhausted
#endif
  bool available = false;
  uint8_t active = 0;
  bool hasLabels = false;
  TaskCard cards[4];
  //  单标题和列表共用缓存，避免在主循环栈上叠加两套位图 / Share one buffer for the solo and list rasters to bound loop stack use
  static constexpr unsigned kTitleBytes = 320;
  static constexpr unsigned kLabelBytes = 256;
  static constexpr unsigned kSoloRowBytes = 200 * 20 / 4;
  uint8_t soloRows = 0;
  uint8_t raster[2 * kSoloRowBytes] = {};
  //  从只读区复位，避免在接收和过期处理时构造整屏临时对象 / Reset from read-only data without a full-screen temporary on the receive or expiry stack
  static const TaskScreen& empty() {
    static const TaskScreen blank{};
    return blank;
  }
  uint8_t* title(unsigned i) { return raster + i * kTitleBytes; }
  const uint8_t* title(unsigned i) const { return raster + i * kTitleBytes; }
  uint8_t* labels() { return raster + 4 * kTitleBytes; }
  static_assert(4 * kTitleBytes + kLabelBytes <= sizeof(raster), "List must fit the shared raster");
};
} }  //  Protocol 模块 / Omi::Protocol namespace
