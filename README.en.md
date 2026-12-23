<p align="center">
  <img src="public/icons/icon.png" width="128" height="128" alt="KnowDetect app icon">
</p>

# KnowDetect

[简体中文](README.md) | **English**

An AI-powered all-subject study and wrong-question management system for K12 families. Photograph homework, questions, or import question-bank files; AI splits, recognizes, grades, and explains questions, forming a closed loop of entry → error attribution → practice → review → paper building and printing. Supports Chinese, Math, English, Science and more, for daily homework, mistake review, unit revision, and parent-guided study.

## ✨ Features

### Homework grading and question entry

- **📷 Photo homework grading**: photograph a homework or exam page; AI splits questions, grades each one, reports accuracy, and keeps only the wrong ones; review original images, then generate a correction sheet, archive wrong questions, and print.
- **📥 Multiple entry methods**: single-question photos, long-screenshot splitting, multi-question box selection, clipboard paste (Ctrl/⌘+V), text input; import from PDF, Word (.docx), Excel (.xlsx), CSV, and JSON.
- **🧩 AI question localization**: locate each question region on full-page photos or long screenshots before cropping and recognition; supports splitting one page into multiple questions, stitching multi-page questions, per-question proofreading, and adjusting regions on the original image.
- **🔍 AI recognition and explanation**: OCR the stem and student answer, produce reference answer and explanation, classify subject, tag knowledge points, and rate 1–5 star difficulty; optional manual confirmation before saving.
- **🖼️ Image handling**: detect real file format regardless of extension; supports JPG, PNG, WebP, HEIC/HEIF; handles photo orientation, crops from the original image and limits output size to keep small text and formulas clear.
- **🔁 Duplicate detection**: compare stem similarity so duplicate questions are not imported twice; record an attempt under the original question instead.
- **🎓 Grade rules**: fixed grade per account or AI-detected grade; manual selection wins, applied consistently to images, text, and batch imports.
- **🆔 Question ID**: every question has a short ID for copy and lookup; printed questions and papers include source IDs for result entry.

### Question content and explanations

- **∑ LaTeX formulas**: stems, answers, and explanations support `$...$`, `$$...$$`, `\(...\)`, `\[...\]`; switch between source and preview while editing; AI can fix malformed LaTeX.
- **🖼️ Figures**: AI redraws figures as SVG during recognition; used in detail view, printing, and papers; adjust figure scale and position, view or replace the original photo.
- **⭐ Difficulty**: AI rates 1–5 stars on import and allows manual editing; difficulty is used for paper filtering and drill selection.
- **🏷️ Knowledge tags**: knowledge point libraries by stage and subject; AI assigns tags from the matching subject library; custom tags supported, and AI can re-tag knowledge points and difficulty for a whole notebook.
- **🎬 SVG animated explanations**: AI generates step-by-step SVG animations with play/pause, scrubbing, replay, and fullscreen; text matches the UI language.
- **🔊 Voice explanations**: read steps aloud with browser speech or cloud TTS, adjustable speed; the animation waits until speech finishes.
- **📐 GeoGebra demos**: AI can generate interactive GeoGebra figures for math and physics (off by default, enable in settings).
- **🧠 Talk-through sheet**: generate a printable talk-through sheet breaking the solution into prompt cards / blank cards for oral explanation practice.

### Wrong-question notebook and review loop

- **📚 Notebook management**: filter by grade, term, subject, mastery status, knowledge point, difficulty, and paper group; batch actions, similarity comparison, and question-ID lookup.
- **🔄 Similar-question practice (bank-first)**: variant questions prefer approved bank questions matched by knowledge point, question type, and difficulty; fall back to AI generation when none match, saving quota and keeping answers controllable.
- **🎯 Difficulty-aware selection**: paper levels `easy / medium / hard / harder` map to 1–5 stars with ±1 tolerance; relax progressively by question type then subject instead of returning nothing.
- **📈 Mastery tracking**: update question and knowledge point mastery from variant practice, review sheets, and paper results; track review schedules and stages.
- **📅 Review sheets and daily review**: scheduled review sheets and a daily due list; completing a check writes question-level practice records (idempotent, no double counting) and updates mastery.
- **✍️ Drills and variants**: generate same-knowledge-point variants; drills prefer questions no harder than the source question, rotate bank exposure, and avoid duplicates.
- **🕸️ Knowledge map**: one map per subject; navigate from knowledge points to related wrong questions and statistics.
- **📊 Analytics**: counts, mastery rate, trends, and subject distribution, filterable by time range and subject.

### Question bank, paper building, and handouts

