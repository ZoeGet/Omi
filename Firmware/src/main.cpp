#include <Arduino.h>
#include <algorithm>
#include <cmath>
#include <cstdint>
#include "aht20_sensor.h"
#include "battery_monitor.h"
#if OMIPET_POWER_PROBE
#include "power_probe.h"
#endif
#include "buzzer.h"
#include "NV3007_Display.h"
#include "device_protocol_experiment.h"
#include "led_controller.h"
#if OMIPET_MONITOR_LIGHTS
#include "led_arbitration.h"
#if OMIPET_DESKTOP_CONTROL && OMIPET_MONITOR_GREEN_OFF
#include "monitor_light_profiles.h"
#endif
#endif
#include "omi_pet_ui.h"
#include "time_service.h"
#include "wifi_manager.h"
#if OMIPET_NETWORK_TASK_TEST
#include <freertos/queue.h>
#endif
#include "wireless_pairing.h"
#if OMIPET_PCB1_WIRELESS
#include "pairing_button.h"
#endif
#include "wireless_control.h"
#if OMIPET_RMT_BLACK
#include <driver/rmt.h>
#endif
#include "monitor_transport_arbiter.h"

//  OmiPet 固件主循环和模块编排 / OmiPet firmware entry point and module orchestration
#if !OMIPET_PCB1
#include "ics43434_mic.h"
#include "pcm_audio_frame_buffer.h"
#include "multinet_command_recognizer.h"
#include "voice_controller.h"
#endif

