from verify_usb import probe_parser, run_probe, snapshot


def run(client, validity_ms):
    welcome = client.connect()
    if welcome["body"].get("freshnessChallenge") is not True:
        raise AssertionError("Device did not advertise the isolated freshness challenge")
    missing = client.request("snapshot", snapshot(1, validity_ms))
    if missing["ok"] or missing["code"] != "freshness-challenge-required":
        raise AssertionError("Missing challenge was not rejected")
    challenge_seq = client.host.next_seq
    heartbeat = client.request("heartbeat", {})
    if not heartbeat["ok"]:
        raise AssertionError("Heartbeat challenge failed")
    accepted = client.request("snapshot", snapshot(1, validity_ms, challenge_seq))
    if not accepted["ok"] or accepted["state"]["displayStatus"] != "working":
        raise AssertionError("Challenged synthetic snapshot was not applied")
    renewed = client.request("heartbeat", {})
    if not renewed["ok"]:
        raise AssertionError("Lease renewal failed")
    stale = client.request("snapshot", snapshot(2, validity_ms, challenge_seq))
    if stale["ok"] or stale["code"] != "freshness-challenge-required":
        raise AssertionError("Old challenge was accepted after heartbeat renewal")
    final = client.release()
    if not final["ok"] or final["state"]["mode"] != "local" or final["state"]["leaseActive"]:
        raise AssertionError("Release was not confirmed")
    return dict(capability=True, missingCode=missing["code"], acceptedDisplay="working",
                staleCode=stale["code"], finalState=final["state"], releaseConfirmed=True)


def main():
    parser = probe_parser("Send synthetic USB challenges. Monitor firmware can light the LEDs.", log=False)
    return run_probe(parser, lambda client, args, _: run(client, args.observation_budget_ms))


if __name__ == "__main__":
    raise SystemExit(main())
