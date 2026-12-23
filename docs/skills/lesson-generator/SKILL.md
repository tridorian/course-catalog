---
name: lesson-generator
description: "Generate structured 90% course drafts and manage track folders inside Google Drive using native gdrive/gdocs plugins and official gwscli."
metadata:
  version: 2.0.0
  openclaw:
    category: "content-generation"
    requires:
      bins:
        - gdrive
        - gdocs
        - gwscli
    cliHelp: "gwscli docs update_doc --help"
---

# Lesson Generator Skill

This skill guides an AI agent to initialize Google Drive folder structures, create course draft documents, and structure content so it can be parsed by the course catalog sync engine.

---

## 1. Tool Routing & Authentication

Use the official native Antigravity Workspace plugins (`gdrive`, `gdocs`) alongside the official `gwscli` binary. Do **not** use the legacy `@googleworkspace/cli` (`gws`) wrapper and do **not** scrape `gcloud auth application-default print-access-token` into `GOOGLE_WORKSPACE_CLI_TOKEN`.

| Tool | Best For | Authentication |
|---|---|---|
| **`gdrive` / `gdocs` (native plugins)** | Sandbox-safe folder search/creation, doc creation, Markdown import (`import-md`), tab creation (`create-tab`), and offset/tab inspection (`readonly`) | Built-in native OAuth cards; invoke each CLI bare (one CLI per shell command) |
| **`gwscli` (official Workspace MCP CLI)** | Structured Docs `documents.batchUpdate` (`gwscli docs update_doc`), `writeMode: "SUGGEST"` editorial reviews, and Drive MCP ops (`gwscli drive`) | Interactive local login once: `gwscli auth login docs drive`; verify with `gwscli auth status` |

> [!IMPORTANT]
> Never run `gwscli auth login` inside scripts or unattended CI/CD workflows (it requires a local browser redirect, and 20 of 101 `gwscli` tools trigger interactive `stdin` HITL prompts). Unattended sync pipelines must remain on Service Account / WIF direct REST APIs (such as `scripts/sync-docs.js`). For local multi-tab seeding from JSON, `scripts/populate-course-doc.js` is also available alongside the CLI workflow below.

```bash
# Verify official gwscli credentials (interactive terminal)
gwscli auth status
```

---

## 2. Track Folder Management

Track folders live inside the configured catalog parent folder `<PARENT_FOLDER_ID>` (supports Shared Drives). Never hardcode real Drive folder IDs in public documentation or templates.

### A. Checking for an Existing Track Folder

With native `gdrive`:

```bash
gdrive readonly search --parent-id "<PARENT_FOLDER_ID>" --name-exact "<Track Title>" --type folder --json
```

Or with official `gwscli`:

```bash
gwscli drive search_files --query "parentId = '<PARENT_FOLDER_ID>' and mimeType = 'application/vnd.google-apps.folder' and title = '<Track Title>' and trashed = false"
```

### B. Creating a Missing Track Folder

If the folder does not exist, create it inside `<PARENT_FOLDER_ID>`:

With native `gdrive`:

```bash
gdrive mutate mkdir "<Track Title>" --parent "<PARENT_FOLDER_ID>" --json
```

Or with official `gwscli`:

```bash
gwscli drive create_file --title "<Track Title>" --contentMimeType "application/vnd.google-apps.folder" --parentId "<PARENT_FOLDER_ID>"
```

*Take note of the created folder's `id` from the JSON response.*

---

## 3. Creating Google Docs inside the Track Folder

Create a blank Google Doc in standard `PAGES` layout (pass `--pageless=false` so it does not default to pageless mode), or import a local Markdown draft directly:

```bash
# Option 1: Blank Google Doc via native gdocs
gdocs mutate create --title "<Course Title> Draft" --folder "<TRACK_FOLDER_ID>" --pageless=false --json

# Option 2: Convert a local Markdown draft directly to a native Google Doc
# (If targeting a Shared Drive where --folder returns 404, create first then move with gdrive mutate mv)
gdocs mutate import-md draft.md --title "<Course Title> Draft" --pageless=false --json
gdrive mutate mv "<DOC_ID>" "<TRACK_FOLDER_ID>"
```

Or create a blank Google Doc via official `gwscli`:

```bash
gwscli drive create_file --title "<Course Title> Draft" --contentMimeType "application/vnd.google-apps.document" --parentId "<TRACK_FOLDER_ID>"
```

*Take note of the returned document `id` from the output.*

