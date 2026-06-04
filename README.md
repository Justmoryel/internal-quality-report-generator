# Internal Quality Report Generator

A web app for uploading multiple MOD QC Excel scorecards and generating Internal Quality reporting by agent/specialist.

## MVP Features

- Bulk `.xlsx` upload
- Flexible scorecard extraction by labels such as `Mods Specialist`, `Case:`, `Date of Evaluation`, `Total Points Earned`, `Total Possible Points`, and `Total Percentage`
- Missed item detection where score is less than points possible
- Editable review screen for extracted case number, agent name, and evaluation date
- Team and agent Internal Quality calculations using the QC-reviewed average method
- Dashboard KPI cards
- Agent summary, case detail, and missed item tables
- Built-in SVG charts
- Filters by date, agent, case, score range, missed-only, and perfect-only
- CSV exports

## Tech Stack

- Frontend: plain HTML/CSS/JavaScript
- Backend: Node.js HTTP server
- Excel parser: Python `openpyxl`

This MVP does not require a database. Uploaded files are processed temporarily and deleted after parsing.

## Run Locally

Install Python dependencies:

```bash
pip install -r requirements.txt
```

Start the app:

```bash
npm start
```

Open:

```text
http://localhost:4173
```

If your Python command is not `python3` or `python`, set `PYTHON_EXE`:

```bash
PYTHON_EXE=/path/to/python npm start
```

## Deploying

This app needs a backend server, so it cannot run as a static GitHub Pages site. Use a Node-capable host such as Render, Railway, Fly.io, or a VPS.

### Docker

Build:

```bash
docker build -t internal-quality-report-generator .
```

Run:

```bash
docker run -p 4173:4173 internal-quality-report-generator
```

### Render/Railway-style setup

- Build command:

```bash
pip install -r requirements.txt
```

- Start command:

```bash
npm start
```

- Environment variables:
  - `PORT`: set by the host automatically in most platforms
  - `PYTHON_EXE`: optional, only needed if Python is not available as `python3` or `python`

## GitHub Setup

From this folder:

```bash
git init
git add .
git commit -m "Initial Internal Quality Report Generator MVP"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/internal-quality-report-generator.git
git push -u origin main
```

## Current Limitations

- PDF and Excel report exports are planned next; CSV exports are implemented.
- Data is session-only in the browser.
- The parser is optimized for the current MOD scorecard layout but searches labels to tolerate row/column shifts.
