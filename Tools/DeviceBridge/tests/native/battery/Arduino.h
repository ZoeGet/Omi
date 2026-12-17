#pragma once
#include <cstddef>
#include <cstdint>

//  仅为主机电池采样测试提供 Arduino 接口 / Arduino stubs for native battery tests only
constexpr int INPUT = 1, ADC_11db = 3;
inline void pinMode(int, int) {}
inline void analogSetPinAttenuation(int, int) {}
inline void delay(uint32_t) {}
uint32_t millis();
uint32_t analogReadMilliVolts(uint8_t pin);
