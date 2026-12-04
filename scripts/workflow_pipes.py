#!/usr/bin/env python3
"""
Every workflow step that pipes into `tee` runs with pipefail. Without a `shell:`, a Linux step runs `bash -e {0}`: a
pipeline's status is its last command's, so `reader | tee summary` shows tee's success when the reader failed, and a failed
read, check or store write reads green. A step is guarded when its own `shell: bash`, its job's or the workflow's
`defaults.run.shell: bash` (which GitHub runs as `bash --noprofile --norc -eo pipefail {0}`) or a `set -o pipefail` in its
script covers it.

  workflow_pipes.py            checks .github/workflows/*.yml; prints each unguarded step and exits 1

Read line by line, by indentation, as the workflows are written (two spaces a level): standard library only, so it runs
on the runner's own python3.
"""
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
WORKFLOWS = os.path.join(HERE, "..", ".github", "workflows")

TEE = re.compile(r"\|\s*tee\b")
PIPEFAIL = re.compile(r"^\s*set\b[^\n#]*\bpipefail\b", re.M)
RUN = re.compile(r"^(\s*)(- )?run:\s*(.*)$")


def indent(line: str) -> int:
    return len(line) - len(line.lstrip(" "))


def block(lines, start, deeper_than):
    """The lines after `start` that are blank or indented deeper than `deeper_than`."""
    out = []
    for line in lines[start + 1:]:
        if line.strip() and indent(line) <= deeper_than:
            break
        out.append(line)
    return out


def bash_default(lines, start, end, at):
    """Whether lines[start:end] hold `defaults:` at indent `at` with `run:` and `shell: bash` under it."""
    for i in range(start, end):
        if lines[i].rstrip() == " " * at + "defaults:":
            under = block(lines, i, at)
            for j, line in enumerate(under):
                if line.rstrip() == " " * (at + 2) + "run:":
                    if any(l.rstrip() == " " * (at + 4) + "shell: bash" for l in block(under, j, at + 2)):
                        return True
    return False


def unguarded(text: str):
    """[(line number, the run's first line)] for each step that pipes into tee with no pipefail."""
    lines = text.splitlines()
    jobs = next((i for i, l in enumerate(lines) if l.rstrip() == "jobs:"), len(lines))
    workflow_bash = bash_default(lines, 0, jobs, 0)
    found = []
    for n, line in enumerate(lines):
        m = RUN.match(line)
        if not m:
            continue
        key = len(m.group(1)) + (2 if m.group(2) else 0)
        value = m.group(3)
        body = "\n".join(block(lines, n, key)) if value[:1] in ("|", ">") else value
        if not TEE.search(body) or PIPEFAIL.search(body):
            continue
        # The step: from its "- " line to the next line at its dash or less.
        step = n if m.group(2) else next(i for i in range(n, -1, -1) if lines[i].lstrip().startswith("- ") and indent(lines[i]) == key - 2)
        step_lines = [lines[step]] + block(lines, step, key - 2)
        shells = [l.strip() for l in step_lines if indent(l) == key and l.strip().startswith("shell:")]
        if shells:
            if shells[0] == "shell: bash":
                continue
            found.append((n + 1, line.strip()))
            continue
        # The job: the nearest key two spaces in, after `jobs:`.
        job = next((i for i in range(n, jobs, -1) if indent(lines[i]) == 2 and lines[i].strip().endswith(":")), None)
        if job is not None:
            end = job + 1 + len(block(lines, job, 2))
            if bash_default(lines, job, end, 4):
                continue
        if workflow_bash:
            continue
        found.append((n + 1, line.strip()))
    return found


def main() -> None:
    bad = []
    for name in sorted(os.listdir(WORKFLOWS)):
        if name.endswith((".yml", ".yaml")):
            with open(os.path.join(WORKFLOWS, name), encoding="utf-8") as f:
                bad += [f".github/workflows/{name}:{n}: {first}" for n, first in unguarded(f.read())]
    for b in bad:
        print(f"{b}  (pipes into tee with no pipefail: set `shell: bash` or `set -o pipefail`)")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
