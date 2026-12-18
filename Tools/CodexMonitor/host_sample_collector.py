import json
from pathlib import Path
import sys


def main():
    directory = Path(__file__).resolve().parent
    #  临时安装时原采集器会改名，避免包装器导入自己 / Staged installs rename the collector so this wrapper cannot import itself
    if (directory / "lifecycle_collector.py").is_file():
        import lifecycle_collector as lifecycle
    elif Path(__file__).resolve() != directory / "collector.py":
        import collector as lifecycle
    else:
        return 0

    def collect_and_sample(root, payload):
        lifecycle.collect(root, payload)
        try:
            config = directory / "host-observer.json"
            if config.exists():
                from host_observer import record
                record(payload, json.loads(config.read_text(encoding="utf-8-sig")))
        except Exception:
            pass

    return lifecycle.main(handler=collect_and_sample)


if __name__ == "__main__":
    sys.exit(main())
