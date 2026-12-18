#pragma once
#include <mbedtls/version.h>

//  这两份实现与 SDK 共用数据结构，升级时须一起核对 / Recheck the shared SDK types when upgrading these primitives
#if MBEDTLS_VERSION_NUMBER != 0x021C0700
#error "Review PairingCrypto sources against the new SDK"
#endif
