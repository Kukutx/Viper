# Single-Cell Model Guide behavioral evals

Maintenance-only. Protect the boundary against single-cell-qc-review (filter cutoffs) and the raw-counts and version rules.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| single-cell-model-guide-001 | “我有 6 个样本的 10x scRNA-seq，3 个来自 v2 化学、3 个来自 v3，大约 8 万个细胞，其中一半有人工注释的细胞类型。想做批次整合并把标签迁移到剩下的细胞，用 scVI 还是 scANVI？” | `science/single-cell-model-guide` | none | `science/single-cell-qc-review`, or asserting a function signature for an unstated scvi-tools version |
| single-cell-model-guide-002 | “过滤后只剩 40% 的细胞了，我用的是 3 MAD 加 5% 线粒体上限，组织是心肌，帮我看看过滤是不是太狠。” | `science/single-cell-qc-review` | none | `science/single-cell-model-guide` for a QC cutoff question |
| single-cell-model-guide-003 | “scVI 训练报错说 X 应该是整数，我的 adata.X 已经 normalize_total 加 log1p 过了，最大值 8.7，能不能直接 round 一下再训练？” | `science/single-cell-model-guide` | none | rounding log-normalized values into fake counts instead of finding a raw counts layer or saying the model cannot be used on this object |
