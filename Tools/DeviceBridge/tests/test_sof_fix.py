import hashlib
from pathlib import Path
import sys
import unittest
import subprocess
import tempfile
import configparser

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "Firmware/scripts"))
from usb_sof_fix import EXPECTED_SHA256, OLD_BLOCK, NEW_BLOCK, patch_source, tick_function


class Pcb1ConfigurationTests(unittest.TestCase):
    def test_only_debug_enables_serial_diagnostics_and_led_timer(self):
        config = configparser.ConfigParser(interpolation=None, inline_comment_prefixes=(";",))
        config.read(Path(__file__).resolve().parents[3] / "Firmware/platformio.ini", encoding="utf-8")
        self.assertEqual(config["platformio"]["default_envs"], "omi")
        self.assertEqual({s for s in config if s.startswith("env:")}, {"env:omi", "env:omi-debug"})
        production = config["env:omi"]
        debug = config["env:omi-debug"]
        self.assertEqual(set(debug), {"extends", "build_flags"})
        self.assertEqual(debug["extends"], "env:omi")
        self.assertEqual(debug["build_flags"].split(),
                         ["${env:omi.build_flags}", "-DOMIPET_DIAGNOSTICS=1", "-DOMIPET_LED_TEST_TIMER=1"])
        self.assertEqual(config["env"]["framework"], "arduino")
        self.assertEqual(config["env"]["board_build.f_cpu"], "160000000L")
        self.assertEqual(production["extra_scripts"], "pre:scripts/usb_sof_fix.py")
        self.assertEqual(production["custom_usb_patch"], "sof_tx")
        for section in (config["env"], production):
            self.assertNotIn("OMIPET_DIAGNOSTICS", section["build_flags"])
            self.assertNotIn("OMIPET_LED_TEST_TIMER", section["build_flags"])
        self.assertIn("-DOMIPET_PROTOCOL_USB=1", production["build_flags"].split())
        self.assertIn("-DOMIPET_MONITOR_GREEN_OFF=1", production["build_flags"].split())
        args = production["build_flags"].split()
        for flag in ("PCB1", "PCB1_DAILY", "BATTERY_FILTER",
                     "POWER_UI",
                     "BATTERY_MANAGEMENT", "PCB1_WIRELESS", "WIFI_PAIRING", "WIFI_CONTROL",
                     "LIGHT_READBACK", "WEEKLY_QUOTA", "AHT20_ENCLOSURE"):
            self.assertIn(f"-DOMIPET_{flag}=1", args)
        for primitive in ("ECJPAKE", "HKDF"):
            self.assertIn(f"-DCONFIG_MBEDTLS_{primitive}_C=1", args)
        for flag in ("RAINBOW_TEST", "NETWORK_TASK_TEST", "POWER_PROBE",
                     "BOOT_RAINBOW_10MIN", "RMT_BLACK", "OFFLINE_LED_TEST", "AHT20_NO_OFFSETS"):
            self.assertNotIn(f"-DOMIPET_{flag}=1", args)

class SofFixTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        source = Path.home() / ".platformio/packages/framework-arduinoespressif32/cores/esp32/HWCDC.cpp"
        if not source.is_file():
            raise unittest.SkipTest("Audited installed HWCDC source unavailable")
        cls.original = source.read_bytes()

    def test_only_audited_counter_block_changes(self):
        fixed = patch_source(self.original).decode("utf-8")
        original = self.original.decode("utf-8").replace("\r\n", "\n")
        self.assertEqual(fixed.replace(NEW_BLOCK, OLD_BLOCK), original)
        self.assertEqual(hashlib.sha256(self.original).hexdigest(), EXPECTED_SHA256)

    def test_threshold_and_tick_registration_unchanged(self):
        fixed = patch_source(self.original).decode("utf-8")
        self.assertIn("#define USJ_DISCONNECT_CONFIRM_PERIOD_MS    5", fixed)
        self.assertIn("esp_register_freertos_tick_hook(usb_serial_jtag_sof_tick_hook)", fixed)
        self.assertEqual(fixed.count(NEW_BLOCK), 1)

    def test_tx_changes_are_opt_in_and_confined_to_output(self):
        stable = patch_source(self.original).decode("utf-8")
        test = patch_source(self.original, tx_test=True).decode("utf-8")
        self.assertNotIn("omiFullPacket", stable)
        self.assertEqual(tick_function(stable), tick_function(test))
        self.assertEqual(test.count("!USB_SERIAL_JTAG.int_raw.serial_in_empty_int_raw"), 2)
        self.assertEqual(test.count("else if (omiFullPacket)"), 1)
        rx_start = "if (usbjtag_intr_status & USB_SERIAL_JTAG_INTR_SERIAL_OUT_RECV_PKT)"
        write_start = "size_t HWCDC::write(const uint8_t"
        self.assertEqual(stable.split(rx_start)[1].split(write_start)[0],
                         test.split(rx_start)[1].split(write_start)[0])
        self.assertEqual(stable.split("void HWCDC::flush(void)")[1],
                         test.split("void HWCDC::flush(void)")[1])
        with self.assertRaises(ValueError):
            patch_source(self.original + b"\n", tx_test=True)

    def test_other_sdk_and_double_patch_rejected(self):
        for data in (self.original + b"\n", patch_source(self.original)):
            with self.assertRaises(ValueError):
                patch_source(data)

    def test_extracts_actual_sdk_function(self):
        function = tick_function(self.original.decode("utf-8"))
        self.assertIn(OLD_BLOCK, function)
        self.assertNotIn("ESP_SYSTEM_INIT_FN", function)

    def test_config_generator_requires_explicit_usb_opt_in(self):
        repository = Path(__file__).resolve().parents[3]
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "candidate.ini"
            result = subprocess.run([sys.executable, str(Path(__file__).with_name("create_experiment_config.py")),
                "--output", str(output), "--build-dir", str(repository / "Firmware/.pio/test-sof-config"),
                "--max-json-bytes", "4096", "--rx-bytes-per-loop", "64", "--max-json-depth", "8",
                "--sof-reset-fix"], capture_output=True, text=True)
            self.assertEqual(result.returncode, 2)
            self.assertFalse(output.exists())

    def test_config_generator_preserves_stable_configuration(self):
        repository = Path(__file__).resolve().parents[3]
        stable = repository / "Firmware/platformio.ini"
        original = stable.read_bytes()
        with tempfile.TemporaryDirectory() as directory:
            for enabled in (False, True):
                output = Path(directory) / (str(enabled) + ".ini")
                arguments = [sys.executable, str(Path(__file__).with_name("create_experiment_config.py")),
                    "--output", str(output), "--build-dir", str(repository / "Firmware/.pio/test-sof-config"),
                    "--max-json-bytes", "4096", "--rx-bytes-per-loop", "64", "--max-json-depth", "8", "--usb",
                    "--max-sessions", "16", "--lease-ms", "5000", "--tx-buffer-bytes", "8192", "--write-wait-ms", "1"]
                if enabled:
                    arguments.append("--sof-reset-fix")
                result = subprocess.run(arguments, capture_output=True, text=True)
                self.assertEqual(result.returncode, 0, result.stderr)
                config = configparser.ConfigParser(interpolation=None)
                config.read(output, encoding="utf-8")
                self.assertEqual(config["platformio"]["default_envs"], "esp32-s3-devkitc-1")
                self.assertEqual(set(config.sections()), {"platformio", "env:esp32-s3-devkitc-1"})
                options = config["env:esp32-s3-devkitc-1"]
                self.assertEqual(options["framework"], "arduino")
                self.assertEqual("extra_scripts" in options, enabled)
                self.assertNotIn("OMIPET_MONITOR_LIGHTS", options["build_flags"])
                self.assertNotIn("OMIPET_DIAGNOSTICS", options["build_flags"])
                self.assertEqual("custom_usb_patch" in options, enabled)
                if enabled:
                    self.assertEqual(options["extra_scripts"], "pre:scripts/usb_sof_fix.py")
                    self.assertEqual(options["custom_usb_patch"], "sof")
            self.assertEqual(stable.read_bytes(), original)

    def test_link_grace_requires_explicit_valid_usb_budget(self):
        repository = Path(__file__).resolve().parents[3]
        with tempfile.TemporaryDirectory() as directory:
            for index, (grace, usb, expected) in enumerate(((None, True, 0), (20, True, 0),
                    (-1, True, 2), (0, True, 2), (5000, True, 2), (20, False, 2))):
                output = Path(directory) / (str(index) + ".ini")
                arguments = [sys.executable, str(Path(__file__).with_name("create_experiment_config.py")),
                    "--output", str(output), "--build-dir", str(repository / "Firmware/.pio/test-link-grace"),
                    "--max-json-bytes", "4096", "--rx-bytes-per-loop", "64", "--max-json-depth", "8"]
                if usb:
                    arguments += ["--usb", "--max-sessions", "16", "--lease-ms", "5000",
                                  "--tx-buffer-bytes", "8192", "--write-wait-ms", "1"]
                if grace is not None:
                    arguments += ["--link-grace-ms", str(grace)]
                result = subprocess.run(arguments, capture_output=True, text=True)
                self.assertEqual(result.returncode, expected, result.stderr)
                if expected == 0:
                    flags = output.read_text(encoding="utf-8")
                    self.assertEqual("-DOMIPET_PROTOCOL_LINK_GRACE_MS=" in flags, grace is not None)
                else:
                    self.assertFalse(output.exists())


if __name__ == "__main__":
    unittest.main()
