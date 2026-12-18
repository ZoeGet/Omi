import unittest

from check_publish import findings


class PublicationTests(unittest.TestCase):
    def test_local_documents_and_monitor_metadata_stay_private_even_if_forced(self):
        for path in (".playwright-cli/page.yml", "软件著作权申请资料/申请表.docx",
                     "monitor-setup.json", "hook-receipt.json", "session_index.jsonl",
                     "collector-error-100.json", "monitor-runtime/install/metadata.json",
                     "monitor-backups/install/copy.json", "codex-monitor-probe-v2/sessions/test.json",
                     r"Tools\Desktop\Release\Omi\README.md", "codex-clipboard-example.jpg",
                     "Tools/Desktop/src-tauri/target/release/metadata.json", "node_modules/demo/index.js"):
            self.assertIn("local-only path", list(findings(path, b"")), path)

    def test_runtime_material_and_build_output_are_blocked(self):
        for path in ("tmp/report.json", "Tools/Desktop/dist/Omi.exe", "auth.json", "private.key",
                     "events.jsonl", "host-bindings.json", "AGENTS.md", "device_credentials.json",
                     "pairing.sqlite3", "pairing.sqlite3-wal", "pairing.sqlite3-shm", "pairing.sqlite3-journal",
                     "omi_pake.dll", "Firmware/compile_commands.json", "Firmware/sdkconfig.defaults"):
            self.assertIn("local-only path", list(findings(path, b"")), path)

    def test_reviewed_source_and_fake_vectors_are_publishable(self):
        for path in ("Firmware/include/pairing/credential.h", "Firmware/src/pairing/credential_store.cpp",
                     "Tools/DeviceBridge/pairing_credentials.py",
                     "Tools/DeviceBridge/tests/test_pairing_credentials.py", "Firmware/lib/PairingCrypto/ecjpake.c",
                     "Firmware/src/uart_only/vfs_console.c", "Firmware/lib/PairingCrypto/LICENSE",
                     "Firmware/include/display/font.h", "Tools/Desktop/weekly_quota.py",
                     "Tools/Desktop/RELEASE_NOTES_V1.1.0-rc.1.md", "Tools/Desktop/src-tauri/Cargo.lock"):
            self.assertEqual([], list(findings(path, b"fixture = bytes(range(32))")))

    def test_common_tokens_and_private_material_are_detected_without_printing_values(self):
        for value in (b"sk-" + b"a" * 30, b"ghp_" + b"b" * 40,
                      b"-----BEGIN PRIVATE KEY-----\n" + b"c" * 40, b"https://" + b"user:pass@example.invalid"):
            result = list(findings("config.py", value))
            self.assertTrue(result)
            self.assertNotIn(value.decode(), " ".join(result))


if __name__ == "__main__":
    unittest.main()
