#pragma once

#include <stdint.h>

namespace OmiPetBattery {

//  两路均由板上电阻上拉，保留原始逻辑电平 / Both lines have external pull-ups. Keep their raw levels.
constexpr uint8_t kVinPresentNPin = 45;
constexpr uint8_t kChargeStatNPin = 48;

//  记录轮询样本，USB 断开期间仍在 RAM 累计 / Keep polling counts in RAM even while USB is disconnected
struct PowerProbe {
  bool vinN = false;
  bool statN = false;
  uint32_t counts[4] = {};
  uint32_t lastMs = 0;
  bool started = false;

  bool due(uint32_t now) const { return !started || now - lastMs >= 20U; }

  //  仅报告输入和开漏指示，不能据此确认电池在位或已充满 / Input and open-drain indication alone cannot confirm presence or full charge
  bool externalPower() const { return started && !vinN; }
  bool chargeIndicated() const { return externalPower() && !statN; }
  const char* status() const {
    if (!started) return "unknown";
    if (!externalPower()) return "battery";
    return chargeIndicated() ? "external_stat_low" : "external_stat_high";
  }

  void sample(uint32_t now, bool vin, bool stat) {
    started = true;
    lastMs = now;
    vinN = vin;
    statN = stat;
    ++counts[2U * unsigned(vin) + unsigned(stat)];
  }
};

}  //  电池监测命名空间 / Battery monitoring namespace
