#!/usr/bin/env python3
"""Emit the page manifest for the Pradosha Kala pooja printable book.

Reads pradoshakalapooja.md, collects the pooja page plus every page it links to
(in recitation order, de-duplicated), and writes a JSON manifest that
`scripts/render-pradosha-pdf.mjs` consumes to render and print the PDF.

Usage:
    PROJECT_ROOT=/path/to/repo python3 scripts/build-pradosha-pdf.py --out manifest.json

Environment Variables:
    PROJECT_ROOT: Project root (default: current directory)
"""

import argparse
import json
import os
import re
import sys
from pathlib import Path

LINK_RE = re.compile(r'^\s*\*\s*\[([^\]]+)\]\(([^)]+)\)\s*$')


def slug_for(href):
    """Turn a markdown link target (foo.md, /foo/, foo) into a site slug."""
    href = href.strip().split('#')[0].strip('/')
    if href.endswith('.md'):
        href = href[:-3]
    return href


def collect_pages(project_root):
    """Return [{slug, label}] for the pradosha page plus its linked pages, in order."""
    src = project_root / 'pradoshakalapooja.md'
    if not src.exists():
        print(f'Error: {src} not found', file=sys.stderr)
        sys.exit(1)

    pages = [{'slug': 'pradoshakalapooja', 'label': 'Pradosha Kalam'}]
    seen = {'pradoshakalapooja'}

    for line in src.read_text(encoding='utf-8').splitlines():
        m = LINK_RE.match(line)
        if not m:
            continue
        label, href = m.group(1), m.group(2)
        if href.startswith(('http://', 'https://', 'mailto:')):
            continue
        slug = slug_for(href)
        if not slug or slug in seen:
            continue
        seen.add(slug)
        pages.append({'slug': slug, 'label': label})

    return pages


def main():
    project_root = Path(os.getenv('PROJECT_ROOT', os.getcwd())).resolve()
    if not project_root.exists():
        print(f'Error: PROJECT_ROOT not found: {project_root}', file=sys.stderr)
        sys.exit(1)

    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--out', required=True, help='output manifest JSON path')
    args = ap.parse_args()

    pages = collect_pages(project_root)

    out = Path(args.out).resolve()
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(pages, ensure_ascii=False, indent=2), encoding='utf-8')

    print(f'Collected {len(pages)} pages -> {out}', file=sys.stderr)
    for i, p in enumerate(pages, start=1):
        print(f'  {i:2d}. {p["slug"]}', file=sys.stderr)


if __name__ == '__main__':
    main()
