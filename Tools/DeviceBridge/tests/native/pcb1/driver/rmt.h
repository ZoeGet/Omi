#pragma once

#include <cassert>
#include <cstdint>

using esp_err_t = int;
using gpio_num_t = int;
using rmt_channel_t = int;
constexpr int ESP_OK = 0, RMT_CHANNEL_0 = 0, RMT_MODE_TX = 0, RMT_IDLE_LEVEL_LOW = 0;
constexpr int OUTPUT = 1, LOW = 0;
struct rmt_config_t {
  int rmt_mode, channel, gpio_num, mem_block_num, clk_div;
  struct { bool idle_output_en; int idle_level; } tx_config;
};
struct rmt_item32_t { uint16_t duration0, duration1; uint8_t level0, level1; };
inline int rmt_config(rmt_config_t*) { return ESP_OK; }
inline int rmt_driver_install(int, int, int) { return ESP_OK; }
inline int rmt_get_counter_clock(int, uint32_t* hz) { *hz = 40000000; return ESP_OK; }
int rmt_write_items(int, const rmt_item32_t* frame, int count, bool);
inline int rmt_wait_tx_done(int, int) { return ESP_OK; }
inline int rmt_tx_stop(int) { return ESP_OK; }
inline int pdMS_TO_TICKS(int ms) { return ms; }
inline const char* esp_err_to_name(int) { return "ESP_OK"; }
inline void delayMicroseconds(unsigned) {}
inline void pinMode(int, int) {}
inline void digitalWrite(int, int) {}
