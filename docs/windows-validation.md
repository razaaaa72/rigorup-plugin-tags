# Checking the plugin on Windows

**0.16.0 has not been run on Windows.** This script does the check. It works in a throwaway folder, uses no RigorUp account,
sends nothing, and leaves the installed plugin and its records alone.

1. Unpack the 0.16.0 release, for example on the Desktop. A folder name with spaces is fine.
2. Open PowerShell in that folder and run:

   ```powershell
   powershell -ExecutionPolicy Bypass -File .\validate-windows.ps1
   ```

3. Send back the report file it puts on the Desktop (`rigorup-validation-win32-<date>.json`).

It uses the installed 0.15.0 for the upgrade check. Without one, add `-Stable "<folder of 0.15.0>"`.

| Asked for | Check |
| --- | --- |
| Throwaway home | Proves with a marker plugin that `agy` keeps to it; if not, nothing is installed and the checks are left out |
| Clean install, version | Installs with `agy` in a home folder with a space and an accent |
| Startup, tools | Starts the server as Antigravity does and compares all tools with `server/scripts/expected-tools.json` |
| Upgrade from 0.15.0 | Installs 0.15.0, then this version; records kept |
| Backup and rollback | Starts and stops the trial, checks the backup and that the first plugin is on again |
| Password store | Saves, reads and removes a test entry |
| PDF, pictures, classification, KaTeX, recovery | The tests of each, then every other test |

`PASSED` means every check ran. `PASSED WITH CHECKS LEFT OUT` is not enough for a release: the report names what was left out.

The simulation passed on macOS; the PowerShell file could not be run there. On a Mac: `node server/scripts/validate-install.js`.

**Build server.** The repository has no workflow. `docs/windows-validation-workflow.yml` is a draft that runs the same script on
GitHub's Windows computer. It is not active and cannot check Antigravity itself. Windows validation will be performed by the reviewer after publication.
