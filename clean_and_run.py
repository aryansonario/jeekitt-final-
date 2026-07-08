"""
clean_and_run.py
-----------------
Run from your jeekit folder:
    cd "A:\\jee tools\\jeekit"
    python clean_and_run.py

Wipes the output folder completely and runs the pipeline fresh.
This is the only guaranteed way to get a clean result after
multiple partial runs have corrupted the state.
"""

import sys
import shutil
import subprocess
from pathlib import Path

# Fix Windows console Unicode
import io
if sys.platform == "win32":
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")
    sys.stderr = io.TextIOWrapper(sys.stderr.buffer, encoding="utf-8", errors="replace")

HERE     = Path(__file__).parent
OUT      = HERE / "output"
PIPELINE = HERE / "jee_pipeline.py"
KEYS     = HERE / "keys.txt"
PDFS     = HERE / "pdfs"

# Sanity checks
if not PDFS.exists():
    print("[ERROR] pdfs/ folder not found")
    sys.exit(1)
if not KEYS.exists():
    print("[ERROR] keys.txt not found")
    sys.exit(1)
if not PIPELINE.exists():
    print("[ERROR] jee_pipeline.py not found")
    sys.exit(1)

pdf_count = len(list(PDFS.glob("*.pdf")))
print(f"Found {pdf_count} PDFs in pdfs/")
print(f"Output folder: {OUT}")
print()

# Confirm
ans = input("This will DELETE the entire output/ folder and start fresh. Type YES to continue: ").strip()
if ans != "YES":
    print("Cancelled.")
    sys.exit(0)

# Wipe output
if OUT.exists():
    print("Deleting output/...")
    shutil.rmtree(OUT)
    print("Deleted.")

OUT.mkdir()
print("Created fresh output/")
print()
print("Starting pipeline...")
print("=" * 55)

# Run pipeline
result = subprocess.run(
    [sys.executable, str(PIPELINE),
     "--folder", str(PDFS),
     "--keys",   str(KEYS),
     "--threads", "2"],
    cwd=str(HERE)
)

sys.exit(result.returncode)
