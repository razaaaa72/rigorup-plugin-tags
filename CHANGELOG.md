# Changelog

## 0.14.0

- Upgrade note: finish open jobs before updating. A job started in another version cannot be resumed, and its questions cannot be corrected, in 0.14.0.
- Classify paper sets using the validated job and recover verified legacy sets.
- Preserve paper identity across batches and accept JSON-string tree payloads.
- Add readiness, workflow guidance, job verification and local paper recovery tools.
- Verify test membership and report partial or uncertain creation and publication.
- Lock local state updates and reject stale job writes or corrupt records.
- Improve RigorUp activation guidance and shorten MCP handshake instructions.
- Verify installed plugin versions after updates and support local checkout installs.
- Add offline build, discovery, recovery and compatibility regression checks.
