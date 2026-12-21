#include "NV3007_Display.h"
#include "display/ui.h"
#include "display/font.h"

#include <array>
#include <cassert>
#include <cstdio>

namespace Omi { namespace LCD { Display lcd; } }

using Frame = std::array<uint16_t, 428 * 142>;
using Omi::LCD::lcd;

//  对比局部更新和重新绘制，并确认静止时不会继续传输 / Compare incremental and full draws and check for idle transfers
Frame checkedFrame() {
  for (int i = 0; i < 16; ++i) Omi::UI::update();
  const auto transfers = lcd.bitmaps;
  Omi::UI::update();
  assert(lcd.bitmaps == transfers && lcd.maxBitmap <= 206 * 50);
  Frame frame;
  std::copy_n(lcd.pixels, frame.size(), frame.begin());
  Omi::UI::begin();
  assert(std::equal(frame.begin(), frame.end(), lcd.pixels));
  //  装壳后四边应与面板黑边相接 / Keep all four edges black against the bezel
  for (size_t i = 0; i < frame.size(); ++i) {
    if (i % 428 == 0 || i % 428 == 427 || i / 428 == 0 || i / 428 == 141)
      assert(frame[i] == 0);
  }
  return frame;
}

int main() {
  using namespace Omi::UI;
  setDateTime(true, 2026, 12, 17, 18, 36);
  setEnvironment(24.6F, 58, true);
  setBatteryStatus(85, true);
  setExternalPower(true);
  setNetworkStatus(true, false, nullptr);
  begin();
  const auto home = checkedFrame();
  setDateTime(true, 2026, 12, 17, 18, 37);
  const auto writes = lcd.bitmaps;
  update();
  assert(lcd.bitmaps == writes + 1);
  assert(checkedFrame() != home);
  setDateTime(true, 2024, 2, 29, 23, 59);
  setEnvironment(-44.5F, 100, true);
  setBatteryStatus(100, true);
  checkedFrame();
  setDateTime(false, 0, 0, 0, 0, 0);
  setNetworkStatus(false, true, nullptr);
  setEnvironment(0, 0, false);
  setBatteryStatus(0, false);
  setExternalPower(false);
  const auto provisioning = checkedFrame();
  setNetworkStatus(false, false, nullptr);
  assert(checkedFrame() != provisioning);
  std::puts("PASS orange_clock_calendar_environment_and_power");

  assert(togglePage());
  Omi::Protocol::TaskScreen tasks;
  tasks.available = true;
  tasks.weeklyRemaining = 72;
  auto show = [&]() {
    setTaskScreen(true, true, &tasks);
    return checkedFrame();
  };
  const auto idle = show();
  //  周额度中文应保留抗锯齿的中间色 / The weekly label must retain intermediate coverage levels
  const auto background = lcd.color565(0, 0, 0);
  const auto foreground = lcd.color565(255, 247, 231);
  unsigned edges = 0;
  for (int y = 4; y < 26; ++y)
    for (int x = 132; x < 196; ++x)
      if (idle[y * 428 + x] != background && idle[y * 428 + x] != foreground) ++edges;
  assert(edges > 0);
  tasks.active = 1;
  tasks.cards[0].used = true;
  const auto single = show();
  assert(single != idle);
  tasks.soloRows = 1;
  tasks.raster[0] = 0x6c;
  const auto big = show();
  assert(big[84 * 428 + 21] != background && big[84 * 428 + 23] == foreground);
  tasks.soloRows = 2;
  const auto two = show();
  tasks.raster[1999] = 3;
  const auto tail = show();
  assert(tail != two && tail[122 * 428 + 220] == foreground);
  tasks.soloRows = 0;
  tasks.raster[0] = tasks.raster[1999] = 0;
  assert(show() == single);
  tasks.cards[0].waiting = true;
  assert(show() != single);
  for (int n = 2; n <= 4; ++n) {
    tasks.active = n;
    auto& card = tasks.cards[n - 1];
    card.used = true;
    const auto emptyTitle = show();
    tasks.title(n - 1)[319] = 1;
    assert(show() != emptyTitle);
    card.waiting = true;
    show();
  }
  const auto four = show();
  tasks.active = 6;
  assert(show() != four);
  tasks.hasLabels = true;
  tasks.labels()[0] = 128;
  tasks.cards[1].waiting = false;
  //  最长标题栏各字段之间应有空隙 / Keep the widest header fields separated
  tasks.active = 16;
  setNetworkStatus(false, true, nullptr);
  for (int percent : {100, 0, -1, 72}) {
    tasks.weeklyRemaining = percent;
    const auto frame = show();
    for (int x : {130, 238, 278})
      for (int y = 4; y < 26; ++y) assert(frame[y * 428 + x] == background);
  }
  const auto before = show();
  std::puts("PASS orange_task_rows_status_and_quota");

  for (int page = 0; page < 2; ++page) {
    const auto original = checkedFrame();
    setPairingCode("012345", 300, "192.168.100.100");
    const auto pair = checkedFrame();
    assert(pair != original);
    //  比较实际着色行，防止字号或基线再次错位 / Check painted rows for size or baseline drift
    auto inkRows = [&](int left, int right) {
      int first = 142, last = -1;
      for (int y = 34; y < 62; ++y)
        for (int x = left; x < right; ++x)
          if (pair[y * 428 + x] != background) {
            first = std::min(first, y);
            last = y;
          }
      return std::array<int, 2>{{first, last}};
    };
    const auto address = inkRows(46, 224);
    assert(address[1] - address[0] + 1 == 18);
    assert(inkRows(15, 44) == address);
    for (int start = 44; start < 108; start += 16) {
      unsigned ink = 0;
      for (int y = 4; y < 26; ++y)
        for (int x = start; x < start + 16; ++x) ink += pair[y * 428 + x] != background;
      assert(ink > 0);
    }
    setPairingCode("012345", 299, "192.168.100.100");
    const auto tick = checkedFrame();
    assert(tick != pair);
    for (unsigned i = 0; i < pair.size(); ++i)
      if (tick[i] != pair[i]) assert(i % 428 >= 177 && i % 428 < 230 && i / 428 >= 112 && i / 428 < 133);
    setPairingCode("012345", 299, "10.0.0.1");
    assert(checkedFrame() != tick);
    setPairingCode(nullptr, 0);
    setPairingNotice("配对未就绪  请稍后重试");
    assert(checkedFrame() != pair);
    for (const auto ch : U"配对未就绪请稍后重试") {
      if (!ch) break;
      bool found = false;
      for (const auto& glyph : Omi::Font::kGlyphs)
        if (glyph.size == 18 && glyph.codepoint == ch) found = true;
      assert(found);
    }
    setPairingNotice("配对成功");
    assert(checkedFrame() != pair);
    setPairingNotice(nullptr);
    assert(checkedFrame() == original);
    if (!page) {
      assert(original == before);
      assert(!togglePage());
    }
  }
  std::puts("PASS orange_pairing_header_ip_countdown_and_return");
}
