#pragma once

#if OMIPET_PCB1_DAILY
#if OMIPET_DIAGNOSTICS
#define OMIPET_FIRMWARE_NAME "omi-debug"
#else
#define OMIPET_FIRMWARE_NAME "omi"
#endif
#if OMIPET_DIAGNOSTICS != OMIPET_LED_TEST_TIMER
#error "PCB_1 daily builds require the LED timer only for omi-debug"
#endif
#endif

//  两版固件由 platformio.ini 显式启用协议，离线测试按需组合功能 / Both firmware builds opt in via platformio.ini. Host tests select features independently.
#ifndef OMIPET_PROTOCOL_EXPERIMENT
#define OMIPET_PROTOCOL_EXPERIMENT 0
#endif

#ifndef OMIPET_PROTOCOL_USB
#define OMIPET_PROTOCOL_USB 0
#endif
#ifndef OMIPET_PROTOCOL_LINK_GRACE_MS
#define OMIPET_PROTOCOL_LINK_GRACE_MS 0
#endif
#if OMIPET_PROTOCOL_LINK_GRACE_MS && !OMIPET_PROTOCOL_USB
#error "Link grace requires USB protocol"
#endif
#ifndef OMIPET_PROTOCOL_FRESHNESS_CHALLENGE
#define OMIPET_PROTOCOL_FRESHNESS_CHALLENGE 0
#endif
#ifndef OMIPET_MONITOR_LIGHTS
#define OMIPET_MONITOR_LIGHTS 0
#endif
//  独立启用监控回退策略：默认未知为绿，可配置灯效，断联关灯 / Independently enable monitor fallback: unknown defaults to green, profiles are configurable, disconnection turns lights off
#ifndef OMIPET_MONITOR_GREEN_OFF
#define OMIPET_MONITOR_GREEN_OFF 0
#endif
#if OMIPET_MONITOR_GREEN_OFF != 0 && OMIPET_MONITOR_GREEN_OFF != 1
#error "OMIPET_MONITOR_GREEN_OFF must be 0 or 1"
#endif
#if OMIPET_MONITOR_GREEN_OFF && !OMIPET_MONITOR_LIGHTS
#error "Green/off monitor policy requires monitor lights"
#endif
#ifndef OMIPET_DESKTOP_CONTROL
#define OMIPET_DESKTOP_CONTROL 0
#endif
#if OMIPET_DESKTOP_CONTROL != 0 && OMIPET_DESKTOP_CONTROL != 1
#error "OMIPET_DESKTOP_CONTROL must be 0 or 1"
#endif
#if OMIPET_DESKTOP_CONTROL && !OMIPET_PROTOCOL_USB
#error "Desktop control requires USB protocol"
#endif
#if OMIPET_MONITOR_LIGHTS != 0 && OMIPET_MONITOR_LIGHTS != 1
#error "OMIPET_MONITOR_LIGHTS must be 0 or 1"
#endif
#if OMIPET_MONITOR_LIGHTS && (!OMIPET_PROTOCOL_USB || !OMIPET_PROTOCOL_FRESHNESS_CHALLENGE)
#error "Monitor lights require USB protocol and freshness challenge"
#endif
#if OMIPET_PROTOCOL_FRESHNESS_CHALLENGE != 0 && OMIPET_PROTOCOL_FRESHNESS_CHALLENGE != 1
#error "OMIPET_PROTOCOL_FRESHNESS_CHALLENGE must be 0 or 1"
#endif
#if OMIPET_PROTOCOL_FRESHNESS_CHALLENGE && !OMIPET_PROTOCOL_USB
#error "Freshness challenge requires USB protocol"
#endif
#if OMIPET_PROTOCOL_USB != 0 && OMIPET_PROTOCOL_USB != 1
#error "OMIPET_PROTOCOL_USB must be 0 or 1"
#endif
#if OMIPET_PROTOCOL_USB
#if !OMIPET_PROTOCOL_EXPERIMENT
#error "USB protocol requires OMIPET_PROTOCOL_EXPERIMENT"
#endif
#if !defined(OMIPET_PROTOCOL_MAX_SESSIONS) || !defined(OMIPET_PROTOCOL_LEASE_MS) || !defined(OMIPET_PROTOCOL_TX_BUFFER_BYTES) || !defined(OMIPET_PROTOCOL_WRITE_WAIT_MS)
#error "Explicit USB session, lease, TX buffer and write-wait budgets required"
#endif
static_assert(OMIPET_PROTOCOL_MAX_SESSIONS > 0, "Positive session capacity required");
static_assert(OMIPET_PROTOCOL_LEASE_MS > 0 && OMIPET_PROTOCOL_LEASE_MS <= 4294967295ULL, "Lease must fit uint32");
static_assert(OMIPET_PROTOCOL_LINK_GRACE_MS >= 0 && OMIPET_PROTOCOL_LINK_GRACE_MS < OMIPET_PROTOCOL_LEASE_MS,
              "Link grace must be nonnegative and shorter than the lease");
static_assert(OMIPET_PROTOCOL_TX_BUFFER_BYTES >= OMIPET_PROTOCOL_MAX_JSON_BYTES + 8, "TX buffer must hold a complete frame");
static_assert(OMIPET_PROTOCOL_WRITE_WAIT_MS > 0, "HWCDC requires a positive write timeout");
#endif

#if OMIPET_PROTOCOL_EXPERIMENT != 0 && OMIPET_PROTOCOL_EXPERIMENT != 1
#error "OMIPET_PROTOCOL_EXPERIMENT must be 0 or 1"
#endif

#if OMIPET_PROTOCOL_EXPERIMENT
//  收发预算必须显式指定，避免缓冲区与协议上限不匹配 / Require explicit budgets so buffers match protocol limits
#ifndef OMIPET_PROTOCOL_MAX_JSON_BYTES
#error "Define OMIPET_PROTOCOL_MAX_JSON_BYTES for the experiment"
#endif
#ifndef OMIPET_PROTOCOL_RX_BYTES_PER_LOOP
#error "Define OMIPET_PROTOCOL_RX_BYTES_PER_LOOP for the experiment"
#endif
#ifndef OMIPET_PROTOCOL_MAX_JSON_DEPTH
#error "Define OMIPET_PROTOCOL_MAX_JSON_DEPTH for the experiment"
#endif
static_assert(OMIPET_PROTOCOL_MAX_JSON_BYTES > 0, "JSON byte budget must be positive");
static_assert(OMIPET_PROTOCOL_RX_BYTES_PER_LOOP > 0, "RX byte budget must be positive");
static_assert(OMIPET_PROTOCOL_MAX_JSON_DEPTH > 0, "JSON depth budget must be positive");
#endif
