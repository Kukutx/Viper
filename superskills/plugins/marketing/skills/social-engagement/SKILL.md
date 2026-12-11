---
name: social-engagement
description: Reply to fan comments and DMs and triage the social inbox, draft-first, with no auto-replies or auto-follows. Use for fan replies and DM checks, not publishing or support tickets.
license: MIT
---

# Social Engagement

## Scope

This Skill handles what comes back after publishing: replies to fan comments, DMs, follower and mention management, and a daily engagement summary. Publishing new content belongs to `marketing/social-publish`; writing the content belongs to `writing/social-content`. A customer's support ticket, refund case or complaint sent through a help desk or email belongs to `support/customer-support-replies`, and replies to public reviews on review sites to `support/review-replies-and-winback`.

## Routes

| Platform | Read | Write | Route |
| --- | --- | --- | --- |
| Instagram | comments, likers, post data | reply to comments, hide comments | connected account |
| Instagram DMs | inbox, pending requests, spam | send DMs, accept or decline requests, react | connected account (separate connection) |
| Threads | post replies, pending replies | reply, hide, approve or ignore pending | connected account |
| Threads DMs | conversations, pending requests | send DMs, accept, hide or delete requests | connected account (separate connection) |
| Facebook | posts, comments, reactions, Page | reply, react, Page comment management, group moderation | connected account |
| Messenger | conversations, messages, call history | send, react, edit, unsend own messages | connected account |
| X / YouTube / TikTok / Bilibili / Xiaohongshu / LinkedIn | comments, DMs, mentions | reply, DM | user's logged-in browser, no connector |

- Each connection is independent: report only the one that is not connected, not the whole platform.
- A failed command points at its connector's docs first, for the connection and rate-limit rules; when the account changed or authentication errors, re-check the account before reusing a stored ID.
- Browser-route platforms use the user's logged-in browser, never one without the user's logins. At a login wall, captcha or SMS check, stop and hand the user one concrete action; passwords and codes are always entered by the user.

## Workflow

1. Collect and triage: read comments and DMs and sort each item into one bucket by [references/inbox-triage.md](references/inbox-triage.md). Spam and advertising are filtered first and get no reply.
2. Draft: write replies by [references/reply-policy.md](references/reply-policy.md) (tone, language, batch confirmation).
3. Confirm: show the drafts; send only after the user confirms in the current conversation, one by one, or the whole batch only when the user says so in that conversation.
4. Send one at a time and check the returned result (a reply or message ID, or a success status) before calling it sent.
5. Record one line per interaction: platform, other party, summary of the original, summary of the reply, status, link. DM history is never bulk-exported, saved, archived or mirrored, least of all disappearing or view-once messages.

## Hard rules

These protect the user's account and reputation; each reply goes out under the user's name.

- Outbound replies are draft-first and sent only after the user confirms in the current conversation. No auto-reply, auto-follow or auto-unfollow. An auto-reply exists only as a rule the user named in advance (named conversation, check frequency, fixed reply text), and anything involving a meeting, pickup, price or payment still goes to the user.
- Nothing is promised on the user's behalf: no price, discount, delivery date, refund, collaboration, launch date or meeting. Complaints, refunds, compensation and legal questions wait for the user's response line; commercial and recruitment messages are summarised, never negotiated or accepted.
- Unknown facts, numbers, dates and links get a placeholder for the user to fill.
- Private information stays private: the user's phone, email, address, itinerary, income and contract details, and other fans' details. No profiling: race, sexual orientation, political views, finances, mental health or relationship status are never inferred from interactions, and fans are not ranked by tone.
- On a 429 or a daily limit, stop at once without retrying or switching accounts or routes, and report what is left for tomorrow. When a send result is uncertain, read back before sending again.

## Capabilities and limits per platform

- Instagram: reply to and hide comments on the user's own posts; read likers and post insights. Cannot follow, unfollow, remove followers, block, like, post top-level comments, delete or archive posts, pin posts, or read other people's follow lists — say so plainly when asked.
- Instagram DMs: read the inbox, pending and spam folders and single conversations; accept or decline requests only when the user asks; send text and files within the size limits; react only with an emoji the user confirmed. Poll the same inbox sparingly.
- Threads: reply to posts (about 500 characters), hide replies on the user's own posts, approve or ignore pending replies one at a time. Rate limits are strict: a 429 ends the run for that action until the next day.
- Threads DMs: text and shares of published Threads posts only, no file upload; confirm the recipient from inbox evidence, never guess from a handle.
- Facebook: reply to comments, add reactions, manage Page comments (reply, hide, delete) on Pages the user manages, moderate groups the user administers. Cannot edit posts or comments, delete personal posts or comments (Page comments excepted), or bulk-scrape friends or posts.
- Messenger: sync before reading (recent 30 days); the confirmation preview shows the recipient and the quoted original.

## Daily summary

Only when the user asks for one. One section per platform, listing only what needs the user, plus one-line suggested replies; spam reported as a count only, without content. Summaries never paste full DM text.

```
Engagement summary (YYYY-MM-DD, user's timezone)
Instagram: new comments X (Y to reply), new DMs X (Y to reply)
Threads: new replies X, pending review X
Facebook: new comments X, groups pending X items
Messenger: unread conversations X
X / YouTube / TikTok / Bilibili / Xiaohongshu / LinkedIn: new interactions X (browser route, login as checked)

Needs you:
- <platform> <person>: <one-line original> → suggested reply: <one-line draft>
Spam filtered: X (content not listed)
```
