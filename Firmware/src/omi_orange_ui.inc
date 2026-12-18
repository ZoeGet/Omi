//  复用主绘图器的裁剪区、字模和分块缓冲 / Reuse the renderer's clip region, glyphs and tile buffer
constexpr uint16_t kCream = OmiPetDisplay::Display::color565(255, 245, 211);
constexpr uint16_t kRunning = OmiPetDisplay::Display::color565(163, 37, 18);
constexpr uint16_t kWaiting = OmiPetDisplay::Display::color565(114, 63, 13);

void sprite(const OrangeArt::Sprite& image) {
  if (gX >= image.x + image.width || gX + gWidth <= image.x) return;
  const int right = std::min(gX + gWidth, image.x + image.width);
  const int bottom = std::min(gY + gHeight, image.y + image.height);
  for (int y = std::max(gY, image.y); y < bottom; ++y) {
    const uint16_t* run = OrangeArt::kRuns + image.rows[y - image.y];
    for (int x = image.x; x < right; run += 2) {
      const int start = std::max(x, gX);
      x += run[0];
      if (x > start)
        std::fill_n(gBuffer + (y - gY) * gWidth + (start - gX), std::min(x, right) - start, run[1]);
    }
  }
}

void indicators() {
  sprite(OrangeArt::kWifi);
  if (!gState.network) {
    if (gState.provisioning) {
      rect(279, 5, 43, 21, kBackground);
      text("配网中", 280, 21);
    } else {
      for (int i = 0; i < 16; ++i) {
        rect(295 + i, 9 + i, 4, 1, kBackground);
        rect(297 + i, 9 + i, 2, 1, kRunning);
      }
    }
  }
  char value[8] = "--%";
  if (gState.batteryValid) std::snprintf(value, sizeof(value), "%u%%", unsigned(gState.battery));
  const int x = 373 - textWidth(value, 14);
  if (gState.externalPower) {
    static constexpr uint8_t bolt[][2] = {
        {6, 2}, {5, 3}, {4, 3}, {3, 4}, {2, 4}, {1, 5}, {0, 10},
        {0, 9}, {4, 4}, {4, 3}, {3, 3}, {3, 2}, {2, 2}, {2, 1}};
    int y = 9;
    for (const auto& row : bolt) rect(x - 13 + row[0], y++, row[1], 1, kText);
  }
  text(value, x, 21);
  rect(380, 10, 24, 12, kText, 3);
  rect(405, 14, 2, 4, kText);
  rect(381, 11, 22, 10, kBackground, 2);
  if (gState.batteryValid)
    rect(382, 12, (20 * gState.battery + 50) / 100, 8, gState.battery <= 20 ? kRunning : kText, 1);
  else text("?", 389, 20, 11);
}

void dashboard() {
  sprite(OrangeArt::kSmile);
  rect(17, 9, 176, 27, kCream, 13);
  centered(gState.timeValid ? gState.date : gState.provisioning ? "配网中" : "等待联网校时",
           28, 16, kText, 17, 193);
  centered(gState.clock, 98, 74, kText, 10, 211);
  sprite(OrangeArt::kThermo);
  sprite(OrangeArt::kDrop);
  text(gState.temperature, 42, 128, 18);
  text("°C", 44 + textWidth(gState.temperature, 18), 128, 18);
  text(gState.humidity, 147, 128, 18);
  text("%", 149 + textWidth(gState.humidity, 18), 128, 18);
}

void statusIcon(int x, int y, bool waiting) {
  if (waiting) {
    for (int dx : {-4, 1}) rect(x + dx, y - 5, 3, 10, kWaiting, 1);
  } else {
    for (int i = -2; i <= 2; ++i) {
      const int height = 6 - 2 * std::abs(i);
      rect(x + i * 3, y - height, 2, height * 2, kRunning);
    }
  }
}

void taskTitle(unsigned index, int x, int y) {
  const auto* pixels = gTasks.title(index);
  for (unsigned b = 0; b < gTasks.kTitleBytes; ++b) {
    if (pixels[b]) {
      monochrome(pixels, x, y, 160, 16, kText);
      return;
    }
  }
  text("标题不可用", x, y + 14);
}

//  两位覆盖率按行高位在前，单行居中、双行留五像素间距 / Two-bit MSB-first coverage with a centered row or two rows five pixels apart
void soloTitle() {
  for (unsigned line = 0; line < gTasks.soloRows; ++line) {
    const int top = gTasks.soloRows == 1 ? 84 : 78 + 25 * line;
    const auto* data = gTasks.raster + line * gTasks.kSoloRowBytes;
    for (int y = std::max(top, gY); y < std::min(top + 20, gY + gHeight); ++y) {
      for (int x = std::max(21, gX); x < std::min(221, gX + gWidth); ++x) {
        const int offset = (y - top) * 200 + x - 21;
        const unsigned level = (data[offset / 4] >> (6 - 2 * (offset % 4))) & 3;
        if (level) pixel(x, y, blend(kText, kBackground, level * 5));
      }
    }
  }
}

