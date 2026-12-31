# Changelog

## 1.0.0 · 2026-12-30

First stable Docker Compose release. The RC6 runtime passed production validation on one self-hosted installation. The release changes the version label and documentation. No behavior changes or data migrations are required.

- View the latest call beside the composer and inspect individual calls and totals in Details.
- Save numeric measurements locally with retention and clearing controls.
- Configure model limits at build time or override them per browser. The distributed model map starts empty.
- Multi-call reporting depends on identifiable calls. Earlier history cannot be reconstructed from a single saved usage report.

## 0.1.1 RC6 · 2026-12-30

- Retain numeric per-call metrics and timing together, verify the final counts on restore and share retention controls.
- Add a validated model-context.json build setting and show the source of the limit.
- Keep existing RC5 timing history readable.

## 0.1.1 RC5 · 2026-12-30

- Consolidated installation into one Docker Compose build. Added a separate build check and guards against duplicate assets.

## 0.1.1 RC4 · 2026-12-30

- Save and restore browser timing by saved chat and reply using IndexedDB.
- Added retention controls, an Off option, confirmed clearing and local status.
- Hid missing browser measurements. Added independent storage and reload checks.

## 0.1.1 RC3 · 2026-12-30

- Added expandable call details, elapsed and waiting time, activity states and per-model context preferences.
- Added a three-call offline example, and regression cases for pause handling, split reports and duplicated events.
- Includes RC1 incremental text handling and RC2 rendered-text fallback.

## 0.1.0 beta · 2026-12-30

First community package. Includes native usage adapters, optional status mirroring, context overrides, reversible duplicate suppression, offline demo, test suite and experimental image build.
