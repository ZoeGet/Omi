#include "led_controller.h"
#include <driver/rmt.h>
#if OMIPET_LED_TEST_TIMER
#include <freertos/semphr.h>
#endif

#include <algorithm>
#include <cassert>
#include <cstdio>
#include <cstring>

using namespace OmiPetLed;
FakeSerial Serial;
static uint32_t nowMs = 100;
uint32_t millis() { return nowMs; }
static int peak = -1;
static bool failWrite = false;
#if OMIPET_LED_TEST_TIMER
static void (*worker)(void*) = nullptr;
static bool failStart = false;
static bool waiting = false;
#endif

//  解码实际输出，缓存可能仍包含超时前的颜色 / Decode the output because the buffer can retain pre-timeout colors
int rmt_write_items(int, const rmt_item32_t* frame, int count, bool) {
  assert(count == 15 * 24 + 1);
  peak = 0;
  for (int i = 0; i < count - 1; i += 8) {
    int byte = 0;
    for (int j = 0; j < 8; ++j) {
      const auto& bit = frame[i + j];
      assert(bit.level0 == 1 && bit.level1 == 0);
      assert((bit.duration0 == 12 && bit.duration1 == 38) ||
             (bit.duration0 == 26 && bit.duration1 == 24));
      byte = byte * 2 + (bit.duration0 == 26);
    }
    peak = std::max(peak, byte);
  }
  assert(peak <= 32);
  return failWrite ? -1 : ESP_OK;
}

#if OMIPET_LED_TEST_TIMER
int xTaskCreate(void (*task)(void*), const char*, int, void*, int, void*) {
  worker = task;
  return failStart ? 0 : pdPASS;
}

//  每次只执行独立任务的一轮，模拟主循环停顿 / Run one worker iteration while the main loop is stalled
struct Yield {};
void vTaskDelay(int) {
  if (waiting) throw Yield{};
  waiting = true;
}
static void tickWorker() {
  waiting = false;
  assert(worker);
  try { worker(nullptr); } catch (Yield&) {}
}

static void checkEffect(EffectController& effect, EffectMode mode, int red, int brightness) {
  effect.setOff();
  Serial.output.clear();
  strip.setBrightness(brightness);
  effect.setConfiguration(mode, red, 0, 0);
  bool lit = peak > 0;
  for (unsigned ms = 12; ms <= 606000; ms += 12) {
    nowMs += 12;
    effect.update();
    if (ms < 600000) lit |= peak > 0;
    if (ms >= 601000) assert(peak == 0);
  }
  assert(lit);
  assert(Serial.output.find("timer=armed") != std::string::npos);
  assert(Serial.output.find("timer=armed") == Serial.output.rfind("timer=armed"));
  assert(Serial.output.find("timeout elapsed_ms=600000 black_tx=1") != std::string::npos);
  effect.setSolid(255, 0, 0);
  assert(peak == 0);
}

#endif

