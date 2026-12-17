#include "protocol_experiment_config.h"
#if OMIPET_DESKTOP_CONTROL && OMIPET_MONITOR_LIGHTS && OMIPET_MONITOR_GREEN_OFF
#include "monitor_light_profiles.h"
#include <Arduino.h>
#include <nvs.h>

namespace OmiPetProtocol {
MonitorProfileStore monitorProfiles;
namespace {
constexpr size_t kRecordBytes = 30;
nvs_handle_t handle = 0;
bool ready = false;
LocalLightCommand local;
LocalLightCommand saved;
constexpr uint32_t kBrightnessSaveDelayMs = 1000;
uint32_t brightnessChangedAt = 0;
bool brightnessPending = false;

void loadLocalPreset() {
  local = LocalLightCommand{};
  uint8_t record[6] = {};
  size_t size = sizeof(record);
  if (!ready || nvs_get_blob(handle, "local", record, &size) != ESP_OK ||
      size != sizeof(record) || record[0] != 1 ||
      record[1] >= static_cast<uint8_t>(LocalLightEffect::Off)) return;
  local.effect = static_cast<LocalLightEffect>(record[1]);
  local.red = record[2]; local.green = record[3]; local.blue = record[4];
  local.brightness = record[5];
}

bool persist(const MonitorProfiles& profiles) {
  if (!ready) return false;
  uint8_t record[kRecordBytes] = {1};
  for (unsigned i = 0; i < 4; ++i) record[1 + i] = (profiles.revision >> (8 * i)) & 255;
  for (unsigned i = 0; i < kMonitorStateCount; ++i) {
    const auto& light = profiles.lights[i];
    uint8_t* slot = record + 5 + i * 5;
    slot[0] = static_cast<uint8_t>(light.effect);
    slot[1] = light.red; slot[2] = light.green; slot[3] = light.blue; slot[4] = light.brightness;
  }
  //  NVS 单键替换保留掉电恢复和校验，不擦除其他命名空间 / NVS single-key replacement retains power-loss recovery and validation without erasing other namespaces
  return nvs_set_blob(handle, "profiles", record, sizeof(record)) == ESP_OK && nvs_commit(handle) == ESP_OK;
}
}

const LocalLightCommand& localPreset() { return local; }

namespace {
bool sameEffect(const LocalLightCommand& a, const LocalLightCommand& b) {
  return a.effect == b.effect && a.red == b.red && a.green == b.green && a.blue == b.blue;
}

void saveLocalPreset() {
  brightnessPending = false;
  if (sameEffect(saved, local) && saved.brightness == local.brightness) return;
  const uint8_t record[] = {1, static_cast<uint8_t>(local.effect), local.red, local.green,
                            local.blue, local.brightness};
  if (!ready || nvs_set_blob(handle, "local", record, sizeof(record)) != ESP_OK || nvs_commit(handle) != ESP_OK) {
    Serial.println("[LED] local_preset=save-failed");
    local = saved;
    return;
  }
  saved = local;
}
}

void rememberLocalPreset(const LocalLightCommand& command) {
  if (command.effect == LocalLightEffect::Off) return;
  const bool brightnessOnly = sameEffect(command, local);
  if (brightnessOnly && command.brightness == local.brightness) return;
  local = command;
  if (!brightnessOnly) {
    saveLocalPreset();
    return;
  }
  //  立即回读最新值，等连续调光结束再写闪存 / Report each change immediately and persist after the drag settles
  brightnessPending = true;
  brightnessChangedAt = millis();
}

void flushLocalBrightness() {
  if (brightnessPending && millis() - brightnessChangedAt >= kBrightnessSaveDelayMs) saveLocalPreset();
}

void beginMonitorProfiles() {
  if (ready) nvs_close(handle);
  MonitorProfiles loaded;
  ready = nvs_open("omi-monitor", NVS_READWRITE, &handle) == ESP_OK;
  const char* result = ready ? "defaults" : "storage-unavailable";
  if (ready) {
    uint8_t record[kRecordBytes] = {};
    size_t size = sizeof(record);
    const esp_err_t status = nvs_get_blob(handle, "profiles", record, &size);
    if (status == ESP_OK && size == sizeof(record) && record[0] == 1) {
      bool valid = true;
      for (unsigned i = 0; i < 4; ++i) loaded.revision |= static_cast<uint32_t>(record[1 + i]) << (8 * i);
      for (unsigned i = 0; i < kMonitorStateCount; ++i) {
        const uint8_t* slot = record + 5 + i * 5;
        if (slot[0] > static_cast<uint8_t>(LocalLightEffect::Off)) valid = false;
        auto& light = loaded.lights[i];
        light.effect = static_cast<LocalLightEffect>(slot[0]);
        light.red = slot[1]; light.green = slot[2]; light.blue = slot[3]; light.brightness = slot[4];
      }
      result = valid ? "loaded" : "invalid-defaults";
      if (!valid) loaded = MonitorProfiles{};
    } else if (status != ESP_ERR_NVS_NOT_FOUND) result = "invalid-defaults";
  }
  loadLocalPreset();
  saved = local;
  brightnessPending = false;
  monitorProfiles.initialize(loaded, persist);
  Serial.printf("[MONITOR_CONFIG] load=%s revision=%lu\n", result, static_cast<unsigned long>(loaded.revision));
}
}  //  协议命名空间 / Protocol namespace
#endif
