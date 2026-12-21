import os
from pathlib import Path
import subprocess
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[3]
STUB = r"""
#pragma once
#include <cstdint>
#include <cstddef>
#include <vector>
static uint32_t tick = 0;
static unsigned delays = 0;
uint32_t millis() { return tick; }
void delay(uint32_t ms) { tick += ms; ++delays; }
template<class T> T constrain(T value, T low, T high) { return value < low ? low : value > high ? high : value; }
struct TwoWire {
  bool online = true, badCrc = false, shortRead = false, failWrite = false, failStatus = false;
  uint8_t status = 8;
  uint32_t rawT = 0x60000, rawRH = 0x80000;
  unsigned measurements = 0, resets = 0, statusReads = 0;
  std::vector<uint8_t> bytes;
  size_t cursor = 0;
  void begin(uint8_t, uint8_t) {}
  void setClock(uint32_t) {}
  void beginTransmission(uint8_t) {}
  int endTransmission(bool) { return online && !failWrite ? 0 : 2; }
  size_t write(const uint8_t* data, size_t size) {
    if (online && !failWrite) {
      if (data[0] == 0xAC) ++measurements;
      if (data[0] == 0xBA) { ++resets; status = 8; }
      if (data[0] == 0xBE) status = 8;
    }
    return size;
  }
  size_t requestFrom(uint8_t, size_t size, bool) {
    bytes.clear(); cursor = 0;
    if (!online) return 0;
    if (size == 1) {
      ++statusReads;
      if (!failStatus) bytes.push_back(status);
    } else {
      bytes = {status, uint8_t(rawRH >> 12), uint8_t(rawRH >> 4),
               uint8_t((rawRH << 4) | (rawT >> 16)), uint8_t(rawT >> 8), uint8_t(rawT)};
      uint8_t crc = 0xFF;
      for (uint8_t byte : bytes) {
        crc ^= byte;
        for (unsigned bit = 0; bit < 8; ++bit)
          crc = (crc & 0x80) ? static_cast<uint8_t>((crc << 1) ^ 0x31) : static_cast<uint8_t>(crc << 1);
      }
      if (!shortRead) bytes.push_back(badCrc ? crc ^ 1 : crc);
    }
    return bytes.size();
  }
  int available() { return static_cast<int>(bytes.size() - cursor); }
  int read() { return cursor < bytes.size() ? bytes[cursor++] : -1; }
} Wire;
"""
MAIN = r"""
#include <cassert>
#include <cmath>
#include <cstdio>
#include "drivers/aht20.cpp"
using namespace Omi::AHT20;

//  模拟帧的标准换算为 25°C、50%RH / The simulated frame converts to 25°C and 50% RH
void checkReading(const Aht20Measurement& m) {
  assert(m.rawTemperature == 0x60000 && m.rawHumidity == 0x80000);
#if OMI_DIAGNOSTICS
  assert(m.sensorTemperatureC == 25.0F && m.sensorHumidityPercent == 50.0F);
#endif
#if OMI_AHT20_ENCLOSURE
  assert(std::fabs(m.temperatureC - 18.0F) < 0.001F);
  assert(std::fabs(m.humidityPercent - 76.73287F) < 0.001F);
#elif OMI_AHT20_FIXED
  assert(std::fabs(m.temperatureC - 16.2F) < 0.001F);
  assert(std::fabs(m.humidityPercent - 56.8F) < 0.001F);
#else
  assert(std::fabs(m.temperatureC - (OMI_AHT20_NO_OFFSETS ? 25.0F : 21.0F)) < 0.001F);
  assert(std::fabs(m.humidityPercent - (OMI_AHT20_NO_OFFSETS ? 50.0F : 59.0F)) < 0.001F);
#endif
}

void resetBus() { Wire = TwoWire{}; tick = 0; delays = 0; }

int main() {
  resetBus();
  Aht20Sensor unconfigured;
  for (int i = 0; i < 5; ++i) { tick += 5000; assert(!unconfigured.readMeasurement()); }
  assert(Wire.resets == 0);
  std::puts("PASS no_recovery_without_bus");

  resetBus();
  Wire.online = false;
  Aht20Sensor recovering;
  assert(!recovering.begin());
  tick += 5000; assert(!recovering.readMeasurement());
  tick += 5000; assert(!recovering.readMeasurement());
  assert(!recovering.initialized());
  Wire.online = true;
  tick += 5000; assert(!recovering.readMeasurement());
  assert(Wire.resets == 1 && recovering.initialized());
  assert(recovering.consecutiveFailures() == 0 && recovering.measurement().stale);
  assert(recovering.readMeasurement());
  checkReading(recovering.measurement());
  assert(recovering.lastError() == Aht20Error::None);
#if OMI_AHT20_ENCLOSURE
  std::puts("PASS recovered_enclosure_18C_76_73RH");
#elif OMI_AHT20_FIXED
  std::puts("PASS recovered_fixed_16_2C_56_8RH");
#else
  std::puts(OMI_AHT20_NO_OFFSETS ? "PASS recovered_no_offsets_25C_50RH" : "PASS recovered_offsets_21C_59RH");
#endif

  const auto previous = recovering.measurement();
  Wire.badCrc = true;
  tick += 5000;
  assert(!recovering.readMeasurement());
  assert(recovering.lastError() == Aht20Error::CrcMismatch);
  assert(recovering.measurement().valid && recovering.measurement().stale);
  assert(recovering.measurement().timestampMs == previous.timestampMs);
  assert(recovering.measurement().temperatureC == previous.temperatureC);
  assert(recovering.measurement().humidityPercent == previous.humidityPercent);
  Wire.badCrc = false;
  Wire.shortRead = true;
  assert(!recovering.readMeasurement() && recovering.lastError() == Aht20Error::ShortRead);
  Wire.shortRead = false;
  assert(recovering.readMeasurement());
  std::puts("PASS failed_frames_keep_last_valid_reading");

#if OMI_AHT20_ENCLOSURE
  //  复现实物未补偿帧并检查温湿度联动及饱和上限 / Replay an uncompensated device frame and verify RH scaling and saturation
  auto checkFrame = [&](uint32_t rawT, uint32_t rawRH, float expectedT, float expectedRH) {
    Wire.rawT = rawT;
    Wire.rawRH = rawRH;
    assert(recovering.readMeasurement());
    const auto& m = recovering.measurement();
    assert(m.valid && !m.stale && m.rawTemperature == rawT && m.rawHumidity == rawRH);
    assert(std::fabs(m.temperatureC - expectedT) < 0.001F);
    assert(std::fabs(m.humidityPercent - expectedRH) < 0.001F);
  };
  checkFrame(429444, 203172, 24.90994F, 29.10228F);
  checkFrame(0x60000, 0, 18.0F, 0.0F);
  checkFrame(0x60000, 0x40000, 18.0F, 38.36643F);
  checkFrame(0x60000, 0xC0000, 18.0F, 100.0F);
  checkFrame(0x68000, 0x80000, 24.25F, 75.24802F);
  std::puts("PASS enclosure_real_frame_scaling_and_limits");
#endif

  resetBus();
  Aht20Sensor synchronous;
  assert(synchronous.begin());
  const uint32_t started = tick;
  assert(synchronous.readMeasurement());
  assert(tick - started == 90);
  Wire.status = 0x88;
  const uint32_t busyStarted = tick;
  assert(!synchronous.readMeasurement());
  assert(synchronous.lastError() == Aht20Error::BusyTimeout && tick - busyStarted == 210);
  std::puts("PASS synchronous_timing_preserved");

#if OMI_AHT20_ASYNC
  resetBus();
  Aht20Sensor staged;
  assert(staged.begin());
  tick = UINT32_MAX - 5;
  const unsigned beforeDelays = delays;
  assert(staged.startMeasurement());
  assert(!staged.startMeasurement() && !staged.readMeasurement());
  tick += 9; assert(!staged.updateMeasurement() && Wire.measurements == 0);
  tick += 1; assert(!staged.updateMeasurement() && Wire.measurements == 1);
  tick += 79; assert(!staged.updateMeasurement());
  Wire.status = 0x88;
  tick += 1; assert(!staged.updateMeasurement());
  const unsigned queries = Wire.statusReads;
  tick += 4; assert(!staged.updateMeasurement() && Wire.statusReads == queries);
  Wire.status = 8;
  tick += 1; assert(staged.updateMeasurement());
  assert(staged.measurement().valid && !staged.measurement().stale);
  checkReading(staged.measurement());
  assert(delays == beforeDelays && !staged.updateMeasurement());
  std::puts("PASS staged_conversion_wraparound_polling_and_no_delays");

  auto last = staged.measurement();
  assert(staged.startMeasurement()); tick += 10; assert(!staged.updateMeasurement());
  Wire.status = 0x88;
  tick += 199; assert(!staged.updateMeasurement());
  tick += 1; assert(staged.updateMeasurement());
  assert(staged.lastError() == Aht20Error::BusyTimeout && staged.measurement().stale);
  assert(staged.measurement().timestampMs == last.timestampMs);
  assert(delays == beforeDelays);
  std::puts("PASS staged_timeout_keeps_previous_sample");

  Wire.status = 8; Wire.badCrc = true;
  assert(staged.startMeasurement()); tick += 10; assert(!staged.updateMeasurement());
  tick += 80; assert(staged.updateMeasurement());
  assert(staged.lastError() == Aht20Error::CrcMismatch);
  Wire.badCrc = false; Wire.failWrite = true;
  assert(staged.startMeasurement()); tick += 10; assert(staged.updateMeasurement());
  assert(staged.lastError() == Aht20Error::WriteFailed);
  Wire.failWrite = false;
  assert(staged.startMeasurement()); tick += 10; assert(!staged.updateMeasurement());
  tick += 80; assert(staged.updateMeasurement() && !staged.measurement().stale);
  std::puts("PASS staged_crc_write_failure_and_next_measurement");
#endif
}
"""


