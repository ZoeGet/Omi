import time

from verify_usb import probe_parser, run_probe, snapshot


def run(client, budget_ms, *, clock=time.monotonic):
    welcome = client.connect()
    lease_ms = welcome["body"]["leaseMs"]
    if type(lease_ms) is not int or lease_ms <= 0 or budget_ms <= lease_ms:
        raise ValueError("Approved observation budget must exceed negotiated lease")
    first = client.request("snapshot", snapshot(1, budget_ms))
    if not first["ok"] or first["state"]["displayStatus"] != "working":
        raise AssertionError("initial synthetic working snapshot was not applied")
    delayed = client.host.prepare("snapshot", snapshot(2, budget_ms))
    silent_started = clock()
    client.observe(lease_ms / 1000)
    while clock() - silent_started < lease_ms / 1000:
        time.sleep(max(0, lease_ms / 1000 - (clock() - silent_started)))
    late = client._exchange(delayed)
    if (late["ok"] or late["code"] != "connection-expired-reconnect-required"
            or late["state"]["mode"] != "local" or late["state"]["displayStatus"] != "unknown"
            or late["state"]["leaseActive"]):
        raise AssertionError("late snapshot did not fail closed after lease expiry")
    next_welcome = client.connect()
    if next_welcome["channel"] == welcome["channel"]:
        raise AssertionError("reconnect reused a connection identity")
    final = client.release()
    if not final["ok"] or final["state"]["mode"] != "local" or final["state"]["leaseActive"]:
        raise AssertionError("final release was not confirmed")
    return dict(leaseMs=lease_ms, observationBudgetMs=budget_ms,
                silentMs=round((clock() - silent_started) * 1000),
                firstDisplay=first["state"]["displayStatus"], lateCode=late["code"],
                lateState=late["state"], releaseConfirmed=True)


def main():
    parser = probe_parser("Verify USB lease fallback on firmware without a freshness challenge. Snapshots can light the LEDs.")
    return run_probe(parser, lambda client, args, _: run(client, args.observation_budget_ms))


if __name__ == "__main__":
    raise SystemExit(main())
