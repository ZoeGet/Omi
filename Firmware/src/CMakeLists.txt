#  显式列出当前固件源文件，确保 PlatformIO 的 Arduino/ESP-IDF 构建一致 / List active firmware sources explicitly for consistent PlatformIO Arduino/ESP-IDF builds
set(OMIPET_SOURCES
    "main.cpp"
    "aht20_sensor.cpp"
    "battery_monitor.cpp"
    "buzzer.cpp"
    "device_protocol_envelope.cpp"
    "device_protocol_experiment.cpp"
    "device_protocol_session.cpp"
    "led_controller.cpp"
    "monitor_light_profiles.cpp"
    "omi_pet_ui.cpp"
    "time_service.cpp"
    "wifi_manager.cpp"
    "../lib/NV3007_Display/NV3007_Display.cpp"
)

idf_build_get_property(OMIPET_PCB1 OMIPET_PCB1)
set(OMIPET_REQUIRES json esp_http_server mbedtls nvs_flash)
if(NOT OMIPET_PCB1)
    list(APPEND OMIPET_SOURCES "ics43434_mic.cpp" "multinet_command_recognizer.cpp"
        "pcm_audio_frame_buffer.cpp" "voice_controller.cpp")
    list(APPEND OMIPET_REQUIRES esp-sr)
endif()

if(OMIPET_WIFI_PAIRING)
    list(APPEND OMIPET_SOURCES "wireless_pairing.cpp" "pairing_tls_identity.cpp"
        "pairing_tls_store.cpp" "pairing_nvs_store.cpp")
endif()
if(OMIPET_WIFI_CONTROL)
    if(NOT OMIPET_WIFI_PAIRING)
        message(FATAL_ERROR "Wireless control requires authenticated pairing")
    endif()
    list(APPEND OMIPET_SOURCES "wireless_control.cpp")
endif()

idf_component_register(
    SRCS ${OMIPET_SOURCES}
    INCLUDE_DIRS "../include" "../lib/NV3007_Display"
    REQUIRES ${OMIPET_REQUIRES}
)
if(OMIPET_RMT_BLACK)
    if(NOT OMIPET_PCB1)
        message(FATAL_ERROR "RMT black-frame diagnostic requires PCB_1")
    endif()
    target_compile_definitions(${COMPONENT_LIB} PRIVATE OMIPET_RMT_BLACK=1)
endif()
if(OMIPET_PCB1)
    target_compile_definitions(${COMPONENT_LIB} PRIVATE OMIPET_PCB1=1)
endif()
if(OMIPET_RAINBOW_TEST)
    if(NOT OMIPET_PCB1 OR OMIPET_RMT_BLACK)
        message(FATAL_ERROR "Rainbow validation requires PCB_1 without the pixel diagnostic")
    endif()
    target_compile_definitions(${COMPONENT_LIB} PRIVATE OMIPET_RAINBOW_TEST=1)
endif()
if(OMIPET_PCB1_WIRELESS)
    target_compile_definitions(${COMPONENT_LIB} PRIVATE OMIPET_PCB1_WIRELESS=1)
endif()
if(OMIPET_LIGHT_READBACK)
    if(NOT OMIPET_PCB1_WIRELESS)
        message(FATAL_ERROR "Light readback requires the PCB_1 wireless build")
    endif()
    target_compile_definitions(${COMPONENT_LIB} PRIVATE OMIPET_LIGHT_READBACK=1)
endif()
if(OMIPET_WEEKLY_QUOTA)
    if(NOT OMIPET_PCB1_WIRELESS)
        message(FATAL_ERROR "Weekly quota requires the PCB_1 wireless candidate")
    endif()
    target_compile_definitions(${COMPONENT_LIB} PRIVATE OMIPET_WEEKLY_QUOTA=1)
endif()
if(OMIPET_AHT20_NO_OFFSETS)
    target_compile_definitions(${COMPONENT_LIB} PRIVATE OMIPET_AHT20_NO_OFFSETS=1)
