# Synthetic datasets

`generate.py` builds reproducible security events in the platform's event schema. The same seed gives the same output.

```shell
python generate.py --seed 42 --days 14 --out synthetic-logs
```

It writes `events.jsonl` and `labels.json` (event id to scenario) and prints a SHA-256 of the event stream. Output files are not committed; regenerate them.

Normal traffic: 30 synthetic users, business-hours logins, resource access, firewall allows, and occasional failed logins. Attack scenarios injected every second day: `brute_force`, `impossible_travel`, `privilege_escalation`, `config_change`, `data_exfiltration`. IP addresses come from the documentation ranges only. Nothing here is real data or exploit content.
