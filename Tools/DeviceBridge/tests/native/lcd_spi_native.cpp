#include "NV3007_Display.h"
#include <cstdio>

int pins[22];
SPIClass SPI;
using OmiPetDisplay::Display;

static void check(uint32_t hz, int x, int y, int w, int h, const std::vector<uint16_t>& pixels) {
  assert(!SPI.active && SPI.log.size() == 4);
  for (int i = 0; i < 3; ++i) assert(SPI.log[i].hz == 8000000);
  auto window = [](int cmd, int a, int b) {
    return std::vector<uint8_t>{uint8_t(cmd), uint8_t(a >> 8), uint8_t(a), uint8_t(b >> 8), uint8_t(b)};
  };
  assert(SPI.log[0].bytes == window(0x2a, x, x + w - 1));
  assert(SPI.log[1].bytes == window(0x2b, y + 14, y + 13 + h));
  assert(SPI.log[2].bytes == std::vector<uint8_t>{0x2c});
  const auto& data = SPI.log[3];
  assert(data.hz == hz && data.bytes.size() == pixels.size() * 2);
  for (size_t i = 0; i < pixels.size(); ++i)
    assert((data.bytes[2 * i] * 256 + data.bytes[2 * i + 1]) == pixels[i]);
  SPI.log.clear();
}

int main() {
  Display lcd;
  for (uint32_t hz : {8000000U, 20000000U}) {
    if (hz == 8000000) lcd.begin();
    else lcd.begin(8000000, hz);
    lcd.setRotation(2);
    for (const auto& t : SPI.log) assert(t.hz == 8000000);
    SPI.log.clear();
    std::vector<uint16_t> frame(428 * 142);
    for (size_t i = 0; i < frame.size(); ++i) frame[i] = i * 179 + 0x1234;
    SPI.batches = 0;
    lcd.drawBitmap(0, 0, 428, 142, frame.data());
    assert(SPI.batches == 1);
    check(hz, 0, 0, 428, 142, frame);
    alignas(4) const uint16_t tile[] = {0xf800, 0x07e0, 0x001f, 4, 5, 6, 7, 8, 9};
    lcd.drawBitmap(-1, -1, 3, 3, tile);
    check(hz, 0, 0, 2, 2, {5, 6, 8, 9});
    lcd.drawBitmap(426, 140, 3, 3, tile);
    check(hz, 426, 140, 2, 2, {0xf800, 0x07e0, 4, 5});
    lcd.drawBitmap(0, 0, 3, 3, tile);
    check(hz, 0, 0, 3, 3, {tile, tile + 9});
    lcd.drawBitmap(0, 0, 4, 2, tile + 1);
    check(hz, 0, 0, 4, 2, {tile + 1, tile + 9});
    lcd.drawBitmap(-32768, 0, 32769, 1, frame.data());
    check(hz, 0, 0, 1, 1, {frame[32768]});
    lcd.drawBitmap(-4, 0, 3, 3, tile);
    lcd.drawBitmap(429, 0, 3, 3, tile);
    lcd.drawBitmap(0, 142, 3, 3, tile);
    assert(SPI.log.empty());
    for (int n : {1, 31, 32, 33, 65}) {
      lcd.fillRect(4, 2, n, 1, 0x5ad6);
      check(hz, 4, 2, n, 1, std::vector<uint16_t>(n, 0x5ad6));
    }
  }
  std::puts("PASS nv3007_command_pixel_clocks_rgb565_bulk_stride_and_clipping");
}
