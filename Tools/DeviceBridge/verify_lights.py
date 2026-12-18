from bridge import positive_seconds
from protocol import ProtocolError
from verify_usb import probe_parser, run_probe, snapshot


def run(client, dwell_seconds, validity_ms, check_lease, health):
    welcome = client.connect()
    if not welcome["body"].get("freshnessChallenge"):
        raise AssertionError("device does not advertise freshness challenge")

    def show(revision, status):
        challenge_seq = client.host.next_seq
        heartbeat = client.request("heartbeat", {})
        if not heartbeat["ok"]:
            raise AssertionError("challenge heartbeat rejected")
        duration = 0 if status == "unknown" else validity_ms
        reply = client.request("snapshot", snapshot(revision, duration, challenge_seq, status=status))
        if not reply["ok"] or reply["state"]["displayStatus"] != status:
            raise AssertionError("unexpected snapshot acknowledgement: " + status + ": " + reply["code"])

    states = ["working", "waitingApproval", "idle", "unknown"]
    for revision, status in enumerate(states, 1):
        show(revision, status)
        client.observe(dwell_seconds)
    release_recovered = False
    try:
        final = client.release()
    except (ProtocolError, TimeoutError):
        client.connect()
        final = client.release()
        release_recovered = True
    if final is not None and not final["ok"] and final.get("code") == "connection-expired-reconnect-required":
        client.connect()
        final = client.release()
        release_recovered = True
    if not final["ok"] or final["state"]["mode"] != "local" or final["state"]["leaseActive"]:
        raise AssertionError("release did not restore local protocol mode")
    client.observe(dwell_seconds)
    report = dict(states=states, releaseConfirmed=True, releaseRecovered=release_recovered,
                  maxRoundTripMs=round(client.diagnostics["maxRoundTripMs"], 1))
    transitions = health["monitorLedTransitions"]
    legacy_prefix = "" if client.host.monitor_green_off else "[LED] owner=monitor effect=center_expand status="
    report["ledTransitions"] = {legacy_prefix + state: transitions.get(state, 0) > 0
                                for state in states if state != "unknown"}
    report["localFallback"] = health["localLedFallbacks"] > 0
    if not all(report["ledTransitions"].values()) or not report["localFallback"]:
        report["result"] = "incomplete"
    if check_lease:
        welcome = client.connect()
        lease_ms = welcome["body"]["leaseMs"]
        show(1, "working")
        counter = "monitorDisconnectOffs" if client.host.monitor_green_off else "localLedFallbacks"
        before = health[counter]
        client.observe(lease_ms / 1000 + dwell_seconds)
        report["leaseFallbackVerified"] = health[counter] > before
        if not report["leaseFallbackVerified"]:
            report["result"] = "incomplete"
        client.connect()
        release = client.release()
        if not release["ok"] or release["state"]["mode"] != "local":
            raise AssertionError("lease-test reconnect did not release")
        report.update(leaseMs=lease_ms, leaseFallbackExpected=True)
    return report


def main():
    parser = probe_parser("Exercise physical monitor LEDs with synthetic status snapshots")
    parser.add_argument("--dwell-seconds", type=positive_seconds, required=True)
    parser.add_argument("--check-lease", action="store_true")

    def probe(client, args, health):
        return run(client, args.dwell_seconds, args.observation_budget_ms, args.check_lease, health)

    return run_probe(parser, probe)


if __name__ == "__main__":
    raise SystemExit(main())
