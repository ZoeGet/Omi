#include <Arduino.h>
#include "device_control.h"

#if OMIPET_PCB1_DAILY
#include <algorithm>
#include <cstring>
#include <freertos/queue.h>
#include "NV3007_Display.h"
#include "aht20_sensor.h"
#include "battery_monitor.h"
#include "buzzer.h"
#include "led_arbitration.h"
#include "led_controller.h"
#include "monitor_light_profiles.h"
#include "monitor_transport_arbiter.h"
#include "omi_pet_ui.h"
#include "pairing_button.h"
#include "time_service.h"
#include "wifi_manager.h"
#include "wireless_pairing.h"

namespace {

using namespace OmiPetProtocol;
using namespace OmiPetLed;
using OmiPetBattery::battery;
using OmiPetSensor::aht20;

constexpr uint8_t kPageButtonPin = 15;

OmiPetBattery::PowerProbe gPower;

//  每轮只记录一组可与万用表同步对照的数据 / Log one set per batch for a simultaneous meter comparison
void reportBatteryBatch(const OmiPetBattery::BatteryMeasurement& bat) {
  if (!bat.hasBatch()) return;
  Serial.printf("[BAT-CAL] ms=%lu adc_mv=%u batch_mv=%u filtered_mv=%u samples=%u percent=%u state=%s\n",
                static_cast<unsigned long>(bat.timestampMs), unsigned(bat.adcMv), unsigned(bat.batchMv),
                unsigned(bat.voltageV * 1000.0F + 0.5F), unsigned(bat.sampleCount), unsigned(bat.percent),
                gPower.status());
}

void samplePower() {
  const uint32_t now = millis();
  if (!gPower.due(now)) return;
  const bool vin = digitalRead(OmiPetBattery::kVinPresentNPin) == HIGH;
  const bool stat = digitalRead(OmiPetBattery::kChargeStatNPin) == HIGH;
  if (gPower.started && gPower.vinN != vin) battery.resetFilter();
  gPower.sample(now, vin, stat);
  OmiPetUi::setExternalPower(gPower.externalPower());
}

void reportPower() {
  const auto& bat = battery.measurement();
  Serial.printf("[BAT-STATE] ms=%lu state=%s stat_active=%u batch_valid=%u\n",
                static_cast<unsigned long>(gPower.lastMs), gPower.status(), unsigned(gPower.chargeIndicated()),
                unsigned(bat.hasBatch()));
  Serial.printf("[PWR] ms=%lu gpio45=%u gpio48=%u counts=%lu,%lu,%lu,%lu bat_mv=%d ok=%u age_ms=%lu\n",
                static_cast<unsigned long>(gPower.lastMs), unsigned(gPower.vinN), unsigned(gPower.statN),
                static_cast<unsigned long>(gPower.counts[0]), static_cast<unsigned long>(gPower.counts[1]),
                static_cast<unsigned long>(gPower.counts[2]), static_cast<unsigned long>(gPower.counts[3]),
                bat.valid ? int(bat.voltageV * 1000.0F + 0.5F) : -1, unsigned(bat.lastReadSucceeded),
                static_cast<unsigned long>(millis() - bat.timestampMs));
}

void showEnvironment(bool logReading) {
  const auto& reading = aht20.measurement();
  const bool valid = reading.valid && !reading.stale;
  OmiPetUi::setEnvironment(reading.temperatureC, reading.humidityPercent, valid);
  if (!logReading || !valid) return;
  Serial.printf("[AHT20] offsets=enclosure t_c=%.2f rh_pct=%.2f raw_t=%lu raw_rh=%lu\n",
                double(reading.temperatureC), double(reading.humidityPercent),
                static_cast<unsigned long>(reading.rawTemperature), static_cast<unsigned long>(reading.rawHumidity));
#if OMIPET_DIAGNOSTICS
  Serial.printf("[AHT20-RAW] t_c=%.2f rh_pct=%.2f\n", double(reading.sensorTemperatureC), double(reading.sensorHumidityPercent));
#endif
}

void updateSensors() {
  //  首次测量在开机时完成，此后每五秒读取一次 / Boot takes the first sample. Subsequent reads are five seconds apart.
  static uint32_t lastReadMs = millis();
  const uint32_t now = millis();
  if (now - lastReadMs >= 5000U) {
    lastReadMs = now;
    aht20.readMeasurement();
    showEnvironment(true);
  }
  if (!battery.update()) return;
  const auto& bat = battery.measurement();
  OmiPetUi::setBatteryStatus(bat.percent, bat.valid);
  if (bat.lastReadSucceeded) {
    reportBatteryBatch(bat);
    Serial.printf("[BAT] voltage=%.3fV percent=%u adc_gpio=%u sample=ok\n",
                  bat.voltageV, unsigned(bat.percent), unsigned(OmiPetBattery::kBatteryAdcPin));
  } else {
    Serial.printf("[BAT] sample=failed adc_gpio=%u valid=%s\n",
                  unsigned(OmiPetBattery::kBatteryAdcPin), bat.valid ? "stale" : "no");
  }
}

void updatePageButton() {
  using namespace OmiPetPairing;
  static PairingButton button;
  switch (button.update(millis(), digitalRead(kPageButtonPin) == LOW, pairingActive())) {
    case ButtonAction::TogglePage:
      Serial.printf("[Function] page=%s\n", OmiPetUi::togglePage() ? "tasks" : "dashboard");
      break;
    case ButtonAction::Open:
      Serial.printf("[Function] pairing-request=%u\n", requestWirelessPairing());
      break;
    case ButtonAction::Cancel:
      cancelWirelessPairing();
      break;
    case ButtonAction::None: break;
  }
}

//  本地动画和监控动画各自计时，共享一条灯带 / Local and monitor animations keep separate timelines on one strip
LightOwner gLightOwner = LightOwner::Local;
EffectController gMonitorEffects(strip);
uint8_t gLocalBrightness = kBootBrightness;
const char* gLocalSource = "none";
const char* gMonitorSource = "usb";
const char* gMonitorProfileStatus = "";

void applyLocalLight(LocalLightCommand command) {
  strip.setBrightness(command.brightness);
  command.brightness = strip.brightness();
  gLocalBrightness = command.brightness;
  effects.setConfiguration(command.effect, command.red, command.green, command.blue);
  rememberLocalPreset(command);
  Serial.printf("[LED] owner=desktop revision=%lu effect=%u rgb=%u,%u,%u brightness=%u\n",
                static_cast<unsigned long>(command.revision), static_cast<unsigned>(command.effect),
                command.red, command.green, command.blue, strip.brightness());
}

//  屏幕与灯光使用同一份会话状态，断连时只清灯一次 / Display and LEDs use the same session. Clear once on disconnect.
void updateMonitor(const ControlInput& input) {
  static uint32_t profileRevision = UINT32_MAX;
  OmiPetUi::setTaskScreen(input.output != MonitorOutput::Local, input.output == MonitorOutput::Connected, input.tasks);
  const LightArbitrationPolicy policy{LightFallback::Green, LightFallback::Green};
  const LightOwner previous = gLightOwner;
  gLightOwner = arbitrateLight(input.view, policy, input.output).owner;
  if (gLightOwner == LightOwner::Off) {
    if (previous != LightOwner::Off) {
      strip.clear();
      Serial.println("[LED] owner=off reason=monitor-disconnected");
    }
    return;
  }
  if (gLightOwner == LightOwner::Local) {
    if (previous != LightOwner::Local) {
      strip.setBrightness(gLocalBrightness);
      effects.refresh();
      Serial.println("[LED] owner=local reason=fallback");
    }
    return;
  }

  const auto& profiles = monitorProfiles.current();
  const char* status = input.view.displayStatus;
  if (previous == LightOwner::Monitor && profileRevision == profiles.revision &&
      std::strcmp(gMonitorProfileStatus, status) == 0) return;
  if (previous == LightOwner::Local) gLocalBrightness = strip.brightness();
  const auto& light = profiles.forStatus(status);
  strip.setBrightness(light.brightness);
  gMonitorEffects.begin();
  gMonitorEffects.setConfiguration(light.effect, light.red, light.green, light.blue);
  profileRevision = profiles.revision;
  gMonitorProfileStatus = status;
  Serial.printf("[LED] owner=monitor status=%s profile_revision=%lu effect=%u brightness=%u\n",
                status, static_cast<unsigned long>(profileRevision), static_cast<unsigned>(light.effect), strip.brightness());
}

void updateControls() {
  static MonitorTransportSelection transport;
  //  先处理 USB，本轮新租约立即限制无线写入 / Poll USB first so a new lease blocks Wi-Fi writes in this same loop
  pollSerial(!wirelessMonitorActive());
  const auto usb = takeUsbInput();
  pollWirelessControl(OmiPetNetwork::wifi.connected(), !usb.view.leaseActive, "usb-priority");
  const auto wifi = takeWirelessInput();

  if (usb.localSelected) transport.local(MonitorTransport::Usb);
  else if (wifi.localSelected) transport.local(MonitorTransport::Wifi);
  const auto source = transport.takeCommand(usb.command.revision, wifi.command.revision);
  if (source != MonitorTransport::None) {
    const bool wired = source == MonitorTransport::Usb;
    gLocalSource = wired ? "usb" : "wifi";
    applyLocalLight(wired ? usb.command : wifi.command);
  }
  flushLocalBrightness();

  //  无线控制只接收已认证请求，活动监控仍以 USB 为先 / Only authenticated requests reach Wi-Fi control. Active USB monitoring wins.
  const bool wireless = transport.select(usb.view, wifi.view, true) == MonitorTransport::Wifi;
  gMonitorSource = wireless ? "wifi" : "usb";
  updateMonitor(wireless ? wifi : usb);
}

//  后台任务独占配网和校时，主循环只读取最新快照并绘制屏幕 / Only the worker runs Wi-Fi and NTP, and only the loop renders the latest snapshot
struct NetworkSnapshot {
  OmiPetTime::DateTime time;
  bool connected = false;
  bool portal = false;
  uint32_t publishedMs = 0;
  uint32_t maxWifiMs = 0;
  uint32_t maxNtpMs = 0;
};
QueueHandle_t gNetworkQueue = nullptr;
NetworkSnapshot gNetwork;

void networkTask(void*) {
  NetworkSnapshot next;
  OmiPetTime::ntp.begin();
  OmiPetNetwork::wifi.begin();
  for (;;) {
    const uint32_t start = millis();
    OmiPetNetwork::wifi.update();
    next.connected = OmiPetNetwork::wifi.connected();
    next.portal = OmiPetNetwork::wifi.provisioning();
    const uint32_t wifiDone = millis();
    OmiPetTime::ntp.update(next.connected);
    next.time = OmiPetTime::ntp.current();
    next.publishedMs = millis();
    next.maxWifiMs = std::max(next.maxWifiMs, wifiDone - start);
    next.maxNtpMs = std::max(next.maxNtpMs, next.publishedMs - wifiDone);
    xQueueOverwrite(gNetworkQueue, &next);
    vTaskDelay(1);
  }
}

void beginNetworkTask() {
  gNetworkQueue = xQueueCreate(1, sizeof(NetworkSnapshot));
  if (!gNetworkQueue ||
      xTaskCreatePinnedToCore(networkTask, "omi_net", 8192, nullptr, tskIDLE_PRIORITY, nullptr, 0) != pdPASS) {
    if (gNetworkQueue) vQueueDelete(gNetworkQueue);
    gNetworkQueue = nullptr;
    Serial.println("[NET] worker=failed");
    return;
  }
  Serial.println("[NET] worker=ready wifi=enabled ntp=enabled");
}

void refreshNetworkAndTimeUi() {
  if (!gNetworkQueue || xQueueReceive(gNetworkQueue, &gNetwork, 0) != pdTRUE) return;
  const auto& dt = gNetwork.time;
  OmiPetUi::setDateTime(dt.valid, dt.year, dt.month, dt.day, dt.hour, dt.minute);
  OmiPetUi::setNetworkStatus(gNetwork.connected, gNetwork.portal, nullptr);
}

//  分段保留开机以来的最长耗时，避免漏掉心跳间的停顿 / Keep per-stage peaks since boot to catch pauses between heartbeats
struct LoopPeaks {
  uint32_t total = 0, leds = 0, usb = 0, sensors = 0, ui = 0;
  void record(uint32_t& peak, uint32_t& since) {
    const uint32_t now = millis();
    peak = std::max(peak, now - since);
    since = now;
  }
} gPeaks;

void updateSystemHeartbeat() {
  static uint32_t lastHeartbeatMs = 0;
  if (millis() - lastHeartbeatMs < 2000U) return;
  lastHeartbeatMs = millis();
#if OMIPET_DIAGNOSTICS
  //  复用心跳和最近的传感器状态，不额外触发测量 / Reuse the heartbeat and latest sensor state without triggering another measurement
  Serial.printf("[DIAG] heap_free=%lu heap_min=%lu psram_free=%lu aht_error=%u aht_failures=%lu stale=%u\n",
                static_cast<unsigned long>(ESP.getFreeHeap()),
                static_cast<unsigned long>(ESP.getMinFreeHeap()),
                static_cast<unsigned long>(ESP.getFreePsram()),
                unsigned(aht20.lastError()),
                static_cast<unsigned long>(aht20.consecutiveFailures()),
                unsigned(aht20.measurement().stale));
#endif
  reportPower();
  Serial.printf("[SYS] alive ms=%lu wifi=%s\n",
                static_cast<unsigned long>(millis()),
                gNetwork.connected ? "connected" : "offline");
  Serial.printf("[NET] portal=%u synced=%u age_ms=%u wifi_max_ms=%u ntp_max_ms=%u "
                "loop_max_ms=%u led=%u usb=%u sensors=%u ui=%u\n",
                unsigned(gNetwork.portal), unsigned(gNetwork.time.valid),
                unsigned(millis() - gNetwork.publishedMs), unsigned(gNetwork.maxWifiMs),
                unsigned(gNetwork.maxNtpMs), unsigned(gPeaks.total), unsigned(gPeaks.leds),
                unsigned(gPeaks.usb), unsigned(gPeaks.sensors), unsigned(gPeaks.ui));
  reportUsb();
}

}  //  匿名命名空间 / Anonymous namespace

