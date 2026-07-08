"""
JEE PYQ Extraction Pipeline  (PCM Edition)
--------------------------------------------
Output structure:
  output/
  ├── Physics/
  │   ├── images/              ← all physics images, chapter-prefixed
  │   ├── Gravitation/         ← per-chapter batches + checkpoint
  │   ├── Waves/
  │   └── Physics_questions.json
  ├── Chemistry/
  │   ├── images/
  │   ├── Biomolecules/
  │   └── Chemistry_questions.json
  ├── Mathematics/
  │   ├── images/
  │   ├── Calculus/
  │   └── Mathematics_questions.json
  └── ALL_questions.json

Flow:
  PDF → Pass 1 (count questions) → Pass 2 (extract batches) → validate → save
  After all PDFs → merge per-subject → merge ALL

Changes vs previous version:
  - NEW: output goes into output/Physics/, output/Chemistry/, output/Mathematics/
  - NEW: images are chapter-prefixed (chaptername__001.png) to avoid collisions
  - NEW: per-subject *_questions.json files
  - NEW: CHAPTER_SUBJECT expanded with all chapters from old ALL_questions.json
  - NEW: FILENAME_KEYWORDS expanded (ionic equilibrium, practical chemistry, etc.)
  - KEPT: key rotation, threading, rate limiter, checkpoint/resume, all bug fixes

Dependencies:
    pip install pymupdf google-genai

Usage:
    # Single PDF
    python jee_pipeline.py --pdf "Gravitation.pdf" --keys keys.txt

    # Full folder, 2 threads, key rotation
    python jee_pipeline.py --folder pdfs --keys keys.txt --threads 2
"""

import re
import json
import time
import shutil
import argparse
import threading
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor, as_completed

import fitz
from google import genai
from google.genai import types


# ── Config ────────────────────────────────────────────────────
MODEL           = "gemini-2.5-flash-lite"
QUESTIONS_BATCH = 8
MAX_DAILY       = 480
MIN_GAP_SECS    = 8
MAX_PER_MIN     = 10

SUBJECTS = ("Physics", "Chemistry", "Mathematics")


# ── Chapter → Subject ─────────────────────────────────────────
CHAPTER_SUBJECT = {
    # Physics
    "Alternating Current":                              "Physics",
    "Center of Mass Momentum and Collision":            "Physics",
    "Dual Nature of Matter":                            "Physics",
    "Electrostatics":                                   "Physics",
    "Electric Charges and Fields":                      "Physics",
    "Gravitation":                                      "Physics",
    "Kinetic Theory of Gases":                          "Physics",
    "Laws of Motion":                                   "Physics",
    "Magnetic Effects of Current":                      "Physics",
    "Magnetic Properties of Matter":                    "Physics",
    "Waves":                                            "Physics",
    "Ray Optics":                                       "Physics",
    "Wave Optics":                                      "Physics",
    "Modern Physics":                                   "Physics",
    "Atoms and Nuclei":                                 "Physics",
    "Semiconductors":                                   "Physics",
    "Thermodynamics":                                   "Physics",
    "Rotational Motion":                                "Physics",
    "Fluid Mechanics":                                  "Physics",
    "Work Energy Power":                                "Physics",
    "Units and Measurements":                           "Physics",
    "Current Electricity":                              "Physics",
    "Electromagnetic Waves":                            "Physics",
    "Communication Systems":                            "Physics",
    "Experimental Physics":                             "Physics",
    "Elasticity":                                       "Physics",
    "Mechanical Properties of Solids":                  "Physics",
    "Mathematics in Physics":                           "Physics",
    # Chemistry
    "d and f Block Elements":                           "Chemistry",
    "Aldehydes and Ketones":                            "Chemistry",
    "Carboxylic Acids":                                 "Chemistry",
    "Carboxylic Acid Derivatives":                      "Chemistry",
    "Coordination Compounds":                           "Chemistry",
    "Chemical Bonding":                                 "Chemistry",
    "Chemical Bonding and Molecular Structure":         "Chemistry",
    "Haloalkanes and Haloarenes":                       "Chemistry",
    "Alcohols Phenols and Ethers":                      "Chemistry",
    "Amines":                                           "Chemistry",
    "p Block Elements":                                 "Chemistry",
    "s Block Elements":                                 "Chemistry",
    "Hydrogen":                                         "Chemistry",
    "Solutions":                                        "Chemistry",
    "Electrochemistry":                                 "Chemistry",
    "Chemical Kinetics":                                "Chemistry",
    "Solid State":                                      "Chemistry",
    "Polymers":                                         "Chemistry",
    "Biomolecules":                                     "Chemistry",
    "Environmental Chemistry":                          "Chemistry",
    "Surface Chemistry":                                "Chemistry",
    "Thermochemistry":                                  "Chemistry",
    "Equilibrium":                                      "Chemistry",
    "Chemical Equilibrium":                             "Chemistry",
    "Ionic Equilibrium":                                "Chemistry",
    "Redox Reactions":                                  "Chemistry",
    "Nuclear Chemistry":                                "Chemistry",
    "Hydrocarbons":                                     "Chemistry",
    "Classification of Elements and Periodicity in Properties": "Chemistry",
    "Practical Chemistry":                              "Chemistry",
    "General Organic Chemistry":                        "Chemistry",
    "Mole Concept":                                     "Chemistry",
    "Atomic Structure":                                 "Chemistry",
    "Gaseous State":                                    "Chemistry",
    # Mathematics
    "Calculus":                                         "Mathematics",
    "Algebra":                                          "Mathematics",
    "Trigonometry":                                     "Mathematics",
    "Coordinate Geometry":                              "Mathematics",
    "Vectors":                                          "Mathematics",
    "Probability":                                      "Mathematics",
    "Statistics":                                       "Mathematics",
    "Matrices":                                         "Mathematics",
    "Determinants":                                     "Mathematics",
    "Complex Numbers":                                  "Mathematics",
    "Permutation and Combination":                      "Mathematics",
    "Binomial Theorem":                                 "Mathematics",
    "Sequences and Series":                             "Mathematics",
    "Limits Continuity Differentiability":              "Mathematics",
    "Application of Derivatives":                       "Mathematics",
    "Integral Calculus":                                "Mathematics",
    "Differential Equations":                           "Mathematics",
    "3D Geometry":                                      "Mathematics",
    "Sets Relations Functions":                         "Mathematics",
    "Mathematical Reasoning":                           "Mathematics",
    "Mathematical Induction":                           "Mathematics",
}

