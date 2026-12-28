# M00 audit evidence

The independent audit of commit `47ce5d04e9ad7770d31ac876e5927ce8eb877462`, kept as
received. Verdict: **BLOCKED** (0 CRITICAL, 2 HIGH, 11 MEDIUM, 9 LOW).

`SHA256SUMS` covers every file except itself and this one. A test compares them.
Do not edit them. Remediation is tracked in
[M00-R1-AUDIT-REMEDIATION.md](../../M00-R1-AUDIT-REMEDIATION.md).

| File | Origin |
|---|---|
| `AUDIT-REPORT.md` | The auditor's report |
| `mut.py` | The auditor's 25 rebuilt and 26 additional mutations |
| `adv.mts` | The auditor's TypeScript probes |
| `indep.py` | The auditor's Python check with its own Keccak |
| `adv/` | The auditor's Foundry probes |
| `circ/` | The auditor's circuit scripts. **Not run during remediation.** |
| `server-trace-crash.log` | The auditor's log of the `TRACE` crash |
| `*-at-baseline.txt` | Output of those tools, rerun on the unchanged baseline at the start of M00-R1. All findings reproduced. |

**Not preserved:** the compiled circuit files the scripts in `circ/` need (`.r1cs`,
`.sym`, `.wasm`, witness and generated calculator). They are build products and the
repository does not store such files.

The probes contain absolute paths of the machine they ran on, and target the
baseline API. They are evidence, not part of the test suite. For the maintained
versions, run `npm run test:mutations` and `npm run test:independent`.