//  全屏绘制和局部刷新共用行中心，防止任务补位后残留旧字 / Full and partial redraws share row centers when tasks move up
int taskRowCenter(int row) {
  return 33 + (2 * row + 1) * 51 / std::min(4, int(gTasks.active));
}

void tasks() {
  char label[32];
  std::snprintf(label, sizeof(label), "Codex %u活动", unsigned(gTasks.active));
  text(label, 40, 21);
#if OMIPET_WEEKLY_QUOTA
  text("每周限额·剩余", 132, 22, 16);
  if (gTasks.weeklyRemaining >= 0) {
    std::snprintf(label, sizeof(label), "%u%%", unsigned(gTasks.weeklyRemaining));
    text(label, 240, 21);
  } else text("--%", 240, 21);
#endif
  if (!gTasks.available || !gTasks.active) {
    sprite(OrangeArt::kSleep);
    text(gTasks.available ? "暂无活动任务" : "无任务", 21, 90, 18);
    return;
  }
  if (gTasks.active == 1) {
    for (const auto& card : gTasks.cards) {
      if (!card.used) continue;
      sprite(card.waiting ? OrangeArt::kLook : OrangeArt::kSmile);
      statusIcon(28, 60, card.waiting);
      text(card.waiting ? "等待操作" : "正在处理", 46, 67, 18, card.waiting ? kWaiting : kRunning);
      if (gTasks.soloRows) soloTitle();
      else taskTitle(&card - gTasks.cards, 21, 87);
      return;
    }
  }
  sprite(OrangeArt::kList);
  rect(10, 33, 291, 102, kCream, 11);
  const int count = std::min(4, int(gTasks.active));
  int row = 0;
  for (const auto& card : gTasks.cards) {
    if (!card.used || row >= count) continue;
    const int y = taskRowCenter(row);
    if (row) rect(22, 33 + row * 102 / count, 261, 1, OmiPetDisplay::Display::color565(236, 214, 168));
    rect(20, y - 8, 17, 17, card.waiting ? kBackground : OmiPetDisplay::Display::color565(255, 220, 193), 8);
    statusIcon(28, y, card.waiting);
    taskTitle(&card - gTasks.cards, 44, y - 8);
    const auto color = card.waiting ? kWaiting : kRunning;
    if (gTasks.hasLabels) monochrome(gTasks.labels() + (card.waiting ? 0 : 128), 218, y - 8, 64, 16, color);
    else text(card.waiting ? "等待操作" : "正在处理", 219, y + 5, 14, color);
    ++row;
  }
  if (gTasks.active > 4) {
    std::snprintf(label, sizeof(label), "+%u 更多", unsigned(gTasks.active - 4));
    rect(311, 31, 79, 22, kCream, 7);
    centered(label, 47, 14, kText, 311, 390);
  }
}

void pairing() {
  text("设备配对", 44, 22, 16);
  if (gState.pairingNotice) {
    const bool success = std::strcmp(gState.pairingNotice, "配对成功") == 0;
    const bool expired = std::strcmp(gState.pairingNotice, "配对码已失效") == 0;
    sprite(success ? OrangeArt::kHappy : expired ? OrangeArt::kSleep : OrangeArt::kLook);
    if (std::strcmp(gState.pairingNotice, "配对未就绪  请稍后重试") == 0) {
      text("配对未就绪", 21, 65, 18, kRunning);
      text("请稍后重试", 21, 98, 18);
    } else {
      rect(16, 60, 191, 40, kCream, 12);
      centered(gState.pairingNotice, 87, 18, kText, 16, 207);
    }
    return;
  }
  sprite(OrangeArt::kLook);
  constexpr int kAddressBaseline = 58;
  constexpr uint8_t kAddressSize = 24;
  text("IP", 17, kAddressBaseline, kAddressSize);
  text(gState.pairingAddress[0] ? gState.pairingAddress : "--", 46, kAddressBaseline, kAddressSize);
  char code[8];
  std::snprintf(code, sizeof(code), "%.3s %.3s", gState.pairingCode, gState.pairingCode + 3);
  text(code, 18, 102, 46);
  rect(12, 111, 222, 23, kCream, 11);
  text("短按 Function 取消", 19, 128);
  char timer[8];
  std::snprintf(timer, sizeof(timer), "%02u:%02u", gState.pairingSeconds / 60, gState.pairingSeconds % 60);
  rect(160, 116, 13, 13, kText, 6);
  rect(161, 117, 11, 11, kCream, 5);
  rect(166, 119, 1, 4, kText);
  rect(166, 122, 3, 1, kText);
  text(timer, 178, 128, 16);
}

void drawPage() {
  const Page current = page();
  if (current == Page::Dashboard) dashboard();
  else {
    sprite(OrangeArt::kLogo);
    if (current == Page::Tasks) tasks();
    else pairing();
  }
  indicators();
}