FILENAME_KEYWORDS = {
    "area under":    "Area Under Curves",
    "basic of math": "Basic of Mathematics",
    "circle":        "Circle",
    "definite integ":"Definite Integration",
    "differentiat":  "Differentiation",
    "ellipse":       "Ellipse",
    "function":      "Functions",
    "hyperbola":     "Hyperbola",
    "indefinite":    "Indefinite Integration",
    "parabola":      "Parabola",
    "quadratic":     "Quadratic Equation",
    "sets and":      "Sets and Relations",
    "straight line": "Straight Lines",
    "3d geometry":   "Three Dimensional Geometry",
    "three dimen":   "Three Dimensional Geometry",
    "alternating":           "Alternating Current",
    "center of mass":        "Center of Mass Momentum and Collision",
    "collision":             "Center of Mass Momentum and Collision",
    "dual nature":           "Dual Nature of Matter",
    "electrostat":           "Electrostatics",
    "electric charge":       "Electric Charges and Fields",
    "gravitation":           "Gravitation",
    "kinetic theory":        "Kinetic Theory of Gases",
    "laws of motion":        "Laws of Motion",
    "magnetic effect":       "Magnetic Effects of Current",
    "magnetic prop":         "Magnetic Properties of Matter",
    "ray optic":             "Ray Optics",
    "wave optic":            "Wave Optics",
    "modern physic":         "Modern Physics",
    "atomic physic":         "Atoms and Nuclei",
    "atoms and nuclei":      "Atoms and Nuclei",
    "some basic concepts of chemistry": "Some Basic Concepts of Chemistry",
    "some basic concept":               "Some Basic Concepts of Chemistry",
    "structure of atom":                "Structure of Atom",
    "atom":                  "Atoms and Nuclei",
    "nuclei":                "Atoms and Nuclei",
    "nuclear":               "Atoms and Nuclei",
    "semiconductor":         "Semiconductors",
    "thermodynamics (c)":    "Thermodynamics (C)",
    "thermodynamics (":      "Thermodynamics (C)",
    "thermodynamic":         "Thermodynamics",
    "rotation":              "Rotational Motion",
    "fluid":                 "Fluid Mechanics",
    "work energy":           "Work Energy Power",
    "current electr":        "Current Electricity",
    "electromagnetic wave":  "Electromagnetic Waves",
    "experimental physic":   "Experimental Physics",
    "experimental":          "Experimental Physics",
    "capacitance":           "Electrostatics",
    "electric potential":    "Electrostatics",
    "current loop":          "Magnetic Effects of Current",
    "biot":                  "Magnetic Effects of Current",
    "ampere":                "Magnetic Effects of Current",
    "faraday":               "Alternating Current",
    "lenz":                  "Alternating Current",
    "em wave":               "Electromagnetic Waves",
    "em induction":          "Alternating Current",
    "photoelectric effect":  "Dual Nature of Matter",
    "matter wave":           "Dual Nature of Matter",
    "bohr":                  "Atoms and Nuclei",
    "radioactiv":            "Atoms and Nuclei",
    "p-n junction":          "Semiconductors",
    "logic gate":            "Semiconductors",
    "transistor":            "Semiconductors",
    "diode":                 "Semiconductors",
    "centre of mass":        "Center of Mass Momentum and Collision",
    "mathematics in physics": "Units and Measurements",
    "math in physics":        "Units and Measurements",
    "mechanical prop of solid": "Elasticity",
    "mechanical properties of solid": "Elasticity",
    "elasticity":             "Elasticity",
    "stress":                 "Elasticity",
    "strain":                 "Elasticity",
    "units and dimension":    "Units and Measurements",
    "unit and dimension":     "Units and Measurements",
    "motion in two":          "Laws of Motion",
    "motion in one":          "Laws of Motion",
    "motion in":              "Laws of Motion",
    "dimensions":             "Units and Measurements",
    "work power energy":      "Work Energy Power",
    "work power":             "Work Energy Power",
    "oscillation":            "Waves",
    "simple harmonic":        "Waves",
    "motion in one":          "Laws of Motion",
    "motion in two":          "Laws of Motion",
    "projectile":             "Laws of Motion",
    "thermal prop":           "Thermodynamics",
    "heat transfer":          "Thermodynamics",
    "conduction":             "Thermodynamics",
    "communication":         "Communication Systems",
    "capacitance":           "Electrostatics",
    "electrostatic":         "Electrostatics",
    "motion in":             "Laws of Motion",
    "newton":                "Laws of Motion",
    "optic":                 "Ray Optics",
    "oscillation":           "Waves",
    "simple harmonic":       "Waves",
    "wave":                  "Waves",
    "heat":                  "Thermodynamics",
    "thermal":               "Thermodynamics",
    "photoelectric":         "Dual Nature of Matter",
    "emission":              "Dual Nature of Matter",
    "magnetism":             "Magnetic Effects of Current",
    "electromagnetic induct":"Alternating Current",
    "induction":             "Alternating Current",
    # Chemistry
    "d and f":               "d and f Block Elements",
    "d_and_f":               "d and f Block Elements",
    "aldehyde":              "Aldehydes and Ketones",
    "ketone":                "Aldehydes and Ketones",
    "coordination":          "Coordination Compounds",
    "chemical bond":         "Chemical Bonding and Molecular Structure",
    "haloalkane":            "Haloalkanes and Haloarenes",
    "haloarene":             "Haloalkanes and Haloarenes",
    "alcohol":               "Alcohols Phenols and Ethers",
    "phenol":                "Alcohols Phenols and Ethers",
    "amine":                 "Amines",
    "carboxylic acid deriv": "Carboxylic Acid Derivatives",
    "carboxylic":            "Carboxylic Acids",
    "p block":               "p Block Elements",
    "p_block":               "p Block Elements",
    "s block":               "s Block Elements",
    "s_block":               "s Block Elements",
    "solution":              "Solutions",
    "electrochemi":          "Electrochemistry",
    "chemical kinet":        "Chemical Kinetics",
    "solid state":           "Solid State",
    "polymer":               "Polymers",
    "biomolecule":           "Biomolecules",
    "surface chemi":         "Surface Chemistry",
    "thermochemi":           "Thermochemistry",
    "ionic equilib":         "Ionic Equilibrium",
    "chemical equilib":      "Chemical Equilibrium",
    "equilibrium":           "Equilibrium",
    "hydrocarbon":           "Hydrocarbons",
    "classification of elem":"Classification of Elements and Periodicity in Properties",
    "periodicity":           "Classification of Elements and Periodicity in Properties",
    "practical chem":        "Practical Chemistry",
    "general organic":       "General Organic Chemistry",
    "mole concept":          "Mole Concept",
    "atomic structure":      "Atomic Structure",
    "gaseous state":         "Gaseous State",
    "redox":                 "Redox Reactions",
    "hydrogen":              "Hydrogen",
    "biomol":                "Biomolecules",
    "environ":               "Environmental Chemistry",
    # Mathematics
    "calculus":              "Calculus",
    "trigonometr":           "Trigonometry",
    "coordinate geom":       "Coordinate Geometry",
    "vector":                "Vectors",
    "probabilit":            "Probability",
    "statistic":             "Statistics",
    "matric":                "Matrices",
    "determinant":           "Determinants",
    "complex number":        "Complex Numbers",
    "permutation":           "Permutation and Combination",
    "binomial":              "Binomial Theorem",
    "sequence":              "Sequences and Series",
    "limit":                 "Limits Continuity Differentiability",
    "continuity":            "Limits Continuity Differentiability",
    "application of deriv":  "Application of Derivatives",
    "integral":              "Integral Calculus",
    "differential eq":       "Differential Equations",
    "3d geom":               "3D Geometry",
    "sets relation":         "Sets Relations Functions",
    "algebra":               "Algebra",
}


def guess_chapter(pdf_stem: str) -> str:
    name = pdf_stem.lower()
    for kw, chapter in FILENAME_KEYWORDS.items():
        if kw in name:
            return chapter
    return ""


def get_subject(chapter: str, override: str = "") -> str:
    if override:
        return override
    if chapter in CHAPTER_SUBJECT:
        return CHAPTER_SUBJECT[chapter]
    for key, subj in CHAPTER_SUBJECT.items():
        if key.lower() == chapter.lower():
            return subj
    for key, subj in CHAPTER_SUBJECT.items():
        if key.lower() in chapter.lower() or chapter.lower() in key.lower():
            return subj
    return "Physics"


def safe_prefix(chapter: str) -> str:
    name = re.sub(r"[^\w\s]", "", chapter)
    name = re.sub(r"\s+", "_", name.strip().lower())
    return name[:28]


# ── Prompts ───────────────────────────────────────────────────
COUNT_PROMPT = """\
This is a JEE Main question paper PDF for chapter: {chapter}.

Your ONLY job is to count the total number of questions in this PDF.
Ignore: watermarks, page numbers, MathonGo logo, solution pages, answer keys.
Count only actual questions (MCQ and Numerical type).

Return ONLY this JSON, nothing else:
{{"total_questions": <number>}}
"""

