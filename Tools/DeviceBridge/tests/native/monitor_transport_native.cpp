#include "protocol/control.h"
#include "lighting/priority.h"

#include <cassert>
#include <cstdio>

using Omi::Protocol::MonitorTransport;
using Omi::Protocol::SessionView;

int main() {
  SessionView usb{"monitor", "working", true, 1, 1};
  SessionView wifi{"monitor", "waitingApproval", true, 1, 1};
  assert(Omi::Protocol::selectMonitorTransport(usb, wifi, true) ==
         MonitorTransport::Usb);
  usb.displayStatus = "unknown";
  assert(Omi::Protocol::selectMonitorTransport(usb, wifi, true) ==
         MonitorTransport::Usb);
  const Omi::LED::LightArbitrationPolicy restore{
      Omi::LED::LightFallback::Local, Omi::LED::LightFallback::Local};
  assert(Omi::LED::arbitrateLight(usb, restore).owner ==
         Omi::LED::LightOwner::Local);
  std::puts("PASS active_usb_blocks_wifi_even_when_usb_status_unknown");

  usb = {"local", "unknown", false, 2, 2};
  assert(Omi::Protocol::selectMonitorTransport(usb, wifi, true) ==
         MonitorTransport::Wifi);
  assert(Omi::LED::arbitrateLight(wifi, restore).status ==
         Omi::LED::MonitorLightStatus::WaitingApproval);
  assert(Omi::LED::arbitrateLight(wifi, restore, Omi::Protocol::MonitorOutput::Local).owner ==
         Omi::LED::LightOwner::Local);
  std::puts("PASS usb_exit_promotes_authenticated_wifi_until_local_selection");

  assert(Omi::Protocol::selectMonitorTransport(usb, wifi, false) ==
         MonitorTransport::None);
  wifi.leaseActive = false;
  assert(Omi::Protocol::selectMonitorTransport(usb, wifi, true) ==
         MonitorTransport::None);
  std::puts("PASS unauthenticated_or_expired_wifi_never_controls");

  wifi = {"monitor", "idle", true, 3, 3};
  usb = {"monitor", "working", true, 3, 3};
  assert(Omi::Protocol::selectMonitorTransport(usb, wifi, true) ==
         MonitorTransport::Usb);
  std::puts("PASS usb_reconnect_preempts_wifi");
  Omi::Protocol::MonitorTransportSelection selection;
  assert(selection.select(usb, wifi, true) == MonitorTransport::Usb);
  usb.leaseActive = false;
  assert(selection.select(usb, wifi, true) == MonitorTransport::Wifi);
  wifi.leaseActive = false;
  assert(selection.select(usb, wifi, false) == MonitorTransport::Wifi);
  selection.local(MonitorTransport::Usb);
  assert(selection.select(usb, wifi, false) == MonitorTransport::Usb);
  std::puts("PASS disconnect_preserves_last_output_until_explicit_local_choice");

  assert(selection.takeCommand(0, 0) == MonitorTransport::None);
  assert(selection.takeCommand(1, 1) == MonitorTransport::Usb);
  assert(selection.takeCommand(1, 1) == MonitorTransport::None);
  assert(selection.takeCommand(1, 2) == MonitorTransport::Wifi);
  assert(selection.takeCommand(2, 2) == MonitorTransport::Usb);
  assert(selection.takeCommand(0, 0) == MonitorTransport::None);
  assert(selection.takeCommand(1, 0) == MonitorTransport::Usb);
  std::puts("PASS local_commands_consume_both_revisions_and_reset_on_reconnect");
}
