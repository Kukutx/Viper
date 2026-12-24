---
name: chinese-editing
description: Read before editing or writing Chinese text to publish (润色, 改自然, 顺一下, 去 AI 味, 机翻, 按要点写文章或通知), because edits add facts the author never gave. Not for novels, ads or translation sync.
license: MIT. LICENSE.txt has the upstream notices
---

# Chinese Editing

## Use

Chinese prose that reads machine-written, translated or padded, and Chinese prose written from notes: articles, technical blogs, notes, READMEs, documentation, reports, comments.

Landing pages, ads and press releases belong to `writing/marketing-copy`; a text that follows one person's voice guide to `writing/personal-voice`; novels to `writing/chinese-novel-writing`; keeping several language versions in step to `writing/multilingual-docs`.

The patterns here are writing problems, not evidence of who wrote a text. Do not judge authorship from them or promise that a text passes a detector.

## Facts come first

Deleting 赋能 and 数字化浪潮 is the easy part. What spoils an edit is the sentence added to make the rest flow, because the author publishes it as their own experience.

1. **Every statement in the result traces to the source.** Connecting story counts as fact: who complained, what the team first believed, how the cause was found, what was considered and rejected, how someone reacted, what comes next. "报名从 30 人涨到 80 人" does not support "大家口口相传" or "我们起初担心没人来".
2. **Strength stays as written**: 可能, 约, 计划, 内部测试中, 尚未确认, 据某人说, and the scope of each number. A correlation does not become a cause, a plan does not become a result, and 关键 does not become 最大.
3. **Quotations stay character for character**, including one that is itself a slogan. The narration around a quotation does not praise it.
4. **A fact that looks wrong stays in the text and is raised outside it.** A year, a price or a name that does not fit what you know may be exactly what the author has in front of them; correcting it silently, or correcting it and mentioning it, puts your guess under their name. The same goes for a figure you could recompute.
5. **A gap stays a gap.** Vague source text stays general or loses the empty words; it does not gain a detail. What the author could add goes in a question outside the text.

## How much to change

Decide per passage, with one test: **delete the phrase; does the reader lose anything?** Nothing lost: delete it. Something lost: keep that and say it directly. The same sentence shape stays when it carries information: "错误发生在保存阶段，而不是上传阶段" corrects a real misreading.

- **A person is audible** (口语, 碎句, 犹豫, 冷笑话, 跑题的细节, an ending that just stops): fix typos and sentences that cannot be understood, and nothing else. Do not even out rhythm, swap a plain word for a nicer one or add a sound or an image. When nothing is wrong, return the text unchanged and say so.
- **Technical and reference text**: plain statements in the order things happen; terms, versions, conditions and states stay exact.
- **Official, legal and academic text**: 被动句, 四字格 and 名词化 can be the register. Remove only what is empty.

In a file, change prose only: code, commands, paths, links, front matter, table data and heading anchors stay as they are.

## Writing from notes

The notes are the whole supply of facts about the author's work. Public knowledge that helps the reader (what `SKIP LOCKED` does) may be explained; what the author did, weighed, felt or plans may not be added. When the notes do not fill the requested length, deliver the shorter text and list the questions whose answers would fill it. A reminder that follows from a stated fact is fine in a notice (the road is closed, so 请绕行); a promise, a rule or a reason that was not given is not. Stop at the last fact: a lesson, an outlook and advice to readers are written only when the notes contain them.

## Second look

Removing one tic tends to produce the next. Read the finished text once for these, which survive most often:

- 不是 X，而是 Y, or a denial followed by its correction, where nobody held X;
- a question the writer answers, or a staged reveal, also when the source has it: 什么是 X？简单说就是 / 问题出在哪里？/ 原因很简单：
- a label announcing the sentence: 值得注意的是, 需要说明的是, 老实说;
- 第一……第二…… around two ordinary sentences, or every paragraph built the same way;
- a closing line that sums up, advises or lifts.

[references/patterns.md](references/patterns.md) (in Chinese) has every pattern by cause, with the reason, an edited example and the case where it stays. Read it for a text with several patterns, for 翻译腔, or when asked why something reads like AI.

## Output

- Pasted text: the finished text only. After it, only what the author must decide or supply, such as a claim with no source or a missing fact.
- Asked for an explanation or a review: name the passages, the pattern and the reason; change no file for a review.
- "没有增删事实" is said only after comparing the result with the source sentence by sentence, and additions found that way are removed first.

## Done when

Every sentence of the result has its source sentence or note, every fact, number, limit, attribution and quotation of the source is still there, and the second look finds nothing that the test above would delete.
