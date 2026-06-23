# TaskCalendar

Keyboard-driven kanban + calendar task manager for Obsidian. Forked and heavily extended from [sunfanjun/TaskCalendar](https://github.com/sunfanjun/TaskCalendar).

## Features

### Kanban
- **Four columns** — None / Open / In Progress / Done with Elysian palette colors (blue/orange/yellow/green)
- **Drag & drop** — move cards between columns, reorder within columns
- **Project tabs** — switch between projects or view All, with emoji icons and active task counts
- **Project emoji picker** — assign an emoji to each project (64 suggestions organized by topic)
- **Priority-colored cards** — left border tint (red=high, yellow=normal, green=low)
- **Overdue badges** — automatically marks past-due open tasks
- **Checkbox progress** — each card shows `2/5` if it has checklist items
- **Backspace → Done** — focused card, backspace moves to Done
- **Shift+Backspace → Delete** — with confirmation dialog
- **Shift+Enter / Shift+Click** — open card as a side panel (raw markdown note)

### Calendar
- **Task items in cells** — up to 3 tasks shown per day with status tags and emoji
- **Colored status tags** — N (blue), O (orange), IP (yellow), D (green)
- **Sorted by priority** — high → normal → low within each day
- **+N more popover** — click to see all tasks for that day, click any task to edit
- **Today highlighted** — 2px inset accent border
- **Locked cell height** — calendar doesn't stretch when days are busy
- **"Week of" mode** — checkbox in date popover spans a task Mon–Fri

### Task Modal
- **Title + properties** — project, date, status, priority, Discord link
- **Body textarea** — free-form markdown notes
- **Interactive checklist** — add/check/edit items below the textarea, syncs to body

### Keyboard Navigation
- **Vim-style** — hjkl for navigation (passes through when typing)
- **Column keys** — Q/W/E/R focus first card in None/Open/InProgress/Done
- **Number keys** — 1–9 switch project tabs
- **N / Shift+N** — new task / new project
- **F** — open filter popover
- **/** — focus search bar
- **Arrow keys** — navigate cards within/across columns
- **Shift+Arrows** — reorder cards, switch tabs
- **Shift+Q/W/E/R** — move focused card to specific column

### Modal Keyboard
- **Arrow keys / hjkl** — navigate fields (skip inputs unless ArrowDown)
- **Shift+Arrows** — cycle property values
- **Tab** — exit text field, cycle through properties
- **Backspace on property** — reset to null/default
- **Enter** — submit

### Filtering & Search
- **Status filter** — show/hide specific columns
- **Priority filter** — high/normal/low/none
- **Date filter** — with/without scheduled date
- **Project filter** — show only selected projects (All tab)
- **Free-text search** — matches title + body

## Installation

```bash
git clone https://github.com/al-9k/TaskCalendar.git
cd TaskCalendar
npm install
npm run build
cp main.js manifest.json styles.css /path/to/vault/.obsidian/plugins/task-calendar/
```

Enable **TaskCalendar** in Obsidian → Settings → Community plugins.

## Keyboard Shortcuts

### No card focused

| Key | Action |
|---|---|
| `Q` `W` `E` `R` | Focus first card in None/Open/InProgress/Done |
| `1`–`9` | Switch project tab |
| `Shift` `←` `→` / `Shift` `H` `L` | Switch project tab |
| `N` | New task |
| `Shift` `N` | New project |
| `F` | Open filter popover |
| `/` | Focus search bar |
| `←` `→` `↑` `↓` / `h` `j` `k` `l` | Focus first card in Open column |

### Card focused

| Key | Action |
|---|---|
| `↑` `↓` / `k` `j` | Navigate cards within column |
| `←` `→` / `h` `l` | Navigate across columns (skips empty) |
| `Shift` `↑` `↓` / `Shift` `K` `J` | Reorder card within column |
| `Shift` `Q` `W` `E` `R` | Move card to specific column |
| `Enter` | Open edit modal |
| `Shift` `Enter` | Open card in side panel |
| `Backspace` | Move to Done |
| `Shift` `Backspace` | Delete (with confirmation) |
| `Click` | Open edit modal |
| `Shift` `Click` | Open card in side panel |
| `Right-click` | Context menu |

### Modal (edit / new task)

| Key | Action |
|---|---|
| `↑` `↓` / `k` `j` | Navigate fields (skip inputs except ArrowDown) |
| `←` `→` / `h` `l` | Switch property or Cancel/Create |
| `Shift` `↑` `↓` / `Shift` `K` `J` | Cycle property value |
| `Tab` | Exit text field, cycle through properties |
| `Backspace` on property | Reset to null/default |
| `Enter` | Submit |
| `Esc` | Close |

## Settings

- **Language** — English / 中文 / Auto
- **Tasks folder** — where task markdown files are stored
- **Week start** — Sunday or Monday
- **Priority colors** — high / normal / low / overdue (custom color pickers)

## Credits

- **Original plugin** by [孙凡钧 (sunfanjun)](https://github.com/AndySuen1/Obsidian-TaskCalendar) — MIT licensed
- **This fork** by al-9k — keyboard navigation, checklist editor, project emojis, calendar task rendering, data fixes, filter enhancements, and UI refinements
- Built with AI assistance (Zed AI)

## License

MIT — same as the original.
