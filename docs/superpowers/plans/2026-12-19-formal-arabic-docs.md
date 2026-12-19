# Formal Arabic Documentation Implementation Plan

**Goal:** Rewrite every Arabic document in Modern Standard Arabic (فصحى)
instead of Egyptian colloquial, without changing structure, facts,
commands, paths, links, or technical terms.

**Architecture:** Three prose-only rewrites, one per Arabic document, each
verified by a dialect-token checker, a protected-strings snapshot compared
against the previous commit, and the two Node tests that read `README.md`.
A final task re-reads the result for colloquial verb forms the checker
cannot catch and runs the full suite.

**Tech Stack:** Markdown, HTML, plain text; Python 3 for the two local
checkers; Node for the docs tests.

**Spec:** User request, 2026-12-19: “The docs is in egyptian arabic which
isn't good, could you make it formal?” No separate spec document.

## Global Constraints

- Files changed: `README.md`, `docs/START_HERE_AR.html`,
  `docs/README_WINDOWS_AR.txt`, and the Arabic cross-link line in
  `README.en.md:24`.
- Register: Modern Standard Arabic only. No Egyptian dialect words and no
  colloquial verb forms.
- Keep the current second-person instruction style: افتح، شغّل، اضغط، اختر.
- Keep the heading order, list shapes, tables, and paragraph count of each
  file. This is a translation, not a rewrite of the information.
- Do not change facts: version numbers (`1.2.0`, `1.9.19`, `1.3.0`),
  dates, `116`, `3.10`, `18743`, `0600`, `24 ساعة`, counts, or any other
  number. The HTML and the TXT already carry stale versions; keep them.
- Do not fix unrelated content problems: the misplaced
  `## التحميل بجلسة مسجّلة` heading inside the troubleshooting list, the
  stale “9 ملفات” test count, or the `icons/icon128.svg` path. They are
  separate issues.
- Preserve byte-for-byte: every fenced block, inline code span, command,
  path, URL, link target, HTML tag, attribute, and CSS rule. The one
  exception is `alt` text, which is documentation prose and must be
  translated; the snapshot normalises `alt="…"` before comparing tags.
- Keep these test-pinned strings: `الكشف التلقائي` and `auto-detect` in
  `README.md`; `Alt+Shift+P`, `Alt+Shift+M`, `Alt+Shift+S` unchanged.
- Keep product and UI names as written: SaveZone, Chrome, Brave, Edge,
  Developer mode, Load unpacked, yt-dlp, FFmpeg, Python, uv, Windows,
  Linux, Brave Shields.
- Out of scope: `src/extension/i18n.js` and all extension UI strings;
  `docs/WINDOWS_CHANGES.md` (English; its Arabic is quoted UI text);
  `PRIVACY.md` and `README.en.md` prose (English).
- Work on branch `docs/formal-arabic`. One commit for each of Tasks 1–3.

## Register Decisions

Use the existing imperative style, but in فصحى. Prefer “يمكنك” when the
sentence would otherwise become a bare command. Use “الإضافة” for the
extension, “المحرك” for the engine, “النافذة المنبثقة (popup)” on first
mention of the popup, “الزر” for زرار, “المجلد” for فولدر, and “الرابط”
for لينك.

| Egyptian | Formal |
| --- | --- |
| عشان / علشان | لأن / لكي / حتى |
| مش (negation) | ليس / غير / لا |
| اللي | الذي / التي / الذين |
| فيه (there is) | يوجد / توجد فيه |
| بس | لكن / فقط |
| كده / كدا | كذلك / بهذه الطريقة |
| زي | مثل |
| كمان | أيضًا |
| خلاص | انتهى / كفى |
| إيه | ماذا |
| بتاع / بتاعة | الخاص بـ / الخاصة بـ |
| حاجة / حاجات | شيء / أشياء |
| عايز | أريد / تريد |
| مفيش | لا يوجد |
| دلوقتي | الآن |
| لسه | ما زال / لم يعد (negation) |
| خالص | تمامًا / إطلاقًا |
| ازاي | كيف |
| برضه | أيضًا / مع ذلك |
| طبعا | بالطبع |
| قوي / أوي | جدًا |
| ما...ش / مت...ش | لم / لا |
| بـ progressive (بيشتغل) | يعمل / يعمل حاليًا |
| هـ future (هيفتح) | سيفتح / سوف يفتح |
| اتـ passive (اتجرب) | جُرِّب / تم تجريبه |

## Review Focus

- A standalone dialect token survives (`عشان`, `اللي`, `بس`, `زي`,
  `كمان`, `إيه`, `حاجة`, `مش`) → the dialect checker in every task.
