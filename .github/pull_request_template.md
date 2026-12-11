## Summary

What changed, and why.

## Validation

The Validation Gate runs the checks of every project this pull request touches, and the repository checks on every pull request.

- [ ] `node tools/viper.mjs verify` passes: the local checks of every project this branch touches
- [ ] `npm run all --prefix tools` (type check, tests and `node tools/viper.mjs check`) passes, if anything outside the project folders changed
- [ ] README, CHANGELOG or other documentation updated where behavior people see has changed

## Security

- [ ] No credentials, tokens, account details, private URLs, personal data or local paths
- [ ] Effects on permissions, authentication, network exposure, stored data and destructive operations were considered
- [ ] TradePilot 212: Live/Demo separation and the explicit confirmation of every Live order are unchanged, or the change is explained above
