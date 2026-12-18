import json
from pathlib import Path
import unittest


DESKTOP = Path(__file__).resolve().parents[2]


class DesktopReleaseTests(unittest.TestCase):
    def test_version_and_release_notes_match_the_package(self):
        manifest = json.loads((DESKTOP / "package.json").read_bytes())
        version = manifest["version"]
        lock = json.loads((DESKTOP / "package-lock.json").read_bytes())
        tauri = DESKTOP / "src-tauri"
        self.assertEqual(lock["version"], version)
        self.assertEqual(lock["packages"][""]["version"], version)
        self.assertEqual(json.loads((tauri / "tauri.conf.json").read_bytes())["version"], version)
        for filename in ("Cargo.toml", "Cargo.lock"):
            cargo = (tauri / filename).read_text(encoding="utf-8")
            self.assertIn('name = "' + manifest["name"] + '"\nversion = "' + version + '"', cargo)
        self.assertRegex(version, r"^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$")
        notes = DESKTOP / f"RELEASE_NOTES_V{version}.md"
        self.assertIn(version, notes.read_text(encoding="utf-8").splitlines()[0])
        self.assertIn(f"Omi-Windows-{version}.zip", (DESKTOP / "QUICK_START.md").read_text(encoding="utf-8"))
