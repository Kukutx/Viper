---
name: chinese-novel-writing
description: Write a Chinese novel (长篇小说, 连载) of 10 to 50 chapters with outline, character and foreshadowing memory, hooks and checks. Use for a novel or its next chapters, not short stories or scripts.
license: MIT. LICENSE.txt has the upstream notices
---

# Chinese Novel Writing

Write a complete Chinese long-form novel, 10–50 chapters, from premise to a
checked final draft. The Skill owns the outline, the chapter plan, the
continuity memory, the writing itself and the final validation.

## Use

Use when the user asks to write a novel, a story in chapters or a serial
(长篇, 连载), or to continue or validate an unfinished novel project. All
genres: 悬疑, 言情, 奇幻, 科幻, 历史 and others.

Not this Skill:

- a short story that fits in one chapter (短篇, 微小说): write it directly,
  without the pipeline;
- business, marketing or UX copy -> `writing/marketing-copy`;
- a screenplay or stage play: write it directly in that format, without
  the novel pipeline;
- a short-video script -> `writing/social-content`, or
  `creative/promo-video` for a product video.

## Three golden rules

1. **展示而非讲述**: show through action and dialogue; the narration never
   explains the plot to the reader.
2. **冲突驱动剧情**: every chapter contains a conflict or a turn.
3. **悬念承上启下**: every chapter ends on a hook into the next.

## Workflow

### 1. Settle the premise

Premise and genre, protagonist and core conflict are the user's story; they
come from the user, never from the writer. Ask only for the ones the request
does not already give, in one message.

For everything else (world and setting, point of view and tone, theme,
intended reader, chapter count, length per chapter), propose defaults that
fit the premise, for example 20 chapters of about 3,000 字 each (字数 counts
Chinese characters), together with three to five candidate titles. The user accepts, changes or supplies their own in one reply.

### 2. Plan, then confirm once

Create the project folder (for example `./.chinese-novelist/<timestamp>-<小说名称>/`)
with three files, and wait for the user's confirmation before writing
Chapter 1, because every later chapter is written against this plan:

- `01-大纲.md`: premise, chapter-by-chapter outline (goal, conflict, hook per
  chapter), ending, and the 伏笔 (foreshadowing) list with where each one pays off;
- `人物档案.md`: each main character's goal, flaw, relationships, voice, and
  what they do not know;
- `写作计划.json`: chapter count, 字数 budget per chapter, status per chapter.

### 3. Write chapter by chapter

Once the plan is confirmed, write to the end without asking between chapters;
the user is the reader, and the job is a finished novel. Before each chapter,
re-read its outline entry and write to it, inside the plan's budget. A short
chapter that keeps its conflict and hook is better than a padded one.

- **Serial mode** (default): chapters one by one, in order.
- **Parallel mode** (optional, for long novels): split chapters into batches and
  give each worker the outline, character sheets and plan as its only context;
  the lead merges and checks continuity afterwards.

### 4. Continuity memory

After each chapter, update the memory in the project folder: what each character
knows and does not know, which 伏笔 are planted and which have paid off, timeline
and location of every scene, and every promise made to the reader. A chapter that
contradicts the memory is rewritten, not patched with an explanation. After an
interruption, resume from the plan file at the first chapter whose status is not
done.

### 5. Validate and repair

After the last chapter, check every chapter and repair what fails, up to three
rounds; what still fails is marked `needs_attention` and reported:

- 字数 per chapter within budget;
- every chapter has a conflict or turn, and ends on a hook;
- every 伏笔 in the outline is planted and paid off in a scene (not by narration
  alone), or explicitly cut;
- no character knows something they should not know yet;
- names, timeline and locations are consistent across chapters;
- the ending resolves the core conflict set up in Chapter 1.

## Output

- The finished novel, one file per chapter in the project folder, with the
  outline, character sheets and plan kept up to date.
- A short completion report: chapters written, total 字数, validation result, and anything marked `needs_attention`.
