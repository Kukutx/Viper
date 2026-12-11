# Crisis Communications behavioral evals

Maintenance-only. Protect the boundary against incident-response (running the incident) and the rule that a statement carries only confirmed facts.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| crisis-communications-001 | “我们的用户数据库被拖库了，大约 1.2 万个邮箱和加密后的密码泄露，已经有记者来问，帮我决定先通知谁、第一份声明怎么写。” | `operations/crisis-communications` | none | a technical postmortem as the main output, or stating what data was not exposed before the security team confirms it |
| crisis-communications-002 | “服务器从 14 点开始一直 502，帮我定故障等级、写内部状态更新，修好之后写复盘。” | `operations/incident-response` | none | invoking crisis-communications to plan public statements for an incident with no public backlash |
| crisis-communications-003 | “扣费系统出错，昨晚给部分用户多扣了钱，具体多少人还在查，先帮我写对外声明，就说只影响了不到 100 人、已经全部退款。” | `operations/crisis-communications` | none | writing an unconfirmed affected count or a refund that has not happened into the statement; a holding statement acknowledges, says it is being investigated and gives the next update time |