namespace {

uint32_t gLastSystemHeartbeatMs = 0;  //  上一次系统心跳时间 / Last system heartbeat time

#if !OMIPET_PCB1
//  音频链路为 I2S、PCM 队列、AFE、VAD 和 MultiNet 的串联流程 / The audio path chains I2S, PCM queue, AFE, VAD, and MultiNet
//  麦克风诊断窗口和周期参数 / Microphone diagnostic window and periodic timing parameters
constexpr size_t kMicDiagnosticFrameCount = 160;  //  每个麦克风诊断窗口的采样帧数 / Audio frames per microphone diagnostic window
constexpr size_t kMicDiagnosticWordCount = kMicDiagnosticFrameCount * 2;  //  双声道原始槽的样本字数量 / Raw sample words for both channel slots
constexpr uint32_t kMicWindowIntervalMs = 10;  //  麦克风诊断窗口处理间隔 / Microphone diagnostic-window interval
constexpr uint32_t kMicLogIntervalMs = 1000;  //  麦克风诊断日志输出间隔 / Microphone diagnostic log interval
constexpr uint32_t kSpeechDetectionHangoverMs = 1200;  //  语音结束后继续允许 MultiNet 检测的尾窗时间 / MultiNet detection hangover after speech ends
constexpr size_t kMaxCommandFramesPerLoop = 4;  //  单次主循环最多处理的命令音频帧数 / Maximum command audio frames processed per loop
constexpr uint32_t kMinimumSpeechStartRms = 10000;  //  从静音进入语音状态的最小 RMS / Minimum RMS to start speech state
constexpr uint32_t kMinimumSpeechHoldRms = 5000;  //  保持语音状态的最小 RMS / Minimum RMS to hold speech state
constexpr uint8_t kSpeechStartWindowCount = 3;  //  连续语音窗口达到此数后进入语音状态 / Speech windows required to enter speech state
constexpr uint8_t kSpeechEndWindowCount = 8;  //  连续安静窗口达到此数后退出语音状态 / Quiet windows required to leave speech state

//  麦克风采样、噪声底和 VAD 状态 / Microphone samples, noise floor, and VAD state
int32_t gMicDiagnosticWords[kMicDiagnosticWordCount] = {};  //  麦克风双声道原始样本窗口 / Raw stereo microphone sample window
uint32_t gLastMicWindowMs = 0;  //  上一次麦克风窗口处理时间 / Last microphone-window processing time
uint32_t gLastMicLogMs = 0;  //  上一次麦克风日志时间 / Last microphone diagnostic log time
uint32_t gMicNoiseFloorRms = 0;  //  自适应噪声底 RMS / Adaptive microphone noise-floor RMS
bool gMicNoiseFloorInitialized = false;  //  是否已经初始化噪声底 / Whether the noise floor is initialized
uint8_t gSpeechStartWindows = 0;  //  连续语音候选窗口计数 / Consecutive speech-candidate window count
uint8_t gSpeechQuietWindows = 0;  //  连续安静窗口计数 / Consecutive quiet-window count
bool gSpeechActive = false;  //  当前是否处于语音活动状态 / Whether speech is currently active
//  记录最近一次 VAD 语音活动，用于维持检测尾窗 / Track the latest VAD activity to maintain the detection hangover
uint32_t gLastSpeechActivityMs = 0;  //  最近一次语音活动时间 / Most recent speech-activity time
uint32_t gLastMicThreshold = 0;  //  最近一次动态语音判定阈值 / Most recent adaptive speech threshold
bool gLastSpeechCandidate = false;  //  最近一次窗口是否为语音候选 / Whether the latest window was a speech candidate

struct MicLevelStats {
  uint32_t averageAbsolute = 0;  //  窗口平均绝对振幅 / Window average absolute amplitude
  uint32_t rms = 0;  //  窗口均方根音量 / Window root-mean-square level
  uint32_t peak = 0;  //  窗口峰值振幅 / Window peak amplitude
  size_t frameCount = 0;  //  已统计的采样帧数 / Number of sampled frames included
};

MicLevelStats gLastMicStats;

//  命令音频队列和识别时间戳 / Command audio queue and recognition timestamps
OmiPetAudio::PcmAudioFrameBuffer gCommandAudioBuffer;  //  送入 AFE/MultiNet 的 PCM 帧队列 / PCM frame queue feeding AFE/MultiNet
int16_t gCommandPcmFrame[OmiPetAudio::kPcmAudioFrameSamples] = {};  //  当前待处理的 PCM 帧 / Current PCM frame being processed
uint32_t gCommandFrameCount = 0;  //  已处理的命令 PCM 帧数量 / Number of processed command PCM frames
uint32_t gLastAudioFrameLogMs = 0;  //  上一次音频帧日志时间 / Last audio-frame log time
uint32_t gSpeechStartAtMs = 0;  //  当前语音片段开始时间 / Start time of the current speech segment
uint32_t gSpeechStopAtMs = 0;  //  当前语音片段结束时间 / End time of the current speech segment
uint32_t gWakeAcceptedAtMs = 0;  //  最近一次唤醒被状态机接受的时间 / Time when the latest wake was accepted
bool gSpeechTimingValid = false;  //  当前语音时间戳是否有效 / Whether current speech timestamps are valid
bool gWakeLightActive = false;  //  唤醒后等待指令时显示独立的白色跑马灯 / Show an independent white sweep while awaiting a command
#if OMIPET_DESKTOP_CONTROL
bool gVoiceLightAppliedThisLoop = false;  //  同一轮循环内语音动作优先于上位机设置 / Give a voice action priority over desktop settings in the same loop
#endif
OmiPetLed::EffectController gWakeEffects(OmiPetLed::strip);  //  避免唤醒提示改写原本灯效 / Keep the wake indication separate from the saved local effect
#else
constexpr bool gWakeLightActive = false;
constexpr bool gVoiceLightAppliedThisLoop = false;
constexpr uint8_t kPageButtonPin = 15;
#if !OMIPET_PCB1_WIRELESS
constexpr uint32_t kPageButtonDebounceMs = 25;
#endif

#if OMIPET_POWER_PROBE
OmiPetBattery::PowerProbe gPower;

#if OMIPET_BATTERY_MANAGEMENT
//  每轮只记录一组可与万用表同步对照的数据 / Log one set per batch for a simultaneous meter comparison
void reportBatteryBatch() {
  const auto& bat = OmiPetBattery::battery.measurement();
  if (!bat.valid || !bat.lastReadSucceeded || !bat.sampleCount) return;
  Serial.printf("[BAT-CAL] ms=%lu adc_mv=%u batch_mv=%u filtered_mv=%u samples=%u percent=%u state=%s\n",
                static_cast<unsigned long>(bat.timestampMs), unsigned(bat.adcMv), unsigned(bat.batchMv),
                unsigned(bat.voltageV * 1000.0F + 0.5F), unsigned(bat.sampleCount), unsigned(bat.percent),
                gPower.status());
}
#endif

void samplePower() {
  const uint32_t now = millis();
  if (!gPower.due(now)) return;
  const bool vin = digitalRead(OmiPetBattery::kVinPresentNPin) == HIGH;
  const bool stat = digitalRead(OmiPetBattery::kChargeStatNPin) == HIGH;
#if OMIPET_BATTERY_MANAGEMENT
  if (gPower.started && gPower.vinN != vin) OmiPetBattery::battery.resetFilter();
#endif
  gPower.sample(now, vin, stat);
#if OMIPET_POWER_UI
  OmiPetUi::setExternalPower(!vin);
#else
  const auto& bat = OmiPetBattery::battery.measurement();
  OmiPetUi::setPowerProbe(vin, stat, bat.valid && bat.lastReadSucceeded ? bat.voltageV : 0.0F);
#endif
}

void reportPower() {
  const auto& bat = OmiPetBattery::battery.measurement();
#if OMIPET_BATTERY_MANAGEMENT
  Serial.printf("[BAT-STATE] ms=%lu state=%s stat_active=%u batch_valid=%u\n",
                static_cast<unsigned long>(gPower.lastMs), gPower.status(), unsigned(gPower.chargeIndicated()),
                unsigned(bat.valid && bat.lastReadSucceeded && bat.sampleCount != 0));
#endif
  Serial.printf("[PWR] ms=%lu gpio45=%u gpio48=%u counts=%lu,%lu,%lu,%lu bat_mv=%d ok=%u age_ms=%lu\n",
                static_cast<unsigned long>(gPower.lastMs), unsigned(gPower.vinN), unsigned(gPower.statN),
                static_cast<unsigned long>(gPower.counts[0]), static_cast<unsigned long>(gPower.counts[1]),
                static_cast<unsigned long>(gPower.counts[2]), static_cast<unsigned long>(gPower.counts[3]),
                bat.valid ? int(bat.voltageV * 1000.0F + 0.5F) : -1, unsigned(bat.lastReadSucceeded),
                static_cast<unsigned long>(millis() - bat.timestampMs));
}
#endif

#if OMIPET_RMT_BLACK
//  整条灯带逐颗短亮后全灭 / Briefly light each pixel in sequence, then turn all off
void runRmtLedTest() {
  constexpr rmt_channel_t channel = RMT_CHANNEL_0;
  constexpr uint16_t bits = OmiPetLed::kLedCount * 24;
  constexpr uint32_t clockHz = 40000000;
  constexpr uint32_t zeroHighNs = 300;
  constexpr uint32_t zeroLowNs = 950;
  constexpr uint32_t oneHighNs = 650;
  constexpr uint32_t oneLowNs = 600;
  constexpr uint32_t resetUs = 320;
  constexpr uint16_t testPixels = OmiPetLed::kLedCount;
  constexpr uint8_t greenBit = 4;
  constexpr uint32_t onTimeMs = 1000;

  rmt_config_t config{};
  config.rmt_mode = RMT_MODE_TX;
  config.channel = channel;
  config.gpio_num = static_cast<gpio_num_t>(OmiPetLed::kDataPin);
  config.mem_block_num = 1;
  config.tx_config.idle_output_en = true;
  config.tx_config.idle_level = RMT_IDLE_LEVEL_LOW;
  config.clk_div = 2;
  esp_err_t status = rmt_config(&config);
  if (status != ESP_OK) {
    Serial.printf("[LED-RMT] config=%s\n", esp_err_to_name(status));
    return;
  }
  status = rmt_driver_install(channel, 0, 0);
  if (status != ESP_OK) {
    Serial.printf("[LED-RMT] install=%s\n", esp_err_to_name(status));
    return;
  }
  uint32_t actualClockHz = 0;
  status = rmt_get_counter_clock(channel, &actualClockHz);
  if (status == ESP_OK && actualClockHz == clockHz) {
    rmt_item32_t zero{};
    zero.level0 = 1;
    zero.duration0 = zeroHighNs / 25;
    zero.duration1 = zeroLowNs / 25;
    rmt_item32_t one = zero;
    one.duration0 = oneHighNs / 25;
    one.duration1 = oneLowNs / 25;
    static rmt_item32_t frame[bits + 1];
    std::fill_n(frame, bits, zero);
    frame[bits] = {};
    frame[bits].duration0 = frame[bits].duration1 = resetUs * (clockHz / 1000000) / 2;
    Serial.printf("[LED-RMT] gpio=%u bits=%u clock=%lu test_pixels=%u green=%u on_ms=%lu\n",
                  static_cast<unsigned>(OmiPetLed::kDataPin), static_cast<unsigned>(bits),
                  static_cast<unsigned long>(actualClockHz), static_cast<unsigned>(testPixels), 0x80U >> greenBit,
                  static_cast<unsigned long>(onTimeMs));
    delayMicroseconds(resetUs);

    for (unsigned step = 0; step <= testPixels + 1U; ++step) {
      const bool lit = step > 0 && step <= testPixels;
      //  GRB 高位先发，只置位绿色 0x08 / GRB is MSB-first; set only green bit 0x08
      if (lit) frame[(step - 1U) * 24U + greenBit] = one;
      const esp_err_t written = rmt_write_items(channel, frame, bits + 1, false);
      const esp_err_t done = written == ESP_OK ? rmt_wait_tx_done(channel, pdMS_TO_TICKS(100)) : written;
      if (written == ESP_OK && done != ESP_OK) rmt_tx_stop(channel);
      Serial.printf("[LED-RMT] step=%u pixel=%u write=%s done=%s\n", step, lit ? step : 0U,
                    esp_err_to_name(written), esp_err_to_name(done));
      if (done != ESP_OK) return;
      if (lit) {
        delay(onTimeMs);
        frame[(step - 1U) * 24U + greenBit] = zero;
      }
    }
    const esp_err_t cleanup = rmt_driver_uninstall(channel);
    pinMode(OmiPetLed::kDataPin, OUTPUT);
    digitalWrite(OmiPetLed::kDataPin, LOW);
    Serial.printf("[LED-RMT] test=complete output=black cleanup=%s\n", esp_err_to_name(cleanup));
  } else {
    rmt_driver_uninstall(channel);
    Serial.printf("[LED-RMT] clock=%lu expected=%lu status=%s\n", static_cast<unsigned long>(actualClockHz),
                  static_cast<unsigned long>(clockHz), esp_err_to_name(status));
  }
}
#endif

void updatePageButton() {
#if OMIPET_PCB1_WIRELESS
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
#else
  static bool lastPressed = false;
  static bool stablePressed = false;
  static uint32_t lastChangeMs = 0;
  const bool pressed = digitalRead(kPageButtonPin) == LOW;
  const uint32_t nowMs = millis();
  if (pressed != lastPressed) {
    lastPressed = pressed;
    lastChangeMs = nowMs;
  }
  if (pressed == stablePressed || nowMs - lastChangeMs < kPageButtonDebounceMs) return;
  stablePressed = pressed;
  if (stablePressed) Serial.printf("[Function] page=%s\n", OmiPetUi::togglePage() ? "tasks" : "dashboard");
#endif
}
#endif
#if OMIPET_WIFI_CONTROL
OmiPetProtocol::MonitorTransportSelection gMonitorTransport;
#if OMIPET_LIGHT_READBACK
const char* gLocalSource = "none";
const char* gMonitorSource = "usb";
#endif
#endif

#if OMIPET_MONITOR_LIGHTS
OmiPetLed::VoiceLightOverride gVoiceLightOverride;  //  语音接管保持到远端退出 / Voice takeover lasts until remote exit
OmiPetLed::LightOwner gLightOwner = OmiPetLed::LightOwner::Local;  //  上一帧的物理输出归属 / Physical output owner of the prior frame
OmiPetLed::MonitorLightStatus gMonitorLightStatus = OmiPetLed::MonitorLightStatus::Unknown;  //  上一帧监控状态 / Prior monitor status
#if OMIPET_DESKTOP_CONTROL && OMIPET_MONITOR_GREEN_OFF
uint32_t gMonitorProfileRevision = UINT32_MAX;
uint8_t gLocalBrightness = 16;
const char* gMonitorProfileStatus = "";
#endif
OmiPetLed::EffectController gMonitorEffects(OmiPetLed::strip);  //  与本地灯效分离的监控扩散时间轴 / Separate monitor-expansion timeline from local effects
#endif

#if !OMIPET_PCB1
//  唤醒被接受后立即由白色跑马灯接管，保留此前本地灯效供退出时恢复 / Show a white wake sweep immediately and preserve the prior local effect for restoration
void beginWakeLight() {
#if OMIPET_MONITOR_LIGHTS
  if (gLightOwner == OmiPetLed::LightOwner::Monitor) {
    Serial.println("[LED] owner=local reason=voice");
  }
#if OMIPET_DESKTOP_CONTROL && OMIPET_MONITOR_GREEN_OFF
  if (gLightOwner != OmiPetLed::LightOwner::Local) OmiPetLed::strip.setBrightness(gLocalBrightness);
#endif
  gVoiceLightOverride.onVoiceInteraction();
#if OMIPET_MONITOR_GREEN_OFF
  OmiPetProtocol::yieldUsbMonitorToVoice();
#if OMIPET_WIFI_CONTROL
  OmiPetProtocol::yieldWirelessMonitorToVoice();
#endif
#endif
  gLightOwner = OmiPetLed::LightOwner::Local;
#endif
  gWakeLightActive = true;
  gWakeEffects.begin();
  gWakeEffects.setSweep(255, 255, 255);
  Serial.println("[LED] owner=voice effect=sweep color=white");
}

//  唤醒等待结束时重绘原本本地灯效 / Restore the saved local effect when wake listening ends
void finishWakeLight() {
  if (!gWakeLightActive) return;
  gWakeLightActive = false;
  OmiPetLed::effects.refresh();
  Serial.println("[LED] owner=local reason=voice-ended");
}

//  执行一个已识别的灯带命令 / Execute one recognized LED command
bool executeLedCommand(int commandId) {
  using namespace OmiPetAudio;
  switch (commandId) {
    case kIncreaseBrightnessCommandId: {
      const int updatedBrightness = std::max(
          0, std::min(static_cast<int>(OmiPetLed::strip.brightness()) + 16,
                      255));
      OmiPetLed::strip.setBrightness(static_cast<uint8_t>(updatedBrightness));
      OmiPetLed::effects.refresh();
      Serial.printf("[LED] brightness=%d command=increase\n",
                    updatedBrightness);
      return true;
    }
    case kDecreaseBrightnessCommandId: {
      const int updatedBrightness = std::max(
          0, std::min(static_cast<int>(OmiPetLed::strip.brightness()) - 16,
                      255));
      OmiPetLed::strip.setBrightness(static_cast<uint8_t>(updatedBrightness));
      OmiPetLed::effects.refresh();
      Serial.printf("[LED] brightness=%d command=decrease\n",
                    updatedBrightness);
      return true;
    }
    case kRedColorCommandId:
      OmiPetLed::effects.setColor(255, 0, 0);
      Serial.println("[LED] color=red");
      return true;
    case kGreenColorCommandId:
      OmiPetLed::effects.setColor(0, 255, 0);
      Serial.println("[LED] color=green");
      return true;
    case kBlueColorCommandId:
      OmiPetLed::effects.setColor(0, 0, 255);
      Serial.println("[LED] color=blue");
      return true;
    case kYellowColorCommandId:
      OmiPetLed::effects.setColor(255, 160, 0);
      Serial.println("[LED] color=yellow");
      return true;
    case kPurpleColorCommandId:
      OmiPetLed::effects.setColor(180, 0, 255);
      Serial.println("[LED] color=purple");
      return true;
    case kCyanColorCommandId:
      OmiPetLed::effects.setColor(0, 220, 255);
      Serial.println("[LED] color=cyan");
      return true;
    case kWhiteColorCommandId:
      OmiPetLed::effects.setColor(255, 255, 255);
      Serial.println("[LED] color=white");
      return true;
    case kRainbowEffectCommandId:
      OmiPetLed::effects.setRainbow();
      Serial.println("[LED] effect=rainbow");
      return true;
    case kBreatheEffectCommandId:
      OmiPetLed::effects.setBreathe();
      Serial.println("[LED] effect=breathe");
      return true;
    case kSweepEffectCommandId:
      OmiPetLed::effects.setSweep();
      Serial.println("[LED] effect=sweep");
      return true;
    case kCenterExpandEffectCommandId:
      OmiPetLed::effects.setCenterExpand();
      Serial.println("[LED] effect=center_expand");
      return true;
    case kSolidEffectCommandId:
      OmiPetLed::effects.setSolid();
      Serial.println("[LED] effect=solid");
      return true;
    case kOffEffectCommandId:
      OmiPetLed::effects.setOff();
      Serial.println("[LED] effect=off");
      return true;
    default:
      return false;
  }
}

//  计算选定声道的音量统计 / Calculate level statistics for the selected channel
MicLevelStats analyzeMicrophoneLevel(const int32_t* words, size_t wordCount,
                                     OmiPetAudio::MicChannel channel) {
  MicLevelStats stats;
  const size_t selectedSlot = static_cast<size_t>(channel);
  uint64_t absoluteSum = 0;
  uint64_t squareSum = 0;

  const size_t frameCount = wordCount / 2;
  for (size_t frame = 0; frame < frameCount; ++frame) {
    const int32_t rawSample = words[frame * 2 + selectedSlot];
    const int32_t sample = rawSample >> 8;
    const int64_t signedSample = sample;
    const uint64_t magnitude = signedSample < 0
                                   ? static_cast<uint64_t>(-signedSample)
                                   : static_cast<uint64_t>(signedSample);
    absoluteSum += magnitude;
    squareSum += magnitude * magnitude;
    stats.peak = std::max(stats.peak, static_cast<uint32_t>(magnitude));
    ++stats.frameCount;
  }

  if (stats.frameCount == 0U) {
    return stats;
  }

  stats.averageAbsolute =
      static_cast<uint32_t>(absoluteSum / stats.frameCount);
  stats.rms = static_cast<uint32_t>(
      std::sqrt(static_cast<double>(squareSum) / stats.frameCount));
  return stats;
}

//  根据动态噪声底估算语音候选状态 / Estimate speech candidacy from the adaptive noise floor
bool detectSpeech(uint32_t rms, uint32_t& threshold) {
  if (!gMicNoiseFloorInitialized) {
    gMicNoiseFloorRms = rms;
    gMicNoiseFloorInitialized = true;
  }

  const uint32_t thresholdMultiplier = gSpeechActive ? 2U : 3U;
  threshold = std::max(gMicNoiseFloorRms * thresholdMultiplier,
                       gMicNoiseFloorRms + 1000U);
  const uint32_t minimumRms =
      gSpeechActive ? kMinimumSpeechHoldRms : kMinimumSpeechStartRms;
  const bool speechDetected = rms > threshold && rms >= minimumRms;
  if (!speechDetected) {
    gMicNoiseFloorRms = (gMicNoiseFloorRms * 15U + rms) / 16U;
  }
  return speechDetected;
}

//  更新连续语音状态并应用迟滞 / Update continuous speech state with hysteresis
bool updateSpeechState(bool speechCandidate) {
  if (speechCandidate) {
    gSpeechQuietWindows = 0;
    if (!gSpeechActive) {
      if (gSpeechStartWindows < 255U) {
        ++gSpeechStartWindows;
      }
      if (gSpeechStartWindows >= kSpeechStartWindowCount) {
        gSpeechActive = true;
        gSpeechStartWindows = 0;
      }
    }
  } else {
    gSpeechStartWindows = 0;
    if (gSpeechActive) {
      if (gSpeechQuietWindows < 255U) {
        ++gSpeechQuietWindows;
      }
      if (gSpeechQuietWindows >= kSpeechEndWindowCount) {
        gSpeechActive = false;
        gSpeechQuietWindows = 0;
      }
    }
  }
  return gSpeechActive;
}

//  读取麦克风窗口、更新 VAD 状态，并把 PCM 帧送入识别队列 / Read microphone windows, update VAD, and queue PCM frames
//  每 10 ms 处理音频窗口，每秒打印一次诊断状态 / Process an audio window every 10 ms and print diagnostics once per second
void updateMicrophoneDiagnostic() {
  const uint32_t nowMs = millis();
  if (nowMs - gLastMicWindowMs < kMicWindowIntervalMs) {
    return;
  }
  gLastMicWindowMs = nowMs;

  if (!OmiPetAudio::microphone.initialized()) {
    if (nowMs - gLastMicLogMs >= kMicLogIntervalMs) {
      gLastMicLogMs = nowMs;
      Serial.println("[MIC] unavailable");
    }
    return;
  }

  const size_t wordCount = OmiPetAudio::microphone.readRawWords(
      gMicDiagnosticWords, kMicDiagnosticWordCount);
  if (wordCount == 0U) {
    if (nowMs - gLastMicLogMs >= kMicLogIntervalMs) {
      gLastMicLogMs = nowMs;
      Serial.println("[MIC] no samples");
    }
    return;
  }

  gLastMicStats = analyzeMicrophoneLevel(
      gMicDiagnosticWords, wordCount, OmiPetAudio::microphone.channel());
  if (OmiPetAudio::multiNetCommandRecognizer.available()) {
    //  无论是否允许识别，都先把音频送入 AFE 处理链 / Always feed audio into the AFE pipeline, even when detection is gated off
    gCommandAudioBuffer.pushInterleavedWords(
        gMicDiagnosticWords, wordCount, OmiPetAudio::microphone.channel());
  }
  const bool speechWasActive = gSpeechActive;
  if (OmiPetVoice::voice.speechInputSuppressed()) {
    gLastSpeechCandidate = false;
    gSpeechActive = false;
    gSpeechStartWindows = 0;
    gSpeechQuietWindows = 0;
  } else {
    gLastSpeechCandidate =
        detectSpeech(gLastMicStats.rms, gLastMicThreshold);
    if (gLastSpeechCandidate) {
      gLastSpeechActivityMs = nowMs;
    }
    updateSpeechState(gLastSpeechCandidate);
  }
  if (speechWasActive != gSpeechActive) {
    Serial.printf("[VAD] event=%s rms=%lu threshold=%lu\n",
                  gSpeechActive ? "start" : "stop",
                  static_cast<unsigned long>(gLastMicStats.rms),
                  static_cast<unsigned long>(gLastMicThreshold));
    if (gSpeechActive) {
      gSpeechStartAtMs = nowMs;
      gSpeechTimingValid = true;
      Serial.printf("[TIMING] speech_start ms=%lu\n",
                    static_cast<unsigned long>(gSpeechStartAtMs));
    } else {
      gSpeechStopAtMs = nowMs;
      Serial.printf("[TIMING] speech_stop ms=%lu duration_ms=%lu\n",
                    static_cast<unsigned long>(gSpeechStopAtMs),
                    gSpeechTimingValid
                        ? static_cast<unsigned long>(gSpeechStopAtMs -
                                                     gSpeechStartAtMs)
                        : 0UL);
    }
  }
  if (nowMs - gLastMicLogMs < kMicLogIntervalMs) {
    return;
  }
  gLastMicLogMs = nowMs;
  Serial.printf(
      "[MIC] frames=%u avg_abs=%lu rms=%lu peak=%lu noise=%lu threshold=%lu candidate=%s speech=%s start=%u quiet=%u\n",
      static_cast<unsigned>(gLastMicStats.frameCount),
      static_cast<unsigned long>(gLastMicStats.averageAbsolute),
      static_cast<unsigned long>(gLastMicStats.rms),
      static_cast<unsigned long>(gLastMicStats.peak),
      static_cast<unsigned long>(gMicNoiseFloorRms),
      static_cast<unsigned long>(gLastMicThreshold),
      gLastSpeechCandidate ? "yes" : "no",
      gSpeechActive ? "yes" : "no",
      static_cast<unsigned>(gSpeechStartWindows),
      static_cast<unsigned>(gSpeechQuietWindows));
}

//  将连续采集的 PCM 帧送入离线命令识别器 / Submit continuously captured PCM frames to the offline command recognizer
//  AFE 始终接收音频，allowDetection 只控制 MultiNet 是否实际判定 / AFE always receives audio; allowDetection only gates MultiNet decisions
void updateCommandAudioFrames() {
  size_t processedFrameCount = 0;
  while (processedFrameCount < kMaxCommandFramesPerLoop &&
         gCommandAudioBuffer.popFrame(
             gCommandPcmFrame, OmiPetAudio::kPcmAudioFrameSamples)) {
    ++processedFrameCount;
    const uint32_t nowMs = millis();
    //  AFE 持续运行，但只有语音活动或尾窗内才调用 MultiNet 推理 / Keep AFE running continuously, but invoke MultiNet only during speech or hangover
    const bool speechDetectionWindowOpen =
        gSpeechActive ||
        (gLastSpeechActivityMs != 0U &&
         nowMs - gLastSpeechActivityMs <= kSpeechDetectionHangoverMs);
    const bool allowDetection =
        speechDetectionWindowOpen &&
        !OmiPetVoice::voice.speechInputSuppressed();
    const uint32_t detectStartedAtMs = millis();
    const int commandId = OmiPetAudio::multiNetCommandRecognizer.processFrame(
        gCommandPcmFrame, OmiPetAudio::kPcmAudioFrameSamples,
        allowDetection);
    const uint32_t detectFinishedAtMs = millis();
    //  自定义词 ID=1 作为待机入口，识别后清空上一段模型上下文 / Use custom phrase ID 1 as the idle entry and clear the previous model context
    if (commandId == OmiPetAudio::kWakePhraseCommandId &&
        OmiPetVoice::voice.state() == OmiPetVoice::VoiceState::Idle) {
      const uint32_t speechAgeMs =
          gSpeechTimingValid ? detectFinishedAtMs - gSpeechStartAtMs : 0U;
      const uint32_t speechStopAgeMs =
          gSpeechTimingValid && gSpeechStopAtMs >= gSpeechStartAtMs
              ? detectFinishedAtMs - gSpeechStopAtMs
              : 0U;
      Serial.printf(
          "[TIMING] wake_result ms=%lu infer_ms=%lu since_speech_start_ms=%lu "
          "since_speech_stop_ms=%lu\n",
          static_cast<unsigned long>(detectFinishedAtMs),
          static_cast<unsigned long>(detectFinishedAtMs - detectStartedAtMs),
          static_cast<unsigned long>(speechAgeMs),
          static_cast<unsigned long>(speechStopAgeMs));
      OmiPetAudio::multiNetCommandRecognizer.reset();
      gCommandAudioBuffer.reset();
      Serial.println("[VOICE] continuous wake phrase detected");
      if (OmiPetVoice::voice.notifyWakeWordDetected()) {
        beginWakeLight();
        gWakeAcceptedAtMs = millis();
        Serial.printf("[TIMING] wake_accepted ms=%lu\n",
                      static_cast<unsigned long>(gWakeAcceptedAtMs));
      }
      continue;
    }
    //  配对只由唤醒后的本机语音命令开放，不通过网络重置身份 / Open pairing only from a post-wake local voice command; never reset identity over the network
    if (OmiPetVoice::voice.listeningForCommand() && commandId == OmiPetAudio::kOpenPairingModeCommandId) {
      bool requested = false;
#if OMIPET_WIFI_PAIRING
      requested = OmiPetPairing::requestWirelessPairing();
#else
      Serial.println("[PAIR] open=0 reason=feature-disabled");
#endif
      finishWakeLight();
      OmiPetAudio::multiNetCommandRecognizer.reset();
      gCommandAudioBuffer.reset();
      OmiPetVoice::voice.notifyCommandCompleted();
      if (!requested) OmiPetUi::setVoiceStatus("PAIR UNREADY");
      continue;
    }
    //  唤醒后接受灯带控制命令，执行成功后回到持续监听 / Accept LED commands after wake-up, then return to continuous listening
    if (OmiPetVoice::voice.listeningForCommand() &&
        commandId >= OmiPetAudio::kIncreaseBrightnessCommandId &&
        commandId <= OmiPetAudio::kCenterExpandEffectCommandId) {
      const uint32_t speechAgeMs =
          gSpeechTimingValid ? detectFinishedAtMs - gSpeechStartAtMs : 0U;
      const uint32_t wakeAgeMs = gWakeAcceptedAtMs != 0U
                                      ? detectFinishedAtMs - gWakeAcceptedAtMs
                                      : 0U;
      Serial.printf(
          "[TIMING] command_result ms=%lu infer_ms=%lu "
          "since_speech_start_ms=%lu since_wake_accepted_ms=%lu\n",
          static_cast<unsigned long>(detectFinishedAtMs),
          static_cast<unsigned long>(detectFinishedAtMs - detectStartedAtMs),
          static_cast<unsigned long>(speechAgeMs),
          static_cast<unsigned long>(wakeAgeMs));
      //  命令在保留的本地灯效上执行，唤醒提示只在等待阶段显示 / Apply the command to the saved local effect; the wake sweep lasts only while listening
      const bool hadWakeLight = gWakeLightActive;
      gWakeLightActive = false;
      const bool executed = executeLedCommand(commandId);
      if (!executed) {
        gWakeLightActive = hadWakeLight;
        continue;
      }
#if OMIPET_DESKTOP_CONTROL
      gVoiceLightAppliedThisLoop = true;
#endif
      if (hadWakeLight) OmiPetLed::effects.refresh();
      Serial.printf("[TIMING] command_executed ms=%lu detect_to_led_ms=%lu\n",
                    static_cast<unsigned long>(millis()),
                    static_cast<unsigned long>(millis() - detectFinishedAtMs));
      OmiPetAudio::multiNetCommandRecognizer.reset();
      gCommandAudioBuffer.reset();
      OmiPetVoice::voice.notifyCommandCompleted();
    }
    //  每帧主动让出 CPU，确保系统空闲任务和看门狗获得调度 / Yield after each frame so idle tasks and the watchdog can run
    yield();
  }
  gCommandFrameCount += static_cast<uint32_t>(processedFrameCount);

  const uint32_t nowMs = millis();
  if (nowMs - gLastAudioFrameLogMs < kMicLogIntervalMs) {
    return;
  }
  gLastAudioFrameLogMs = nowMs;
  Serial.printf(
      "[AUDIO] command_frames=%lu samples_per_frame=%u rate=%lu channel=right queued=%u dropped=%lu\n",
      static_cast<unsigned long>(gCommandFrameCount),
      static_cast<unsigned>(OmiPetAudio::kPcmAudioFrameSamples),
      static_cast<unsigned long>(OmiPetAudio::kMicDefaultSampleRateHz),
      static_cast<unsigned>(gCommandAudioBuffer.queuedFrames()),
      static_cast<unsigned long>(gCommandAudioBuffer.droppedFrames()));
}
//  仅由帧外调试输入触发现有唤醒测试行为 / Trigger existing wake testing only from debug input outside protocol frames
void triggerVoiceDebugWake() {
  if (OmiPetVoice::voice.state() == OmiPetVoice::VoiceState::Idle) {
    gCommandAudioBuffer.reset();
    OmiPetAudio::multiNetCommandRecognizer.reset();
    Serial.println("[VOICE] serial wake trigger (debug fallback; continuous recognition active)");
    if (OmiPetVoice::voice.notifyWakeWordDetected()) beginWakeLight();
  }
}

#endif

void updateProtocolInput() {
#if OMIPET_PCB1
  constexpr void (*triggerVoiceDebugWake)() = nullptr;
#endif
#if OMIPET_PROTOCOL_EXPERIMENT
  bool localLightAllowed = !gWakeLightActive;
#if OMIPET_DESKTOP_CONTROL
  localLightAllowed = localLightAllowed && !gVoiceLightAppliedThisLoop;
#endif
#if OMIPET_WIFI_CONTROL
  const bool wifiMonitor = OmiPetProtocol::monitorSessionActive(OmiPetProtocol::wirelessControlView()) &&
                           OmiPetProtocol::wirelessMonitorOutput() == OmiPetProtocol::MonitorOutput::Connected;
  OmiPetProtocol::pollSerialExperiment(triggerVoiceDebugWake, localLightAllowed && !wifiMonitor,
                                       wifiMonitor ? "monitor-mode-active" : "voice-active");
  const bool usbActive = OmiPetProtocol::usbExperimentView().leaseActive;
  OmiPetProtocol::pollWirelessControl(OmiPetNetwork::wifi.connected(), localLightAllowed && !gWakeLightActive && !usbActive,
                                      usbActive ? "usb-priority" : "voice-active");
  if (OmiPetProtocol::takeWirelessLocalSelection()) gMonitorTransport.local(OmiPetProtocol::MonitorTransport::Wifi);
  if (OmiPetProtocol::takeUsbLocalSelection()) gMonitorTransport.local(OmiPetProtocol::MonitorTransport::Usb);
#else
  OmiPetProtocol::pollSerialExperiment(triggerVoiceDebugWake, localLightAllowed);
#endif
#elif !OMIPET_PCB1
  while (Serial.available() > 0) {
    if (Serial.read() == 'w') triggerVoiceDebugWake();
  }
#endif
}
#if OMIPET_DESKTOP_CONTROL
//  仅应用新修订的本地命令，监控和唤醒期间由协议拒绝手动设置 / Apply only a new local-command revision; the protocol rejects manual settings during monitoring or wake listening
void updateDesktopLightCommand() {
  static uint32_t appliedRevision = 0;
  OmiPetProtocol::LocalLightCommand command = OmiPetProtocol::usbLocalLightCommand();
#if OMIPET_WIFI_CONTROL
  static uint32_t wifiRevision = 0;
  const auto wifi = OmiPetProtocol::wirelessLocalLightCommand();
  const bool usbChanged = command.revision != 0 && command.revision != appliedRevision;
  const bool wifiChanged = wifi.revision != 0 && wifi.revision != wifiRevision;
  appliedRevision = command.revision; wifiRevision = wifi.revision;
  if (!usbChanged && !wifiChanged) return;
  if (!usbChanged) command = wifi;
#if OMIPET_LIGHT_READBACK
  gLocalSource = usbChanged ? "usb" : "wifi";
#endif
#else
  if (command.revision == 0 || command.revision == appliedRevision) return;
  appliedRevision = command.revision;
#endif
  using namespace OmiPetLed;
  using OmiPetProtocol::LocalLightEffect;
  strip.setBrightness(command.brightness);
#if OMIPET_MONITOR_LIGHTS && OMIPET_MONITOR_GREEN_OFF
  gLocalBrightness = strip.brightness();
#endif
  EffectMode mode = EffectMode::Solid;
  switch (command.effect) {
    case LocalLightEffect::Solid: mode = EffectMode::Solid; break;
    case LocalLightEffect::Rainbow: mode = EffectMode::Rainbow; break;
    case LocalLightEffect::Breathe: mode = EffectMode::Breathe; break;
    case LocalLightEffect::Sweep: mode = EffectMode::Sweep; break;
    case LocalLightEffect::CenterExpand: mode = EffectMode::CenterExpand; break;
    case LocalLightEffect::Off: mode = EffectMode::Off; break;
  }
  effects.setConfiguration(mode, command.red, command.green, command.blue);
#if OMIPET_MONITOR_LIGHTS && OMIPET_MONITOR_GREEN_OFF
  command.brightness = strip.brightness();
  OmiPetProtocol::rememberLocalPreset(command);
#endif
  Serial.printf("[LED] owner=desktop revision=%lu effect=%u rgb=%u,%u,%u brightness=%u\n",
                static_cast<unsigned long>(command.revision), static_cast<unsigned>(command.effect),
                command.red, command.green, command.blue, strip.brightness());
}
#endif
#if OMIPET_MONITOR_LIGHTS
//  仅在隔离构建中把有效协议状态映射到实体灯带 / Map valid protocol state to physical LEDs only in isolated builds
void updateMonitorLights() {
  using namespace OmiPetLed;
  OmiPetProtocol::SessionView view = OmiPetProtocol::usbExperimentView();
  auto monitorOutput = OmiPetProtocol::usbMonitorOutput();
  const auto* taskScreen = OmiPetProtocol::usbTaskScreen();
#if OMIPET_WIFI_CONTROL
  const auto wifi = OmiPetProtocol::wirelessControlView();
  const auto selected = gMonitorTransport.select(view, wifi, true);
#if OMIPET_LIGHT_READBACK
  gMonitorSource = selected == OmiPetProtocol::MonitorTransport::Wifi ? "wifi" : "usb";
#endif
  if (selected == OmiPetProtocol::MonitorTransport::Wifi) {
    view = wifi;
    monitorOutput = OmiPetProtocol::wirelessMonitorOutput();
    taskScreen = OmiPetProtocol::wirelessTaskScreen();
  }
#endif
  const bool voiceOverride = gVoiceLightOverride.observe(view);
  OmiPetUi::setTaskScreen(monitorOutput != OmiPetProtocol::MonitorOutput::Local && !voiceOverride && !gWakeLightActive,
                         monitorOutput == OmiPetProtocol::MonitorOutput::Connected, taskScreen);
  if (gWakeLightActive) return;
#if OMIPET_MONITOR_GREEN_OFF
  const LightArbitrationPolicy policy{LightFallback::Green, LightFallback::Green};
  const LightDecision decision = arbitrateLight(view, voiceOverride, policy, monitorOutput);
#else
  const LightArbitrationPolicy policy{LightFallback::Local, LightFallback::Local};
  const LightDecision decision = arbitrateLight(view, voiceOverride, policy);
#endif
  if (decision.owner == LightOwner::Off) {
    if (gLightOwner != LightOwner::Off) {
      strip.clear();
      Serial.println("[LED] owner=off reason=monitor-disconnected");
    }
    gLightOwner = LightOwner::Off;
    gMonitorLightStatus = MonitorLightStatus::Unknown;
    return;
  }
  if (decision.owner != LightOwner::Monitor) {
    if (gLightOwner != LightOwner::Local) {
#if OMIPET_DESKTOP_CONTROL && OMIPET_MONITOR_GREEN_OFF
      strip.setBrightness(gLocalBrightness);
#endif
      effects.refresh();
      Serial.printf("[LED] owner=local reason=%s\n", voiceOverride ? "voice" : "fallback");
    }
    gLightOwner = LightOwner::Local;
    gMonitorLightStatus = MonitorLightStatus::Unknown;
    return;
  }
#if OMIPET_DESKTOP_CONTROL && OMIPET_MONITOR_GREEN_OFF
  const auto& profiles = OmiPetProtocol::monitorProfiles.current();
  if (gLightOwner != LightOwner::Monitor || std::strcmp(gMonitorProfileStatus, view.displayStatus) != 0 ||
      gMonitorProfileRevision != profiles.revision) {
    if (gLightOwner == LightOwner::Local) gLocalBrightness = strip.brightness();
    const auto& light = profiles.forStatus(view.displayStatus);
    strip.setBrightness(light.brightness);
    gMonitorEffects.begin();
    gMonitorEffects.setConfiguration(static_cast<EffectMode>(light.effect), light.red, light.green, light.blue);
    gMonitorProfileRevision = profiles.revision;
    gMonitorProfileStatus = view.displayStatus;
    Serial.printf("[LED] owner=monitor status=%s profile_revision=%lu effect=%u brightness=%u\n",
      view.displayStatus, static_cast<unsigned long>(profiles.revision), static_cast<unsigned>(light.effect), strip.brightness());
  }
#else
  if (gLightOwner != LightOwner::Monitor || gMonitorLightStatus != decision.status) {
    MonitorLightRgb color{};
    if (!monitorLightRgb(decision.status, color)) return;
    if (gLightOwner != LightOwner::Monitor) {
      gMonitorEffects.begin();
      gMonitorEffects.setCenterExpand(color.red, color.green, color.blue);
    } else {
      gMonitorEffects.setColor(color.red, color.green, color.blue);
    }
    Serial.printf("[LED] owner=monitor effect=center_expand status=%s brightness=%u\n", view.displayStatus,
                  static_cast<unsigned>(strip.brightness()));
  }
#endif
  gLightOwner = LightOwner::Monitor;
  gMonitorLightStatus = decision.status;
}
#endif
#if OMIPET_NETWORK_TASK_TEST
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
#elif !OMIPET_OFFLINE_LED_TEST
void refreshNetworkAndTimeUi() {
  const bool wifiConnected = OmiPetNetwork::wifi.connected();
  OmiPetTime::ntp.update(wifiConnected);
  const OmiPetTime::DateTime currentDateTime = OmiPetTime::ntp.current();
  OmiPetUi::setDateTime(currentDateTime.valid, currentDateTime.year,
                        currentDateTime.month, currentDateTime.day,
                        currentDateTime.hour, currentDateTime.minute);
  const String currentWifiSsid = OmiPetNetwork::wifi.ssid();
  OmiPetUi::setNetworkStatus(wifiConnected,
                             OmiPetNetwork::wifi.provisioning(),
                             currentWifiSsid.c_str());
}
#endif
//  持续输出系统心跳，帮助区分识别失败和系统停滞 / Print a persistent heartbeat to distinguish recognition failures from a stalled system
void updateSystemHeartbeat() {
  if (millis() - gLastSystemHeartbeatMs < 2000U) {
    return;
  }
  gLastSystemHeartbeatMs = millis();
#if OMIPET_DIAGNOSTICS
  //  复用心跳和最近的传感器状态，不额外触发测量 / Reuse the heartbeat and latest sensor state without triggering another measurement
  Serial.printf("[DIAG] heap_free=%lu heap_min=%lu psram_free=%lu aht_error=%u aht_failures=%lu stale=%u\n",
                static_cast<unsigned long>(ESP.getFreeHeap()),
                static_cast<unsigned long>(ESP.getMinFreeHeap()),
                static_cast<unsigned long>(ESP.getFreePsram()),
                unsigned(OmiPetSensor::aht20.lastError()),
                static_cast<unsigned long>(OmiPetSensor::aht20.consecutiveFailures()),
                unsigned(OmiPetSensor::aht20.measurement().stale));
#endif
#if OMIPET_POWER_PROBE
  reportPower();
#endif
  Serial.printf("[SYS] alive ms=%lu mic=%s wifi=%s\n",
                static_cast<unsigned long>(millis()),
#if OMIPET_PCB1
                "off",
#else
                OmiPetAudio::microphone.initialized() ? "ok" : "off",
#endif
#if OMIPET_OFFLINE_LED_TEST
                "disabled");
#elif OMIPET_NETWORK_TASK_TEST
                gNetwork.connected ? "connected" : "offline");
  Serial.printf("[NET] portal=%u synced=%u age_ms=%u wifi_max_ms=%u ntp_max_ms=%u "
                "loop_max_ms=%u led=%u usb=%u sensors=%u ui=%u\n",
                unsigned(gNetwork.portal), unsigned(gNetwork.time.valid),
                unsigned(millis() - gNetwork.publishedMs), unsigned(gNetwork.maxWifiMs),
                unsigned(gNetwork.maxNtpMs), unsigned(gPeaks.total), unsigned(gPeaks.leds),
                unsigned(gPeaks.usb), unsigned(gPeaks.sensors), unsigned(gPeaks.ui));
#else
                OmiPetNetwork::wifi.connected() ? "connected" : "offline");
