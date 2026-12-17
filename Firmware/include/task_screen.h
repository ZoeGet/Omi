#pragma once

#include <cstdint>

namespace OmiPetProtocol {
//  最多四个固定槽位，标题为上位机生成的160×16单色位图 / Up to four fixed slots with host-rendered 160x16 monochrome titles
struct TaskCard {
  bool used = false;
  bool waiting = false;
  uint8_t pixels[320] = {};
};
struct TaskScreen {
#if OMIPET_WEEKLY_QUOTA
  int8_t weeklyRemaining = -1;  //  未知与额度已用尽分开 / Distinguish unknown from exhausted
#endif
  bool available = false;
  uint8_t active = 0;
  bool hasLabels = false;
  uint8_t labels[256] = {};
  TaskCard cards[4];
};
}  //  协议命名空间 / Protocol namespace
