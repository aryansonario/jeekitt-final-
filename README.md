JEE TOOLS 


A question bank web app for JEE prep, built from a pipeline I made to extract questions out of chapter-wise PDFs and turn them into something actually usable.

Live: 
## Why I made this

JEE prep material is basically hundreds of PDFs — Physics, Chemistry, Maths, chapter by chapter, with math equations and diagrams everywhere. Practicing means constantly scrolling through PDFs with no way to filter by subject or chapter. I wanted one clean place to just practice questions instead.

## How it works

Two parts — the extraction pipeline and the frontend.

**Extraction pipeline (Python)**
I had around 85-90 PDFs across Physics, Chemistry, and Maths in MathonGo format. PyMuPDF pulls the raw text and layout from each PDF, then I run it through the Gemini API to structure everything — question text, LaTeX math, options, answers, and any images. Requests are batched, and I built a KeyPool system to rotate across multiple API keys so I don't hit rate limits. The pipeline also checkpoints itself (`batch_state.json`) so if it crashes or gets rate limited halfway through, it picks up right where it left off instead of starting over. There's also a JSON repair step since LaTeX backslashes kept breaking the JSON output, and a separate `fix.py` script to correct questions that got misclassified into the wrong subject or chapter.

**Frontend (vanilla HTML/CSS/JS)**
Just renders everything cleanly with KaTeX handling the math rendering so equations actually look right instead of raw text. Tailwind CDN for styling, hosted on GitHub Pages, no build step.

## Features

- ~85-90 PDFs processed across all three subjects
- Proper LaTeX rendering for every question
- Filter by subject and chapter
- Answers and options extracted alongside each question
- Images/diagrams preserved from the original PDFs
- Pipeline survives crashes and rate limits without losing progress

## Built with

Python, PyMuPDF, Gemini API for the pipeline. HTML/CSS/JS, Tailwind CDN, KaTeX for the frontend. Hosted on GitHub Pages.

## The hard part

Honestly the pipeline was the real challenge here, not the frontend. Getting consistent structured data out of messy, math-heavy PDFs took a lot of trial and error — especially the LaTeX escaping issues and making sure the pipeline wouldn't lose hours of progress if it got rate limited midway.

## What's next

- Support more question bank formats beyond MathonGo PDFs
- Bookmarks / attempt history for users
- Search across the whole question bank