EXTRACT_PROMPT = """\
This is a JEE Main question paper PDF for chapter: {chapter} (Subject: {subject}).

Extract ONLY questions numbered {start} to {end} (inclusive) from this PDF.
Do NOT extract any other questions outside this range.

LATEX RULES:
- All math in $ signs: H2SO4 -> $H_2SO_4$, Fe3+ -> $Fe^{{3+}}$, MnO4- -> $MnO_4^-$
- Arrows: -> becomes $\\rightarrow$
- Fractions: $\\dfrac{{num}}{{den}}$
- Roots: $\\sqrt{{x}}$
- Greek: alpha->$\\alpha$, beta->$\\beta$, pi->$\\pi$, lambda->$\\lambda$, omega->$\\omega$
- Chemical equations: $\\ce{{H2 + O2 -> H2O}}$
- Electron configs: [Ar]3d5 -> $[Ar]3d^5$
- NEVER use \\textbf{{}} or \\textit{{}}

LINE BREAKS:
- For match-the-following, list-based, statement-based questions use \\n between lines
- Example: "List I\\nA. Rosenmund Reduction\\nB. Etard Reaction\\nList II\\nI. RCHO\\nII. ArCHO"

ANSWER KEY:
- The answer key is at the end of the PDF (e.g. "1.(A) 2.(B) 3.(C)")
- You MUST use it to fill the "answer" field for every question in this batch

**IMPORTANT: Leave solution_latex as EMPTY STRING "" — write NO solution, NO steps, NO explanation.**

TYPES:
- MCQ: 4 options A B C D
- Numerical: blank ___ to fill, no options, type = "Numerical"

Return ONLY valid JSON (no markdown, no backticks):
{{
  "questions": [
    {{
      "id": {start},
      "exam_tag": "JEE Main 2026 (21 January Shift 2)",
      "chapter": "{chapter}",
      "subject": "{subject}",
      "type": "MCQ",
      "question_text": "plain text version",
      "question_latex": "latex version with $math$ and \\n for line breaks",
      "options": [
        {{"label": "A", "text": "plain", "latex": "with $math$"}},
        {{"label": "B", "text": "plain", "latex": "with $math$"}},
        {{"label": "C", "text": "plain", "latex": "with $math$"}},
        {{"label": "D", "text": "plain", "latex": "with $math$"}}
      ],
      "answer": "B",
      "answer_latex": "$math$",
      "solution_latex": "",
      "has_image": false,
      "image_description": "",
      "difficulty": "medium",
      "topics": ["topic"]
    }}
  ]
}}
"""

# ── Multi-chapter PDF prompts ─────────────────────────────────────────────────

TOC_PROMPT = """\
This PDF contains multiple chapters of JEE questions.

Look at the Table of Contents / Index page (usually page 2-3).
For EACH chapter listed, find:
1. Chapter name (exactly as written)
2. Page number where questions START
3. Page number where questions END (= start of next chapter - 1)
4. The answer key page range
5. The solutions page range

Also identify:
- answer_key_start: page where answer keys begin
- answer_key_end: page where answer keys end
- solutions_start: page where detailed solutions begin
- solutions_end: last page of PDF

Return ONLY this JSON, nothing else:
{
  "subject": "Mathematics",
  "answer_key_start": 67,
  "answer_key_end": 68,
  "solutions_start": 69,
  "solutions_end": 193,
  "chapters": [
    {
      "name": "Quadratic Equation",
      "q_start_page": 5,
      "q_end_page": 8
    }
  ]
}
"""

MULTI_COUNT_PROMPT = """\
This is a JEE Main question bank PDF.
Chapter: {chapter}
Questions are on pages {q_start} to {q_end} of this PDF.

Count ONLY the questions in the chapter "{chapter}" on those pages.
Ignore: watermarks, MathonGo branding, answer keys, solutions, other chapters.

Return ONLY this JSON:
{{"total_questions": <number>}}
"""

MULTI_EXTRACT_PROMPT = """\
This is a JEE Main question bank PDF.
Chapter: {chapter} (Subject: {subject})

QUESTION PAGES: {q_start} to {q_end}
ANSWER KEY PAGES: {ak_start} to {ak_end}
SOLUTION PAGES: {sol_start} to {sol_end}

Extract ONLY questions {start} to {end} from the chapter "{chapter}".
The questions are numbered Q1, Q2, Q3... within this chapter only.

ANSWER FORMAT in this PDF:
- MCQ answers appear as (1) (2) (3) (4) in the answer key
  → Convert: (1)=A, (2)=B, (3)=C, (4)=D
- Numerical answers appear as raw numbers e.g. (117) or (474)
  → Use the number directly as the answer

SOLUTION MATCHING:
- Find the solution for each question in the solutions section (pages {sol_start}-{sol_end})
- Solutions are labelled Q1. Q2. etc. under the chapter name
- Leave solution_latex as empty string "" — do NOT write any solution

LATEX RULES:
- All math in $ signs: x^2 -> $x^2$, sqrt(x) -> $\\sqrt{{x}}$
- Fractions: $\\dfrac{{num}}{{den}}$
- Greek: alpha->$\\alpha$, beta->$\\beta$, pi->$\\pi$, theta->$\\theta$, omega->$\\omega$
- Vectors: $\\vec{{v}}$, $\\hat{{i}}$
- Integrals: $\\int_{{a}}^{{b}}$
- NEVER use \\textbf{{}} or \\textit{{}}

LINE BREAKS:
- Use \n between lines in match-the-following or list questions

Return ONLY valid JSON (no markdown, no backticks):
{{
  "questions": [
    {{
      "id": {start},
      "exam_tag": "JEE Main 2025 January",
      "chapter": "{chapter}",
      "subject": "{subject}",
      "type": "MCQ",
      "question_text": "plain text",
      "question_latex": "with $math$",
      "options": [
        {{"label": "A", "text": "plain", "latex": "$math$"}},
        {{"label": "B", "text": "plain", "latex": "$math$"}},
        {{"label": "C", "text": "plain", "latex": "$math$"}},
        {{"label": "D", "text": "plain", "latex": "$math$"}}
      ],
      "answer": "B",
      "answer_latex": "$math$",
      "solution_latex": "",
      "has_image": false,
      "image_description": "",
      "difficulty": "medium",
      "topics": ["topic"]
    }}
  ]
}}
"""



# ── Utilities ─────────────────────────────────────────────────
def write_json(path: Path, data: dict) -> None:
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")