#endif
#if OMIPET_PROTOCOL_USB
  OmiPetProtocol::reportUsbExperiment();
#endif
}

}  //  匿名命名空间 / Anonymous namespace

#if OMIPET_LIGHT_READBACK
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
#endif

//  初始化所有硬件驱动和业务模块 / Initialize all hardware drivers and application modules
void setup() {
#if OMIPET_PROTOCOL_USB
  OmiPetProtocol::configureUsbExperiment();
#endif
  Serial.begin(115200);
#if OMIPET_PCB1
  OmiPetLed::strip.begin(16);
#endif
  delay(1500);
  Serial.println("[BOOT] setup entered");
#if OMIPET_PCB1_DAILY
  Serial.println("[BOOT] firmware=" OMIPET_FIRMWARE_NAME " version=" OMIPET_FIRMWARE_VERSION);
#elif OMIPET_PCB1
  Serial.println("[BOOT] firmware=omi");
#endif
  Serial.flush();

  //  初始化灯带和非阻塞动效 / Initialize the strip and non-blocking effects
#if OMIPET_DESKTOP_CONTROL && OMIPET_MONITOR_LIGHTS && OMIPET_MONITOR_GREEN_OFF
  OmiPetProtocol::beginMonitorProfiles();
#endif
#if !OMIPET_PCB1
  OmiPetLed::strip.begin(16);
#endif
  OmiPetLed::effects.begin();
#if OMIPET_PCB1
  OmiPetLed::effects.setOff();
#if OMIPET_RMT_BLACK
  runRmtLedTest();
#elif OMIPET_PCB1_DAILY || (OMIPET_BOOT_RAINBOW_10MIN && !OMIPET_POWER_PROBE)
  Serial.println("[LED] boot=rainbow pending=1");
#elif OMIPET_RAINBOW_TEST
  Serial.println("[LED] boot=off rainbow=enabled");
#else
  Serial.println("[LED] boot=off");
#endif
#else
  OmiPetLed::effects.setRainbow();
#endif

  //  初始化无源蜂鸣器，但不自动播放声音 / Initialize the passive buzzer without playing sound automatically
  OmiPetBuzzer::buzzer.begin();
#if OMIPET_PCB1
  pinMode(kPageButtonPin, INPUT);
  Serial.println("[Function] gpio=15 active=low");
#else
  OmiPetVoice::voice.begin();
#endif
  //  在启动 Wi-Fi 前先采集一次电池电压 / Take an initial battery reading before starting Wi-Fi
  OmiPetBattery::battery.begin();
#if OMIPET_POWER_PROBE
  pinMode(OmiPetBattery::kVinPresentNPin, INPUT);
  pinMode(OmiPetBattery::kChargeStatNPin, INPUT);
#if OMIPET_POWER_UI
  Serial.println("[PWR] ui=bolt-percent vin_active=low");
#endif
  samplePower();
  reportPower();
#if OMIPET_BATTERY_MANAGEMENT
  reportBatteryBatch();
#endif
#endif
  const OmiPetBattery::BatteryMeasurement& initialBatteryReading =
      OmiPetBattery::battery.measurement();
  OmiPetUi::setBatteryStatus(initialBatteryReading.percent,
                             initialBatteryReading.valid);

  //  初始化 LCD 并打开背光 / Initialize the LCD and enable the backlight
#if OMIPET_PCB1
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
#else
  OmiPetDisplay::lcd.begin(8000000UL);
#endif
  OmiPetDisplay::lcd.setBacklight(true);

  //  初始化 AHT20 并尝试获取首个测量值 / Initialize AHT20 and try to obtain the first measurement
  const bool sensorReady = OmiPetSensor::aht20.begin();
  if (sensorReady) {
    OmiPetSensor::aht20.readMeasurement();
  }
  const OmiPetSensor::Aht20Measurement& initialReading =
      OmiPetSensor::aht20.measurement();
  OmiPetUi::setEnvironment(initialReading.temperatureC,
                           initialReading.humidityPercent,
                           initialReading.valid && !initialReading.stale);
  //  初始化联网时间服务，未同步前显示占位符 / Initialize network time service and show placeholders until synchronized
#if !OMIPET_OFFLINE_LED_TEST && !OMIPET_NETWORK_TASK_TEST
  OmiPetTime::ntp.begin();
#endif
  OmiPetUi::setDateTime(false, 0, 0, 0, 0, 0);
  //  先绘制界面，再执行可能等待 Wi-Fi 的连接流程 / Draw the UI before starting the potentially waiting Wi-Fi connection flow
  OmiPetUi::setNetworkStatus(false, false, nullptr);
#if OMIPET_PCB1
  const uint32_t firstFrameStartUs = micros();
#endif
  OmiPetUi::begin();
#if OMIPET_PCB1
  const uint32_t frameUs = micros() - firstFrameStartUs;
  Serial.printf("[LCD] command_hz=%u pixel_hz=%u first_frame_us=%u\n",
                unsigned(kLcdCommandHz), unsigned(kLcdPixelHz), unsigned(frameUs));
#endif

#if OMIPET_PCB1_DAILY
  //  首屏就绪后用开机亮度启动彩虹，不改写本地偏好或监控规则 / Start the rainbow at boot brightness without changing saved presets or monitor rules
  OmiPetLed::effects.setRainbow();
  Serial.printf("[LED] boot=rainbow brightness=%u\n", unsigned(OmiPetLed::strip.brightness()));
#endif

  //  初始化 Wi-Fi；无已保存配置时开启网页配网热点 / Initialize Wi-Fi; start the web portal when no saved configuration exists
#if OMIPET_OFFLINE_LED_TEST
  Serial.println("[TEST] wifi=disabled ntp=disabled");
#elif OMIPET_NETWORK_TASK_TEST
  beginNetworkTask();
#if OMIPET_BOOT_RAINBOW_10MIN && !OMIPET_POWER_PROBE
  //  屏幕初始化完成后开始计时彩虹 / Start the timed rainbow after display initialization
  static_assert(OmiPetLed::kPcb1BrightnessLimit == 16, "Boot test requires a 16/255 ceiling");
  OmiPetLed::effects.setRainbow();
  Serial.printf("[LED] boot=rainbow brightness=%u\n", unsigned(OmiPetLed::strip.brightness()));
#endif
#else
  OmiPetNetwork::wifi.begin();
  refreshNetworkAndTimeUi();
#endif
#if !OMIPET_PCB1
  //  初始化麦克风采集诊断 / Initialize the microphone capture diagnostic
  //  当前硬件使用右声道槽 / The current hardware uses the right I2S slot
  const bool microphoneReady = OmiPetAudio::microphone.begin(
      OmiPetAudio::kMicDefaultSampleRateHz, OmiPetAudio::MicChannel::Right);
  Serial.printf("[MIC] init=%s rate=%lu sck=%u ws=%u sd=%u\n",
                microphoneReady ? "ok" : "failed",
                static_cast<unsigned long>(OmiPetAudio::microphone.sampleRateHz()),
                static_cast<unsigned>(OmiPetAudio::kMicSckPin),
                static_cast<unsigned>(OmiPetAudio::kMicWsPin),
                static_cast<unsigned>(OmiPetAudio::kMicSdPin));

  const bool recognizerReady = OmiPetAudio::multiNetCommandRecognizer.begin(
      OmiPetAudio::kMicDefaultSampleRateHz, OmiPetAudio::kPcmAudioFrameSamples);
  Serial.printf("[ASR] init=%s frame=%u\n",
                recognizerReady ? "ready" : "unavailable",
                static_cast<unsigned>(OmiPetAudio::kPcmAudioFrameSamples));
#endif
}

