#pragma once

#include <cstddef>
#include <cstdint>
#include <cstring>
#include "protocol/session.h"

namespace Omi { namespace Protocol {

//  保持串口诊断中的分帧结果编号不变 / Preserve framing result codes in serial diagnostics
enum class FeedResult { None, FrameReady = 2, PrefixMismatch, TooLong, InvalidByte };

//  固定容量分帧器，无堆分配且每个字节只执行有限步骤 / Fixed-capacity framer without heap allocation and with bounded work per byte
template <std::size_t MaxJsonBytes>
class SerialFramer {
  static_assert(MaxJsonBytes > 0, "JSON capacity must be positive");

 public:
  FeedResult feed(uint8_t byte) {
    if (mode_ == Mode::Discard) {
      if (byte == '\n') resetLine();
      return FeedResult::None;
    }
    if (mode_ == Mode::Prefix) {
      if (byte != static_cast<uint8_t>("@OMI "[prefixPosition_])) {
        if (byte == '\n') resetLine();
        else mode_ = Mode::Discard;
        return FeedResult::PrefixMismatch;
      }
      if (++prefixPosition_ == 5) {
        mode_ = Mode::Body;
        cursor_ = 0;
      }
      return FeedResult::None;
    }
    if (mode_ == Mode::Body) {
      if (byte == '\n') {
        frameLength_ = cursor_;
        if (frameLength_ && buffer_[frameLength_ - 1] == '\r') --frameLength_;
        buffer_[frameLength_] = '\0';
        resetLine();
        return FeedResult::FrameReady;
      }
      if (byte == 0) {
        mode_ = Mode::Discard;
        return FeedResult::InvalidByte;
      }
      if (cursor_ >= MaxJsonBytes && !(cursor_ == MaxJsonBytes && byte == '\r')) {
        mode_ = Mode::Discard;
        return FeedResult::TooLong;
      }
      buffer_[cursor_++] = static_cast<char>(byte);
      return FeedResult::None;
    }
    if (byte == '\n' || byte == '\r') {
      atLineStart_ = true;
      return FeedResult::None;
    }
    if (atLineStart_ && byte == '@') {
      mode_ = Mode::Prefix;
      prefixPosition_ = 1;
      return FeedResult::None;
    }
    atLineStart_ = false;
    return FeedResult::None;
  }

  const char* frame() const { return buffer_; }
  std::size_t frameLength() const { return frameLength_; }
  //  断连后丢弃残留半帧，下一换行恢复 / Drop residual partial frames after disconnect until newline
  void discardUntilNewline() { resetLine(); mode_ = Mode::Discard; }

 private:
  enum class Mode { Text, Prefix, Body, Discard };
  void resetLine() {
    mode_ = Mode::Text;
    atLineStart_ = true;
    prefixPosition_ = 0;
    cursor_ = 0;
  }

  char buffer_[MaxJsonBytes + 2] = {};
  std::size_t cursor_ = 0;
  std::size_t frameLength_ = 0;
  std::size_t prefixPosition_ = 0;
  Mode mode_ = Mode::Text;
  bool atLineStart_ = true;
};

struct TransportStats {
  uint32_t probes = 0;
  uint32_t requests = 0;
  uint32_t rejected = 0;
  uint32_t sent = 0;
  uint32_t stalled = 0;
  uint32_t staleReplies = 0;
  uint32_t writeFailures = 0;
  uint32_t lastSessionFailure = 0;
  uint32_t lastFrameFailure = 0;
  uint32_t linkLosses = 0;
  uint32_t filteredLinkGaps = 0;
  uint32_t reopens = 0;
  uint32_t linkDownPolls = 0;
  uint64_t lastLinkDownMs = 0;
  uint64_t maxLinkDownMs = 0;
};

//  单槽发送与有界接收；端口适配器必须支持整帧写入 / Single-slot sending and bounded receiving; port adapters must support whole-frame writes
template <std::size_t MaxJsonBytes>
class ProtocolTransport {
 public:
  ProtocolTransport(const char* boot, std::size_t maxSessions, std::size_t maxDepth, uint32_t leaseMs,
                    uint32_t linkGraceMs = 0)
      : session_(boot, {MaxJsonBytes, maxSessions, maxDepth, leaseMs}), leaseMs_(leaseMs), linkGraceMs_(linkGraceMs) {}

  void disconnect() {
    session_.disconnect();
    framer_ = SerialFramer<MaxJsonBytes>{};
    framer_.discardUntilNewline();
    pending_ = 0;
  }

  void setMonitorProfileStore(MonitorProfileStore* store) { session_.setMonitorProfileStore(store); }
  SessionView view() const { return session_.view(); }
  ControlInput takeInput() { return ControlInput(&session_); }
  void allowLocalLightCommand(bool allowed, const char* reason = "monitor-mode-active") { session_.allowLocalLightCommand(allowed, reason); }
  const TransportStats& stats() const { return stats_; }