- **🗂️ Question bank**: standalone bank with manual entry, PDF batch import and splitting, pending-review queue, proofreading, knowledge point and question-type tags, and search.
- **📄 PDF bank import**: import PDF collections/exams in batches, split by page, recognize stem, options, answer and explanation; confirm manually or review in batches.
- **📝 Paper building**: select from notebooks, knowledge points, question types, mastery, or the bank; A/B parallel versions, sections by question type, per-question scores and totals.
- **🖨️ Printing and answer sheets**: export A4 papers, answer sheets, and review sheets to PDF; print filtered wrong questions with answers, explanations, knowledge tags, or original images.
- **📖 Handouts**: arrange bank or wrong questions into chapter-based handouts for printing and unit review.
- **📤 Import/export**: export wrong questions to JSON, Excel, or Word; Excel columns match the bank import template for round-trip import.
- **🧾 Background tasks**: recognition, AI generation, animation/voice, batch tagging, and paper building continue in the background after leaving the page; photo recognition results persist in Recognition Tasks.

### Administration and deployment

- **🔐 Multi-user and admin console**: registration, sign-in, user data isolation; admins can toggle registration, set daily AI quotas and concurrency, view usage/token counts, enable/disable/delete users.
- **⚙️ AI configuration**: admins choose a provider under Settings → AI Settings and set Base URL, API key, and model; saved to the config file and applied immediately. `.env` defaults are also supported. Providers include MiniMax, MiniMax Code OAuth, GLM, DeepSeek, Kimi, Qwen, StepFun, Volcengine (pay-as-you-go / Agent / Coding / Free), Anthropic, Azure OpenAI, OpenAI-compatible, and Google Gemini.
- **🔊 Voice configuration**: TTS can use browser speech or cloud providers (MiniMax, Qwen, GLM, StepFun, Volcengine, OpenAI, etc., reusing the matching provider key).
- **💾 Backup and restore**: export/import data backups in settings, including notebooks, questions, tags, practice records, papers, and preferences; credentials and AI config are excluded.
- **🔑 First-time initialization**: no fixed admin password; use the one-time link in the startup logs (or `config/setup-token`) to create the admin, then follow the setup wizard for AI and the first notebook.
- **🛡️ AI data consent**: before first AI use, users see a consent dialog listing data sent to the third-party AI provider; AI works only after consent, which can be withdrawn anytime.
- **🧭 Data and privacy**: data stays in local SQLite and config directory; this repository ships no third-party telemetry endpoint and does not send usage statistics externally by default.
- **🐞 Debug logs**: admins can enable debug mode and export JSON logs; API keys, passwords, and tokens are redacted automatically.
- **💻 Multi-platform**: Web (desktop / mobile / PWA), Docker files, desktop, fnOS, and Android packaging sources; also runs directly from Node.js source.

## 🖼️ Screenshots

| Notebook | Question entry |
| --- | --- |
| ![Notebook](doc/screenshots/en/notebook.png) | ![Question entry](doc/screenshots/en/upload.png) |

| Question detail and explanation | Paper building and printing |
| --- | --- |
| ![Question detail](doc/screenshots/en/question-detail.png) | ![Paper building](doc/screenshots/en/exam.png) |

| Animated SVG explanation | Study statistics |
| --- | --- |
| ![Animated SVG explanation](doc/screenshots/en/svg-animation.png) | ![Study statistics](doc/screenshots/en/practice-stats.png) |

More screenshots are under `doc/screenshots/`; deployment, AI setup, user guide, and FAQ docs are under `doc/` and `doc/wiki/`.

## 🚀 Quick start

### Option 1: Run from source

Requirements: Node.js 22+ (24 recommended), npm.

```bash
npm ci
npx prisma generate
cp .env.example .env        # fill AI provider settings; change NEXTAUTH_SECRET in production
npx prisma migrate deploy
npx prisma db seed
npm run build
npm start
```

Development mode:

```bash
npm run dev                 # http://localhost:3000
```

After first startup, open the initialization link in the logs (or read `setup-token` in the data directory) to create the administrator, then configure AI and create the first notebook in the wizard.

### Option 2: Docker

The repository includes `Dockerfile` and `docker-compose.yml`; build your own image:

```bash
docker build -t knowdetect .
docker run -d --name knowdetect -p 3000:3000 \
  -v "$(pwd)/data:/app/data" \
  -v "$(pwd)/config:/app/config" \
  -e NEXTAUTH_SECRET="$(openssl rand -base64 32)" \
  -e AUTH_TRUST_HOST=true \
  knowdetect
```

> Persist `data/` (SQLite database) and `config/` (app config and AI keys), and set a random `NEXTAUTH_SECRET` in production.

