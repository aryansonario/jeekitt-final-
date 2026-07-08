"""
fix_images.py
--------------
Run from inside your output/ folder:
    cd output
    python fix_images.py

For every chapter folder that has an images/ directory,
assigns the image filenames to questions that have has_image=True
but no image_path set.

Then regenerates Physics_questions.json and ALL_questions.json.
"""

import json, shutil
from pathlib import Path


def assign_images(questions: list, img_filenames: list) -> int:
    fixed = 0
    img_qs = [q for q in questions if q.get("has_image")]
    for i, q in enumerate(img_qs):
        if i < len(img_filenames):
            fname = img_filenames[i]
            q["image_path"] = f"images/{fname}"
            q["image_file"] = fname
            fixed += 1
    return fixed


def write_json(path, data):
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def main():
    root = Path(".")
    SUBJECTS = ("Physics", "Chemistry", "Mathematics")
    total_fixed = 0

    for subj in SUBJECTS:
        subj_dir = root / subj
        if not subj_dir.exists():
            continue

        subj_img_dir = subj_dir / "images"
        subj_img_dir.mkdir(exist_ok=True)
        subject_qs = []

        for chapter_dir in sorted(subj_dir.iterdir()):
            if not chapter_dir.is_dir():
                continue
            qfile = chapter_dir / "questions.json"
            if not qfile.exists():
                continue

            data = read_json(qfile)
            qs   = data.get("questions", [])

            # Get images in this chapter
            img_dir = chapter_dir / "images"
            if img_dir.exists():
                img_filenames = sorted(f.name for f in img_dir.iterdir() if f.is_file())

                # Copy all to subject images dir
                for fname in img_filenames:
                    src  = img_dir / fname
                    dest = subj_img_dir / fname
                    if not dest.exists():
                        shutil.copy2(src, dest)

                # Fix questions with has_image but no path
                needs_fix = [q for q in qs if q.get("has_image") and not q.get("image_path")]
                if needs_fix and img_filenames:
                    fixed = assign_images(qs, img_filenames)
                    total_fixed += fixed
                    print(f"  Fixed {fixed} image paths in {chapter_dir.name}")
                    write_json(qfile, data)

            subject_qs.extend(qs)

        if not subject_qs:
            continue

        # Reassign subject IDs
        for i, q in enumerate(subject_qs, start=1):
            q["subject_id"] = i

        chapters = sorted({q.get("chapter","") for q in subject_qs if q.get("chapter")})
        img_count = sum(1 for f in subj_img_dir.iterdir() if f.is_file()) if subj_img_dir.exists() else 0

        write_json(subj_dir / f"{subj}_questions.json", {
            "subject":         subj,
            "total_questions": len(subject_qs),
            "total_chapters":  len(chapters),
            "chapters":        chapters,
            "questions":       subject_qs,
        })
        print(f"  → {subj}_questions.json ({len(subject_qs)}q, {img_count} imgs)")

    # Rebuild ALL_questions.json
    all_qs = []
    for subj in SUBJECTS:
        subj_file = root / subj / f"{subj}_questions.json"
        if subj_file.exists():
            all_qs.extend(read_json(subj_file).get("questions", []))

    for i, q in enumerate(all_qs, start=1):
        q["global_id"] = i

    all_chapters = sorted({q.get("chapter","") for q in all_qs if q.get("chapter")})
    all_subjects  = [s for s in SUBJECTS if any(q.get("subject")==s for q in all_qs)]

    write_json(root / "ALL_questions.json", {
        "total_questions": len(all_qs),
        "total_chapters":  len(all_chapters),
        "subjects":        all_subjects,
        "chapters":        all_chapters,
        "questions":       all_qs,
    })

    print(f"\n  → ALL_questions.json ({len(all_qs)} total)")
    print(f"  Image paths fixed: {total_fixed}")


if __name__ == "__main__":
    main()
