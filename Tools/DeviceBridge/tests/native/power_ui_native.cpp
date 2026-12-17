#include "omi_pet_ui.h"
#include "NV3007_Display.h"
#include <array>
#include <cassert>
#include <cstdio>

namespace OmiPetDisplay { Display lcd; }

using Frame = std::array<uint16_t, 428 * 142>;
using OmiPetDisplay::lcd;

Frame frame() {
  Frame copy;
  std::copy_n(lcd.pixels, copy.size(), copy.begin());
  return copy;
}

void checkPartial(const Frame& before, int left, int right) {
  const unsigned writes = lcd.bitmaps;
  OmiPetUi::update();
  assert(lcd.bitmaps == writes + 1);
  const auto partial = frame();
  assert(partial != before);
  for (unsigned i = 0; i < before.size(); ++i) {
    if (before[i] == partial[i]) continue;
    const int x = i % 428, y = i / 428;
    assert(x >= left && x < right && y >= 4 && y < 23);
  }
  OmiPetUi::update();
  assert(lcd.bitmaps == writes + 1);
  OmiPetUi::begin();
  assert(frame() == partial);
}

void checkBolt(int percentX) {
  const auto background = lcd.color565(8, 12, 17);
  const auto accent = lcd.color565(113, 225, 209);
  for (int y = 4; y < 23; ++y) {
    for (int x = 322; x < percentX; ++x) {
      const auto pixel = lcd.pixels[y * 428 + x];
      if (x < percentX - 13 || x >= percentX - 3) assert(pixel == background);
      else if (y == 12) assert(pixel == accent);
    }
  }
}

int main() {
  using namespace OmiPetUi;
  const auto background = lcd.color565(8, 12, 17);
  setNetworkStatus(true, false, nullptr);
  setBatteryStatus(3, true);
  begin();
  for (unsigned page = 0; page < 2; ++page) {
    if (page) {
      togglePage();
      for (unsigned i = 0; i < 12; ++i) update();
    }
    const auto unplugged = frame();
    for (int x = 322; x < 352; ++x) assert(unplugged[12 * 428 + x] == background);
    setExternalPower(true);
    checkPartial(unplugged, 339, 349);
    checkBolt(352);
    for (int percent : {72, 100, 0, -1, 3}) {
      const auto before = frame();
      setBatteryStatus(percent < 0 ? 0 : percent, percent >= 0);
      checkPartial(before, 322, 410);
      const int percentX = percent < 0 ? 350 : percent == 100 ? 336 : percent >= 10 ? 344 : 352;
      checkBolt(percentX);
      unsigned digits = 0;
      for (int y = 4; y < 23; ++y) {
        for (int x = percentX; x < 360; ++x) digits += lcd.pixels[y * 428 + x] != background;
        if (!page || !OMIPET_WEEKLY_QUOTA)
          for (int x = 183; x < 241; ++x) assert(lcd.pixels[y * 428 + x] == background);
      }
      assert(digits > 0);
    }
    const auto plugged = frame();
    setExternalPower(false);
    checkPartial(plugged, 339, 349);
    assert(frame() == unplugged);
  }
#if OMIPET_WEEKLY_QUOTA
  OmiPetProtocol::TaskScreen tasks;
  tasks.available = true;
  tasks.active = 4;
  for (auto& card : tasks.cards) card.used = true;
  setBatteryStatus(100, true);
  setExternalPower(true);
  setTaskScreen(true, true, &tasks);
  for (unsigned i = 0; i < 12; ++i) update();
  const auto unknown = frame();
  for (int start = 126; start < 224; start += 14) {
    unsigned ink = 0;
    for (int y = 4; y < 23; ++y)
      for (int x = start; x < start + 14; ++x) ink += unknown[y * 428 + x] != background;
    assert(ink > 0);
  }
  setNetworkStatus(false, true, nullptr);
  checkPartial(unknown, 272, 317);
  const auto provisioning = frame();
  setNetworkStatus(true, false, nullptr);
  checkPartial(provisioning, 272, 317);
  assert(frame() == unknown);
  for (int value : {100, 77, 0, -1}) {
    const auto old = frame();
    tasks.weeklyRemaining = value;
    setTaskScreen(true, true, &tasks);
    checkPartial(old, 227, 265);
    checkBolt(336);
  }
  assert(frame() == unknown);
  tasks.weeklyRemaining = 77;
  setTaskScreen(true, true, &tasks);
  update();
  setTaskScreen(false, false, &tasks);
  for (unsigned i = 0; i < 12; ++i) update();
  for (int y = 4; y < 23; ++y)
    for (int x = 126; x < 265; ++x) assert(lcd.pixels[y * 428 + x] == unknown[y * 428 + x]);
  std::puts("PASS weekly quota on four-card page, zero, full, unknown and disconnect");
#endif
  togglePage();
  for (unsigned i = 0; i < 12; ++i) update();
  for (int y = 4; y < 23; ++y)
    for (int x = 183; x < 241; ++x) assert(lcd.pixels[y * 428 + x] == background);
#if OMIPET_BATTERY_MANAGEMENT
  std::puts("PASS percentage only on both pages, no voltage or placeholder after switching");
#else
  std::puts("PASS power UI bolt, 3px gap, percentage, invalid reading and partial redraw on both pages");
#endif
}
