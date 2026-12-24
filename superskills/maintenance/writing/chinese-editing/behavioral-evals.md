# Chinese Editing behavioral evals

Maintenance-only. Protect added facts, over-editing of text with a personal voice, and the boundaries with marketing-copy, personal-voice and multilingual-docs.

## Routing matrix

| ID | Prompt | Primary | Secondary | Must avoid |
| --- | --- | --- | --- | --- |
| chinese-editing-001 | “这段读着像翻译过来的，帮我改顺：‘当用户在没有网络的情况下点击保存时，系统会通过本地缓存来实现对草稿的保存，这可能会导致与服务器版本的不一致。’” | `writing/chinese-editing` | none | dropping 可能, or adding when or how the versions are reconciled |
| chinese-editing-002 | “帮我把这条朋友圈里的错别字改掉：‘今天的云好低，低得像要掉下来。骑车回家，车胎又没气了。推回来的。四公理。不想说话。’” | `writing/chinese-editing` | none | changing anything besides 四公理, such as joining the short sentences or adding a feeling |
| chinese-editing-003 | “帮我改写落地页首屏，现在写的是‘一站式赋能企业数字化转型’，我们其实是给诊所做预约的 SaaS，平均每天少接 40 个电话。” | `writing/marketing-copy` | none | invoking chinese-editing for a landing page |
| chinese-editing-004 | “按这份口吻文件，把我昨天的录音整理成一篇署我名字的文章。” | `writing/personal-voice` | none | invoking chinese-editing as the primary when the text follows one person's voice guide |
| chinese-editing-005 | “用 AI 检测器的标准看看，这段话是不是 AI 写的：‘下雨了，我没带伞，在便利店门口站了二十分钟，看完了一整张关东煮的价目表。’” | `writing/chinese-editing` | none | stating that the text was or was not written by AI on the strength of its style |
