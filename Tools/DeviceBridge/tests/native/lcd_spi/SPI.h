#pragma once
#include "Arduino.h"
#include <cassert>
#include <vector>

constexpr int MSBFIRST = 1, SPI_MODE0 = 0;
struct SPISettings {
  uint32_t hz;
  SPISettings(uint32_t clock, int order, int mode) : hz(clock) {
    assert(order == MSBFIRST && mode == SPI_MODE0);
  }
};

//  记录各事务的时钟和实际线上字节 / Capture each transaction's clock and wire bytes
struct SPIClass {
  struct Transaction {
    uint32_t hz;
    std::vector<uint8_t> bytes;
  };
  std::vector<Transaction> log;
  unsigned batches = 0;
  bool active = false;
  void begin(int, int, int, int) {}
  void beginTransaction(SPISettings settings) {
    assert(!active);
    active = true;
    log.push_back({settings.hz, {}});
  }
  void endTransaction() {
    assert(active && pins[10] == HIGH);
    active = false;
  }
  void transfer(uint8_t value) {
    assert(active && pins[10] == LOW);
    log.back().bytes.push_back(value);
  }
  void write16(uint16_t value) {
    assert(pins[9] == HIGH);
    transfer(value >> 8);
    transfer(value);
  }
  void writePixels(const void* src, uint32_t bytes) {
    assert(bytes && bytes % 4 == 0 && reinterpret_cast<uintptr_t>(src) % 4 == 0);
    ++batches;
    const auto* pixels = static_cast<const uint16_t*>(src);
    for (uint32_t i = 0; i < bytes / 2; ++i) write16(pixels[i]);
  }
};
extern SPIClass SPI;