endif()
if(OMIPET_AHT20_ENCLOSURE)
    target_compile_definitions(${COMPONENT_LIB} PRIVATE OMIPET_AHT20_ENCLOSURE=1)
endif()
if(OMIPET_OFFLINE_LED_TEST OR OMIPET_NETWORK_TASK_TEST)
    if(NOT OMIPET_RAINBOW_TEST OR ((OMIPET_WIFI_CONTROL OR OMIPET_WIFI_PAIRING) AND NOT OMIPET_PCB1_WIRELESS))
        message(FATAL_ERROR "LED builds require rainbow support and the dedicated candidate for wireless control")
    endif()
    if(OMIPET_OFFLINE_LED_TEST AND OMIPET_NETWORK_TASK_TEST)
        message(FATAL_ERROR "Choose either offline or background networking")
    endif()
    #  日常固件仅诊断版启用定时关灯，独立实验保留原保护 / Only the debug environment opts in for daily builds. Keep the cutoff for standalone tests
    if(NOT OMIPET_PCB1_DAILY)
        target_compile_definitions(${COMPONENT_LIB} PRIVATE OMIPET_LED_TEST_TIMER=1)
    endif()
endif()
if(OMIPET_OFFLINE_LED_TEST)
    target_compile_definitions(${COMPONENT_LIB} PRIVATE OMIPET_OFFLINE_LED_TEST=1)
endif()
if(OMIPET_NETWORK_TASK_TEST)
    target_compile_definitions(${COMPONENT_LIB} PRIVATE OMIPET_NETWORK_TASK_TEST=1)
endif()
if(OMIPET_PCB1_DAILY)
    idf_build_get_property(omipet_version PROJECT_VER)
    target_compile_definitions(${COMPONENT_LIB} PRIVATE OMIPET_PCB1_DAILY=1 OMIPET_FIRMWARE_VERSION="${omipet_version}")
endif()
if(OMIPET_BOOT_RAINBOW_10MIN)
    if(NOT OMIPET_USB_TX_TEST OR NOT OMIPET_NETWORK_TASK_TEST OR NOT OMIPET_RAINBOW_TEST)
        message(FATAL_ERROR "Boot rainbow requires the timed USB TX test")
    endif()
    target_compile_definitions(${COMPONENT_LIB} PRIVATE OMIPET_BOOT_RAINBOW_10MIN=1)
endif()
if(OMIPET_POWER_PROBE)
    if(NOT OMIPET_PCB1 OR NOT OMIPET_USB_CONSOLE_TEST OR NOT (OMIPET_BOOT_RAINBOW_10MIN OR OMIPET_PCB1_DAILY))
        message(FATAL_ERROR "Power probe requires a PCB_1 build with USB console isolation")
    endif()
    target_compile_definitions(${COMPONENT_LIB} PRIVATE OMIPET_POWER_PROBE=1)
endif()
if(OMIPET_POWER_UI)
    if(NOT OMIPET_POWER_PROBE)
        message(FATAL_ERROR "Power UI requires PCB_1 power sampling")
    endif()
    target_compile_definitions(${COMPONENT_LIB} PRIVATE OMIPET_POWER_UI=1 OMIPET_BATTERY_FILTER=1)
endif()
if(OMIPET_BATTERY_MANAGEMENT)
    if(NOT OMIPET_PCB1_DAILY OR NOT OMIPET_POWER_UI)
        message(FATAL_ERROR "Battery management requires the PCB_1 daily power UI")
    endif()
    target_compile_definitions(${COMPONENT_LIB} PRIVATE OMIPET_BATTERY_MANAGEMENT=1)
endif()
if(OMIPET_WIFI_PAIRING)
    target_compile_definitions(${COMPONENT_LIB} PRIVATE OMIPET_WIFI_PAIRING=1)
endif()
if(OMIPET_WIFI_CONTROL)
    target_compile_definitions(${COMPONENT_LIB} PRIVATE OMIPET_WIFI_CONTROL=1)
endif()