- A colloquial verb form survives without a standalone token (`هيفتح`,
  `بيشتغل`, `اتجرب`, `متحركش`) → the known-forms grep and the manual read
  in Task 4.
- A command, path, URL, or link target changes while the prose around it
  is translated → the snapshot diff in every task.
- The HTML loses or changes a tag, attribute, or `href`/`src` → the
  `html_tags` comparison in Task 2.
- A fact or test-pinned string changes (`116`, `3.10`, `18743`, `1.2.0`,
  `الكشف التلقائي`, `Alt+Shift+*`) → the Node tests and the explicit
  preservation constraint.

## Verification Helpers

Create both helpers once, before Task 1. They live in `/tmp`, not in the
repository.

`/tmp/doc_dialect.py`:

```python
#!/usr/bin/env python3
"""Exit 1 if a document contains an Egyptian dialect token."""
import pathlib
import re
import sys

DIALECT = {
    "عشان", "علشان", "كده", "كدا", "اللي", "بس", "خلاص", "دلوقتي",
    "إيه", "ايه", "بتاع", "بتاعة", "عايز", "عاوز", "زي", "كمان",
    "خالص", "مفيش", "ازاي", "لسه", "برضه", "طبعا", "أوي", "قوي",
    "حاجة", "حاجات", "مش", "بالعربي",
}

bad = 0
for name in sys.argv[1:]:
    text = pathlib.Path(name).read_text(encoding="utf-8")
    found = []
    for token in re.findall(r"[\u0600-\u06FF]+", text):
        base = token[1:] if len(token) > 2 and token[0] in "وف" else token
        if base in DIALECT:
            found.append(token)
    print(f"{name}: {len(found)} dialect token(s)")
    if found:
        print("  " + ", ".join(sorted(set(found))))
        bad = 1
sys.exit(bad)
```

`/tmp/doc_snapshot.py`:

````python
#!/usr/bin/env python3
"""Print the protected strings of a document as stable JSON."""
import json
import pathlib
import re
import sys

text = pathlib.Path(sys.argv[1]).read_text(encoding="utf-8")
tags_text = re.sub(r'alt="[^"]*"', 'alt=""', text)
fenced = [re.sub(r"#[^\n]*[\u0600-\u06FF][^\n]*", "# <arabic comment>", block)
          for block in re.findall(r"```[^\n]*\n(.*?)```", text, re.S)]
print(json.dumps({
    "urls": sorted(set(re.findall(r"https?://[^\s)\"<>]+", text))),
    "link_targets": sorted(set(re.findall(r"\]\(([^)]+)\)", text))),
    "code_spans": sorted(set(re.findall(r"`([^`\n]+)`", text))),
    "fenced": sorted(fenced),
    "html_tags": sorted(re.findall(r"<[a-zA-Z][^>]*>", tags_text)),
    "paths": sorted(set(re.findall(
        r"(?:launchers|dist|src)/[A-Za-z0-9_./-]+"
        r"|%[A-Za-z]+%\\[A-Za-z0-9_\\.-]+"
        r"|~/\.[A-Za-z0-9_./-]+", text))),
    "versions": sorted(set(re.findall(r"\b\d+\.\d+(?:\.\d+)?\b", text))),
}, ensure_ascii=False, indent=2, sort_keys=True))
````

The before-copy of each file comes from the previous commit, so the
snapshot does not depend on remembering the old text:

```bash
git show HEAD:README.md > /tmp/readme.before.md
python3 -B /tmp/doc_snapshot.py /tmp/readme.before.md > /tmp/readme.before.json
```

---

### Task 1: README.md

**Files:**
- Modify: `README.md`
- Modify: `README.en.md:24` (one Arabic line)
- Test: `tests/test_docs_autodetect.js`, `tests/test_shortcuts.js`

**Interfaces:**
- Consumes: the two helpers above.
- Produces: nothing used by later tasks.

- [ ] **Step 1: Confirm the branch and create the helpers**

Run: `git switch docs/formal-arabic && git status -sb`
Expected: branch `docs/formal-arabic`, clean tree.

Create `/tmp/doc_dialect.py` and `/tmp/doc_snapshot.py` with the code above.

- [ ] **Step 2: Record the failing dialect baseline**

Run: `python3 -B /tmp/doc_dialect.py README.md`
Expected: `README.md: 100 dialect token(s)`, exit 1.

- [ ] **Step 3: Save the protected-strings baseline**

