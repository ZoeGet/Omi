from functools import partial
import json
from pathlib import Path
import sys


def run(lifecycle, configuration, *, embedded=False):
    settings = json.loads(configuration.read_text(encoding="utf-8-sig")) if embedded else None

    def publish(root, payload, received_at, observed_ns):
        try:
            from host_binding_sidecar import update
            config = settings if embedded else json.loads(configuration.read_text(encoding="utf-8-sig"))
            update(root, payload, config, expected_updated_at=received_at,
                   observed_monotonic_ns=observed_ns, save=lifecycle.atomic_json)
        except Exception:
            #  宿主识别失败不阻断采集，桌面会把缺少证明的事件标为未知 / Keep the event even if its host cannot be verified
            pass
        if embedded:
            from make_hooks import EVENTS
            if payload.get("hook_event_name") in EVENTS:
                #  回执仅说明收到事件，不能代替宿主校验 / A receipt proves delivery only, not host identity
                lifecycle.atomic_json(root / "hook-receipt.json", dict(
                    installationId=settings["installationId"], sessionId=str(payload["session_id"]),
                    receivedAtUtc=received_at))

    return lifecycle.main(root=Path(settings["root"]) if embedded else None,
                          handler=partial(lifecycle.collect, on_publish=publish))


def collect_hook():
    import collector
    return run(collector, Path(sys.executable).with_name("host-binding-config.json"), embedded=True)


if __name__ == "__main__":
    import lifecycle_collector
    sys.exit(run(lifecycle_collector, Path(__file__).with_name("host-binding-config.json")))