class Aht20Tests(unittest.TestCase):
    def test_actual_driver_sync_and_staged(self):
        def native(path):
            value = str(path.resolve()).replace("\\", "/")
            return "/mnt/" + value[0].lower() + value[2:] if os.name == "nt" else value
        prefix = ["wsl", "-d", "Ubuntu-22.04", "--exec"] if os.name == "nt" else []
        (ROOT / "tmp").mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir=ROOT / "tmp", prefix="aht20-test-") as directory:
            folder = Path(directory)
            (folder / "fake.h").write_text(STUB, encoding="utf-8")
            for name in ("Arduino.h", "Wire.h"):
                (folder / name).write_text('#include "fake.h"\n', encoding="utf-8")
            (folder / "main.cpp").write_text(MAIN, encoding="utf-8")
            for enabled, mode in ((a, m) for a in (0, 1) for m in ("default", "raw", "fixed", "enclosure", "debug")):
                with self.subTest(async_enabled=enabled, mode=mode):
                    subprocess.run(prefix + ["g++", "-std=c++11", "-Wall", "-Wextra", "-Werror",
                        "-fsanitize=address,undefined", f"-DOMI_AHT20_ASYNC={enabled}",
                        f"-DOMI_AHT20_NO_OFFSETS={int(mode == 'raw')}",
                        f"-DOMI_AHT20_FIXED={int(mode == 'fixed')}",
                        f"-DOMI_AHT20_ENCLOSURE={int(mode in ('enclosure', 'debug'))}",
                        f"-DOMI_DIAGNOSTICS={int(mode == 'debug')}",
                        "-I" + native(folder), "-I" + native(ROOT / "Firmware/include"),
                        "-I" + native(ROOT / "Firmware/src"), native(folder / "main.cpp"),
                        "-o", native(folder / "test")], check=True, timeout=60)
                    subprocess.run(prefix + [native(folder / "test")], check=True, timeout=30)


if __name__ == "__main__":
    unittest.main()