```bash
git show HEAD:README.md > /tmp/readme.before.md
git show HEAD:README.en.md > /tmp/en.before.md
python3 -B /tmp/doc_snapshot.py /tmp/readme.before.md > /tmp/readme.before.json
python3 -B /tmp/doc_snapshot.py /tmp/en.before.md > /tmp/en.before.json
```

- [ ] **Step 4: Rewrite the README in فصحى, in three passes**

Work through the file in this order, keeping every heading and list item:

1. Intro, screenshots, Windows box, features, requirements, install
   (`# SaveZone` through the end of `## التثبيت`).
2. Usage, privacy and permissions, troubleshooting, session-cookie
   section, logs (`## الاستخدام` through `اللوجات`).
3. Removal, architecture, development, report, license, update, and
   automatic downloads (`## الإزالة والتنظيف` to the end).

Apply the glossary. Convert future `هـ` to `سـ`/`سوف`, progressive `بـ`
to the present tense, and `ما...ش`/`مت...ش` to `لم`/`لا`. Keep every
backticked string, command, path, URL, and link target exactly as it is.
Translate the screenshot `alt` text and the Arabic comment inside the
bash fence; the snapshot normalises both.

- [ ] **Step 5: Rewrite the Arabic cross-link in README.en.md**

Replace line 24 with formal Arabic, keeping the link target `README.md`:

```markdown
> 🇪🇬 **بالعربية؟** اقرأ [نسخة README بالعربية](README.md) ←
```

- [ ] **Step 6: Run the dialect checker**

Run: `python3 -B /tmp/doc_dialect.py README.md README.en.md`
Expected: `README.md: 0 dialect token(s)` and `README.en.md: 0 dialect
token(s)`, exit 0.

- [ ] **Step 7: Prove the protected strings are unchanged**

```bash
python3 -B /tmp/doc_snapshot.py README.md > /tmp/readme.after.json
python3 -B /tmp/doc_snapshot.py README.en.md > /tmp/en.after.json
diff /tmp/readme.before.json /tmp/readme.after.json
diff /tmp/en.before.json /tmp/en.after.json
```

Expected: no output from either diff.

- [ ] **Step 8: Run the tests that read the README**

Run: `node tests/test_docs_autodetect.js && node tests/test_shortcuts.js`
Expected: `ok 7 checks` and `ok 19 checks`.

- [ ] **Step 9: Commit**

```bash
git add README.md README.en.md
git commit -m "docs: rewrite the Arabic README in formal Arabic" \
  -m "Why: the README was written in Egyptian colloquial; the user wants formal Arabic." \
  -m "What: rewrite all prose in Modern Standard Arabic, keeping structure, facts, commands, paths, links and technical terms unchanged. Also formalize the Arabic cross-link in README.en.md." \
  -m "Tests: dialect checker 0 hits; protected-strings snapshot identical; node tests/test_docs_autodetect.js and tests/test_shortcuts.js pass."
```

---

### Task 2: docs/START_HERE_AR.html

**Files:**
- Modify: `docs/START_HERE_AR.html`
- Test: the snapshot helper (tag and `href` preservation)

**Interfaces:**
- Consumes: the two helpers from Task 1.
- Produces: nothing used by later tasks.

- [ ] **Step 1: Record the failing dialect baseline**

Run: `python3 -B /tmp/doc_dialect.py docs/START_HERE_AR.html`
Expected: `docs/START_HERE_AR.html: 32 dialect token(s)`, exit 1.

- [ ] **Step 2: Save the protected-strings baseline**

```bash
git show HEAD:docs/START_HERE_AR.html > /tmp/start.before.html
python3 -B /tmp/doc_snapshot.py /tmp/start.before.html > /tmp/start.before.json
```

- [ ] **Step 3: Rewrite only the Arabic text nodes**

Translate the contents of `<title>`, `<h1>`, `<p>`, `<li>`, `<td>`,
`<th>`, `<strong>`, `<b>`, the `.badge` text, and the footer. Leave the
English `.label` line (`SAVEZONE · WINDOWS · 1.9.19`) unchanged. Do not
touch `<style>`, tags, attributes, classes, `href`/`src` values, or
`<code>` contents. Keep the version `1.9.19`, the date, and the command
paths exactly.

- [ ] **Step 4: Run the dialect checker**

Run: `python3 -B /tmp/doc_dialect.py docs/START_HERE_AR.html`
Expected: `0 dialect token(s)`, exit 0.

- [ ] **Step 5: Prove tags, attributes and code spans are unchanged**

```bash
python3 -B /tmp/doc_snapshot.py docs/START_HERE_AR.html > /tmp/start.after.json
diff /tmp/start.before.json /tmp/start.after.json
```

