#pragma once

#include <stdint.h>

namespace OmiPetBattery {

//  电池分压采样 GPIO；改版换脚时只需修改此常量 / Battery divider ADC GPIO; change only this constant when the PCB pin changes
constexpr uint8_t kBatteryAdcPin = 13;
//  BAT_ADC 对 VBAT 的分压比例：150 kΩ / (100 kΩ + 150 kΩ) / BAT_ADC-to-VBAT divider ratio: 150 kΩ / (100 kΩ + 150 kΩ)
constexpr float kBatteryDividerRatio = 0.6F;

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

//  最近一次电池采样结果 / Most recent battery measurement result
struct BatteryMeasurement {
  //  根据分压换算出的电池端电压 / Battery-terminal voltage reconstructed from the divider
  float voltageV = 0.0F;
  //  根据单节锂电电压表估算的电量 / Estimated charge from the single-cell Li-ion voltage table
  uint8_t percent = 0;
  //  最近一次成功采样的时间 / Timestamp of the most recent successful sample
  uint32_t timestampMs = 0;
  //  当前是否存在未过期的有效结果 / Whether a non-stale valid result is available
  bool valid = false;
  //  最近一次采样尝试是否成功 / Whether the most recent sampling attempt succeeded
  bool lastReadSucceeded = false;
#if OMIPET_BATTERY_MANAGEMENT
  //  最近成功一轮的去极值结果，独立于跨轮平滑 / Last successful trimmed batch, independent of inter-batch smoothing
  uint16_t adcMv = 0;
  uint16_t batchMv = 0;
  uint8_t sampleCount = 0;

  bool hasBatch() const { return valid && lastReadSucceeded && sampleCount != 0; }
#endif
};

//  电池 ADC 采样和电量估算服务 / Battery ADC sampling and charge-estimation service
class BatteryMonitor {
 public:
  //  初始化 ADC 并立即尝试首次采样 / Initialize the ADC and attempt the first sample immediately
  void begin();
  //  按周期采样；force=true 时忽略采样间隔 / Sample periodically; force=true bypasses the sample interval
  bool update(bool force = false);
  //  获取最近一次采样结果 / Get the most recent measurement
  const BatteryMeasurement& measurement() const;
#if OMIPET_BATTERY_MANAGEMENT
  //  电源切换后丢弃上一轮滤波历史 / Discard filter history when the power source changes
  void resetFilter() {
    previousBatchV_ = 0.0F;
    measurement_.batchMv = 0;
    measurement_.adcMv = 0;
    measurement_.sampleCount = 0;
  }
#endif

 private:
  //  读取一轮 ADC 电压 / Read one batch of ADC samples
  bool readVoltage(float& voltageV);
  //  将电压转换为单节锂电的估算百分比 / Convert voltage to an estimated single-cell Li-ion percentage
  static uint8_t estimatePercent(float voltageV);
  //  保存采样状态 / Stored sampling state
  BatteryMeasurement measurement_;
#if OMIPET_BATTERY_FILTER
  //  保存上一轮独立结果，避免重复平滑历史数据 / Keep the previous batch alone to avoid recursive smoothing
  float previousBatchV_ = 0.0F;
#endif
  //  上一次采样尝试时间 / Time of the last sampling attempt
  uint32_t lastAttemptMs_ = 0;
  //  是否已经完成初始化 / Whether initialization has completed
  bool initialized_ = false;
};

//  全局电池监测实例 / Global battery-monitor instance
extern BatteryMonitor battery;

}  //  OmiPetBattery 命名空间 / OmiPetBattery namespace