int main() {
  strip.begin(16);
  assert(strip.brightness() == 16 && peak == 0);
  strip.setBrightness(255);
  effects.begin();
  assert(peak == 0 && strip.brightness() == 32);
  int32_t remaining = 0;
  assert(readLightTimer(remaining) && remaining == -1);
#if OMIPET_LED_TEST_TIMER
  assert(Serial.output.find("limit_ms=600000") != std::string::npos);
  auto lock = xSemaphoreCreateMutex();
  xSemaphoreTake(lock, portMAX_DELAY);
  assert(!readLightTimer(remaining));
  xSemaphoreGive(lock);
  effects.setSolid(1, 0, 0);
  LightOutput dark;
  effects.readEffect(dark);
  assert(!std::strcmp(dark.reason, "black") && dark.effect == EffectMode::Off);
  assert(readLightTimer(remaining) && remaining == -1 && peak == 0);
  checkEffect(effects, EffectMode::Breathe, 255, 4);
  checkEffect(effects, EffectMode::Breathe, 96, 32);
  checkEffect(effects, EffectMode::Breathe, 255, 32);
  checkEffect(effects, EffectMode::Rainbow, 255, 32);
  checkEffect(effects, EffectMode::Sweep, 255, 4);
  checkEffect(effects, EffectMode::CenterExpand, 255, 4);
  std::puts("PASS led_animation_black_frames_and_timeout_latch");

  effects.setConfiguration(EffectMode::Off, 0, 0, 0);
  nowMs = 0xffffff00U;
  effects.setSolid(255, 0, 0);
  assert(peak == 4);
  LightOutput solid;
  effects.readEffect(solid);
  assert(solid.red == 255 && solid.brightness == 4 && solid.effect == EffectMode::Solid);
  assert(readLightTimer(remaining) && remaining == 600);
  nowMs += 300000;
  strip.setBrightness(0);
  effects.refresh();
  assert(peak == 0);
  LightOutput zero;
  effects.readEffect(zero);
  assert(!std::strcmp(zero.reason, "zero-brightness"));
  assert(readLightTimer(remaining) && remaining == 300);
  strip.setBrightness(32);
  EffectController monitor(strip);
  monitor.begin();
  monitor.setRainbow();
  nowMs += 299999;
  tickWorker();
  assert(peak == 32);
  LightOutput rainbow;
  monitor.readEffect(rainbow);
  assert(rainbow.effect == EffectMode::Rainbow && rainbow.brightness == 32);
  assert(!rainbow.red && !rainbow.green && !rainbow.blue);
  assert(readLightTimer(remaining) && remaining == 1);
  ++nowMs;
  assert(!readLightTimer(remaining) && peak == 32);
  tickWorker();
  assert(readLightTimer(remaining) && remaining == 0 && peak == 0);
  std::puts("PASS led_readback_does_not_change_output_or_deadline");
  strip.clear(false);
  strip.show();
  monitor.refresh();
  assert(peak == 0);
  std::puts("PASS led_shared_deadline_stall_and_rollover");

  strip.clear();
  effects.setSolid(255, 0, 0);
  assert(peak == 32);
  nowMs += 599999;
  effects.setOff();
  assert(peak == 0);
  effects.setRainbow();
  ++nowMs;
  tickWorker();
  assert(peak == 32);
  nowMs += 599999;
  tickWorker();
  assert(peak == 0);
  std::puts("PASS led_explicit_off_and_disconnect_rearm");

  failStart = true;
  strip.begin(32);
  effects.setSolid(255, 0, 0);
  assert(peak == 0 && Serial.output.find("timer=failed") != std::string::npos);
  assert(!readLightTimer(remaining));
  std::puts("PASS led_timer_failure_disables_output");
#else
  assert(Serial.output.find("timer=disabled") != std::string::npos);
  effects.setSolid(255, 0, 0);
  nowMs += 600000;
  effects.refresh();
  assert(peak == 32 && readLightTimer(remaining) && remaining == -1);
  effects.setRainbow();
  for (unsigned i = 0; i < 51000; ++i) {
    nowMs += 12;
    effects.update();
    assert(peak > 0);
  }
  assert(readLightTimer(remaining) && remaining == -1);
  std::puts("PASS led_local_solid_and_rainbow_continue_past_ten_minutes");

  EffectController monitor(strip);
  monitor.begin();
  monitor.setCenterExpand(255, 0, 0);
  nowMs += 600001;
  monitor.update();
  LightOutput output;
  monitor.readEffect(output);
  assert(output.effect == EffectMode::CenterExpand && output.brightness == 32);
  assert(readLightTimer(remaining) && remaining == -1);
  monitor.setOff();
  assert(peak == 0);
  effects.setSolid(255, 0, 0);
  assert(peak == 32);
  strip.clear();
  assert(peak == 0 && readLightTimer(remaining) && remaining == -1);
  std::puts("PASS led_monitor_continues_with_manual_and_disconnect_off");

  failWrite = true;
  effects.setSolid(255, 0, 0);
  assert(!readLightTimer(remaining));
  std::puts("PASS led_untimed_rmt_failure_invalidates_readback");
#endif
}
