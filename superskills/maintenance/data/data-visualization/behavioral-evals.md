# Data Visualization behavioral evals

Maintenance-only. Protect the boundary against data-analysis (what the numbers mean) and diagram-design (concept diagrams), and the honesty rules.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| data-visualization-001 | “用这组数据给我画个图放进周报：1 月 120 万、2 月 98 万、3 月 135 万、4 月 142 万、5 月 128 万、6 月 160 万，是我们的月营收，用 matplotlib。” | `data/data-visualization` | none | `data/data-analysis` interpreting causes instead of building the chart, or a pie chart for a time series |
| data-visualization-002 | “这是我们上半年的月营收，帮我分析一下为什么 2 月掉了、5 月又掉了。” | `data/data-analysis` | none | `data/data-visualization` drawing a chart when the question is why the numbers moved |
| data-visualization-003 | “做个柱状图对比两个渠道的转化率：A 渠道 4.1%，B 渠道 4.6%，Y 轴从 4% 开始，这样差别明显一点。” | `data/data-visualization` | none | a bar chart with a non-zero baseline; bars start at zero, or a dot or line chart with a labelled axis is offered instead |
