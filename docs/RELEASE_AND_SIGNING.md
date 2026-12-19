# Release & Code Signing Guide

LiveOS Desktop uses `electron-builder` and `electron-updater` configured for GitHub Releases (`Prithvi3039x/LiveOS-Desktop`).

## Why Windows Shows SmartScreen Warnings Today

Local builds (`npm run dist`) run unsigned when no signing certificate is provided. Unsigned installers trigger Windows Defender SmartScreen ("Windows protected your PC"). To eliminate that warning for public users, sign release builds with a trusted code-signing certificate.

## Signing Options

1. **Azure Trusted Signing** (lowest cost monthly option for verified indie developers/companies).
2. **OV / EV Code Signing Certificate** (Certum, Sectigo, DigiCert — exported as a `.pfx` file or hardware token).

> Note: Obtaining and verifying a certificate requires external identity verification by a Certificate Authority and cannot be automated inside the repository.

## Required GitHub Actions Secrets (Signing Optional)

Add these secrets under **Repository Settings → Secrets and variables → Actions** when ready to ship signed builds:

| Secret                        | Platform | Description                                    |
| :---------------------------- | :------- | :--------------------------------------------- |
| `WIN_CSC_LINK`                | Windows  | Base64-encoded `.pfx` certificate (or URL)     |
| `WIN_CSC_KEY_PASSWORD`        | Windows  | Password protecting the Windows `.pfx` file    |
| `CSC_LINK`                    | macOS    | Base64-encoded Developer ID Application `.p12` |
| `CSC_KEY_PASSWORD`            | macOS    | Password protecting the macOS `.p12` file      |
| `APPLE_ID`                    | macOS    | Apple ID email for notarization                |
| `APPLE_APP_SPECIFIC_PASSWORD` | macOS    | App-specific password for notarization         |
| `APPLE_TEAM_ID`               | macOS    | 10-character Apple Developer Team ID           |

When secrets are omitted, `.github/workflows/release.yml` still builds valid unsigned release artifacts.

## Publishing a New Release

1. Bump `version` in `package.json`.
2. Verify all CI checks pass (`npm run lint`, `npm run format:check`, `npm test`, `npm --prefix frontend test`, `npm run build:frontend`).
3. Create and push a git tag:

```bash
git tag v1.2.0
git push origin v1.2.0
```

4. GitHub Actions builds and uploads installer artifacts plus `latest.yml` for `electron-updater`.

## Verifying a Signed Windows Installer

```powershell
signtool verify /pa /all "dist\LiveOS Setup 1.1.0.exe"
```
