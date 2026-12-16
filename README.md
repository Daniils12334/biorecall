# BioRecall

Fast, minimalist, 100% offline desktop active-recall and quiz application built with Electron, Vanilla JavaScript (ES6+), Marked.js, and KaTeX.

## Features

- **Local-First & Zero Latency:** Study decks are standalone JSON files in `/decks/` with live filesystem watching. User progress is stored separately in `/user_data/progress.json` with atomic writes.
- **Question Types:**
  - `open` — Active-recall flashcards with an optional scratchpad.
  - `mcq` — Single-choice multiple-choice questions.
  - `checkbox` — Multi-select questions with exact-match grading and visual diffing (correct, wrong, missed).
- **Rich Scientific Rendering:** Offline Markdown (`marked`) + LaTeX math and chemical formulas (`katex` + `mhchem`).
- **Quick Paste & JSON Sanitizer:** Paste raw LLM-generated JSON directly into the app—automatically strips Markdown fences, removes trailing commas, and escapes single-backslash LaTeX commands.
- **Secure Asset Loading:** Local study diagrams are served via a sandboxed custom protocol (`biorecall-asset://`) with a zoomable/pannable fullscreen lightbox (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`).
- **LV / EN Interface:** Instant language toggle in the top bar.

## Keyboard Shortcuts

| Context | Key | Action |
|---|---|---|
| Home | `Enter` | Start quiz session |
| MCQ | `1`–`9` | Submit option |
| Checkbox | `1`–`9` | Toggle option |
| Checkbox | `Enter` / `Space` | Check selected answers |
| Open Card | `Space` / `Enter` | Reveal answer (`Ctrl+Enter` from scratchpad) |
| Revealed | `A` / `1` | Mark as **Again** (re-queues card) |
| Revealed | `D` / `2` | Mark as **Got it** |
| Revealed | `M` | Mark as **Mastered** immediately |
| Revealed | `Enter` | Accept suggested grade |
| Revealed | `I` | Toggle fullscreen image lightbox |
| Quiz / Modal | `Esc` | Exit to Home / Close modal |

## Deck JSON Schema

Place `.json` files inside `decks/` and images inside `decks/assets/<deck_id>/`:

```json
{
  "deck_id": "mikrobiol_lekcija6",
  "subject": "Mikrobioloģija",
  "title": "6. lekcija: Baktēriju sistemātika un arheji",
  "questions": [
    {
      "id": "mb6_001",
      "type": "open",
      "tags": ["arheji", "metabolisms"],
      "question": "Kāds proteīns ļauj *Halobacterium salinarum* iegūt enerģiju no gaismas?",
      "options": [],
      "answer": "**Bakteriorodopsīns** — gaismas atkarīgs protonu sūknis.",
      "explanation": "Sūknē $\\text{H}^+$ ārpus šūnas, darbinot ATP sintāzi.",
      "image": "assets/mikrobiol_lekcija6/halobacterium.png",
      "difficulty": 2
    },
    {
      "id": "mb6_002",
      "type": "checkbox",
      "tags": ["arheji"],
      "question": "Kuras pazīmes raksturīgas arhejiem?",
      "options": [
        "Ētera saites lipīdos",
        "Peptidoglikāns ar NAM",
        "Translācija sākas ar metionīnu"
      ],
      "answer": [
        "Ētera saites lipīdos",
        "Translācija sākas ar metionīnu"
      ],
      "explanation": "Arhejiem nav peptidoglikāna ar murāmskābi.",
      "image": null,
      "difficulty": 2
    }
  ]
}
```
#SHOWCASE

<p align="center">
  <img src="showcase/main.png" alt="Main" width="800"><br><br>
  <img src="showcase/answer.png" alt="Answer" width="800"><br><br>
  <img src="showcase/checkbox.png" alt="Checkbox" width="800"><br><br>
  <img src="showcase/mq.png" alt="MQ" width="800">
</p>

