#pragma once

#include <cstdint>
#include <vector>

constexpr int NEO_GRB = 1;
constexpr int NEO_KHZ800 = 2;

//  原生测试仅记录灯珠缓存和发送次数，不连接 GPIO / Native tests record pixel buffers and frame sends without GPIO
class Adafruit_NeoPixel {
 public:
  Adafruit_NeoPixel(uint16_t count, uint8_t, int) : pixels_(count, 0) {}
  void begin() {}
  void setBrightness(uint8_t) {}
  void clear() { for (auto& pixel : pixels_) pixel = 0; }
  void show() { ++showCount_; }
  void setPixelColor(uint16_t index, uint32_t color) { pixels_.at(index) = color; }
  uint32_t getPixelColor(uint16_t index) const { return pixels_.at(index); }
  //  按物理 GRB 顺序提供 RMT 驱动读取的字节 / Expose the physical GRB bytes read by the RMT driver
  uint8_t* getPixels() {
    grb_.resize(pixels_.size() * 3);
    std::size_t i = 0;
    for (auto rgb : pixels_) {
      grb_[i++] = rgb >> 8;
      grb_[i++] = rgb >> 16;
      grb_[i++] = rgb;
    }
    return grb_.data();
  }
  uint32_t Color(uint8_t red, uint8_t green, uint8_t blue) const {
    return (static_cast<uint32_t>(red) << 16) |
           (static_cast<uint32_t>(green) << 8) | blue;
  }
  //  复现彩虹使用的全饱和色轮 / Model the fully saturated hue wheel used by the rainbow
  uint32_t ColorHSV(uint16_t hue, uint8_t saturation, uint8_t value) const {
    const unsigned step = (static_cast<uint32_t>(hue) * 1530U + 32768U) >> 16;
    const auto component = [=](unsigned offset) -> uint8_t {
      const unsigned phase = (step + offset) % 1530U;
      const unsigned distance = phase > 765U ? 1530U - phase : phase;
      const unsigned base = distance < 255U ? 255U : distance < 510U ? 510U - distance : 0U;
      const unsigned saturated = ((base * (saturation + 1U)) >> 8) + 255U - saturation;
      return static_cast<uint8_t>((saturated * (value + 1U)) >> 8);
    };
    return Color(component(0), component(1020), component(510));
  }
  uint32_t showCount() const { return showCount_; }

 private:
  std::vector<uint32_t> pixels_;
  std::vector<uint8_t> grb_;
  uint32_t showCount_ = 0;
};