Expected: no output. The `html_tags` array must be identical.

- [ ] **Step 6: Commit**

```bash
git add docs/START_HERE_AR.html
git commit -m "docs: rewrite the Windows first-run page in formal Arabic" \
  -m "Why: the Arabic first-run page used Egyptian colloquial." \
  -m "What: translate every Arabic text node to Modern Standard Arabic; keep all HTML tags, attributes, CSS, commands and the 1.9.19 label unchanged." \
  -m "Tests: dialect checker 0 hits; protected-strings snapshot identical."
```

---

### Task 3: docs/README_WINDOWS_AR.txt

**Files:**
- Modify: `docs/README_WINDOWS_AR.txt`
- Test: the snapshot helper (path and version preservation)

**Interfaces:**
- Consumes: the two helpers from Task 1.
- Produces: nothing used by later tasks.

- [ ] **Step 1: Record the failing dialect baseline**

Run: `python3 -B /tmp/doc_dialect.py docs/README_WINDOWS_AR.txt`
Expected: `docs/README_WINDOWS_AR.txt: 10 dialect token(s)`, exit 1.

- [ ] **Step 2: Save the protected-strings baseline**

```bash
git show HEAD:docs/README_WINDOWS_AR.txt > /tmp/win.before.txt
python3 -B /tmp/doc_snapshot.py /tmp/win.before.txt > /tmp/win.before.json
```

- [ ] **Step 3: Rewrite the prose in فصحى**

Translate every sentence, keeping the same numbered steps and bullets.
Keep `1.2.0`, `1.3.0`, `3.10`, `Windows 10/11`, and every path such as
`launchers/windows/FIRST_RUN_Brave.cmd` and `dist/extension` unchanged.

- [ ] **Step 4: Run the dialect checker**

Run: `python3 -B /tmp/doc_dialect.py docs/README_WINDOWS_AR.txt`
Expected: `0 dialect token(s)`, exit 0.

- [ ] **Step 5: Prove paths and versions are unchanged**

```bash
python3 -B /tmp/doc_snapshot.py docs/README_WINDOWS_AR.txt > /tmp/win.after.json
diff /tmp/win.before.json /tmp/win.after.json
```

Expected: no output.

- [ ] **Step 6: Commit**

```bash
git add docs/README_WINDOWS_AR.txt
git commit -m "docs: rewrite the Windows Arabic notes in formal Arabic" \
  -m "Why: the Windows notes used Egyptian colloquial." \
  -m "What: translate the prose to Modern Standard Arabic; keep version labels, requirements and every command path unchanged." \
  -m "Tests: dialect checker 0 hits; protected-strings snapshot identical."
```

---

### Task 4: Whole-branch gate

**Files:**
- Verify only; no edits expected.

- [ ] **Step 1: Run the dialect checker on all three documents**

Run:

```bash
python3 -B /tmp/doc_dialect.py README.md README.en.md docs/START_HERE_AR.html docs/README_WINDOWS_AR.txt
```

Expected: every line reports `0 dialect token(s)`, exit 0.

- [ ] **Step 2: Search for colloquial verb forms the checker misses**

Run:

```bash
grep -nE 'هيفتح|هتفتح|هيعمل|هتعمل|هتظهر|هتفضل|هتلاقي|هتجهّز|بيشتغل|بيتفرج|بينزّل|بيكممل|بيقول|بيعمل|بتشتغل|اتجرب|اتصلح|اتضاف|اتعزلت|اتظبطت|اتغير|متحركش|متنسخش|متعطّلش|متبقاش|محتاجين|لسه' \
  README.md docs/START_HERE_AR.html docs/README_WINDOWS_AR.txt
```

Expected: no output. If a match is a protected command or an English
line, leave it; otherwise rewrite that sentence.

- [ ] **Step 3: Read the three files end to end**

Read each file completely. Check for dialect words outside the checker
list, broken sentence flow after translation, and any accidental change
of meaning. Fix inline and re-run Steps 1–2.

- [ ] **Step 4: Run the docs tests and the full suite**

```bash
node tests/test_docs_autodetect.js
node tests/test_shortcuts.js
PYTHONDONTWRITEBYTECODE=1 .venv/bin/python -B -m pytest -q
```

Expected: both Node suites pass; `618 passed`.

- [ ] **Step 5: Check the diff and push the branch**

```bash
git diff --check main...HEAD
git status -sb
git push -u origin docs/formal-arabic
```

Expected: no whitespace errors, clean tree, branch pushed. Do not merge.
