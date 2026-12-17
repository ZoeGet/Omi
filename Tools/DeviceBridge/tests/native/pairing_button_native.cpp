#include "pairing_button.h"
#include "omi_pet_ui.h"
#include "NV3007_Display.h"
#include <algorithm>
#include <array>
#include <cassert>
#include <cstdio>

namespace OmiPetDisplay { Display lcd; }
using Frame = std::array<uint16_t, 428 * 142>;

Frame render() {
  for (int i = 0; i < 12; ++i) OmiPetUi::update();
  Frame result;
  std::copy_n(OmiPetDisplay::lcd.pixels, result.size(), result.begin());
  return result;
}

int main() {
  using namespace OmiPetPairing;
  using namespace OmiPetUi;
  PairingButton key;
  const auto none = ButtonAction::None;
  assert(key.update(3100, true, false) == none);
  assert(key.update(3300, false, false) == none);
  assert(key.update(3325, false, false) == none);
  assert(key.update(3400, true, false) == none);
  assert(key.update(3410, false, false) == none);
  assert(key.update(3450, false, false) == none);
  assert(key.update(3500, true, false) == none);
  assert(key.update(3525, true, false) == none);
  assert(key.update(6499, false, false) == none);
  assert(key.update(6524, false, false) == ButtonAction::TogglePage);
  std::puts("PASS function_button_boot_bounce_and_release_before_threshold");
  assert(key.update(7000, true, false) == none);
  assert(key.update(7025, true, false) == none);
  assert(key.update(9999, true, false) == none);
  assert(key.update(10000, true, false) == ButtonAction::Open);
  assert(key.update(13000, true, true) == none);
  assert(key.update(13001, false, true) == none);
  assert(key.update(13026, false, true) == none);
  for (unsigned t : {14000U, 15000U}) {
    assert(key.update(t, true, true) == none);
    assert(key.update(t + 25, true, true) == none);
    const bool stillOpen = t == 14000;
    assert(key.update(t + 100, false, stillOpen) == none);
    assert(key.update(t + 125, false, stillOpen) == (stillOpen ? ButtonAction::Cancel : none));
  }
  const uint32_t wrap = UINT32_MAX - 100;
  assert(key.update(wrap, true, false) == none);
  assert(key.update(wrap + 25, true, false) == none);
  assert(key.update(wrap + 3000, true, false) == ButtonAction::Open);
  std::puts("PASS function_button_one_hold_one_request_cancel_timeout_and_wraparound");

  begin();
  for (int i = 0; i < 2; ++i) {
    if (i) togglePage();
    const auto before = render();
    setPairingNotice("请先连接 Wi-Fi");
    const auto offline = render();
    assert(offline != before);
    setPairingNotice(nullptr);
    setPairingCode("012345", 300, "192.168.100.100");
    const auto code = render();
    assert(code != before && code != offline);
    setPairingCode("012345", 300, "10.0.0.1");
    const auto shortIp = render();
    int first = 142, last = -1;
    for (int y = 0; y < 142; ++y) {
      for (int x = 0; x < 428; ++x) {
        if (shortIp[y * 428 + x] == code[y * 428 + x]) continue;
        assert(x < 228 && y >= 54 && y < 94);
        first = std::min(first, y);
        last = std::max(last, y);
      }
    }
    assert(last - first + 1 >= 18);
    begin();
    assert(render() == shortIp);
    setPairingCode("012345", 300, "192.168.100.100");
    assert(render() == code);
    setPairingCode("012345", 299, "192.168.100.100");
    const auto tick = render();
    assert(tick != code);
    begin();
    assert(render() == tick);
    setPairingCode(nullptr, 0);
    setPairingNotice("配对成功");
    const auto done = render();
    assert(done != offline && done != code);
    begin();
    assert(render() == done);
    setPairingNotice(nullptr);
    assert(render() == before);
  }
  std::puts("PASS pairing_code_countdown_notice_and_both_page_restoration");
}