---

## 4. Structuring a 90% Course Draft

Courses can be formatted in one of two formats: **Single-Doc** (preferred/simpler) or **Multi-Tab**. Both are supported by the sync engine.

### Option A: Single-Doc (Tabless) Structure (Recommended)

In this format, all sections are in the main body of the document, separated by `HEADING_1` style headers that act as boundaries:

#### 1. Configuration Section: `# [Config]`
Must start with Heading 1 containing `# [Config]` or `[Config]`. Below it, place a table with two columns for metadata:

| Key | Value |
|---|---|
| course_id: | `agy-101` |
| title: | `Agentic Engineering 101` |
| version: | `1.0.0` |
| author: | `<Author Name>` |
| status: | `Draft` (or `Published`) |

> [!IMPORTANT]
> If `status` is set to `Draft`, the sync engine will skip parsing this course and successfully terminate without writing local files.

#### 2. Introduction Section: `# [Intro]`
Must start with Heading 1 containing `# [Intro]` or `[Intro]`. It contains:
- The course description as a normal paragraph.
- A two-column highlights table. The first column contains an icon/emoji; the second column contains a bold title followed by a line break and description.

#### 3. Module Sections: `# [01-Module Name]`
Each module starts with a Heading 1 containing `# [01-Module Name]` or `[01-Module Name]`. Content block types inside modules are:
- **Normal Paragraphs**: Styled as standard text.
- **Code Blocks**: Formatted with Courier New or Consolas font.
- **Callout Boxes**: A single-cell table with background colors:
  - Info/Tip box: Background color `#dcfce7` (light green)
  - Warning box: Background color `#fee2e2` (light red)
- **Media elements**: Link formatted like `[Slides Title](https://docs.google.com/presentation/d/...)` or `[Video Title](https://drive.google.com/file/d/...)`.
- **List Items**: Standard bullet points or numbered lists.

---

### Option B: Multi-Tab Structure

For multi-tab documents, rather than boundaries in the body, create separate Google Docs tabs:
- A tab named exactly `[Config]` containing the metadata table.
- A tab named exactly `[Intro]` containing the course description and highlights table.
- Tabs named like `[01-Module Name]` for each course module.

Create tabs using native `gdocs`:

```bash
gdocs mutate create-tab "<DOC_ID>" --title "[Config]" --json
```

Or manage tabs and insert content via official `gwscli docs update_doc`, using valid Google Docs API v1 fields (**`addDocumentTab`** — not `createTab` — and **`tabId`** — not `segmentId`; body content starts at `index: 1`):

```bash
# Add a document tab via Docs API batchUpdate
gwscli docs update_doc --documentId "<DOC_ID>" --requests '{"addDocumentTab":{"tabProperties":{"title":"[Config]"}}}'

# Insert text into a specific tab (use tabId, NOT segmentId)
gwscli docs update_doc --documentId "<DOC_ID>" --requests '{"insertText":{"text":"course_id: agy-101\ntitle: Agentic Engineering 101\n","location":{"tabId":"<TAB_ID>","index":1}}}'
```

---

## 5. Styling Fix (`#FFFFFF` + `PAGES`) & Editorial Review (`SUGGEST`)

### A. 1-Call White Background (`#FFFFFF`) + `PAGES` Mode Fix

If an imported or copied Google Doc opens in grey `PAGELESS` mode, reset it to a crisp white (`#FFFFFF`) paginated canvas in one `updateDocumentStyle` call (add `"tabId": "<TAB_ID>"` inside `updateDocumentStyle` to target a specific tab):

```bash
gwscli docs update_doc --documentId "<DOC_ID>" --requests '{"updateDocumentStyle":{"documentStyle":{"background":{"color":{"color":{"rgbColor":{"red":1,"green":1,"blue":1}}}},"documentFormat":{"documentMode":"PAGES"}},"fields":"background,documentFormat"}}'
```

### B. Non-Destructive Editorial Reviews (`writeMode: "SUGGEST"`)

When proposing edits to an existing draft for peer or instructor review, pass `--writeControl '{"writeMode":"SUGGEST"}'` so changes appear as native Google Docs suggestions rather than silent overwrites:

```bash
gwscli docs update_doc --documentId "<DOC_ID>" --writeControl '{"writeMode":"SUGGEST"}' --requests '{"replaceAllText":{"containsText":{"text":"Draft","matchCase":true},"replaceText":"Published"}}'
```
