# Download Güire

Güire is a free, open-source desktop app for Windows that brings together your Steam playtime,
achievements, and library.

- **Download the latest installer (Windows x64):** [`Guire_x64-setup.exe`](https://github.com/ChiguireDigital/guire/releases/latest/download/Guire_x64-setup.exe)
- **All releases and release notes:** [GitHub Releases](https://github.com/ChiguireDigital/guire/releases)
- **Source code:** [github.com/ChiguireDigital/guire](https://github.com/ChiguireDigital/guire) (GPL-3.0-only)
- **Privacy policy:** [`PRIVACY.md`](../PRIVACY.md)

## Requirements

- 64-bit Windows 10 or 11 with WebView2.
- A Steam account. To sync your activity, your Steam profile and game details must be set to
  **Public**.

## Installation

1. Download `Guire_x64-setup.exe` and run it. It installs only for your user in
   `%LOCALAPPDATA%\Güire` and does not require administrator permissions.
2. Open Güire and click **Sign in with Steam**.

> **SmartScreen:** while the installer is not yet Authenticode-signed, Windows may show a warning.
> Click **More info → Run anyway**. Automatic updates are signed and verified before installation.

## Code signing policy

Release installers are built from source in GitHub Actions
([`.github/workflows/build-installer.yml`](../.github/workflows/build-installer.yml)).

Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by
[SignPath Foundation](https://signpath.org).

- Committers and reviewers: [ChiguireDigital](https://github.com/ChiguireDigital)
- Approvers: [ChiguireDigital](https://github.com/ChiguireDigital)
- Privacy policy: [`PRIVACY.md`](../PRIVACY.md)