### Option 3: Packaging

Packaging sources for desktop, fnOS, Android, and npm are under `packaging/`; see `doc/INSTALL_PACKAGES.md`. The web app can also be added to a phone home screen as a PWA.

## ⚙️ AI and service configuration

### Web configuration (recommended)

1. Admin signs in → Settings icon → **AI Settings**.
2. Choose a provider, fill Base URL, API key (or use MiniMax Code web login), and model.
3. Click **Test connection**, then save. The config is written to `config/app-config.json` (or `CONFIG_DIR`) and takes effect immediately.
4. Configure voice/TTS provider on the same page; per-user preferences are stored separately.

### Environment variables (`.env`)

See `.env.example` for the full list. Main ones:

| Variable | Description |
| --- | --- |
| `DATABASE_URL` | SQLite database URL, default `file:./dev.db` |
| `NEXTAUTH_SECRET` | Session encryption secret; change to a random value in production |
| `AUTH_TRUST_HOST` | Set `true` in Docker/PaaS to infer URL from request headers |
| `CONFIG_DIR` | Directory for `app-config.json`, default `./config` |
| `AI_PROVIDER` | AI provider: `minimax`, `glm`, `deepseek`, `kimi`, `qwen`, `stepfun`, `volcengine*`, `anthropic`, `azure`, `openai`, `gemini`, `minimax-code`, etc. |
| `*_API_KEY` / `*_BASE_URL` / `*_MODEL` | Provider key, base URL, and model; blank uses defaults |
| `TTS_MODE` | `browser` (default) or a cloud TTS provider |
| `ALLOW_REGISTRATION` | Allow new user registration, default `false` |
| `AI_DAILY_LIMIT` / `AI_CONCURRENCY_LIMIT` | Daily AI limit per user / per-model concurrency |
| `TELEMETRY_DISABLED` | Set `true` to force-disable all telemetry and forwarding |
| `LOG_LEVEL` / `DEBUG_DB` | Log level / SQL debug logging |

Settings saved in the web UI take precedence over environment variables.

## 🧪 Development and tests

```bash
npx tsc --noEmit            # TypeScript type check
npm run test:unit           # unit tests
npm run test:integration    # integration tests
npm run test:review         # review/grading regression tests
npm run lint                # ESLint
npm run test:e2e            # Playwright E2E
npm run knip                # unused files/exports check
```

## 🔧 Stack

- Framework: Next.js (App Router) + React + TypeScript
- UI: Tailwind CSS + Radix UI
- Database: Prisma + SQLite
- Auth: NextAuth
- Tests: Vitest (unit / integration), Playwright (E2E)
- Deployment: Node.js, Docker, desktop / fnOS / Android packaging sources

## 📚 More docs

- `doc/wiki/`: quick start, deployment, AI configuration, user guide, practice and exams, settings and users, backup and restore, FAQ
- `doc/QUESTION_FORMAT.md`: question JSON format
- `doc/MARKDOWN_GUIDE.md`: Markdown and formulas
- `doc/HTTPS_SETUP.md`: HTTPS, camera, and screen capture setup
- `doc/INSTALL_PACKAGES.md`: desktop, fnOS, Android, npm packaging
- `doc/PRIVACY.md`, `doc/EULA.md`: privacy and usage agreement
- `doc/BACKGROUND_TASKS.md`, `doc/TABLE_RECOGNITION.md`: background tasks and table recognition

## 🤖 Install/update with WorkBuddy or an AI agent

- First install: `npm run agent:install` (install deps, generate Prisma, migrate DB, build; keeps `data/` and `config/`)
- Update: `git pull --ff-only`, then `npm run agent:update` (keeps `data/` database and `config/` AI settings)
- Fresh installs create a default admin: username `admin` / password `admin` (login accepts email or username); the first login must change the password, then enters `/onboarding` for name, stage, grade/semester, curriculum scope (built-in outline only for Grade 4 first semester), and at least one notebook
- If WorkBuddy is installed and signed in on the same machine, onboarding detects its bundled `codebuddy` CLI (e.g. `C:\Program Files\WorkBuddy\resources\app.asar.unpacked\cli\bin\codebuddy`, including `versions\<version>` layouts; run with local Node) and can use WorkBuddy built-in models/credits with no API key; it can also be selected under Settings → AI as `WorkBuddy CLI (local)`. The KnowDetect server must run on the same machine as the WorkBuddy desktop app

## 📄 License and attribution

This project is derived from an MIT-licensed open-source wrong-question notebook project. Original copyright notices and the full MIT license text are retained in [LICENSE](LICENSE). This project remains MIT-licensed; retain the notices in LICENSE when redistributing.
