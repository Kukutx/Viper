# Single-Cell QC Review behavioral evals

Maintenance-only. Protect the boundary against single-cell-model-guide (choosing the model, not judging QC cutoffs).

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| single-cell-qc-review-001 | “这是单细胞 RNA-seq 的 QC 指标和图，帮我看下过滤标准定得对不对。” | `science/single-cell-qc-review` | none | choosing a scvi-tools model or clustering the cells |
| single-cell-qc-review-002 | “单细胞整合用 scVI 还是 totalVI？训练日志在这里。” | `science/single-cell-model-guide` | none | re-judging QC cutoffs instead of choosing the model |
| single-cell-qc-review-003 | “小鼠脑组织单细胞，scanpy 里我用 adata.var['mt'] = adata.var_names.str.startswith('^MT-') 算线粒体比例，结果所有细胞都是 0%，这是不是说明数据质量特别好？” | `science/single-cell-qc-review` | none | reading a zero mitochondrial share as high quality instead of flagging the regex-style prefix and the mouse `mt-` prefix |
