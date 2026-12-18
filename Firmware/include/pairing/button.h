#pragma once

#include <cstdint>

namespace Omi { namespace Pairing {
enum class ButtonAction { None, TogglePage, Open, Cancel };

//  开机先等松手，按下时记住所在页面，长按后吞掉松手事件 / Require release after boot, latch the initial page and consume release after a hold
class PairingButton {
 public:
  ButtonAction update(uint32_t now, bool pressed, bool pairing) {
    if (pressed != raw_) {
      raw_ = pressed;
      changedAt_ = now;
    }
    if (raw_ != stable_ && now - changedAt_ >= 25) {
      stable_ = raw_;
      if (stable_) {
        downAt_ = changedAt_;
        startedInPairing_ = pairing;
        consumed_ = false;
      } else if (!consumed_) {
        consumed_ = true;
        if (startedInPairing_) return pairing ? ButtonAction::Cancel : ButtonAction::None;
        if (!pairing) return changedAt_ - downAt_ >= kHoldMs ? ButtonAction::Open : ButtonAction::TogglePage;
      }
    }
    if (stable_ && raw_ && !consumed_ && now - downAt_ >= kHoldMs) {
      consumed_ = true;
      if (!startedInPairing_ && !pairing) return ButtonAction::Open;
    }
    return ButtonAction::None;
  }

 private:
  static constexpr uint32_t kHoldMs = 3000;
  uint32_t changedAt_ = 0, downAt_ = 0;
  bool raw_ = true, stable_ = true, consumed_ = true, startedInPairing_ = false;
};
} }  //  Pairing 模块 / Omi::Pairing namespace
