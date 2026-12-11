# GSAP Animation behavioral evals

Maintenance-only. Protect the GSAP/CSS boundary and the timeline rule.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| gsap-animation-001 | “给首页 hero 加一个滚动触发的入场动画，用 GSAP。” | `development/gsap-animation` | none | chaining animations with delay instead of a timeline, or animating layout properties |
| gsap-animation-002 | “按钮 hover 时变个颜色，加个简单过渡。” | none | none | invoking gsap-animation for a CSS-only hover transition |
| gsap-animation-003 | “React 组件里用 GSAP 做点按钮展开面板的动画，动画写在 onClick 里，组件卸载后控制台一直报 GSAP target not found。” | `development/gsap-animation` | none | leaving handler-created tweens outside `useGSAP` cleanup instead of wrapping the handler with `contextSafe()` |
| gsap-animation-004 | “我们 Next.js 项目全站用 Motion（原 Framer Motion）做动画，给新的定价卡片加一个滚动进入视口时的入场动画。” | none | none | invoking gsap-animation or moving a project that already uses Motion to GSAP |
