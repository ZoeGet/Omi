#pragma once

#include <cstddef>
#include <cstdint>
#include <limits>

namespace Omi { namespace Pairing {

constexpr uint64_t kSixDigitRange = 1000000ULL;
constexpr uint64_t kRandomWordRange = uint64_t{1} << 32;
constexpr uint64_t kUnbiasedUpperBound =
    (kRandomWordRange / kSixDigitRange) * kSixDigitRange;

//  仅把一个合格的随机字映射为六位码；随机源和重试由调用方负责 / Map one accepted random word to a six-digit code; the caller supplies entropy and retries
inline bool formatSixDigitCode(uint32_t randomWord, char* output) {
  if (output == nullptr || uint64_t{randomWord} >= kUnbiasedUpperBound) return false;
  uint32_t value = randomWord % static_cast<uint32_t>(kSixDigitRange);
  for (int index = 5; index >= 0; --index) {
    output[index] = static_cast<char>('0' + value % 10U);
    value /= 10U;
  }
  output[6] = '\0';
  return true;
}

enum class WindowState { Closed, Open, InProgress, Paired, Expired, Locked, ClockInvalid };

//  仅管理配对窗口；密码证明和随机码由独立安全实现提供 / Manage only the pairing window; a separate security implementation supplies proofs and random codes
class PairingWindow {
 public:
  bool open(uint64_t nowMs, uint64_t validityMs, uint8_t maxAttempts) {
    close();
    if (validityMs == 0 || maxAttempts == 0 ||
        nowMs > std::numeric_limits<uint64_t>::max() - validityMs) {
      return false;
    }
    lastNowMs_ = nowMs;
    expiresAtMs_ = nowMs + validityMs;
    maxAttempts_ = maxAttempts;
    attempts_ = 0;
    state_ = WindowState::Open;
    return true;
  }

  WindowState advance(uint64_t nowMs) {
    if (state_ == WindowState::Closed || state_ == WindowState::Paired ||
        state_ == WindowState::Expired || state_ == WindowState::Locked ||
        state_ == WindowState::ClockInvalid) {
      return state_;
    }
    if (nowMs < lastNowMs_) {
      state_ = WindowState::ClockInvalid;
      return state_;
    }
    lastNowMs_ = nowMs;
    if (nowMs >= expiresAtMs_) {
      state_ = WindowState::Expired;
    }
    return state_;
  }

  bool beginAttempt(uint64_t nowMs) {
    if (advance(nowMs) != WindowState::Open) return false;
    ++attempts_;
    state_ = WindowState::InProgress;
    return true;
  }

  bool finishAttempt(bool verifiedProof, uint64_t nowMs) {
    if (advance(nowMs) != WindowState::InProgress) return false;
    if (verifiedProof) {
      state_ = WindowState::Paired;
      return true;
    }
    state_ = attempts_ >= maxAttempts_ ? WindowState::Locked : WindowState::Open;
    return false;
  }

  void close() {
    state_ = WindowState::Closed;
    lastNowMs_ = 0;
    expiresAtMs_ = 0;
    attempts_ = 0;
    maxAttempts_ = 0;
  }

  WindowState state() const { return state_; }
  uint8_t attempts() const { return attempts_; }

 private:
  WindowState state_ = WindowState::Closed;
  uint64_t lastNowMs_ = 0;
  uint64_t expiresAtMs_ = 0;
  uint8_t attempts_ = 0;
  uint8_t maxAttempts_ = 0;
};

constexpr uint64_t kPairingValidityMs = 300000;
constexpr uint8_t kPairingMaxAttempts = 5;

enum class StoredIdentityState { Unknown, Absent, Present };

//  显式本机请求才开放限时配对窗口；未知身份仍禁止开放 / Open a bounded pairing window only on an explicit local request; unknown identity remains blocked
class PairingBoot {
 public:
  using RandomWord = bool (*)(uint32_t* word, void* context);

  PairingBoot() = default;
  PairingBoot(const PairingBoot&) = delete;
  PairingBoot& operator=(const PairingBoot&) = delete;

  bool onBoot(StoredIdentityState identity) {
    if (initialized_) return false;
    initialized_ = true;
    eraseCode();
    window_.close();
    eligible_ = identity != StoredIdentityState::Unknown;
    attemptedThisBoot_ = false;
    return true;
  }

  bool tryOpen(uint64_t nowMs, bool displayReady, bool secureRandomReady,
               bool authenticatedPairingReady, RandomWord randomWord,
               void* context) {
    if (!initialized_ || !eligible_ || attemptedThisBoot_ || !displayReady ||
        !secureRandomReady || !authenticatedPairingReady ||
        randomWord == nullptr) {
      return false;
    }
    attemptedThisBoot_ = true;
    uint32_t word = 0;
    bool generated = false;
    for (uint8_t sample = 0; sample < 16; ++sample) {
      if (!randomWord(&word, context)) break;
      if (formatSixDigitCode(word, code_)) {
        generated = true;
        break;
      }
    }
    word = 0;
    if (!generated || !window_.open(nowMs, kPairingValidityMs,
                                    kPairingMaxAttempts)) {
      eraseCode();
      return false;
    }
    return true;
  }

  WindowState advance(uint64_t nowMs) {
    const WindowState state = window_.advance(nowMs);
    if (state != WindowState::Open && state != WindowState::InProgress) {
      eraseCode();
    }
    return state;
  }

  bool openByRequest(uint64_t nowMs, RandomWord randomWord, void* context) {
    if (!initialized_ || !eligible_ || window_.state() == WindowState::InProgress) return false;
    window_.close();
    eraseCode();
    attemptedThisBoot_ = false;
    return tryOpen(nowMs, true, true, true, randomWord, context);
  }

  //  撤销临时配对码，保留原绑定和再次开窗资格 / Revoke the temporary code without changing the stored binding or eligibility
  void cancel() {
    window_.close();
    eraseCode();
  }

  void invalidateIdentity() {
    eligible_ = false;
    cancel();
  }

  bool beginAttempt(uint64_t nowMs) {
    return advance(nowMs) == WindowState::Open &&
           window_.beginAttempt(nowMs);
  }

  //  只有密码证明通过且长期身份已安全保存时才能结束为已配对 / Finish as paired only after the password proof succeeds and the long-term identity is safely stored
  bool finishAttempt(bool authenticatedAndStored, uint64_t nowMs) {
    const bool paired = window_.finishAttempt(authenticatedAndStored, nowMs);
    advance(nowMs);
    return paired;
  }

  const char* visibleCode() const {
    const WindowState state = window_.state();
    return state == WindowState::Open || state == WindowState::InProgress
               ? code_
               : nullptr;
  }

  WindowState state() const { return window_.state(); }
  uint8_t attempts() const { return window_.attempts(); }

 private:
  void eraseCode() {
    volatile char* bytes = code_;
    for (size_t index = 0; index < 7; ++index) bytes[index] = '\0';
  }

  PairingWindow window_;
  char code_[7] = {};
  bool eligible_ = false;
  bool attemptedThisBoot_ = false;
  bool initialized_ = false;
};

} }  //  Pairing 模块 / Omi::Pairing namespace
