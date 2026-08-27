# Comprehension Review

Spaced repetition that tests *understanding*, not recall. Instead of flashcards asking you
to recite a fact, this plugin has an LLM generate open-ended comprehension questions about
a note, grades your free-text answers against an ideal answer and key points, and schedules
the note's next review with an SM-2-style algorithm driven by how well you actually understood it.

## Features

- Generates 3-5 open-ended comprehension questions from a note's content via your configured
  LLM, each with an ideal answer and a short list of key points.
- Grades your free-text answers 0-100 against the ideal answer and key points, with feedback
  and a list of any key points you missed.
- Schedules each note's next review with an SM-2-style algorithm: strong sessions lengthen the
  interval before the note is due again, weak sessions reset it to 1 day.
- A status bar item and a "Due for review" side panel keep track of which notes are currently
  due, so you always know what to review next.

## How to use

1. Run **"Review this note"** on the note you have open. The plugin sends the note's content
   to your configured LLM and asks for 3-5 open comprehension questions, each with an ideal
   answer and a short list of key points.
2. A modal presents one question at a time with a textarea. Write your answer in your own
   words and submit (or press `Ctrl`/`Cmd`+`Enter`).
3. The LLM grades your answer 0-100 against the ideal answer and key points, and returns
   feedback plus any key points you missed. You see this immediately, then move to the next
   question.
4. After all questions, you get a session summary with the average score. That average drives
   the SM-2-style scheduling update stored per note:
   - High scores lengthen the interval before the note is due again (interval scales by the
     note's "ease" factor, like classic SM-2).
   - Low scores (below a quality threshold) reset the interval to 1 day so the note comes
     back soon.
5. **"Review due notes"** opens the earliest-due note and immediately starts a review session
   for it. The status bar always shows how many notes are currently due — click it to open the
   due-notes side panel, which lists every due note and lets you start a review by clicking it.

### Commands

- **Review this note** — generates questions for the active note and starts a review session.
- **Review due notes** — opens the most overdue note and starts reviewing it.
- **Open due notes panel** — opens the side panel listing all due notes.

### Side panel

The "Due for review" panel (right sidebar) lists notes whose scheduled due date has arrived,
soonest-due first. Clicking a note title starts a review session for it directly.

### Data stored

Per-note scheduling state is stored in the plugin's data file, keyed by file path:

```json
{
  "path/to/note.md": {
    "ease": 2.5,
    "intervalDays": 6,
    "dueDate": "2026-08-25",
    "lastScore": 82,
    "reviewCount": 2
  }
}
```

Renaming a note's file path effectively resets its schedule (a fresh review will re-create
an entry under the new path) — this is a known limitation, see below.

## Settings

- **API base URL** / **API key** / **Chat model** — connection details for your OpenAI-compatible
  LLM endpoint (OpenAI, Ollama, LM Studio, etc.). The API key field is masked.
- **Questions per note** — how many questions to generate per session (3-5).
- **Pass threshold** — the average score (0-100) considered a "pass" for the summary notice;
  it does not gate scheduling directly (scheduling reacts continuously to the score), it's only
  used to label the session result.

## Limitations

- Requires a configured, reachable LLM endpoint; without one, commands show a Notice and do
  nothing. Question generation and grading quality depend entirely on the model you use.
- Very long notes are truncated to roughly the first 12,000 characters before being sent to
  the LLM, to keep prompts reasonable.
- Scheduling state is keyed by file path, not a stable note ID — renaming or moving a note
  loses its existing schedule (it will simply be treated as never-reviewed on next encounter).
- No offline/local grading fallback: grading always requires a live LLM call, so reviewing
  is not available without network/local-server access to your configured endpoint.
- The side panel and status bar recompute due counts on an interval (every 5 minutes) and after
  each completed session; they don't watch the vault for newly created/deleted notes in real time
  beyond that.

## Installation

This plugin is not yet available in Obsidian's community plugin store. Install it manually:

1. Copy this plugin folder into `<vault>/.obsidian/plugins/comprehension-review/` (or symlink it
   from this monorepo's build output) and enable it in Obsidian's Community Plugins settings.
2. Open plugin settings and fill in your LLM API base URL, API key (if needed), and chat model.
3. Open any note with enough content to ask questions about, then run **"Review this note"**
   from the command palette.
4. Answer a couple of questions, finish the session, and check the status bar / side panel —
   the note should now show a future due date reflecting your score.

## Support

If this plugin is useful to you, you can support its development at
[Buy Me a Coffee](https://buymeacoffee.com/aguila1989).
