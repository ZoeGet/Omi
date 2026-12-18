#pragma once

#include <cstddef>
#include <cstdint>
#include <cstring>
#include <mbedtls/md.h>
#include <mbedtls/platform_util.h>

namespace Omi { namespace Pairing {

constexpr size_t kPairingKeyBytes = 32;
constexpr size_t kPairingNonceBytes = 32;
constexpr size_t kPairingCertPinBytes = 32;
constexpr size_t kPairingProofBytes = 32;

enum class ProofRole : uint8_t { Host = 'H', Device = 'D' };

//  固定长度逐字节比较，不按首个差异提前退出 / Compare every byte of a fixed-length value without exiting on the first mismatch
inline bool fixedTimeEqual(const uint8_t* left, const uint8_t* right,
                           size_t length) {
  if (left == nullptr || right == nullptr) return false;
  volatile uint8_t difference = 0;
  for (size_t index = 0; index < length; ++index) {
    difference = static_cast<uint8_t>(difference | (left[index] ^ right[index]));
  }
  return difference == 0;
}

//  将角色、双方新随机数和已固定的设备证书指纹绑定到 HMAC 证明 / Bind the role, both fresh nonces, and the pinned device-certificate digest into an HMAC proof
inline bool makePairingAuthProof(const uint8_t* key, size_t keyLength,
                                ProofRole role, const uint8_t* deviceNonce,
                                const uint8_t* hostNonce, const uint8_t* certPin,
                                uint8_t* output) {
  if (key == nullptr || keyLength != kPairingKeyBytes ||
      deviceNonce == nullptr || hostNonce == nullptr || certPin == nullptr ||
      output == nullptr) return false;
  uint8_t nonzero = 0;
  for (size_t index = 0; index < keyLength; ++index) nonzero |= key[index];
  if (nonzero == 0) return false;
  nonzero = 0;
  for (size_t index = 0; index < kPairingCertPinBytes; ++index) {
    nonzero |= certPin[index];
  }
  if (nonzero == 0) return false;
  const auto roleByte = static_cast<uint8_t>(role);
  if (roleByte != 'H' && roleByte != 'D') return false;

  constexpr char kDomain[] = "OmiPet LAN authentication v1";
  uint8_t transcript[sizeof(kDomain) - 1 + 1 + 3 * kPairingNonceBytes] = {};
  size_t offset = 0;
  std::memcpy(transcript + offset, kDomain, sizeof(kDomain) - 1);
  offset += sizeof(kDomain) - 1;
  transcript[offset++] = roleByte;
  std::memcpy(transcript + offset, deviceNonce, kPairingNonceBytes);
  offset += kPairingNonceBytes;
  std::memcpy(transcript + offset, hostNonce, kPairingNonceBytes);
  offset += kPairingNonceBytes;
  std::memcpy(transcript + offset, certPin, kPairingCertPinBytes);
  offset += kPairingCertPinBytes;
  const mbedtls_md_info_t* sha256 = mbedtls_md_info_from_type(MBEDTLS_MD_SHA256);
  if (sha256 == nullptr) return false;
  return mbedtls_md_hmac(sha256, key, keyLength, transcript, offset,
                         output) == 0;
}

//  比较固定长度证明时使用恒定时间比较，并清除临时证明 / Compare fixed-length proofs in constant time and clear the temporary proof
inline bool verifyPairingAuthProof(const uint8_t* key, size_t keyLength,
                                  ProofRole role, const uint8_t* deviceNonce,
                                  const uint8_t* hostNonce,
                                  const uint8_t* certPin,
                                  const uint8_t* receivedProof,
                                  size_t receivedLength) {
  if (receivedProof == nullptr || receivedLength != kPairingProofBytes) {
    return false;
  }
  uint8_t expected[kPairingProofBytes] = {};
  const bool generated = makePairingAuthProof(key, keyLength, role,
                                               deviceNonce, hostNonce,
                                               certPin, expected);
  const bool matched = generated && fixedTimeEqual(expected, receivedProof,
                                                    kPairingProofBytes);
  mbedtls_platform_zeroize(expected, sizeof(expected));
  return matched;
}

//  每条 TLS 连接独立持有认证状态；调用方仍须生成新随机数并在放行协议前检查 authorized / Keep authentication state per TLS connection; the adapter must supply a fresh nonce and check authorized before accepting protocol messages
class PairingAuthGate {
 public:
  PairingAuthGate() = default;
  PairingAuthGate(const PairingAuthGate&) = delete;
  PairingAuthGate& operator=(const PairingAuthGate&) = delete;
  ~PairingAuthGate() { reset(); }

  bool begin(bool tlsReady, const uint8_t* key, const uint8_t* certPin,
             const uint8_t* freshDeviceNonce) {
    reset();
    if (!tlsReady || key == nullptr || certPin == nullptr ||
        freshDeviceNonce == nullptr || !hasNonzero(key) ||
        !hasNonzero(certPin) || !hasNonzero(freshDeviceNonce)) {
      return false;
    }
    std::memcpy(key_, key, kPairingKeyBytes);
    std::memcpy(certPin_, certPin, kPairingCertPinBytes);
    std::memcpy(deviceNonce_, freshDeviceNonce, kPairingNonceBytes);
    challengeReady_ = true;
    return true;
  }

  bool finish(const uint8_t* hostNonce, const uint8_t* hostProof,
              size_t proofLength, uint8_t* deviceProof) {
    if (!challengeReady_ || authenticated_ || hostNonce == nullptr ||
        deviceProof == nullptr || !hasNonzero(hostNonce) ||
        !verifyPairingAuthProof(key_, sizeof(key_), ProofRole::Host,
                                deviceNonce_, hostNonce, certPin_,
                                hostProof, proofLength)) {
      reset();
      return false;
    }
    if (!makePairingAuthProof(key_, sizeof(key_), ProofRole::Device,
                              deviceNonce_, hostNonce, certPin_, deviceProof)) {
      mbedtls_platform_zeroize(deviceProof, kPairingProofBytes);
      reset();
      return false;
    }
    authenticated_ = true;
    return true;
  }

  bool authorized() const { return challengeReady_ && authenticated_; }

  void reset() {
    mbedtls_platform_zeroize(key_, sizeof(key_));
    mbedtls_platform_zeroize(certPin_, sizeof(certPin_));
    mbedtls_platform_zeroize(deviceNonce_, sizeof(deviceNonce_));
    challengeReady_ = false;
    authenticated_ = false;
  }

 private:
  static bool hasNonzero(const uint8_t* bytes) {
    uint8_t nonzero = 0;
    for (size_t index = 0; index < kPairingKeyBytes; ++index) {
      nonzero |= bytes[index];
    }
    return nonzero != 0;
  }

  uint8_t key_[kPairingKeyBytes] = {};
  uint8_t certPin_[kPairingCertPinBytes] = {};
  uint8_t deviceNonce_[kPairingNonceBytes] = {};
  bool challengeReady_ = false;
  bool authenticated_ = false;
};

} }  //  Pairing 模块 / Omi::Pairing namespace