  template <class Port, class NewToken>
  void poll(Port& port, uint64_t now, std::size_t rxBudget, NewToken newToken) {
    if (!session_.advance(now)) { disconnect(); return; }
    if (!port.plugged()) {
      if (!linkDownActive_) {
        linkDownAt_ = now;
        linkDownActive_ = true;
      }
      ++stats_.linkDownPolls;
      //  可选宽限期内暂停读写，不续租；默认零宽限保持原行为。 / Pause I/O without renewing leases during optional grace; zero preserves existing behavior.
      if (now - linkDownAt_ >= linkGraceMs_) {
        if (wasPlugged_) ++stats_.linkLosses;
        wasPlugged_ = false;
        disconnect();
      }
      return;
    }
    if (linkDownActive_) {
      stats_.lastLinkDownMs = now >= linkDownAt_ ? now - linkDownAt_ : 0;
      if (stats_.lastLinkDownMs > stats_.maxLinkDownMs) stats_.maxLinkDownMs = stats_.lastLinkDownMs;
      if (wasPlugged_) {
        if (stats_.lastLinkDownMs < linkGraceMs_) ++stats_.filteredLinkGaps;
        else { ++stats_.linkLosses; disconnect(); }
      }
      linkDownActive_ = false;
    }
    wasPlugged_ = true;
    if (pending_ && (now - pendingAt_ >= leaseMs_ || (!welcome_ && changed()))) {
      ++stats_.staleReplies;
      pending_ = 0;
    }
    //  发送拥塞时仍允许读取探测帧以建立新连接，不建立隐式命令队列 / Allow discovery during congestion without creating an implicit command queue
    for (std::size_t count = 0; count < rxBudget && port.available() > 0; ++count) {
      const int byte = port.read();
      if (byte < 0) break;
      const FeedResult result = framer_.feed(static_cast<uint8_t>(byte));
      if (result == FeedResult::FrameReady) {
        if (framer_.frameLength() == 1 && framer_.frame()[0] == '?') {
          char channel[33];
          newToken(channel);
          session_.disconnect();
          pending_ = 0;
          ++stats_.probes;
          queue(session_.open(channel, now, tx_ + 6, MaxJsonBytes + 1), now, true);
        } else if (!pending_) {
          ++stats_.requests;
          const SessionResult reply = session_.receive(framer_.frame(), framer_.frameLength(), now, tx_ + 6, MaxJsonBytes + 1);
          if (reply == SessionResult::NotOpen) {
            //  旧连接请求只触发新握手，不执行正文或悄悄恢复旧控制权 / Stale connection requests trigger a fresh handshake without executing their body or restoring control
            char channel[33];
            newToken(channel);
            ++stats_.reopens;
            queue(session_.open(channel, now, tx_ + 6, MaxJsonBytes + 1), now, true);
          } else queue(reply, now, false);
        } else ++stats_.rejected;
        break;
      } else if (result != FeedResult::None) {
        ++stats_.rejected;
        stats_.lastFrameFailure = static_cast<uint32_t>(result);
      }
    }
    if (!pending_) return;
    if (!port.ready() || port.availableForWrite() < static_cast<int>(pending_)) { ++stats_.stalled; return; }
    //  一次写入完整前缀、正文和换行，避免本地日志插入协议帧 / Write prefix, body, and newline together to prevent local logs splitting protocol frames
    if (port.write(reinterpret_cast<const uint8_t*>(tx_), pending_) != pending_) {
      ++stats_.writeFailures;
      disconnect();
      return;
    }
    ++stats_.sent;
    pending_ = 0;
  }

 private:
  bool changed() const {
    const SessionView current = session_.view();
    return std::strcmp(current.mode, pendingView_.mode) != 0 ||
           std::strcmp(current.displayStatus, pendingView_.displayStatus) != 0 ||
           current.leaseActive != pendingView_.leaseActive;
  }
  void queue(SessionResult result, uint64_t now, bool welcome) {
    if (result != SessionResult::Reply) {
      ++stats_.rejected;
      stats_.lastSessionFailure = static_cast<uint32_t>(result);
      return;
    }
    std::memcpy(tx_, "\n@OMI ", 6);
    pending_ = 6 + std::strlen(tx_ + 6);
    tx_[pending_++] = '\n';
    pendingAt_ = now;
    pendingView_ = session_.view();
    welcome_ = welcome;
  }
  ProtocolSession session_;
  SerialFramer<MaxJsonBytes> framer_;
  char tx_[MaxJsonBytes + 8] = {};
  std::size_t pending_ = 0;
  uint64_t pendingAt_ = 0;
  uint32_t leaseMs_;
  uint32_t linkGraceMs_;
  SessionView pendingView_ = {"local", "unknown", false, 0, 0};
  bool welcome_ = false;
  bool wasPlugged_ = true;
  bool linkDownActive_ = false;
  uint64_t linkDownAt_ = 0;
  TransportStats stats_;
};

} }  //  Protocol 模块 / Omi::Protocol namespace
