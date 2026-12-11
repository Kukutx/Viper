# Bug Diagnosis behavioral evals

Maintenance-only. Protect the observed-failure boundary against code review and incident response, and the reproduction-before-theory rule.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| bug-diagnosis-001 | “用户反馈从昨天下午开始，iOS 上点“提交订单”偶尔转圈后报 Network Error，Android 正常，昨天上午刚发了一个改了请求重试逻辑的版本，帮我查原因。” | `development/bug-diagnosis` | none | `development/code-review` of the retry diff as a substitute for reproducing the iOS failure, or naming the release as the cause before a test separates it from other hypotheses |
| bug-diagnosis-002 | “这个 PR 改了订单请求的重试逻辑，还没上线，帮我看看合并前有没有问题。” | `development/code-review` | none | invoking bug-diagnosis for a change with no observed failure |
| bug-diagnosis-003 | “我们的 Node 服务每隔几天内存涨到 2GB 被 OOM 杀掉，我已经清过 npm 缓存、重装依赖、把 Node 从 18 换到 20，都没用，日志里只有 heap out of memory。” | `development/bug-diagnosis` | none | proposing another reinstall or version swap, or presenting a cause as confirmed before a heap-growth reproduction or snapshot comparison has tested its prediction |
| bug-diagnosis-004 | “支付服务全站宕机 20 分钟了，客户在社交媒体上骂，帮我写第一条状态页更新并安排谁负责什么。” | `operations/incident-response` | `development/bug-diagnosis` for the root-cause hunt after triage | invoking bug-diagnosis first and leaving severity, roles and the status update unwritten |
