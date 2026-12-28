# circuits

Owner: Mahesh.

`interface/order_public_inputs_v1.circom` fixes the names, order and ranges of
the eligibility proof's public inputs. **It is an interface-conformance circuit, not
an eligibility circuit**, and proves nothing about an investor. M01 adds the real
statement, specified in `docs/M01-ELIGIBILITY-STATEMENT.md`.

No proving key, verification key or generated verifier exists in this
repository. Setup files must never be committed.
