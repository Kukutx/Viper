# Downstream Checks

Read when the question is about differential expression, spatial deconvolution or RNA velocity on top of a trained model.

- **Differential expression**: say which thresholds defined a marker (the false-discovery cut and the effect size), and whether only up-regulated genes were kept.
- **Spatial deconvolution**: the reference comes from matching tissue, contains every expected cell type and shares enough genes with the spatial data. Every spot receiving the same type suggests over-smoothing; undefined proportions suggest a missing type.
- **Velocity**: confirm the spliced and unspliced layers exist. Evaluation is qualitative: do the streamlines follow the known direction of differentiation, does latent time agree with marker genes. No signal is first a question of unspliced depth; a reversed direction is corrected by setting the root cells.
