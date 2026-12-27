# usage-history

A Claude Code plugin that keeps your token usage history, even after you reinstall your computer.

## Why I made it

I had used billions of tokens in Claude Code. Then I reinstalled Windows, opened `/usage`, and my "All time" total had started again from zero.

Claude Code keeps those stats in files on your computer, not in your account. Reinstall, or move to a new computer, and they're gone, even when you sign in to the same account. The screen doesn't tell you that anything is missing.

Only Anthropic can link those stats to the account, so I [asked for it](https://github.com/anthropics/claude-code/issues/120530). Until then, this plugin saves your usage in a folder you choose, somewhere a reinstall won't touch.

## What it does

- Saves your token counts after every reply, by itself.
- `/usage-history` shows them on a screen like Claude Code's own: an activity chart, totals, streaks and a breakdown by model, for all time, the last 7 days or the last 30 days.
- Uses no tokens. It never asks Claude anything, and nothing it shows is sent to Claude.

```
Favorite model: Opus 5.6        Total tokens: 569.6m

Sessions: 41                    Longest session: 1d 16h 1m
Active days: 5/10               Longest streak: 3 days
```

| Key | What it does |
| --- | --- |
| ← / → | Switch between Overview and Models |
| r | Switch between all time, 7 days and 30 days |
| Esc | Close |

You can also start on a certain view: `/usage-history models 30d`.

## Install

**Windows, with your history in this folder**

1. Download or clone this repository to a drive you don't wipe, such as `D:`.
2. Double-click `setup.cmd`.

Your usage is saved in the `data` folder beside it. After a reinstall, run `setup.cmd` again and your history is back. Git ignores `data`, so your records are never uploaded with the code.

**Any system, from inside Claude Code**

```
/plugin install usage-history --marketplace lochana-dahanayake/claude-usage-history
```

Then choose where to save, with **History folder** in `/config`. The default is `~/claude-usage-history`, which a reinstall can wipe, so pick another drive or a synced folder. A clone of a private Git repository works too: the plugin pulls and pushes it for you.

The first time it runs, it also saves the sessions still on your computer.

## What it saves

One file for each session, with each reply's ID, time, model and four token counts. It never saves prompts, answers, code, file names or project names.

Each reply is counted once, even when a session is forked or its files are on two computers.

## Limits

- It can't bring back usage that was lost before you installed it.
- It can't change the built-in `/usage` screen, which still starts from zero after a reinstall.
- The chart and the most active day go by tokens. Claude Code's own screen goes by messages, so the two can differ.
- It counts Claude Code only, not claude.ai chats.
- It needs a version of Claude Code that supports mods. I built and tested it on Windows with 2.1.358, and haven't tried it on macOS or Linux.

## Development

```
claude --plugin-dir .      # try it in one session
claude plugin test .       # run the tests
claude plugin validate .   # check the plugin
```

## License

MIT
