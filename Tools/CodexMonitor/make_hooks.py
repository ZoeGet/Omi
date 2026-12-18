import argparse
import json
from pathlib import Path
import subprocess
import sys


EVENTS = (
    "SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse",
    "PermissionRequest", "Stop", "Interrupt", "SessionEnd",
)


def handlers(command):
    #  源码与便携版共用事件清单，开始和结束事件同步执行 / Use the same events in both builds and run lifecycle boundaries synchronously
    return {event: {"type": "command", "command": command, "commandWindows": command,
                    "timeout": 3, "async": event not in ("SessionStart", "Stop", "SessionEnd")}
            for event in EVENTS}


def configuration(python, collector):
    command = subprocess.list2cmdline([str(python), str(collector)])
    return {
        "description": "Omi local lifecycle metadata monitor",
        "hooks": {event: [{"hooks": [hook]}] for event, hook in handlers(command).items()},
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Print a hook configuration for review; never modify user settings")
    parser.add_argument("--python", type=Path, default=Path(sys.executable))
    parser.add_argument("--collector", type=Path, required=True)
    args = parser.parse_args()
    print(json.dumps(configuration(args.python.resolve(), args.collector.resolve()), indent=2))
