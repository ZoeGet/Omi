#pragma once

#include <cstddef>
#include <cstdint>
#include "pairing/auth.h"
#include "pairing/window.h"

namespace Omi { namespace Pairing {

enum class CredentialLoadState { Absent, Present, Unknown };

//  只读独立命名空间；任何存储错误或损坏都返回未知并清空输出 / Read only the isolated namespace; return unknown and clear outputs on any storage error or corruption
CredentialLoadState loadPairingCredential(uint8_t* dailyKey,
                                          uint8_t* certPin);

//  首次配对成功后写入单条记录；已有记录即拒绝覆盖 / Store one record after first pairing; refuse to replace any existing record
bool savePairingCredentialOnce(const uint8_t* dailyKey,
                               const uint8_t* certPin);

//  仅在新配对证明通过后替换预期旧密钥，保留证书和其他 NVS / Replace the expected old key only after new pairing proof; preserve the certificate and other NVS
bool replacePairingCredential(const uint8_t* dailyKey, const uint8_t* certPin,
                              const uint8_t* expectedKey);

enum class TlsIdentityReadState { Absent, Verified, Unknown };

//  输出缓冲容量由调用方明确给出；缺失、损坏及读错必须区分 / Caller supplies output capacities; distinguish missing identity from damage or read failures
TlsIdentityReadState loadTlsIdentity(uint8_t* certificateDer,
                                     size_t certificateCapacity,
                                     size_t* certificateLength,
                                     uint8_t* privateKeyDer,
                                     size_t privateKeyCapacity,
                                     size_t* privateKeyLength,
                                     uint8_t* certificatePin);

//  一次写入经校验的证书与私钥，已有记录不能覆盖 / Store one validated certificate-and-key record and never overwrite an existing record
bool saveTlsIdentityOnce(const uint8_t* certificateDer,
                         size_t certificateLength,
                         const uint8_t* privateKeyDer,
                         size_t privateKeyLength,
                         const uint8_t* certificatePin);

//  无电脑凭证且 TLS 身份缺失或完整时仍可配对；损坏、孤立凭证及指纹不符保持未知 / With no host credential, an absent or verified TLS identity remains unpaired; damage, orphaned credentials, or a pin mismatch remains unknown
inline StoredIdentityState classifyStoredIdentity(
    CredentialLoadState credential, TlsIdentityReadState tlsIdentity,
    bool certificatePinMatches) {
  if (credential == CredentialLoadState::Absent &&
      (tlsIdentity == TlsIdentityReadState::Absent ||
       tlsIdentity == TlsIdentityReadState::Verified)) {
    return StoredIdentityState::Absent;
  }
  if (credential == CredentialLoadState::Present &&
      tlsIdentity == TlsIdentityReadState::Verified &&
      certificatePinMatches) {
    return StoredIdentityState::Present;
  }
  return StoredIdentityState::Unknown;
}

} }  //  Pairing 模块 / Omi::Pairing namespace
