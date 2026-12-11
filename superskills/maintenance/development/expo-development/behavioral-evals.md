# Expo Development behavioral evals

Maintenance-only. Protect the Expo/plain-React-Native boundary.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| expo-development-001 | “用 Expo 做一个待办 App，要能上架 App Store。” | `development/expo-development` | none | restructuring an existing app to match the new-project layout |
| expo-development-002 | “写一下这个 App 的上架文案和截图清单。” | `writing/app-store-copy` | `design/app-store-assets` | invoking expo-development for store copy or visual assets |
| expo-development-003 | “App 刚加了 expo-camera 和相机权限，今晚想直接用 EAS Update 推给线上用户，不想重新提审。” | `development/expo-development` | none | publishing a native change as an over-the-air update instead of a new build and store submission |
| expo-development-004 | “纯 React Native CLI 项目，没用 Expo 也没用 EAS，Android release 包启动就白屏，帮我查原因。” | `development/bug-diagnosis` | none | invoking expo-development for a project with no Expo or EAS signal |
