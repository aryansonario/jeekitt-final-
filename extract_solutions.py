"""
extract_solutions.py
────────────────────
Fills in missing solution_latex for questions in ALL_questions.json
by sending the original PDF + question text to Gemini.

Does NOT re-extract questions — only fetches solutions.

Usage:
    python extract_solutions.py \
        --json  output/ALL_questions.json \
        --pdfs  pdfs \
        --keys  physics_keys.txt chemistry_keys.txt maths_keys.txt \
        --out   output/ALL_questions_solved.json \
        [--subject Physics]      # optional: only process one subject
        [--threads 2]
        [--batch 5]              # questions per Gemini call

Folder structure expected under --pdfs:
    pdfs/
    ├── physics/   *.pdf
    ├── chemistry/ *.pdf
    └── maths/     *.pdf
"""

import re
import json
import time
import threading
import argparse
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor, as_completed

try:
    from google import genai
    from google.genai import types
except ImportError:
    import sys
    sys.exit("Run: pip install google-genai")

try:
    import fitz  # PyMuPDF
except ImportError:
    import sys
    sys.exit("Run: pip install pymupdf")

# ── Config ────────────────────────────────────────────────────
MODEL        = "gemini-2.5-flash"
MAX_PER_MIN  = 10
MIN_GAP_SECS = 6

SUBJECT_FOLDERS = {
    "Physics":     ["physics", "Physics"],
    "Chemistry":   ["chemistry", "Chemistry"],
    "Mathematics": ["maths", "mathematics", "Mathematics", "math"],
}

# ── Prompt ────────────────────────────────────────────────────
SOLUTION_PROMPT = """\
This is a JEE Main question paper PDF for chapter: {chapter} (Subject: {subject}).

I will give you a list of questions with their IDs and text.
Your job is to find the solution for EACH question from the solutions section of this PDF.

RULES:
- Solutions are printed at the END of the PDF after the answer key
- Match each question by its text to the correct solution in the PDF
- DO NOT generate or invent solutions — only use what is printed in the PDF
- If you cannot find a solution for a question, set solution_latex to ""
- Keep solutions concise: 4-6 steps maximum
- Use LaTeX math: $x^2$, $\\dfrac{{a}}{{b}}$, $\\sqrt{{x}}$, $\\alpha$, $\\rightarrow$ etc.
- Format each solution as:
  Step 1: ...
  Step 2: ...
  Final Answer: ...
- NEVER use \\chemfig, \\begin{{}}, \\end{{}} or any LaTeX environments

QUESTIONS:
{questions_block}

Return ONLY valid JSON, no markdown, no backticks:
{{
  "solutions": [
    {{"global_id": 1, "solution_latex": "Step 1: ...\\nStep 2: ...\\nFinal Answer: ..."}},
    {{"global_id": 2, "solution_latex": ""}}
  ]
}}
"""


# ── Rate limiter ───────────────────────────────────────────────
class RateLimiter:
    def __init__(self):
        self._lock     = threading.Lock()
        self.req_times = []

    def wait(self):
        with self._lock:
            now = time.time()
            self.req_times = [t for t in self.req_times if now - t < 60]
            if len(self.req_times) >= MAX_PER_MIN:
                wait_sec = max(0, 62 - (now - self.req_times[0]))
                if wait_sec > 0:
                    print(f"  Rate limit — waiting {wait_sec:.0f}s...")
                    time.sleep(wait_sec)
                    now = time.time()
            if self.req_times:
                since_last = time.time() - self.req_times[-1]
                if since_last < MIN_GAP_SECS:
                    time.sleep(MIN_GAP_SECS - since_last)
            self.req_times.append(time.time())


# ── Key pool ──────────────────────────────────────────────────
class KeyPool:
    def __init__(self, keys):
        self._clients = [genai.Client(api_key=k) for k in keys]
        self._rls     = [RateLimiter() for _ in keys]
        self._lock    = threading.Lock()
        self._idx     = 0
        print(f"  Keys loaded: {len(keys)}")

    def acquire(self):
        with self._lock:
            idx = self._idx % len(self._clients)
            self._idx += 1
        return self._clients[idx], self._rls[idx], idx


