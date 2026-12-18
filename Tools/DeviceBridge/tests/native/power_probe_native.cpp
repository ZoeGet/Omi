#include "battery_monitor.h"
#include "omi_pet_ui.h"
#include "NV3007_Display.h"
#include <array>
#include <cassert>
#include <cmath>
#include <cstdio>
#include <cstring>

namespace OmiPetDisplay { Display lcd; }

using Frame = std::array<uint16_t, 428 * 142>;
Frame frame() {
  Frame result;
  std::copy_n(OmiPetDisplay::lcd.pixels, result.size(), result.begin());
  return result;
}

void settle() {
  for (unsigned i = 0; i < 24; ++i) OmiPetUi::update();
}

int main() {
  using namespace OmiPetBattery;
  static_assert(kVinPresentNPin == 45 && kChargeStatNPin == 48, "PCB_1 inputs");
  PowerProbe probe;
  assert(!probe.externalPower() && !probe.chargeIndicated());
  assert(std::strcmp(probe.status(), "unknown") == 0);
  assert(probe.due(0));
  probe.sample(UINT32_MAX - 9, false, false);
  assert(probe.externalPower() && probe.chargeIndicated());
  assert(std::strcmp(probe.status(), "external_stat_low") == 0);
  assert(!probe.due(9) && probe.due(10));
  for (unsigned i = 1; i < 4; ++i) {
    probe.sample(i * 20, i & 2U, i & 1U);
    assert(probe.vinN == bool(i & 2U) && probe.statN == bool(i & 1U));
    assert(probe.externalPower() == (i == 1) && !probe.chargeIndicated());
    assert(std::strcmp(probe.status(), i == 1 ? "external_stat_high" : "battery") == 0);
    assert(probe.counts[i] == 1);
  }
  for (auto n : probe.counts) assert(n == 1);
  OmiPetUi::setPowerProbe(false, false, 4.11F);
  OmiPetUi::setNetworkStatus(true, false, nullptr);
  OmiPetUi::setBatteryStatus(86, true);
  OmiPetUi::begin();
  for (unsigned page = 0; page < 2; ++page) {
    if (page) {
      OmiPetUi::togglePage();
      settle();
    }
    for (unsigned i = 1; i <= 4; ++i) {
      const auto old = frame();
      OmiPetUi::setPowerProbe(i & 2U, i & 1U, (i & 1U) ? NAN : 4.11F);
      assert(old == frame());
      settle();
      const auto partial = frame();
      unsigned levels = 0, volts = 0;
      for (unsigned j = 0; j < partial.size(); ++j) {
        if (old[j] == partial[j]) continue;
        const auto x = j % 428, y = j / 428;
        assert(y >= 4 && y < 23);
        if (x >= 303 && x < 375) ++levels;
        else if (x >= 183 && x < 241) ++volts;
        else assert(false);
      }
      assert(levels && volts);
      const unsigned writes = OmiPetDisplay::lcd.writes;
      settle();
      assert(writes == OmiPetDisplay::lcd.writes);
      OmiPetUi::begin();
      assert(frame() == partial);
    }
  }
  std::puts("PASS power probe raw levels, wrap, both pages, invalid voltage and partial updates");
}
