#include <cassert>
#include <cstdio>
#include "led_arbitration.h"

using OmiPetLed::LightArbitrationPolicy;
using OmiPetLed::LightDecision;
using OmiPetLed::LightFallback;
using OmiPetLed::LightOwner;
using OmiPetLed::MonitorLightStatus;
using OmiPetLed::MonitorLightRgb;
using OmiPetLed::arbitrateLight;
using OmiPetLed::monitorLightRgb;
using OmiPetProtocol::SessionView;

int main() {
  const LightArbitrationPolicy restore{LightFallback::Local, LightFallback::Local};
  const LightArbitrationPolicy dark{LightFallback::Off, LightFallback::Off};
  SessionView view{"local", "unknown", false, 0, 0};

  assert(arbitrateLight(view, dark).owner == LightOwner::Local);
  view = {"monitor", "working", true, 1, 1};
  LightDecision result = arbitrateLight(view, restore);
  assert(result.owner == LightOwner::Monitor && result.status == MonitorLightStatus::Working);
  view.displayStatus = "waitingApproval";
  result = arbitrateLight(view, restore);
  assert(result.owner == LightOwner::Monitor && result.status == MonitorLightStatus::WaitingApproval);
  view.displayStatus = "idle";
  result = arbitrateLight(view, restore);
  assert(result.owner == LightOwner::Monitor && result.status == MonitorLightStatus::Idle);
  std::puts("PASS fresh_monitor_states");

  MonitorLightRgb rgb{};
  assert(monitorLightRgb(MonitorLightStatus::Working, rgb) &&
         rgb.red == 255 && rgb.green == 0 && rgb.blue == 0);
  assert(monitorLightRgb(MonitorLightStatus::WaitingApproval, rgb) &&
         rgb.red == 255 && rgb.green == 255 && rgb.blue == 0);
  assert(monitorLightRgb(MonitorLightStatus::Idle, rgb) &&
         rgb.red == 0 && rgb.green == 255 && rgb.blue == 0);
  assert(!monitorLightRgb(MonitorLightStatus::Unknown, rgb));
  assert(!monitorLightRgb(MonitorLightStatus::Offline, rgb));
  std::puts("PASS confirmed_status_colors");

  view.displayStatus = "unknown";
  assert(arbitrateLight(view, restore).owner == LightOwner::Local);
  assert(arbitrateLight(view, dark).owner == LightOwner::Off);
  view.displayStatus = "offline";
  assert(arbitrateLight(view, restore).owner == LightOwner::Local);
  assert(arbitrateLight(view, dark).owner == LightOwner::Off);
  std::puts("PASS explicit_fallbacks");

  view.displayStatus = "working";
  assert(arbitrateLight(view, dark, OmiPetProtocol::MonitorOutput::Local).owner == LightOwner::Local);
  view.leaseActive = false;
  assert(arbitrateLight(view, dark).owner == LightOwner::Local);
  view = {"local", "unknown", false, 2, 2};
  assert(arbitrateLight(view, dark).owner == LightOwner::Local);
  std::puts("PASS local_override_and_expiry");

  view = {"monitor", "working", true, 4, 4};
  assert(arbitrateLight(view, restore, OmiPetProtocol::MonitorOutput::Disconnected).owner == LightOwner::Off);
  assert(arbitrateLight(view, restore).owner == LightOwner::Monitor);
  std::puts("PASS disconnect_preempts_active_view");

  view = {"monitor", "healthy", true, 3, 3};
  result = arbitrateLight(view, dark);
  assert(result.owner == LightOwner::Off && result.status == MonitorLightStatus::Unknown);
  view.displayStatus = nullptr;
  assert(arbitrateLight(view, restore).owner == LightOwner::Local);
  view.mode = nullptr;
  assert(arbitrateLight(view, dark).owner == LightOwner::Local);
  std::puts("PASS malformed_state_fails_closed");
}
