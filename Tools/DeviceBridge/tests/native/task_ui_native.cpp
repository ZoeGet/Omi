#include "display/ui.h"
#include "NV3007_Display.h"
#include "display/font.h"
#include <array>
#include <cmath>
#include <cstring>
#include <fstream>
#include <iostream>
#include <stdexcept>
#include <string>
namespace Omi { namespace LCD { Display lcd; } }
using Frame = std::array<uint16_t, 428 * 142>;
void require(bool value, const char* message) { if (!value) throw std::runtime_error(message); }
void tick() { for (unsigned i = 0; i < 24; ++i) Omi::UI::update(); }
Frame snapshot() { Frame result; std::copy_n(Omi::LCD::lcd.pixels, result.size(), result.begin()); return result; }
void unchangedOutside(const Frame& before, int x, int y, int w, int h) {
  const auto after = snapshot();
  for (int row = 0; row < 142; ++row) for (int col = 0; col < 428; ++col)
    if (col < x || col >= x + w || row < y || row >= y + h)
      require(before[row * 428 + col] == after[row * 428 + col], "unrelated pixels changed");
}
void dump(const char* path) {
  std::ofstream out(path, std::ios::binary);
  out.write(reinterpret_cast<const char*>(Omi::LCD::lcd.pixels), sizeof(Omi::LCD::lcd.pixels));
}
void matchesFullDraw() {
  const Frame partial = snapshot();
  Omi::UI::begin();
  const auto full = snapshot();
  for (unsigned i = 0; i < full.size(); ++i) if (full[i] != partial[i]) {
    throw std::runtime_error("regional refresh differs at " + std::to_string(i % 428) + "," + std::to_string(i / 428));
  }
}
int main(int argc, char** argv) {
  try {
    auto& lcd = Omi::LCD::lcd;
    Omi::UI::setEnvironment(24.6F, 56, true); tick();
    Omi::UI::setDateTime(true, 2026, 10, 22, 14, 28); tick();
    Omi::UI::setNetworkStatus(true, false, "synthetic"); tick();
    Omi::UI::setBatteryStatus(76, true); tick();
    require(lcd.writes == 0, "setters before begin must not draw");
    Omi::UI::begin();
    const Frame home = snapshot();
    if (argc > 2) dump((std::string(argv[2]) + ".home").c_str());
    const uint16_t background = Omi::LCD::Display::color565(8, 12, 17);
    for (int y = 113; y < 133; ++y) for (int x = 12; x < 90; ++x)
      require(lcd.pixels[y * 428 + x] == background, "no caption below face");
    auto before = snapshot();
    Omi::UI::setDateTime(true, 2026, 10, 22, 14, 29); tick();
    require(snapshot() != before, "minute changes visible");
    unchangedOutside(before, 96, 44, 158, 49);
    Omi::UI::setDateTime(true, 2026, 10, 22, 14, 28); tick();
    require(snapshot() == home, "minute restoration leaves no trails");
    before = snapshot();
    Omi::UI::setEnvironment(-44, 100, true); tick();
    unchangedOutside(before, 267, 55, 149, 74);
    Omi::UI::setEnvironment(24.6F, 56, true); tick();
    require(snapshot() == home, "shorter environment numbers erase old digits");
    Omi::UI::setEnvironment(116, 100, true); tick();
    if (argc > 2) dump((std::string(argv[2]) + ".limits").c_str());
    Omi::UI::setEnvironment(NAN, 56, true); tick();
    const Frame invalidEnvironment = snapshot();
    Omi::UI::setEnvironment(20, 56, false); tick();
    require(snapshot() == invalidEnvironment, "invalid values share placeholders");
    Omi::UI::setEnvironment(24.6F, 56, true); tick();
    Omi::UI::setNetworkStatus(false, false, nullptr); tick();
    Omi::UI::setDateTime(false, 0, 0, 0, 0, 0); tick();
    const Frame offline = snapshot();
    if (argc > 2) dump((std::string(argv[2]) + ".offline").c_str());
    Omi::UI::setDateTime(false, 2026, 10, 22, 14, 28); tick();
    require(snapshot() == offline, "invalid time cannot display supplied date");
    Omi::UI::setDateTime(true, 2026, 10, 22, 14, 28); tick();
    Omi::UI::setNetworkStatus(true, false, "synthetic"); tick();
    require(snapshot() == home, "offline hint fully erased on recovery");
    unsigned writes = lcd.writes;
    Omi::UI::setPairingCode(nullptr, 0); tick(); tick();
    require(lcd.writes == writes, "null or unchanged inputs do not draw");
    Omi::Protocol::TaskScreen screen;
    screen.available = true; screen.active = 6;
    std::ifstream titles(argc > 1 ? argv[1] : "", std::ios::binary);
    for (unsigned i = 0; i < 4; ++i) {
      screen.cards[i].used = true; screen.cards[i].waiting = i == 1;
      titles.read(reinterpret_cast<char*>(screen.title(i)), 320);
    }
    if (titles.read(reinterpret_cast<char*>(screen.labels()), 256)) screen.hasLabels = true;
    Omi::UI::setTaskScreen(true, true, &screen); tick();
    if (argc > 2) dump(argv[2]);
    const Frame initialTasks = snapshot();
    before = snapshot(); unsigned transfers = lcd.bitmaps;
    screen.cards[0].waiting = !screen.cards[0].waiting;
    Omi::UI::setTaskScreen(true, true, &screen); tick();
    require(lcd.bitmaps == transfers + 2, "only status text and accent strip transferred");
    require(snapshot() != before, "status changes pixels");
    unchangedOutside(before, 12, 31, 196, 47);
    screen.cards[0].waiting = !screen.cards[0].waiting;
    Omi::UI::setTaskScreen(true, true, &screen); tick();
    require(snapshot() == initialTasks, "status restoration exact");
    before = snapshot(); transfers = lcd.bitmaps;
    screen.title(1)[0] ^= 128;
    Omi::UI::setTaskScreen(true, true, &screen); tick();
    require(lcd.bitmaps == transfers + 1, "one title transfer");
    unchangedOutside(before, 232, 35, 160, 16);
    before = snapshot(); transfers = lcd.bitmaps;
    screen.cards[2].used = false;
    Omi::UI::setTaskScreen(true, true, &screen); tick();
    require(lcd.bitmaps == transfers + 1, "remove only one card");
    unchangedOutside(before, 12, 80, 196, 45);
    require(lcd.pixels[100 * 428 + 30] == background, "removed card erased");
    screen.cards[2].used = true;
    Omi::UI::setTaskScreen(true, true, &screen); tick();
    transfers = lcd.bitmaps;
    screen.cards[3].waiting = true;
    Omi::UI::setTaskScreen(true, true, &screen);
    screen.cards[3].waiting = false;
    Omi::UI::setTaskScreen(true, true, &screen); tick();
    require(lcd.bitmaps == transfers, "coalesced task changes do not redraw");
    writes = lcd.writes;
    Omi::UI::setEnvironment(23, 60, true); tick();
    Omi::UI::setDateTime(true, 2026, 10, 22, 16, 30); tick();
    Omi::UI::setTaskScreen(true, true, &screen); tick();
    require(lcd.writes == writes, "hidden dashboard values never leak into cards");
    before = snapshot();
    Omi::UI::setBatteryStatus(10, true); tick();
    unchangedOutside(before, 0, 0, 428, 26);
    Omi::UI::setTaskScreen(true, false, nullptr); tick();
    const Frame local = snapshot(); writes = lcd.writes;
    Omi::UI::setTaskScreen(false, false, nullptr); tick();
    require(lcd.writes == writes, "disconnect already restored dashboard");
    Omi::UI::setTaskScreen(true, true, &screen); tick();
    Omi::UI::setTaskScreen(true, false, nullptr); tick();
    require(snapshot() == local, "disconnect restores current values");
    Omi::UI::setTaskScreen(true, true, &screen); tick();
    Omi::UI::setPairingCode("583204", 158, "192.0.2.1"); tick();
    if (argc > 2) dump((std::string(argv[2]) + ".pairing").c_str());
    before = snapshot(); writes = lcd.writes;
    Omi::UI::setTaskScreen(true, false, nullptr); tick();
    require(lcd.writes == writes, "pairing dominates task disconnect");
    Omi::UI::setPairingCode("583204", 157, "192.0.2.1"); tick();
    unchangedOutside(before, 302, 111, 108, 18);
    Omi::UI::setPairingCode("111111", 120, "192.0.2.9"); tick();
    const Frame replacement = snapshot();
    Omi::UI::setPairingCode("12x456", 120, "192.0.2.1"); tick();
    require(snapshot() == local, "invalid pairing code clears overlay");
    Omi::UI::setPairingCode("111111", 120, "192.0.2.9"); tick();
    require(snapshot() == replacement, "pairing update matches fresh full draw");
    Omi::UI::setPairingCode("111111", 301, nullptr); tick();
    require(snapshot() == local, "oversized pairing window clears code");
    Omi::UI::setPairingCode("111111", 120, "192.0.2.9"); tick();
    Omi::UI::setPairingCode(nullptr, 0); tick();
    require(snapshot() == local, "pairing restores dashboard");
    screen.available = false;
    Omi::UI::setTaskScreen(true, true, &screen); tick();
    const Frame unavailable = snapshot();
    screen.available = true; screen.active = 0;
    for (auto& card : screen.cards) card.used = false;
    Omi::UI::setTaskScreen(true, true, &screen); tick();
    require(snapshot() != unavailable, "unavailable and no active tasks differ");
    if (argc > 2) dump((std::string(argv[2]) + ".empty").c_str());
    writes = lcd.writes; tick();
    require(lcd.writes == writes, "idle refresh does not transfer");
    for (unsigned i = 0; i < 24; ++i) {
      Omi::UI::setTaskScreen(false, false, nullptr); tick();
      Omi::UI::setEnvironment(i % 2 ? -44.0F : 116.0F, i % 3 ? 100 : 0, i % 5 != 0); tick();
      Omi::UI::setDateTime(i % 4 != 0, 2026, 10, 22, i, (i * 17) % 60); tick();
      Omi::UI::setBatteryStatus((i * 7) % 101, i % 3 != 0); tick();
      Omi::UI::setNetworkStatus(i % 3 == 0, i % 3 == 1, "synthetic"); tick();
      matchesFullDraw();
      screen.available = i % 4 != 0; screen.active = i % 7;
      screen.hasLabels = i % 2 != 0;
      for (unsigned slot = 0; slot < 4; ++slot) {
        screen.cards[slot].used = slot < screen.active;
        screen.cards[slot].waiting = (slot + i) % 2 != 0;
        screen.title(slot)[i] ^= 128;
      }
      Omi::UI::setTaskScreen(true, true, &screen); tick();
      matchesFullDraw();
      Omi::UI::setPairingCode(i % 2 ? "111111" : "888888", 300 - i, i % 2 ? "1.1.1.1" : "192.168.100.100"); tick();
      matchesFullDraw();
      Omi::UI::setPairingCode("123456", 10, "192.0.2.1"); tick();
      matchesFullDraw();
      Omi::UI::setPairingCode(nullptr, 0); tick(); tick();
      matchesFullDraw();
    }
    Omi::UI::setTaskScreen(false, false, nullptr); tick();
    writes = lcd.writes;
    Omi::UI::setPairingCode("654321", 180, "192.0.2.2");
    require(lcd.writes == writes, "pairing setter never blocks on screen transfer");
    transfers = lcd.bitmaps;
    Omi::UI::update();
    require(lcd.bitmaps == transfers + 1, "page transition transfers one bounded chunk per loop");
    Omi::UI::setBatteryStatus(85, true);
    Omi::UI::update();
    Omi::UI::setPairingCode("123456", 120, "192.0.2.1");
    Omi::UI::update();
    Omi::UI::setNetworkStatus(true, false, "synthetic");
    tick(); matchesFullDraw();
    Omi::UI::setPairingCode(nullptr, 0);
    Omi::UI::update();
    tick(); matchesFullDraw();
    require(lcd.maxFill == 1, "no clear-before-draw anywhere");
    require(lcd.maxBitmap <= 206 * 50, "original buffer budget preserved");
    for (const auto& item : Omi::Font::kGlyphs)
      require(item.offset + (item.width * item.height + 1) / 2 <= sizeof(Omi::Font::kPixels), "font bounds");
    std::cout << "PASS companion_ui_regions_fonts_states_pairing_disconnect_no_caption\n";
  } catch (const std::exception& e) { std::cerr << e.what() << '\n'; return 1; }
}