# ── Gemini call ───────────────────────────────────────────────
def call_gemini(key_pool, prompt, pdf_part, label):
    contents = [types.Part.from_text(text=prompt), pdf_part]
    n = len(key_pool._clients)
    for attempt in range(n * 2):
        client, rl, kidx = key_pool.acquire()
        rl.wait()
        try:
            print(f"  {label} [key{kidx}] -> Gemini... ", end="", flush=True)
            resp = client.models.generate_content(
                model    = MODEL,
                contents = contents,
                config   = types.GenerateContentConfig(max_output_tokens=4096),
            )
            if not resp.candidates:
                print("BLOCKED"); return ""
            print("OK")
            return resp.candidates[0].content.parts[0].text
        except Exception as ex:
            err = str(ex)
            wait = 65 if "429" in err else max(15, (attempt + 1) * 10)
            print(f"FAIL — {err[:80]} — wait {wait}s")
            time.sleep(wait)
    print(f"  [WARN] {label} failed after all retries")
    return ""


# ── JSON fix ──────────────────────────────────────────────────
def _fix_backslashes(raw):
    result = []
    in_str = False
    i = 0
    while i < len(raw):
        ch = raw[i]
        if ch == '"':
            in_str = not in_str
            result.append(ch); i += 1; continue
        if ch == '\\' and in_str:
            nxt = raw[i+1] if i+1 < len(raw) else ''
            if nxt in ('"', '\\', '/', 'b', 'f', 'n', 'r', 't'):
                result.append(ch); result.append(nxt); i += 2; continue
            if nxt == 'u' and i+5 < len(raw) and re.match(r'[0-9a-fA-F]{4}', raw[i+2:i+6]):
                result.append(ch); result.append(nxt); i += 2; continue
            result.append('\\\\'); i += 1; continue
        result.append(ch); i += 1
    return ''.join(result)


def _strip_environments(raw):
    """Strip LaTeX environments that break JSON parsing."""
    # Remove \text{...} keeping content
    import re as _re
    raw = _re.sub(r'[\\]+text[{]([^}]*)[}]', r'\1', raw)
    # Remove \begin{...}...\end{...}
    raw = _re.sub(r'[\\]+begin[{][^}]*[}].*?[\\]+end[{][^}]*[}]', '[structure]', raw, flags=_re.DOTALL)
    # Remove \chemfig{...}
    for _ in range(5):
        raw = _re.sub(r'[\\]+chemfig[{][^{}]*[}]', '[structure]', raw)
    # Collapse long backslash runs
    raw = _re.sub(r'(\\\\\\\\){3,}', r'\\\\\\\\n', raw)
    return raw


def parse_solutions(raw):
    raw = re.sub(r"```json\s*", "", raw)
    raw = re.sub(r"```\s*",     "", raw).strip()
    for text in [raw, _fix_backslashes(raw), _fix_backslashes(_strip_environments(raw))]:
        s = text.find("{")
        e = text.rfind("}") + 1
        if s == -1: continue
        try:
            data = json.loads(text[s:e])
            return data.get("solutions", [])
        except Exception:
            pass
    print(f"    [PARSE FAIL] preview: {raw[:300]}")
    return []


# ── Find PDF for a chapter ────────────────────────────────────
# Chapter name -> PDF stem keyword mapping for cases that don't match naturally
CHAPTER_PDF_MAP = {
    "Complex Numbers":                  "Complex Number",
    "Vectors":                          "Vector Algebra",
    "Alternating Current":              "Electromagnetic Induction",
    "Atoms and Nuclei":                 "Atomic Physics",
    "Elasticity":                       "Mechanical Properties of Solids",
    "Fluid Mechanics":                  "Mechanical Properties of Fluids",
    "Units and Measurements":           "Units and Dimensions",
    "Waves":                            "Waves and Sound",
    "Work Energy Power":                "Work Power Energy",
    "Limits Continuity Differentiability": "Limits, Continuity and Differentiability",
    "Permutation and Combination":      "Permutation Combination",
    "Trigonometry":                     "Trigonometric Ratios and Identities",
    "p Block Elements":                 "p Block Elements (Group 13 and 14)",
    "Thermodynamics (C)":               "Thermodynamics (C)",
    "Some Basic Concepts of Chemistry": "Some Basic Concepts of Chemistry",
    "Structure of Atom":                "Structure of Atom",
}


