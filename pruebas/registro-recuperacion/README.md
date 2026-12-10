# Recovery record prototype

`recoverRecord` accepts injected storage and fetch functions, a non-secret account identifier, a Drive folder ID, a token held only in memory, and the exact future record content supplied by its caller. It stores the pregenerated ID, account identifier, folder and expected content locally before creation, then verifies the Drive file before returning `verified`. The caller must supply the identifier for the signed-in account; a missing or different identifier fails closed before any network request. An existing local record is only verified, never recreated after a 404 or an uncertain response. The prototype does not modify a vault or mark captures processed.

Processing must be serialized on **one device at a time** by the caller. This prototype does not provide automatic protection against simultaneous devices. It is isolated from the application and has only fake Drive tests; do not use real accounts or data with it.