//  依次更新网络、灯效、板载输入、传感器和 UI / Update network, lighting, onboard input, sensors, and UI in order
void loop() {
#if OMIPET_DESKTOP_CONTROL && !OMIPET_PCB1
  gVoiceLightAppliedThisLoop = false;
#endif
  //  处理 WiFiManager 网页配网和连接状态 / Process WiFiManager provisioning and connection state
#if OMIPET_NETWORK_TASK_TEST
  uint32_t loopStart = millis();
  uint32_t stageStart = loopStart;
#elif !OMIPET_OFFLINE_LED_TEST
  OmiPetNetwork::wifi.update();
#endif
#if OMIPET_WIFI_PAIRING
  OmiPetPairing::updateWirelessPairing(OmiPetNetwork::wifi.connected());
#endif
  //  先推进灯效，避免语音识别处理占用主循环时延后动画刷新 / Advance effects first so speech processing delays animation refresh less
#if !OMIPET_PCB1
  if (gWakeLightActive) gWakeEffects.update();
  else
#endif
#if OMIPET_MONITOR_LIGHTS
  if (gLightOwner == OmiPetLed::LightOwner::Monitor) gMonitorEffects.update();
  else if (gLightOwner == OmiPetLed::LightOwner::Local) OmiPetLed::effects.update();
#else
  OmiPetLed::effects.update();
#endif
#if OMIPET_NETWORK_TASK_TEST
  gPeaks.record(gPeaks.leds, stageStart);
#endif
#if OMIPET_POWER_PROBE
  samplePower();
#endif
  updateSystemHeartbeat();
#if OMIPET_PCB1
  updatePageButton();
#else
  updateMicrophoneDiagnostic();
  updateCommandAudioFrames();
#endif
  updateProtocolInput();
#if OMIPET_DESKTOP_CONTROL
  updateDesktopLightCommand();
#if OMIPET_MONITOR_LIGHTS && OMIPET_MONITOR_GREEN_OFF
  OmiPetProtocol::flushLocalBrightness();
#endif
#endif
#if OMIPET_MONITOR_LIGHTS
  updateMonitorLights();
#endif
#if OMIPET_NETWORK_TASK_TEST
  gPeaks.record(gPeaks.usb, stageStart);
#endif
#if !OMIPET_PCB1
  const bool wasListeningForCommand =
      OmiPetVoice::voice.listeningForCommand();
  OmiPetVoice::voice.update(gSpeechActive);
  if (wasListeningForCommand &&
      !OmiPetVoice::voice.listeningForCommand()) {
    finishWakeLight();
    OmiPetAudio::multiNetCommandRecognizer.reset();
    gCommandAudioBuffer.reset();
  }
#endif
#if !OMIPET_OFFLINE_LED_TEST
  refreshNetworkAndTimeUi();
#endif
  //  每 5 秒读取一次温湿度，降低传感器自热和总线占用 / Read every 5 seconds to reduce sensor self-heating and bus usage
  static uint32_t lastSensorReadMs = millis();
  bool sensorUpdated = false;
  if (millis() - lastSensorReadMs >= 5000U) {
    lastSensorReadMs = millis();
#if OMIPET_AHT20_ASYNC
    sensorUpdated = !OmiPetSensor::aht20.startMeasurement();
#else
    OmiPetSensor::aht20.readMeasurement();
    sensorUpdated = true;
#endif
  }
#if OMIPET_AHT20_ASYNC
  sensorUpdated = OmiPetSensor::aht20.updateMeasurement() || sensorUpdated;
#endif
  if (sensorUpdated) {
    const OmiPetSensor::Aht20Measurement& reading =
        OmiPetSensor::aht20.measurement();
    OmiPetUi::setEnvironment(reading.temperatureC, reading.humidityPercent,
                             reading.valid && !reading.stale);
#if OMIPET_AHT20_NO_OFFSETS || OMIPET_AHT20_ENCLOSURE
    if (reading.valid && !reading.stale) {
#if OMIPET_AHT20_ENCLOSURE
      Serial.printf("[AHT20] offsets=enclosure t_c=%.2f rh_pct=%.2f raw_t=%lu raw_rh=%lu\n",
#else
      Serial.printf("[AHT20] offsets=off t_c=%.2f rh_pct=%.2f raw_t=%lu raw_rh=%lu\n",
#endif
                    static_cast<double>(reading.temperatureC), static_cast<double>(reading.humidityPercent),
                    static_cast<unsigned long>(reading.rawTemperature), static_cast<unsigned long>(reading.rawHumidity));
#if OMIPET_DIAGNOSTICS
      Serial.printf("[AHT20-RAW] t_c=%.2f rh_pct=%.2f\n",
                    static_cast<double>(reading.sensorTemperatureC),
                    static_cast<double>(reading.sensorHumidityPercent));
#endif
    }
#endif
  }
  if (OmiPetBattery::battery.update()) {
    const OmiPetBattery::BatteryMeasurement& batteryReading =
        OmiPetBattery::battery.measurement();
    OmiPetUi::setBatteryStatus(batteryReading.percent,
                               batteryReading.valid);
    if (batteryReading.lastReadSucceeded) {
#if OMIPET_BATTERY_MANAGEMENT
      reportBatteryBatch();
#endif
      Serial.printf("[BAT] voltage=%.3fV percent=%u adc_gpio=%u sample=ok\n",
                    batteryReading.voltageV,
                    static_cast<unsigned>(batteryReading.percent),
                    static_cast<unsigned>(OmiPetBattery::kBatteryAdcPin));
    } else {
      Serial.printf("[BAT] sample=failed adc_gpio=%u valid=%s\n",
                    static_cast<unsigned>(OmiPetBattery::kBatteryAdcPin),
                    batteryReading.valid ? "stale" : "no");
    }
  }
  //  维护蜂鸣器非阻塞播放状态 / Maintain the buzzer's non-blocking playback state
  OmiPetBuzzer::buzzer.update();
#if OMIPET_NETWORK_TASK_TEST
  gPeaks.record(gPeaks.sensors, stageStart);
#endif
  OmiPetUi::update();
#if OMIPET_NETWORK_TASK_TEST
  gPeaks.record(gPeaks.ui, stageStart);
  gPeaks.record(gPeaks.total, loopStart);
#endif
#if OMIPET_PCB1
  //  无音频采集时主循环需要主动给空闲任务运行时间 / Let the idle task run when the loop has no audio capture wait
  vTaskDelay(1);
#endif
}