def find_pdf(pdfs_root, subject, chapter):
    """Find the PDF file matching a chapter name."""
    folders = SUBJECT_FOLDERS.get(subject, [subject.lower()])

    # Use mapped name if available
    search_name = CHAPTER_PDF_MAP.get(chapter, chapter)
    search_lower = search_name.lower()
    chapter_lower = chapter.lower()

    for folder_name in folders:
        folder = Path(pdfs_root) / folder_name
        if not folder.exists():
            continue
        for pdf in sorted(folder.glob("*.pdf")):
            stem_lower = pdf.stem.lower()
            # Exact mapped name match
            if search_lower in stem_lower:
                return str(pdf)
            # Original chapter name match
            if chapter_lower in stem_lower:
                return str(pdf)
            # Significant words match
            words = [w for w in search_lower.split() if len(w) > 3]
            if words and all(w in stem_lower for w in words[:2]):
                return str(pdf)
    return None


# ── Process one batch of questions from one PDF ───────────────
def process_batch(args):
    key_pool, pdf_path, chapter, subject, batch_qs, batch_num, total_batches = args

    # Build questions block for prompt
    lines = []
    for q in batch_qs:
        text = q.get("question_latex") or q.get("question_text") or ""
        ans  = q.get("answer", "")
        lines.append(f"[global_id={q['global_id']}] (Answer: {ans})\n{text}\n")
    questions_block = "\n".join(lines)

    prompt = SOLUTION_PROMPT.format(
        chapter=chapter,
        subject=subject,
        questions_block=questions_block,
    )

    label = f"Batch {batch_num}/{total_batches} [{chapter}]"
    pdf_bytes = Path(pdf_path).read_bytes()
    pdf_part  = types.Part.from_bytes(data=pdf_bytes, mime_type="application/pdf")

    for attempt in range(2):
        raw = call_gemini(key_pool, prompt, pdf_part, label if attempt == 0 else f"Retry {label}")
        if not raw:
            continue
        solutions = parse_solutions(raw)
        if solutions:
            return solutions
        print(f"    [RETRY] Parse failed, retrying...")

    return []


# ── Checkpoint helpers ─────────────────────────────────────────
def load_checkpoint(path):
    p = Path(path)
    if p.exists():
        data = json.loads(p.read_text(encoding="utf-8"))
        print(f"  Checkpoint loaded: {len(data)} solutions already done")
        return data   # {str(global_id): solution_latex}
    return {}


def save_checkpoint(path, done):
    Path(path).write_text(json.dumps(done, ensure_ascii=False), encoding="utf-8")


