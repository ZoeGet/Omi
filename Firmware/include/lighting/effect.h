#pragma once

#include <cstdint>

namespace Omi { namespace LED {

//  枚举值写入 NVS，也用作协议灯效名称的索引，顺序固定 / NVS and protocol names share these fixed effect IDs
enum class EffectMode : uint8_t { Solid, Rainbow, Breathe, Sweep, CenterExpand, Off };
constexpr uint8_t kBootBrightness = 16;
constexpr uint8_t kBrightnessLimit = 32;

} }  //  LED 模块 / Omi::LED namespace
