"""
cleanup_empty.py
────────────────
Deletes chapter folders that have 0 questions extracted.
Run this once on your existing output folder to clean up.

Usage:
    python cleanup_empty.py --out output
"""
import json
import shutil
import argparse
from pathlib import Path

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default="output", help="Output root folder")
    args = parser.parse_args()

    out = Path(args.out)
    deleted = []
    kept = []

    for qfile in sorted(out.rglob("questions.json")):
        folder = qfile.parent
        try:
            data = json.loads(qfile.read_text(encoding="utf-8"))
            count = data.get("total_questions", 0)
            if count == 0:
                shutil.rmtree(folder, ignore_errors=True)
                deleted.append(str(folder))
                print(f"  DELETED  {folder}  (0 questions)")
            else:
                kept.append(str(folder))
                print(f"  KEPT     {folder}  ({count}q)")
        except Exception as e:
            print(f"  ERROR    {folder}: {e}")

    print(f"\nDone: {len(deleted)} deleted, {len(kept)} kept.")

if __name__ == "__main__":
    main()