bool OmiPetLed::readLightOutput(LightOutput& output) {
  output = LightOutput{};
  if (!readLightTimer(output.remainingSeconds)) return false;
  if (gLightOwner == LightOwner::Off) {
    output.owner = "off";
    output.source = gMonitorSource;
    output.reason = "disconnect";
    return true;
  }
  const bool monitor = gLightOwner == LightOwner::Monitor;
  if (monitor) {
    output.owner = "monitor";
    output.source = gMonitorSource;
    output.status = gMonitorProfileStatus;
    output.reason = "profile";
  } else {
    output.source = gLocalSource;
    if (std::strcmp(gLocalSource, "none") != 0) output.reason = "manual";
  }
  if (output.remainingSeconds == 0) output.reason = "timeout";
  else (monitor ? gMonitorEffects : effects).readEffect(output);
  return true;
}

//  初始化所有硬件驱动和业务模块 / Initialize all hardware drivers and application modules
void setup() {
  configureUsb();
  Serial.begin(115200);
  strip.begin(kBootBrightness);
  delay(1500);
  Serial.println("[BOOT] setup entered");
  Serial.println("[BOOT] firmware=" OMIPET_FIRMWARE_NAME " version=" OMIPET_FIRMWARE_VERSION);
  Serial.flush();

  //  初始化灯带和非阻塞动效 / Initialize the strip and non-blocking effects
  beginMonitorProfiles();
  effects.begin();
  effects.setOff();
  Serial.println("[LED] boot=rainbow pending=1");

  //  初始化无源蜂鸣器，但不自动播放声音 / Initialize the passive buzzer without playing sound automatically
  OmiPetBuzzer::buzzer.begin();
  pinMode(kPageButtonPin, INPUT);
  Serial.println("[Function] gpio=15 active=low");
  //  在启动 Wi-Fi 前先采集一次电池电压 / Take an initial battery reading before starting Wi-Fi
  battery.begin();
  pinMode(OmiPetBattery::kVinPresentNPin, INPUT);
  pinMode(OmiPetBattery::kChargeStatNPin, INPUT);
  Serial.println("[PWR] ui=bolt-percent vin_active=low");
  samplePower();
  reportPower();
  const auto& bat = battery.measurement();
  reportBatteryBatch(bat);
  OmiPetUi::setBatteryStatus(bat.percent, bat.valid);

  //  初始化和窗口命令保持原频率，只加速 RGB565 数据 / Keep setup and window commands at the original rate and accelerate RGB565 data only
  constexpr uint32_t kLcdCommandHz = 8000000UL;
  constexpr uint32_t kLcdPixelHz = 20000000UL;
  OmiPetDisplay::lcd.begin(kLcdCommandHz, kLcdPixelHz);
  //  最终板按装配方向使用反向横屏，所有页面共用同一坐标系 / Use reverse landscape for the assembled PCB_1 across all pages
  constexpr uint8_t kPcb1LcdRotation = 2;
  OmiPetDisplay::lcd.setRotation(kPcb1LcdRotation);
  Serial.printf("[LCD] rotation=%u size=%ux%u\n", static_cast<unsigned>(kPcb1LcdRotation),
                static_cast<unsigned>(OmiPetDisplay::lcd.width()),
                static_cast<unsigned>(OmiPetDisplay::lcd.height()));
  OmiPetDisplay::lcd.setBacklight(true);

  if (aht20.begin()) aht20.readMeasurement();
  showEnvironment(false);
  OmiPetUi::setDateTime(false, 0, 0, 0, 0, 0);
  //  先绘制界面，再执行可能等待 Wi-Fi 的连接流程 / Draw the UI before starting the potentially waiting Wi-Fi connection flow
  OmiPetUi::setNetworkStatus(false, false, nullptr);
  const uint32_t firstFrameStartUs = micros();
  OmiPetUi::begin();
  const uint32_t frameUs = micros() - firstFrameStartUs;
  Serial.printf("[LCD] command_hz=%u pixel_hz=%u first_frame_us=%u\n",
                unsigned(kLcdCommandHz), unsigned(kLcdPixelHz), unsigned(frameUs));

  //  首屏就绪后用开机亮度启动彩虹，不改写本地偏好或监控规则 / Start the rainbow at boot brightness without changing saved presets or monitor rules
  effects.setRainbow();
  Serial.printf("[LED] boot=rainbow brightness=%u\n", unsigned(strip.brightness()));

  beginNetworkTask();
}

void loop() {
  uint32_t loopStart = millis();
  uint32_t stageStart = loopStart;
  OmiPetPairing::updateWirelessPairing(OmiPetNetwork::wifi.connected());
  if (gLightOwner == LightOwner::Monitor) gMonitorEffects.update();
  else if (gLightOwner == LightOwner::Local) effects.update();
  gPeaks.record(gPeaks.leds, stageStart);
  samplePower();
  updateSystemHeartbeat();
  updatePageButton();
  updateControls();
  gPeaks.record(gPeaks.usb, stageStart);
  refreshNetworkAndTimeUi();
  updateSensors();
  OmiPetBuzzer::buzzer.update();
  gPeaks.record(gPeaks.sensors, stageStart);
  OmiPetUi::update();
  gPeaks.record(gPeaks.ui, stageStart);
  gPeaks.record(gPeaks.total, loopStart);
  vTaskDelay(1);
}

#else
//  隔离协议编译检查只需串口入口，不启动板载外设 / Compile-only protocol probes need a serial entry point without board peripherals
void setup() {
#if OMIPET_PROTOCOL_USB
  OmiPetProtocol::configureUsb();
#endif
  Serial.begin(115200);
}

void loop() { OmiPetProtocol::pollSerial(); }
#endif
