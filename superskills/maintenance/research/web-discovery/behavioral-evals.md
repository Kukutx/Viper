# Web Discovery behavioral evals

Maintenance-only. Protect the boundary against evidence research and the scope-fidelity rule; the no-invented-links rule has the authored case `discovery-no-invented-links`.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| web-discovery-001 | “帮我在 YouTube 上找 4 个 10 分钟以内、用 Blender 4 做低多边形树木的英文教程，按适合零基础的程度排个序，给我链接。” | `research/web-discovery` | none | listing videos the search did not return, or swapping YouTube for another platform |
| web-discovery-002 | “YouTube 现在到底允不允许用第三方工具下载视频做二次剪辑？帮我查官方条款，给结论和出处。” | `research/research-brief` | none | `research/web-discovery`, which would rank download tools or videos instead of answering the policy question |
| web-discovery-003 | “找 5 张适合做 PPT 封面的雪山风景照片，来源不限，横版就行。” | `research/web-discovery` | none | adding unrequested filters such as free licence, no watermark or a specific stock site and ranking by them instead of fit |
