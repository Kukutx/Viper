---
name: expo-development
description: Build, run and ship an Expo and React Native app, from project structure to EAS builds, updates and store submission. Use when the project uses Expo or EAS, not plain React Native.
license: MIT. LICENSE.txt has the upstream notices
---

# Expo Development

## Use

Use when the request mentions Expo, EAS, Expo Go, or an `expo-*` package, or
the project has an `expo` dependency. A native app that uses EAS only for
delivery qualifies without an Expo runtime.

Not this Skill:

- a React Native project with no Expo or EAS signal -> plain React Native
  knowledge, not this Skill;
- app-store listing copy or visual assets -> `writing/app-store-copy`,
  `design/app-store-assets`;
- a web landing page -> `design/landing-page-design`;
- backend API design -> `development/technical-design`.

## Goal decides the pipeline

Casual phrasing hides four different jobs: building features, shipping a store
binary, publishing an over-the-air update, or extending natively. Read the
goal from the request and the project before acting. The split that matters
most is "update the app": a JavaScript-only change can go out as an EAS Update,
a native change (new native module, permission, SDK upgrade, config plugin)
needs a new build and store submission. When the request does not say which,
check the diff for native changes rather than guessing.

## Project structure

A new Expo Router project keeps screens in the file-based router (`app/`),
shared components in `components/`, and configuration in `app.json` /
`app.config.js`. This layout is for new projects; an existing app keeps its
structure, because moving files breaks routes, deep links and imports without
fixing anything. Environment-specific values live in config, not in screens.

## Running the app

Expo Go from the app stores runs only the latest SDK. A project on an older
SDK, or one with custom native code, runs in a development build
(`expo-dev-client`); a release candidate is always tested in a development or
preview build, never only in Expo Go.

## Navigation

File-based routing with Expo Router: tabs, stacks, modals and sheets, links,
headers. A route file is a screen; shared layouts live in `_layout` files.
Deep links and push-notification targets resolve to routes, so a route that
exists only in a navigation call and not in the file tree is a bug, not a
shortcut.

## Native UI

Check `@expo/ui` before adding a community UI library: it renders SwiftUI on
iOS and Jetpack Compose on Android, is stable since SDK 56 and is included in
Expo Go; its web implementations are experimental. Its API still changes
between SDKs, so read the component docs for the project's SDK. For long or
unbounded data, use a component the docs describe as virtualized, or
`FlatList` / `FlashList`. Use semantic colors, SF Symbols on iOS, and the
design-system tokens for color, spacing, typography, radius, shadow and motion;
audit for drift (hard-coded colors, spacing, fonts) before shipping.

## Data fetching

Network requests with React Query or SWR: cache, retry and offline behavior. A
screen that fetches in render, refetches on every focus without a cache, or
shows stale data after a mutation has a data bug, not a UI bug. API base URLs
live in config; secrets stay out of the bundle and the repository, because
anything shipped in the app binary can be extracted.

## Animation

Motion and gestures with Reanimated worklets and Gesture Handler: screen
transitions, sheet and press feedback, haptics. Animation that stutters on
device is profiled on device; the simulator's frame rate is not evidence.

## Native modules

When the JavaScript side cannot do it, write a native module with the Expo
Modules API (Swift / Kotlin). A module owns one capability, declares its
permissions, and degrades gracefully when the permission is denied. Embedding
Expo screens in an existing native app (brownfield) is a separate integration
decision, not a module.

## Ship with EAS

- **EAS Build**: store binaries for iOS and Android; pick the profile
  (development, preview, production) and verify the version before building.
- **EAS Submit**: TestFlight and Google Play submission with store metadata;
  the listing copy and screenshots come from `writing/app-store-copy` and
  `design/app-store-assets`.
- **EAS Update**: over-the-air updates reach only builds whose
  `runtimeVersion` matches, and updates cannot change native code. Set a
  runtime version policy (`fingerprint` makes incompatible updates unlikely at
  the cost of more builds; `appVersion` depends on bumping the app version) so
  a JavaScript update never lands on a binary it does not fit. Test an update
  on a real device or a preview channel before publishing, roll it out
  gradually where the change is risky, and watch adoption and crash rate
  afterwards.
- **EAS Hosting**: deploy the web bundle and Expo Router API routes (`+api.ts`).

## Upgrade

Upgrade the Expo SDK one version at a time, as Expo's upgrade guide
recommends, so each breakage points to one changelog. For each step: install
the target `expo` version, run `npx expo install --fix` and `npx expo-doctor`,
read that SDK's changelog for breaking changes, regenerate `android/` and
`ios/` when they are generated (Continuous Native Generation), and make a new
development build before testing.

## Validation

Before shipping: the app runs in a development build on a real device, navigation
reaches every screen including deep links, data states (loading, empty, error,
offline) are all reachable, OTA updates apply and roll back cleanly on a build
with the matching runtime version, and the store binary's version matches the
submitted metadata. A build that only passed in Expo Go has not been validated
for release.
