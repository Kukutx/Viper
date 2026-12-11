# Security policy

## Reporting a vulnerability

Report it privately through [GitHub's private vulnerability reporting](https://github.com/Kukutx/Viper/security/advisories/new), not in a public issue, discussion or pull request. Include:

- the project folder and the version or commit you tested;
- what an attacker can do, and what they need first (local access, a token, a crafted file, a malicious MCP client);
- the steps to reproduce it, with credentials and personal data removed.

GitHub keeps the report private until an advisory is published, and the advisory can credit you.

## Supported versions

Each project supports its latest release and `main`. Fixes are not backported to older releases.

## Project policies

DevMate and TradePilot 212 handle credentials, file system access or real-money orders, and describe their threat models and safeguards in their own policies:

- [DevMate](devmate/SECURITY.md): a local runtime with file system, Git, command and agent access, and the ways clients prove who they are.
- [TradePilot 212](tradepilot212/SECURITY.md): Trading 212 credentials, Demo/Live separation and the confirmation of every Live order.

## How the repository protects itself

- `main` changes only through pull requests whose Validation Gate is green; release tags cannot be moved or deleted.
- Workflows give the token the least permissions they need, pin every action to a commit and do not keep Git credentials. actionlint and zizmor check them on every pull request.
- gitleaks scans the whole Git history on every pull request and every week.
- Dependabot proposes dependency and action updates weekly; GitHub's dependency review fails a pull request that adds a package with a known moderate or worse vulnerability; CodeQL and the OpenSSF Scorecard analyse the code and the repository's practices.
