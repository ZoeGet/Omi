#pragma once

#include <cstdint>

namespace OmiPetLed {

//  枚举值写入 NVS，也用作协议灯效名称的索引，顺序固定 / NVS and protocol names share these fixed effect IDs
enum class EffectMode : uint8_t { Solid, Rainbow, Breathe, Sweep, CenterExpand, Off };
constexpr uint8_t kBootBrightness = 16;
constexpr uint8_t kPcb1BrightnessLimit = 32;

}  //  灯光命名空间 / LED namespace
