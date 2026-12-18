#include "drivers/battery.h"
#include <cassert>
#include <cmath>
#include <cstdio>
#include <deque>

using Omi::Battery::BatteryMonitor;
static uint32_t nowMs = 0;
static std::deque<uint32_t> samples;
uint32_t millis() { return nowMs; }
uint32_t analogReadMilliVolts(uint8_t pin) {
  assert(pin == 13 && !samples.empty());
  const auto mv = samples.front();
  samples.pop_front();
  return mv;
}

static void expect(const BatteryMonitor& monitor, float volts) {
  const auto& m = monitor.measurement();
  assert(samples.empty() && m.valid && m.lastReadSucceeded);
  assert(std::fabs(m.voltageV - volts) < 0.00001F);
}

int main() {
  BatteryMonitor monitor;
  nowMs = UINT32_MAX - 12000U;
  samples.assign(5, 2022);
  monitor.begin();
  expect(monitor, 3.37F);
  assert(monitor.measurement().percent == 2);
#if OMI_BATTERY_MANAGEMENT
  assert(monitor.measurement().adcMv == 2022 && monitor.measurement().batchMv == 3370);
  assert(monitor.measurement().sampleCount == 5);
#endif
  nowMs += 29999;
  assert(!monitor.update());
  ++nowMs;
  samples = {2022, 2022, 2022, 2022, 2622};
  assert(monitor.update());
#if OMI_BATTERY_FILTER
  expect(monitor, 3.37F);
  samples = {1422, 2022, 2022, 2022, 2022};
  assert(monitor.update(true));
  expect(monitor, 3.37F);
  std::puts("PASS battery first sample, 30s cadence across wrap and isolated spikes");

  for (float expected : {3.535F, 3.70F}) {
    nowMs += 30000;
    samples.assign(5, 2220);
    assert(monitor.update());
    expect(monitor, expected);
  }
  assert(monitor.measurement().percent == 20);
  for (unsigned i = 0; i < 4; ++i) {
    samples.assign(5, i % 2 ? 2226 : 2214);
    nowMs += 30000;
    assert(monitor.update());
    expect(monitor, i == 0 ? 3.695F : 3.70F);
  }
  std::puts("PASS battery adjacent batches suppress alternating noise and settle in one interval");

  //  每个失败的样本会连续重试至三次 / Each missing sample consumes three attempts
  samples = {2220, 0, 0, 0, 2220, 0, 0, 0, 0, 0, 0};
  assert(!monitor.update(true) && samples.empty());
  assert(monitor.measurement().valid && !monitor.measurement().lastReadSucceeded);
  samples = {1800, 0, 0, 0, 2400, 2100, 0, 0, 0};
  assert(monitor.update(true));
  expect(monitor, 3.50F);
  samples = {2100, 2160, 1800, 2400, 0, 0, 0};
  assert(monitor.update(true));
  expect(monitor, 3.525F);
  nowMs += 120001;
  samples.assign(5, 2400);
  assert(monitor.update());
  expect(monitor, 4.00F);
  samples.assign(5, 1200);
  nowMs += 120001;
  assert(monitor.update() && !monitor.measurement().valid);
  samples.assign(5, 1980);
  assert(monitor.update(true));
  expect(monitor, 3.30F);
  assert(monitor.measurement().percent == 0);
  std::puts("PASS battery partial batches, failed read, stale expiry, recovery and zero point");
#if OMI_BATTERY_MANAGEMENT
  samples = {2220, 2220, 2220, 2220, 2800};
  assert(monitor.update(true));
  expect(monitor, 3.50F);
  assert(monitor.measurement().batchMv == 3700 && monitor.measurement().adcMv == 2220);
  monitor.resetFilter();
  assert(monitor.measurement().batchMv == 0 && monitor.measurement().sampleCount == 0);
  samples = {2460, 0, 0, 0, 2200, 2600, 0, 0, 0};
  assert(monitor.update(true));
  expect(monitor, 4.10F);
  assert(monitor.measurement().sampleCount == 3 && monitor.measurement().batchMv == 4100);
  samples.assign(5, 2340);
  assert(monitor.update(true));
  expect(monitor, 4.00F);
  assert(monitor.measurement().batchMv == 3900);
  std::puts("PASS independent ADC, batch and filtered voltage across power changes");
#endif
#else
  expect(monitor, 3.57F);
  std::puts("PASS battery unfiltered build retains five-sample mean");
#endif
  //  到期边界采样失败，下一毫秒即使无需采样也应通知一次失效 / After a failed read at the deadline, report expiry once on the next tick without sampling
  nowMs += 120000;
  samples.assign(15, 0);
  assert(!monitor.update() && samples.empty() && monitor.measurement().valid);
  ++nowMs;
  assert(monitor.update() && !monitor.measurement().valid);
  assert(!monitor.update());
  std::puts("PASS battery expires once between scheduled reads");
}