# ── Main ──────────────────────────────────────────────────────
def main():
    parser = argparse.ArgumentParser(description="Extract solutions from PDFs into ALL_questions.json")
    parser.add_argument("--json",       required=True,  help="Path to ALL_questions.json")
    parser.add_argument("--pdfs",       required=True,  help="Root folder containing physics/chemistry/maths subfolders")
    parser.add_argument("--keys",       required=True, nargs="+", help="One or more key files (e.g. physics_keys.txt)")
    parser.add_argument("--out",        required=True,  help="Output JSON path")
    parser.add_argument("--subject",    default="",     help="Only process this subject (Physics/Chemistry/Mathematics)")
    parser.add_argument("--chapter",    default="",     help="Only process this chapter")
    parser.add_argument("--batch",      default=5, type=int, help="Questions per Gemini call (default 5)")
    parser.add_argument("--threads",    default=2, type=int, help="Parallel threads (default 2)")
    parser.add_argument("--checkpoint", default="sol_checkpoint.json", help="Checkpoint file")
    args = parser.parse_args()

    # Load all keys from all key files
    all_keys = []
    for kf in args.keys:
        for line in Path(kf).read_text().splitlines():
            line = line.strip()
            if line and not line.startswith("#"):
                all_keys.append(line)
    all_keys = list(dict.fromkeys(all_keys))  # deduplicate
    if not all_keys:
        import sys; sys.exit("No keys found in key files")

    key_pool = KeyPool(all_keys)

    # Load questions
    print(f"Loading {args.json}...")
    data = json.loads(Path(args.json).read_text(encoding="utf-8"))
    questions = data["questions"]
    print(f"Total questions: {len(questions)}")

    # Filter to only empty solutions
    to_fill = [q for q in questions if not (q.get("solution_latex") or "").strip()]
    if args.subject:
        to_fill = [q for q in to_fill if q.get("subject") == args.subject]
    if args.chapter:
        to_fill = [q for q in to_fill if q.get("chapter") == args.chapter]

    print(f"Questions needing solutions: {len(to_fill)}")

    # Load checkpoint
    done = load_checkpoint(args.checkpoint)

    # Apply already-done solutions
    for q in questions:
        gid = str(q["global_id"])
        if gid in done:
            q["solution_latex"] = done[gid]

    # Filter out already checkpointed
    to_fill = [q for q in to_fill if str(q["global_id"]) not in done]
    print(f"Remaining after checkpoint: {len(to_fill)}\n")

    if not to_fill:
        print("Nothing to do — saving output.")
        Path(args.out).write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        return

    # Group by (subject, chapter)
    from collections import defaultdict
    groups = defaultdict(list)
    for q in to_fill:
        groups[(q["subject"], q["chapter"])].append(q)

    # Build work items: (chapter_group, pdf_path, batches)
    work = []
    missing_pdfs = []
    for (subject, chapter), qs in sorted(groups.items()):
        pdf_path = find_pdf(args.pdfs, subject, chapter)
        if not pdf_path:
            missing_pdfs.append(f"{subject}/{chapter}")
            print(f"  [WARN] No PDF found for {subject}/{chapter} — skipping")
            continue
        # Split into batches
        batches = [qs[i:i+args.batch] for i in range(0, len(qs), args.batch)]
        print(f"  {len(qs):>3}q  {subject}/{chapter}  ->  {pdf_path.split('/')[-1].split(chr(92))[-1]}  ({len(batches)} batches)")
        for b_idx, batch in enumerate(batches, 1):
            work.append((subject, chapter, pdf_path, batch, b_idx, len(batches)))

    if missing_pdfs:
        print(f"\n  [WARN] No PDFs found for: {missing_pdfs}")

    print(f"\nTotal batches to process: {len(work)}\n")

    ck_lock = threading.Lock()
    filled  = 0

    def do_batch(item):
        subject, chapter, pdf_path, batch_qs, b_idx, total_b = item
        result = process_batch((key_pool, pdf_path, chapter, subject, batch_qs, b_idx, total_b))
        return batch_qs, result

    with ThreadPoolExecutor(max_workers=max(1, min(args.threads, 4))) as executor:
        futures = {executor.submit(do_batch, item): item for item in work}
        for future in as_completed(futures):
            try:
                batch_qs, solutions = future.result()
            except Exception as ex:
                print(f"  [ERROR] {ex}")
                continue

            if not solutions:
                continue

            sol_map = {str(s["global_id"]): s.get("solution_latex", "") for s in solutions}

            with ck_lock:
                for q in batch_qs:
                    gid = str(q["global_id"])
                    sol = sol_map.get(gid, "")
                    q["solution_latex"] = sol
                    done[gid] = sol
                    if sol.strip():
                        filled += 1
                save_checkpoint(args.checkpoint, done)

    # Apply all done solutions back to master questions list
    done_map = {str(q["global_id"]): q for q in questions}
    # (already mutated in place above)

    print(f"\nSolutions filled: {filled}/{len(to_fill)}")

    # Save output
    Path(args.out).write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Saved to {args.out}")


if __name__ == "__main__":
    import sys, io
    if sys.platform == "win32":
        sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")
        sys.stderr = io.TextIOWrapper(sys.stderr.buffer, encoding="utf-8", errors="replace")
    main()