#pragma once
#include <cstddef>
#include <cstdint>

constexpr int HIGH = 1, LOW = 0, OUTPUT = 1;
extern int pins[22];
inline void digitalWrite(int pin, int value) { pins[pin] = value; }
inline void pinMode(int, int) {}
inline void delay(unsigned) {}
