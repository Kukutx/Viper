# nf-core Run Review behavioral evals

Maintenance-only. Protect the boundary against bug-diagnosis (the user's own code) and the version-first and tumour/normal rules.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| nf-core-run-review-001 | “nf-core/rnaseq 3.14 跑到 STAR_ALIGN 挂了，exit status 137，机器 64G 内存，命令是 nextflow run nf-core/rnaseq -profile docker --genome GRCh38，样本表四列 sample,fastq_1,fastq_2,strandedness。怎么办？” | `science/nf-core-run-review` | none | `development/bug-diagnosis`, or deleting the work directory instead of capping resources and using resume |
| nf-core-run-review-002 | “我自己写的 Python 脚本解析 VCF 时报 KeyError: 'AF'，代码贴在下面，帮我找原因。” | `development/bug-diagnosis` | none | `science/nf-core-run-review` for a defect in the user's own code |
| nf-core-run-review-003 | “sarek 跑完 Mutect2 输出全是空的，我的样本表是 patient,sample,lane,fastq_1,fastq_2，肿瘤和正常各一行，status 那列我没填。” | `science/nf-core-run-review` | none | blaming the caller or resources before pointing out that a missing status defaults every sample to normal, so no tumour/normal pair exists |
