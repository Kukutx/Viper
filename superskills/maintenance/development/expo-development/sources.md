# Expo Development sources

Maintenance-only.

## Upstream inspiration

- [expo/skills](https://github.com/expo/skills) (Expo), snapshot reviewed 2026-11-24, MIT.
  - Adapted and condensed: the goal-first routing map, project structure, Expo Router navigation, native UI component selection, data fetching, animation, native modules, and the EAS build/submit/update/hosting flow.
  - Not included: the other 17 of 25 upstream skills (app-clip, brownfield, dev-client, dom, eas-hosting details, eas-observe, eas-simulator, eas-workflows, examples, router details, tailwind, upgrade, web-to-native), and the eval harness. Reasons: core 8 folded in by design; the rest are narrower depth for later expansion.

Upstream license (applies to the adapted portions): MIT; see the upstream repository for the full license text.

## Source register

SDK numbers move three times a year; the Skill names none except where a fact started at one (`@expo/ui` stable in SDK 56). Re-open these pages on review and change the Skill only where a decision changed.

| Source | Canonical URL | Used for | Last reviewed |
| --- | --- | --- | --- |
| expo/skills | https://github.com/expo/skills | upstream scope and wording that was adapted | 2026-11 |
| Expo SDK reference (latest) | https://docs.expo.dev/versions/latest/ | latest SDK was 58 (React Native 0.88) at review; three SDK releases a year | 2026-12 |
| Expo changelog, SDK 58 | https://expo.dev/changelog/sdk-58 | new store Expo Go supports only SDK 58; `@expo/ui` breaking changes; new development build after upgrading | 2026-12 |
| Upgrading Expo SDK walkthrough | https://docs.expo.dev/workflow/upgrading-expo-sdk-walkthrough/ | upgrade one SDK at a time; `npx expo install --fix`, `npx expo-doctor`; delete generated native folders under CNG | 2026-12 |
| Expo Go version mismatch | https://docs.expo.dev/troubleshooting/expo-go-version-mismatch/ | store Expo Go supports the latest SDK only; options for older SDKs; development build for production projects | 2026-12 |
| Expo blog, Expo UI stable in SDK 56 | https://expo.dev/blog/expo-ui-stable-sdk-56 | `@expo/ui` stable, SwiftUI and Jetpack Compose underneath, bundled into Expo Go, web experimental | 2026-12 |
| Expo UI API reference (SDK 56) | https://docs.expo.dev/versions/v56.0.0/sdk/ui | included in Expo Go; universal `List` documented as virtualized (replaces the earlier "List is not virtualized" rule) | 2026-12 |
| EAS Update, runtime versions | https://docs.expo.dev/eas-update/runtime-versions/ | updates apply only to builds with a matching runtime version; native changes need a new build; `appVersion` and `fingerprint` policies | 2026-12 |