def read_json(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def clean_latex(text: str) -> str:
    if not text:
        return text
    text = re.sub(r"\\textbf\{([^}]+)\}", r"\1", text)
    text = re.sub(r"\\textit\{([^}]+)\}", r"\1", text)
    text = re.sub(r"\\text\{([^}]+)\}",   r"\1", text)
    text = re.sub(r"\\bold\{([^}]+)\}",   r"\1", text)
    return text


def _fix_json_backslashes(raw: str) -> str:
    """
    Fix LaTeX backslash sequences inside JSON strings.
    Only truly valid JSON escapes kept: backslash + " / b f n r t uXXXX
    Everything else (LaTeX: mu vec unit upsilon etc.) gets doubled.
    """
    import re as _re
    result = []
    in_str = False
    i = 0
    while i < len(raw):
        ch = raw[i]
        if ch == '"':
            in_str = not in_str
            result.append(ch)
            i += 1
            continue
        if ch == '\\' and in_str:
            nxt = raw[i+1] if i+1 < len(raw) else ''
            if nxt in ('"', '\\', '/', 'b', 'f', 'n', 'r', 't'):
                result.append(ch); result.append(nxt); i += 2; continue
            if nxt == 'u' and i+5 < len(raw) and _re.match(r'[0-9a-fA-F]{4}', raw[i+2:i+6]):
                result.append(ch); result.append(nxt); i += 2; continue
            result.append('\\\\'); i += 1; continue
        result.append(ch)
        i += 1
    return ''.join(result)
def parse_response(raw: str) -> list:
    raw = re.sub(r"```json\s*", "", raw)
    raw = re.sub(r"```\s*",     "", raw)
    raw = raw.strip()

    def try_parse(text: str) -> list:
        def extract_qs(parsed):
            """Handle both {"questions":[...]} and raw [...] from Gemini."""
            if isinstance(parsed, list):
                return parsed  # Gemini returned raw array
            if isinstance(parsed, dict):
                return parsed.get("questions", [])
            return []

        # Attempt 1: straight parse
        try:
            return extract_qs(json.loads(text))
        except json.JSONDecodeError:
            pass
        # Attempt 2: fix bad LaTeX backslashes then parse
        try:
            return extract_qs(json.loads(_fix_json_backslashes(text)))
        except json.JSONDecodeError:
            pass
        return []

    result = try_parse(raw)
    if result:
        return result

    # Try extracting JSON object or array
    s_obj = raw.find("{")
    e_obj = raw.rfind("}") + 1
    if s_obj != -1 and e_obj > s_obj:
        result = try_parse(raw[s_obj:e_obj])
        if result:
            return result

    # Try raw array fallback
    s_arr = raw.find("[")
    e_arr = raw.rfind("]") + 1
    if s_arr != -1 and e_arr > s_arr:
        result = try_parse(raw[s_arr:e_arr])
        if result:
            return result

    preview = raw[:1200].replace("\n", " ")
    print(f"    [PARSE FAIL] Could not parse JSON. Preview:\n    {preview}")
    # Save full response to debug file so we can inspect it
    try:
        import tempfile, os
        debug_path = Path(tempfile.gettempdir()) / "jee_parse_fail_debug.txt"
        debug_path.write_text(raw, encoding="utf-8", errors="replace")
        print(f"    [DEBUG] Full response saved to: {debug_path}")
    except Exception:
        pass
    return []


def parse_count_response(raw: str) -> int:
    raw = re.sub(r"```json\s*", "", raw)
    raw = re.sub(r"```\s*",     "", raw)
    raw = raw.strip()
    try:
        return int(json.loads(raw).get("total_questions", 0))
    except Exception:
        m = re.search(r'"total_questions"\s*:\s*(\d+)', raw)
        if m:
            return int(m.group(1))
        m = re.search(r'\b([1-9]\d+)\b', raw)
        if m:
            return int(m.group(1))
    return 0


# ── Validation ────────────────────────────────────────────────
def validate_question(q: dict) -> tuple:
    for field in ("chapter", "type", "question_latex"):
        if not q.get(field):
            return False, f"missing field: {field}"
    text = q.get("question_latex") or q.get("question_text") or ""
    if len(text.strip()) < 10:
        return False, "question text too short"
    qtype = str(q.get("type", "")).strip().lower()
    if qtype in ("mcq", "mcqs", "multiple choice"):
        opts = q.get("options", [])
        # If options are empty but answer looks numerical, auto-reclassify
        if len(opts) == 0:
            ans_str = str(q.get("answer", "")).strip()
            try:
                float(ans_str)
                q["type"] = "Numerical"
                qtype = "numerical"
            except ValueError:
                return False, f"only {len(opts)} options"
        if qtype in ("mcq", "mcqs", "multiple choice"):
            if len(opts) < 4:
                return False, f"only {len(opts)} options"
            labels = {o.get("label", "").upper() for o in opts}
            for lbl in ("A", "B", "C", "D"):
                if lbl not in labels:
                    return False, f"missing option {lbl}"
            ans = str(q.get("answer", "")).strip().upper()
            if ans not in {"A", "B", "C", "D"}:
                return False, f"answer '{ans}' not in A/B/C/D"
    if qtype in ("numerical", "integer"):
        if not str(q.get("answer", "")).strip():
            return False, "no answer for numerical"
    return True, "ok"


def validate_and_clean(questions: list, chapter: str, subject: str) -> tuple:
    valid    = []
    rejected = 0
    for q in questions:
        ok, reason = validate_question(q)
        if ok:
            for field in ("question_latex", "solution_latex", "answer_latex"):
                if q.get(field):
                    q[field] = clean_latex(q[field])
            for opt in q.get("options", []):
                if opt.get("latex"):
                    opt["latex"] = clean_latex(opt["latex"])
            raw_type = q.get("type", "MCQ").strip().lower()
            if raw_type in ("numerical", "integer"):
                q["type"] = "Numerical"
            else:
                q["type"] = "MCQ"  # everything else treated as MCQ
            q["subject"] = subject
            q["chapter"] = chapter
            valid.append(q)
        else:
            rejected += 1
            print(f"    [SKIP] Q{q.get('id','?')} — {reason}")
    return valid, rejected


# ── Extract embedded images from PDF ──────────────────────────
def extract_images(pdf_path: str, chapter_dir: Path, chapter: str) -> list:
    """Extract images and return list of filenames in order."""
    img_dir = chapter_dir / "images"
    img_dir.mkdir(parents=True, exist_ok=True)
    prefix   = safe_prefix(chapter)
    doc      = fitz.open(pdf_path)
    saved    = 0
    counter  = 0
    filenames = []
    for page_i in range(len(doc)):
        page = doc[page_i]
        for img_info in page.get_images(full=True):
            bi = doc.extract_image(img_info[0])
            if bi.get("width", 0) * bi.get("height", 0) < 80 * 80:
                continue
            counter  += 1
            new_name  = f"{prefix}__{counter:03d}.{bi['ext']}"
            dest      = img_dir / new_name
            if not dest.exists():
                dest.write_bytes(bi["image"])
                saved += 1
            filenames.append(new_name)
    doc.close()
    if saved:
        print(f"  Extracted {saved} images")
    return filenames


def assign_images_to_questions(questions: list, img_filenames: list) -> None:
    """
    Assign extracted image filenames to questions that have has_image=True.
    Gemini tells us which questions have images but not the filenames —
    we match them in order: 1st image → 1st has_image question, etc.
    """
    img_qs = [q for q in questions if q.get("has_image")]
    for i, q in enumerate(img_qs):
        if i < len(img_filenames):
            fname = img_filenames[i]
            q["image_path"] = f"images/{fname}"
            q["image_file"] = fname
        else:
            # More has_image questions than extracted images — mark as missing
            q["image_path"] = ""
            q["image_file"] = ""


# ── Load PDF for Gemini ───────────────────────────────────────
def load_pdf_part(pdf_path: str) -> types.Part:
    pdf_bytes = Path(pdf_path).read_bytes()
    return types.Part.from_bytes(data=pdf_bytes, mime_type="application/pdf")


# ── Key Rotation Pool ─────────────────────────────────────────
class KeyPool:
    def __init__(self, keys: list):
        if not keys:
            raise ValueError("KeyPool requires at least one API key.")
        self._keys    = keys
        self._clients = [genai.Client(api_key=k) for k in keys]
        self._rls     = [RateLimiter() for _ in keys]
        self._lock    = threading.Lock()
        self._idx     = 0
        print(f"  Key pool: {len(keys)} key(s) loaded.")

    def acquire(self) -> tuple:
        with self._lock:
            idx = self._idx % len(self._keys)
            self._idx += 1
        return self._clients[idx], self._rls[idx], idx

    @property
    def all_at_limit(self) -> bool:
        return all(rl.at_limit for rl in self._rls)

    def load_daily_counts(self, counts: list) -> None:
        for i, c in enumerate(counts):
            if i < len(self._rls):
                self._rls[i].load(c)

    def daily_counts(self) -> list:
        return [rl.daily_count for rl in self._rls]


# ── Rate limiter (per-key, thread-safe) ───────────────────────
class RateLimiter:
    def __init__(self):
        self._lock       = threading.Lock()
        self.req_times   = []
        self.daily_count = 0

    def load(self, saved_count: int) -> None:
        self.daily_count = saved_count

    def wait(self) -> None:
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
            self.daily_count += 1

    @property
    def at_limit(self) -> bool:
        return self.daily_count >= MAX_DAILY


# ── Gemini call — switches key on 429 ────────────────────────
def call_gemini_with_pool(key_pool: "KeyPool", prompt: str,
                          pdf_part: types.Part, label: str) -> str:
    """
    On 429 (quota exhausted) immediately rotates to the next key.
    On other errors retries the same key with backoff.
    Gives up after trying every key twice.
    """
    contents   = [types.Part.from_text(text=prompt), pdf_part]
    n_keys     = len(key_pool._keys)
    max_rounds = n_keys * 2          # try each key at most twice
    last_err   = ""

    for round_i in range(max_rounds):
        client, rl, kidx = key_pool.acquire()
        rl.wait()
        try:
            print(f"  {label} [key{kidx}] -> Gemini... ", end="", flush=True)
            resp = client.models.generate_content(
                model    = MODEL,
                contents = contents,
                config   = types.GenerateContentConfig(max_output_tokens=8192),
            )
            if not resp.candidates:
                print("BLOCKED")
                return ""
            text = resp.candidates[0].content.parts[0].text
            print("OK")
            return text
        except Exception as ex:
            last_err = str(ex)
            if "429" in last_err:
                print(f"QUOTA EXHAUSTED — rotating key...")
                # Small pause before trying next key
                time.sleep(5)
            else:
                wait = max(15, (round_i + 1) * 15)
                print(f"FAIL\n    [{round_i+1}/{max_rounds}] {last_err[:100]}\n    Waiting {wait}s...")
                time.sleep(wait)

    print(f"  [WARN] {label} failed after trying all keys.")
    return ""


# ── Pass 1: Count questions ───────────────────────────────────
def count_questions(key_pool: "KeyPool", pdf_part: types.Part, chapter: str) -> int:
    prompt = COUNT_PROMPT.format(chapter=chapter)
    raw = call_gemini_with_pool(key_pool, prompt, pdf_part, "Count")
    if not raw:
        return 0
    n = parse_count_response(raw)
    print(f"  Total questions: {n}")
    return n


# ── Pass 2: Extract one batch (worker) ───────────────────────
def _extract_one_batch(args: tuple) -> tuple:
    key_pool, pdf_part, start, end, chapter, subject = args
    if key_pool.all_at_limit:
        print(f"  [DAILY LIMIT] Skipping Q{start}-Q{end}")
        return start, end, [], 0
    prompt = EXTRACT_PROMPT.format(
        chapter=chapter, subject=subject, start=start, end=end)

    # Try up to 2 times — second attempt often succeeds
    for attempt in range(2):
        label = f"Q{start}-Q{end}" if attempt == 0 else f"Retry Q{start}-Q{end}"
        raw   = call_gemini_with_pool(key_pool, prompt, pdf_part, label)
        if not raw:
            continue
        raw_qs = parse_response(raw)
        if raw_qs:
            valid, rejected = validate_and_clean(raw_qs, chapter, subject)
            print(f"    Q{start}-Q{end}: {len(valid)} valid, {rejected} rejected")
            return start, end, valid, rejected
        if attempt == 0:
            print(f"    [RETRY] JSON parse failed, retrying batch Q{start}-Q{end}...")

    # Both attempts failed — return empty (never return None)
    print(f"    Q{start}-Q{end}: 0 valid after 2 attempts")
    return start, end, [], 0


# ── Copy images into subject images folder ────────────────────
def _copy_images_to_subject(questions: list, chapter_dir: Path,
                             subject_img_dir: Path) -> int:
    subject_img_dir.mkdir(parents=True, exist_ok=True)
    src_dir = chapter_dir / "images"
    copied  = 0

    # Copy ALL images in the chapter images dir (not just ones linked to questions)
    if src_dir.exists():
        for src in src_dir.iterdir():
            if src.is_file():
                dest = subject_img_dir / src.name
                if not dest.exists():
                    shutil.copy2(src, dest)
                    copied += 1

    # Update image_path in questions to point at subject-level images/
    for q in questions:
        if not q.get("has_image"):
            continue
        fname = q.get("image_file") or Path(q.get("image_path", "")).name
        if fname:
            q["image_path"] = f"images/{fname}"
            q["image_file"] = fname
    return copied


# ── Main pipeline for one PDF ─────────────────────────────────
def run_pipeline(pdf_path: str, out_root: Path, key_pool: KeyPool,
                 chapter: str = "", subject: str = "",
                 batch_size: int = QUESTIONS_BATCH,
                 num_threads: int = 2) -> list:

    if not chapter:
        chapter = guess_chapter(Path(pdf_path).stem)
    if not chapter:
        print(f"  [WARN] Chapter not detected from filename: {Path(pdf_path).stem}")
        print('  [WARN] Use --chapter "Chapter Name" to set it manually.')
        print(f"  [WARN] Defaulting folder name to PDF filename.")
    subject = get_subject(chapter, subject)

    # Output: output/Physics/Gravitation/
    subj_dir    = out_root / subject
    chapter_dir = subj_dir / (chapter if chapter else Path(pdf_path).stem)
    chapter_dir.mkdir(parents=True, exist_ok=True)

    sep = "=" * 55
    print(f"\n{sep}")
    print(f"  PDF     : {Path(pdf_path).name}")
    print(f"  Chapter : {chapter or '(not detected)'}")
    print(f"  Subject : {subject}")
    print(f"  Out     : {chapter_dir}")
    print(f"  Threads : {num_threads}")
    print(f"{sep}\n")

    _img_filenames_unused = extract_images(pdf_path, chapter_dir, chapter)

    # Each PDF gets its own batch subfolder so they never overwrite each other
    # e.g. Atoms and Nuclei/batches/Atomic_Physics/  +  /batches/Nuclear_Physics/
    pdf_stem    = re.sub(r'[^\w\s-]', '', Path(pdf_path).stem)[:40].strip()
    batches_dir = chapter_dir / "batches" / pdf_stem
    batches_dir.mkdir(parents=True, exist_ok=True)

    print("Loading PDF...")
    pdf_part = load_pdf_part(pdf_path)

    ckpt         = batches_dir / "checkpoint.json"
    all_qs       = []
    done_batches = set()
    total_q      = 0
    ckpt_lock    = threading.Lock()

    if ckpt.exists():
        try:
            saved        = read_json(ckpt)
            all_qs       = saved.get("questions", [])
            done_batches = set(saved.get("done_batches", []))
            total_q      = saved.get("total_questions", 0)
            key_pool.load_daily_counts(saved.get("daily_counts", []))
            print(f"  Resuming: {len(done_batches)} batches done, {len(all_qs)} Qs so far\n")
        except Exception as e:
            print(f"  Checkpoint unreadable ({e}), starting fresh\n")
            ckpt.unlink(missing_ok=True)

    if total_q == 0:
        print("[Pass 1] Counting questions...")
        total_q = count_questions(key_pool, pdf_part, chapter)
        if total_q == 0:
            print("[ERROR] Could not count questions.")
            return []

    batches = []
    s = 1
    while s <= total_q:
        e = min(s + batch_size - 1, total_q)
        batches.append((s, e))
        s = e + 1

    pending = [(s, e) for s, e in batches if s not in done_batches]
    print(f"\n[Pass 2] {total_q} questions, {len(batches)} batches, {len(pending)} pending\n")
    total_rejected = 0

    worker_args = [
        (key_pool, pdf_part, s, e, chapter, subject)
        for s, e in pending
    ]

    with ThreadPoolExecutor(max_workers=num_threads) as executor:
        futures = {executor.submit(_extract_one_batch, a): a for a in worker_args}
        for future in as_completed(futures):
            try:
                b_start, b_end, valid_qs, rejected = future.result()
            except Exception as exc:
                print(f"  [ERROR] Batch worker: {exc}")
                continue

            total_rejected += rejected
            batch_file = batches_dir / f"batch_{b_start:03d}_{b_end:03d}.json"
            write_json(batch_file, {"start": b_start, "end": b_end, "questions": valid_qs})

            with ckpt_lock:
                all_qs.extend(valid_qs)
                done_batches.add(b_start)
                write_json(ckpt, {
                    "total_questions": total_q,
                    "questions":       all_qs,
                    "done_batches":    sorted(done_batches),
                    "daily_counts":    key_pool.daily_counts(),
                })

            total_calls = sum(key_pool.daily_counts())
            print(f"    Saved {batch_file.name}  [{total_calls} API calls today]")

            if key_pool.all_at_limit:
                print("\n[DAILY LIMIT] Checkpoint saved. Run again tomorrow.")
                executor.shutdown(wait=False, cancel_futures=True)
                break

    if total_rejected:
        print(f"\n  Total rejected: {total_rejected}")

    # Merge batches for this chapter — collect from ALL PDF subfolders
    # so multiple PDFs mapping to same chapter all contribute
    final_qs = []
    all_batch_dir = chapter_dir / "batches"
    for bf in sorted(all_batch_dir.rglob("batch_*.json")):
        try:
            final_qs.extend(read_json(bf).get("questions", []))
        except Exception as e:
            print(f"  [WARN] {bf.name}: {e}")

    # Deduplicate by exam_tag + answer + first 60 chars of question
    seen_keys = set()
    deduped = []
    for q in final_qs:
        key = (q.get("exam_tag",""), q.get("answer",""),
               q.get("question_latex","")[:60])
        if key not in seen_keys:
            seen_keys.add(key)
            deduped.append(q)
    if len(deduped) < len(final_qs):
        print(f"  Deduplicated {len(final_qs)-len(deduped)} duplicate questions")
    final_qs = deduped

    for i, q in enumerate(final_qs, start=1):
        q["id"] = i

    # Assign image filenames to questions that have has_image=True
    img_dir = chapter_dir / "images"
    if img_dir.exists():
        img_filenames = sorted(f.name for f in img_dir.iterdir() if f.is_file())
        if img_filenames:
            assign_images_to_questions(final_qs, img_filenames)

    # Copy images into subject/images/
    subj_img_dir = subj_dir / "images"
    copied = _copy_images_to_subject(final_qs, chapter_dir, subj_img_dir)

    write_json(chapter_dir / "questions.json", {
        "source_pdf":      str(pdf_path),
        "subject":         subject,
        "chapter":         chapter,
        "total_questions": len(final_qs),
        "questions":       final_qs,
    })

    if len(done_batches) == len(batches):
        ckpt.unlink(missing_ok=True)
        print("  Checkpoint cleared.")

    img_dir   = chapter_dir / "images"
    img_count = sum(1 for f in img_dir.iterdir() if f.is_file()) if img_dir.exists() else 0
    print(f"\n  questions.json : {len(final_qs)} questions")
    print(f"  images         : {img_count} ({copied} copied to {subject}/images/)")

    return final_qs



# ── Multi-chapter PDF detection & TOC parsing ─────────────────────────────────

def is_multi_chapter_pdf(pdf_path: str) -> bool:
    """
    Detect if this PDF contains multiple chapters.
    Requires BOTH a TOC with multiple entries AND 100+ pages.
    Single-chapter PDFs are typically under 30 pages.
    """
    doc = fitz.open(pdf_path)
    total_pages = len(doc)
    doc.close()
    # Only treat as multi-chapter if PDF is large enough to contain multiple chapters
    # Single-chapter JEE PDFs are typically 5-20 pages
    if total_pages < 50:
        return False
    # Check for TOC pattern: numbered chapter list on first 3 pages
    doc = fitz.open(pdf_path)
    toc_score = 0
    for i in range(min(4, total_pages)):
        text = doc[i].get_text()
        # Must have multiple numbered entries like "1." "2." "3." in sequence
        numbered = len(re.findall(r'^\d+\.', text, re.MULTILINE))
        if numbered >= 5:
            toc_score += 1
        if "Chapter-wise" in text and "Question Bank" in text:
            toc_score += 2
    doc.close()
    return toc_score >= 2


def parse_toc(key_pool: "KeyPool", pdf_part: types.Part) -> dict:
    """
    Pass 0: Ask Gemini to read the TOC and return chapter structure with page numbers.
    Returns dict with keys: subject, chapters, answer_key_start/end, solutions_start/end
    """
    client, rl, kidx = key_pool.acquire()
    rl.wait()

    contents = [types.Part.from_text(text=TOC_PROMPT), pdf_part]
    for attempt in range(5):
        try:
            print(f"  [key{kidx}] TOC parse -> Gemini... ", end="", flush=True)
            resp = client.models.generate_content(
                model    = MODEL,
                contents = contents,
                config   = types.GenerateContentConfig(max_output_tokens=8192),
            )
            if not resp.candidates:
                print("BLOCKED"); return {}
            raw = resp.candidates[0].content.parts[0].text
            print("OK")
            raw = re.sub(r"```json\s*", "", raw)
            raw = re.sub(r"```\s*", "", raw)
            raw = raw.strip()
            data = json.loads(_fix_json_backslashes(raw))
            print(f"  Found {len(data.get('chapters', []))} chapters")
            return data
        except Exception as ex:
            err = str(ex)
            wait = 65 if "429" in err else 15
            print(f"FAIL [{attempt+1}/5] {err[:80]}")
            if "429" in err:
                client, rl, kidx = key_pool.acquire()
            time.sleep(wait)
    return {}


def count_questions_in_chapter(key_pool: "KeyPool", pdf_part: types.Part,
                                chapter: str, q_start: int, q_end: int) -> int:
    prompt = MULTI_COUNT_PROMPT.format(chapter=chapter, q_start=q_start, q_end=q_end)
    client, rl, kidx = key_pool.acquire()
    rl.wait()
    raw = call_gemini_with_pool_direct(client, rl, kidx, prompt, pdf_part, f"Count {chapter}")
    return parse_count_response(raw) if raw else 0


def call_gemini_with_pool_direct(client, rl, kidx, prompt, pdf_part, label):
    """Single Gemini call, no pool rotation (caller already has client/rl)."""
    contents = [types.Part.from_text(text=prompt), pdf_part]
    for attempt in range(5):
        try:
            print(f"  {label} [key{kidx}] -> Gemini... ", end="", flush=True)
            resp = client.models.generate_content(
                model    = MODEL,
                contents = contents,
                config   = types.GenerateContentConfig(max_output_tokens=8192),
            )
            if not resp.candidates:
                print("BLOCKED"); return ""
            text = resp.candidates[0].content.parts[0].text
            print("OK")
            return text
        except Exception as ex:
            err = str(ex)
            wait = (65 + attempt * 30) if "429" in err else max(15, (attempt+1)*15)
            print(f"FAIL\n    [{attempt+1}/5] {err[:100]}\n    Waiting {wait}s...")
            time.sleep(wait)
    return ""


def extract_multi_chapter_batch(key_pool: "KeyPool", pdf_part: types.Part,
                                 chapter: str, subject: str,
                                 start: int, end: int,
                                 q_start_page: int, q_end_page: int,
                                 ak_start: int, ak_end: int,
                                 sol_start: int, sol_end: int) -> tuple:
    prompt = MULTI_EXTRACT_PROMPT.format(
        chapter=chapter, subject=subject,
        start=start, end=end,
        q_start=q_start_page, q_end=q_end_page,
        ak_start=ak_start, ak_end=ak_end,
        sol_start=sol_start, sol_end=sol_end,
    )
    raw = call_gemini_with_pool(key_pool, prompt, pdf_part, f"Q{start}-Q{end} [{chapter}]")
    raw_qs = parse_response(raw) if raw else []
    valid, rejected = validate_and_clean(raw_qs, chapter, subject)
    print(f"    Q{start}-Q{end}: {len(valid)} valid, {rejected} rejected")
    return start, end, valid, rejected


# ── Multi-chapter pipeline ────────────────────────────────────────────────────

def run_multi_chapter_pipeline(pdf_path: str, out_root: Path, key_pool: "KeyPool",
                                batch_size: int = QUESTIONS_BATCH,
                                num_threads: int = 2) -> None:
    """
    Handle PDFs that contain multiple chapters (new MathonGo format).
    Flow: TOC parse → per-chapter extraction → merge
    """
    sep = "=" * 55
    print(f"\n{sep}")
    print(f"  PDF     : {Path(pdf_path).name}")
    print(f"  Mode    : MULTI-CHAPTER")
    print(f"  Threads : {num_threads}")
    print(f"{sep}\n")

    print("Loading PDF...")
    pdf_part = load_pdf_part(pdf_path)

    # Pass 0: parse TOC
    print("[Pass 0] Parsing table of contents...")
    toc = parse_toc(key_pool, pdf_part)
    if not toc or not toc.get("chapters"):
        print("[ERROR] Could not parse TOC. Try running with --chapter manually.")
        return

    subject      = toc.get("subject", "Mathematics")
    ak_start     = toc.get("answer_key_start", 0)
    ak_end       = toc.get("answer_key_end", 0)
    sol_start    = toc.get("solutions_start", 0)
    sol_end      = toc.get("solutions_end", 0)
    chapters_toc = toc.get("chapters", [])

    print(f"  Subject  : {subject}")
    print(f"  Chapters : {len(chapters_toc)}")
    print(f"  Ans key  : pages {ak_start}-{ak_end}")
    print(f"  Solutions: pages {sol_start}-{sol_end}")
    print()

    # State file for this PDF
    state_file = out_root / Path(pdf_path).stem.replace(" ", "_")[:40] / "toc_state.json"
    state_file.parent.mkdir(parents=True, exist_ok=True)
    done_chapters = set()
    if state_file.exists():
        try:
            done_chapters = set(read_json(state_file).get("done", []))
            print(f"  Resuming: {len(done_chapters)} chapters already done\n")
        except Exception:
            pass

    for ch_info in chapters_toc:
        ch_name    = ch_info.get("name", "").strip()
        q_start_pg = ch_info.get("q_start_page", 1)
        q_end_pg   = ch_info.get("q_end_page", sol_start - 1)

        if not ch_name:
            continue
        if ch_name in done_chapters:
            print(f"  [SKIP] {ch_name} (already done)")
            continue

        # Map chapter name to our standard name
        mapped_chapter = _map_chapter_name(ch_name)
        mapped_subject = get_subject(mapped_chapter) if mapped_chapter else subject

        print(f"\n{'─'*50}")
        print(f"  Chapter : {ch_name} → {mapped_chapter or ch_name}")
        print(f"  Pages   : {q_start_pg}–{q_end_pg}")
        print(f"  Subject : {mapped_subject}")

        chapter_out = out_root / mapped_subject / (mapped_chapter or ch_name)
        chapter_out.mkdir(parents=True, exist_ok=True)

        pdf_stem    = re.sub(r"[^\w\s-]", "", Path(pdf_path).stem)[:30].strip()
        batches_dir = chapter_out / "batches" / pdf_stem
        batches_dir.mkdir(parents=True, exist_ok=True)
        ckpt        = batches_dir / "checkpoint.json"
        ckpt_lock   = threading.Lock()

        # Count questions in this chapter
        all_qs       = []
        done_batches = set()
        total_q      = 0

        if ckpt.exists():
            try:
                saved        = read_json(ckpt)
                all_qs       = saved.get("questions", [])
                done_batches = set(saved.get("done_batches", []))
                total_q      = saved.get("total_questions", 0)
                key_pool.load_daily_counts(saved.get("daily_counts", []))
                print(f"  Resuming: {len(done_batches)} batches, {len(all_qs)} Qs")
            except Exception:
                ckpt.unlink(missing_ok=True)

        if total_q == 0:
            print(f"[Pass 1] Counting questions in {ch_name}...")
            total_q = count_questions_in_chapter(
                key_pool, pdf_part, ch_name, q_start_pg, q_end_pg)
            if total_q == 0:
                print(f"  [WARN] 0 questions found in {ch_name}, skipping.")
                done_chapters.add(ch_name)
                write_json(state_file, {"done": sorted(done_chapters)})
                continue

        # Build batches
        batches = []
        s = 1
        while s <= total_q:
            e = min(s + batch_size - 1, total_q)
            batches.append((s, e))
            s = e + 1

        pending = [(s, e) for s, e in batches if s not in done_batches]
        print(f"[Pass 2] {total_q} questions, {len(batches)} batches, {len(pending)} pending")

        worker_args = [
            (key_pool, pdf_part, ch_name, mapped_subject, s, e,
             q_start_pg, q_end_pg, ak_start, ak_end, sol_start, sol_end)
            for s, e in pending
        ]

        total_rejected = 0
        with ThreadPoolExecutor(max_workers=num_threads) as executor:
            futures = {
                executor.submit(extract_multi_chapter_batch, *a): a
                for a in worker_args
            }
            for future in as_completed(futures):
                try:
                    b_start, b_end, valid_qs, rejected = future.result()
                except Exception as exc:
                    print(f"  [ERROR] Batch worker: {exc}")
                    continue

                total_rejected += rejected
                bf = batches_dir / f"batch_{b_start:03d}_{b_end:03d}.json"
                write_json(bf, {"start": b_start, "end": b_end, "questions": valid_qs})

                with ckpt_lock:
                    all_qs.extend(valid_qs)
                    done_batches.add(b_start)
                    write_json(ckpt, {
                        "total_questions": total_q,
                        "questions":       all_qs,
                        "done_batches":    sorted(done_batches),
                        "daily_counts":    key_pool.daily_counts(),
                    })
                print(f"    Saved {bf.name}  [{sum(key_pool.daily_counts())} API calls today]")

                if key_pool.all_at_limit:
                    print("\n[DAILY LIMIT] Checkpoint saved. Run again tomorrow.")
                    executor.shutdown(wait=False, cancel_futures=True)
                    break

        if total_rejected:
            print(f"  Total rejected: {total_rejected}")

        # Rebuild chapter questions.json from all batches
        final_qs = []
        for bf in sorted(batches_dir.parent.rglob("batch_*.json")):
            try:
                final_qs.extend(read_json(bf).get("questions", []))
            except Exception as e:
                print(f"  [WARN] {bf.name}: {e}")

        # Deduplicate
        seen_keys = set()
        deduped = []
        for q in final_qs:
            key = (q.get("exam_tag",""), str(q.get("answer","")),
                   (q.get("question_latex") or "")[:60])
            if key not in seen_keys:
                seen_keys.add(key)
                deduped.append(q)
        final_qs = deduped

        for i, q in enumerate(final_qs, start=1):
            q["id"] = i

        write_json(chapter_out / "questions.json", {
            "subject":         mapped_subject,
            "chapter":         mapped_chapter or ch_name,
            "total_questions": len(final_qs),
            "questions":       final_qs,
        })

        if len(done_batches) == len(batches):
            ckpt.unlink(missing_ok=True)

        print(f"  questions.json: {len(final_qs)} questions")

        done_chapters.add(ch_name)
        write_json(state_file, {"done": sorted(done_chapters)})

        time.sleep(5)  # small gap between chapters


def _map_chapter_name(pdf_chapter: str) -> str:
    """
    Map chapter names from PDF (e.g. "Basic of Mathematics", "Quadratic Equation")
    to our standard chapter names.
    """
    name = pdf_chapter.strip().lower()
    mapping = {
        "basic of mathematics":           "Units and Measurements",
        "quadratic equation":             "Algebra",
        "quadratic equations":            "Algebra",
        "complex number":                 "Complex Numbers",
        "complex numbers":                "Complex Numbers",
        "sequences and series":           "Sequences and Series",
        "sequence and series":            "Sequences and Series",
        "permutation combination":        "Permutation and Combination",
        "permutation and combination":    "Permutation and Combination",
        "binomial theorem":               "Binomial Theorem",
        "statistics":                     "Statistics",
        "matrices":                       "Matrices",
        "determinants":                   "Determinants",
        "determinant":                    "Determinants",
        "probability":                    "Probability",
        "sets and relations":             "Sets Relations Functions",
        "sets relations functions":       "Sets Relations Functions",
        "functions":                      "Calculus",
        "limits":                         "Limits Continuity Differentiability",
        "continuity and differentiability":"Limits Continuity Differentiability",
        "application of derivatives":     "Application of Derivatives",
        "indefinite integration":         "Integral Calculus",
        "definite integration":           "Integral Calculus",
        "area under curves":              "Integral Calculus",
        "differential equations":         "Differential Equations",
        "straight lines":                 "Coordinate Geometry",
        "straight line":                  "Coordinate Geometry",
        "circle":                         "Coordinate Geometry",
        "parabola":                       "Coordinate Geometry",
        "ellipse":                        "Coordinate Geometry",
        "hyperbola":                      "Coordinate Geometry",
        "trigonometric ratios & identities":"Trigonometry",
        "trigonometric ratios and identities":"Trigonometry",
        "trigonometric equations":        "Trigonometry",
        "inverse trigonometric functions":"Trigonometry",
        "vector algebra":                 "Vectors",
        "vectors":                        "Vectors",
        "three dimensional geometry":     "3D Geometry",
        "3d geometry":                    "3D Geometry",
        # Physics
        "kinematics":                     "Laws of Motion",
        "work energy power":              "Work Energy Power",
        "rotational motion":              "Rotational Motion",
        "gravitation":                    "Gravitation",
        "thermodynamics":                 "Thermodynamics",
        "electrostatics":                 "Electrostatics",
        "current electricity":            "Current Electricity",
        "ray optics":                     "Ray Optics",
        "wave optics":                    "Wave Optics",
        "modern physics":                 "Atoms and Nuclei",
        "semiconductors":                 "Semiconductors",
        # Chemistry
        "biomolecules":                   "Biomolecules",
        "polymers":                       "Polymers",
        "electrochemistry":               "Electrochemistry",
        "chemical kinetics":              "Chemical Kinetics",
        "coordination compounds":         "Coordination Compounds",
        "d and f block elements":         "d and f Block Elements",
        "d and f block":                  "d and f Block Elements",
        "p block elements":               "p Block Elements",
        "s block elements":               "s Block Elements",
        "haloalkanes and haloarenes":     "Haloalkanes and Haloarenes",
        "alcohols phenols and ethers":    "Alcohols Phenols and Ethers",
        "aldehydes and ketones":          "Aldehydes and Ketones",
        "carboxylic acids":               "Carboxylic Acids",
        "amines":                         "Amines",
    }
    return mapping.get(name, pdf_chapter.strip())


# ── Merge per-subject and ALL ─────────────────────────────────
def merge_all(out_root: Path) -> None:
    all_qs = []
    print("\n[Merge]")

    for subject in SUBJECTS:
        subj_dir   = out_root / subject
        subj_img   = subj_dir / "images"
        subject_qs = []

        if not subj_dir.exists():
            continue

        for qfile in sorted(subj_dir.glob("*/questions.json")):
            try:
                data = read_json(qfile)
                qs   = data.get("questions", [])
                subject_qs.extend(qs)
                print(f"  {len(qs):>3}q  {subject}/{qfile.parent.name}")
            except Exception as e:
                print(f"  [SKIP] {qfile}: {e}")

        if not subject_qs:
            continue

        for i, q in enumerate(subject_qs, start=1):
            q["subject_id"] = i

        chapters  = sorted({q.get("chapter", "") for q in subject_qs if q.get("chapter")})
        img_count = sum(1 for f in subj_img.iterdir() if f.is_file()) if subj_img.exists() else 0

        write_json(subj_dir / f"{subject}_questions.json", {
            "subject":         subject,
            "total_questions": len(subject_qs),
            "total_chapters":  len(chapters),
            "chapters":        chapters,
            "questions":       subject_qs,
        })
        print(f"  → {subject}_questions.json  ({len(subject_qs)}q, {img_count} imgs)\n")
        all_qs.extend(subject_qs)

    for i, q in enumerate(all_qs, start=1):
        q["global_id"] = i

    all_chapters = sorted({q.get("chapter", "") for q in all_qs if q.get("chapter")})
    all_subjects = [s for s in SUBJECTS if any(q.get("subject") == s for q in all_qs)]

    write_json(out_root / "ALL_questions.json", {
        "total_questions": len(all_qs),
        "total_chapters":  len(all_chapters),
        "subjects":        all_subjects,
        "chapters":        all_chapters,
        "questions":       all_qs,
    })

    print(f"  → ALL_questions.json  ({len(all_qs)} total)")
    for s in all_subjects:
        n = sum(1 for q in all_qs if q.get("subject") == s)
        print(f"    {s}: {n}q")


# ── Batch folder runner ───────────────────────────────────────
def run_batch(folder: str, key_pool: KeyPool, out_root_str: str = "output",
              batch_size: int = QUESTIONS_BATCH, num_threads: int = 2) -> None:
    pdf_dir  = Path(folder)
    out_root = Path(out_root_str)
    out_root.mkdir(parents=True, exist_ok=True)

    pdfs = sorted(pdf_dir.glob("*.pdf"))
    if not pdfs:
        print(f"[ERROR] No PDFs in {folder}")
        return

    state_path = out_root / "batch_state.json"
    state      = {"completed": [], "failed": []}
    if state_path.exists():
        try:
            loaded = read_json(state_path)
            state["completed"] = loaded.get("completed", [])
            state["failed"]    = loaded.get("failed", [])
        except Exception:
            pass

    done    = set(state["completed"])
    pending = [p for p in pdfs if p.stem not in done]

    sep = "=" * 55
    print(f"\n{sep}")
    print(f"  PDFs      : {len(pdfs)}")
    print(f"  Done      : {len(done)}")
    print(f"  Remaining : {len(pending)}")
    print(f"{sep}\n")

    if not pending:
        print("All PDFs done. Merging...")
        merge_all(out_root)
        return

    for i, pdf in enumerate(pending, start=1):
        chapter = guess_chapter(pdf.stem)
        subject = get_subject(chapter)

        print(f"\n{sep}")
        print(f"  [{i}/{len(pending)}] {pdf.name}")

        success = False
        for attempt in range(3):
            if attempt > 0:
                wait = attempt * 60
                print(f"  Retry {attempt}/2 — waiting {wait}s...")
                time.sleep(wait)
            try:
                if is_multi_chapter_pdf(str(pdf)):
                    run_multi_chapter_pipeline(str(pdf), out_root, key_pool,
                                               batch_size, num_threads)
                else:
                    run_pipeline(str(pdf), out_root, key_pool, chapter, subject,
                                 batch_size, num_threads)
                success = True
                break
            except KeyboardInterrupt:
                print("\n[STOPPED] Progress saved.")
                write_json(state_path, state)
                return
            except Exception as e:
                print(f"  [ERROR] {str(e)[:120]}")

        state["completed" if success else "failed"].append(pdf.stem)
        write_json(state_path, state)

        if i < len(pending):
            print("\n  Cooling down 15s...")
            time.sleep(15)

    print(f"\n{sep}")
    merge_all(out_root)
    print(f"\n  Done : {len(state['completed'])} ok,  {len(state['failed'])} failed")
    if state["failed"]:
        print(f"  Failed : {state['failed']}")
    print(sep)


# ── Key loading ───────────────────────────────────────────────
def load_keys(key_arg: str, keys_file_arg: str) -> list:
    keys = []
    if keys_file_arg:
        p = Path(keys_file_arg)
        if not p.exists():
            raise FileNotFoundError(f"Keys file not found: {keys_file_arg}")
        for line in p.read_text().splitlines():
            line = line.strip().replace("\r", "")
            if line and not line.startswith("#"):
                keys.append(line)
        if not keys:
            raise ValueError(f"No keys found in {keys_file_arg}")
    elif key_arg:
        keys = [key_arg]
    else:
        raise ValueError("Provide --key YOUR_KEY or --keys keys.txt")
    seen, unique = set(), []
    for k in keys:
        if k not in seen:
            seen.add(k)
            unique.append(k)
    return unique


# ── Entry point ───────────────────────────────────────────────
if __name__ == "__main__":
    # Fix Windows console Unicode crash (Omega, Greek letters etc.)
    import sys, io
    if sys.platform == "win32":
        sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")
        sys.stderr = io.TextIOWrapper(sys.stderr.buffer, encoding="utf-8", errors="replace")

    parser = argparse.ArgumentParser(
        description="JEE PYQ extraction pipeline (PCM Edition)",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
Output structure:
  output/
  ├── Physics/   images/ + chapter folders + Physics_questions.json
  ├── Chemistry/ images/ + chapter folders + Chemistry_questions.json
  ├── Mathematics/ images/ + chapter folders + Mathematics_questions.json
  └── ALL_questions.json

Examples:
  python jee_pipeline.py --folder pdfs --keys keys.txt --threads 2
  python jee_pipeline.py --pdf "Gravitation.pdf" --keys keys.txt
  python jee_pipeline.py --pdf chem.pdf --key AIza... --chapter "Biomolecules" --subject Chemistry
        """,
    )
    parser.add_argument("--pdf",     default="",       help="Single PDF path")
    parser.add_argument("--folder",  default="",       help="Folder of PDFs")
    parser.add_argument("--key",     default="",       help="Single Gemini API key")
    parser.add_argument("--keys",    default="",       help="File with one key per line")
    parser.add_argument("--out",     default="output", help="Output root (default: output)")
    parser.add_argument("--chapter", default="",       help="Override chapter name")
    parser.add_argument("--subject", default="",       help="Override subject (Physics/Chemistry/Mathematics)")
    parser.add_argument("--batch",   default=8,  type=int, help="Questions per request (default: 8)")
    parser.add_argument("--threads", default=2,  type=int, help="Parallel threads (default: 2)")
    args = parser.parse_args()

    try:
        keys     = load_keys(args.key, args.keys)
        key_pool = KeyPool(keys)
    except (FileNotFoundError, ValueError) as e:
        parser.error(str(e))

    threads  = max(1, min(args.threads, 5))
    out_root = Path(args.out)

    if args.folder:
        run_batch(args.folder, key_pool, args.out, args.batch, threads)
    elif args.pdf:
        run_pipeline(args.pdf, out_root, key_pool,
                     args.chapter, args.subject, args.batch, threads)
    else:
        parser.print_help()