#!/usr/bin/env bash
# Tests for deploy.sh's stale-clone check and facts check, in a throwaway repo with a fake `vercel`. Nothing real is deployed.
#   bash tools/test-deploy.sh
set -euo pipefail
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
export GIT_CONFIG_GLOBAL=/dev/null GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t
mkdir "$T/bin"; printf '#!/bin/sh\necho x >> "%s/deployed"\n' "$T" > "$T/bin/vercel"; chmod +x "$T/bin/vercel"
export PATH="$T/bin:$PATH" HOME="$T/home"  # an empty home: the real facts tool is never run from here

git init -q --bare -b main "$T/origin"
git clone -q "$T/origin" "$T/a" 2>/dev/null
cp "$SRC/deploy.sh" "$T/a/"
printf '.vercel\nversion.json\n' > "$T/a/.gitignore"; touch "$T/a/brain.html" "$T/a/showcase.html"
git -C "$T/a" add -A; git -C "$T/a" commit -qm one; git -C "$T/a" push -q origin HEAD:main
git clone -q "$T/origin" "$T/old"
for c in a old; do mkdir "$T/$c/.vercel"; echo '{}' > "$T/$c/.vercel/project.json"; done
echo redirects > "$T/a/vercel.json"; git -C "$T/a" add -A; git -C "$T/a" commit -qm two; git -C "$T/a" push -q origin HEAD:main

try() {  # try <what> <want exit> <want deploys> <clone> [flags]
  local what="$1" want="$2" ships="$3" clone="$4" rc=0 n; shift 4
  rm -f "$T/deployed"; bash "$T/$clone/deploy.sh" "$@" >"$T/out" 2>&1 || rc=$?
  n="$( [[ -f "$T/deployed" ]] && wc -l < "$T/deployed" | tr -d ' ' || echo 0)"
  if [[ "$rc" -ne "$want" || "$n" -ne "$ships" ]]; then
    echo "FAIL $what: exit $rc, $n deploys (want $want, $ships)"; cat "$T/out"; exit 1
  fi
  echo "ok   $what"
}
try "a clone with all of main deploys"               0 1 a
try "an old clone is refused"                        4 0 old
try "an old clone is refused with --allow-dirty too" 4 0 old --allow-dirty
try "an old clone may still do a dry run"            0 0 old --dry-run
git -C "$T/old" pull -q origin main
try "the same clone, brought up to date, deploys"    0 1 old
echo ahead > "$T/a/new"; git -C "$T/a" add -A; git -C "$T/a" commit -qm three
try "a clone ahead of main deploys"                  0 1 a

said() { grep -qF -- "$1" "$T/out" || { echo "FAIL: did not say '$1'"; cat "$T/out"; exit 1; }; }
said "the facts check is not on this machine"
mkdir -p "$HOME/agent-system/scripts"
tool() {  # tool <exit code> <first day it blocks>: a stand-in that notes its arguments
  printf 'BLOCK_FROM = "%s"\nimport sys\nopen("%s", "w").write("|".join(sys.argv[1:]))\nsys.exit(%s)\n' "$2" "$T/args" "$1" \
    > "$HOME/agent-system/scripts/site_facts_check.py"
}
tool 0 2000-01-01
try "the facts check passes: deploys"                0 1 a
tool 6 2000-01-01
try "the facts check stops it: no deploy"            6 0 a
said "stopped by the facts check"
rm -f "$T/a/version.json"
try "it stops a dry run too"                         6 0 a --dry-run
[[ ! -f "$T/a/version.json" ]] || { echo "FAIL: stamped a release that was stopped"; exit 1; }
try "--stamp-only does not run it"                   0 0 a --stamp-only
try "--facts-ok needs a reason"                      2 0 a --facts-ok
try "--facts-ok does not swallow the next flag"      2 0 a --facts-ok --dry-run
tool 0 2000-01-01
try "--facts-ok hands the reason to the tool"        0 0 a --facts-ok "he said so today" --dry-run
grep -qF -- "--facts-ok=he said so today" "$T/args" || { echo "FAIL: the reason was lost"; exit 1; }
tool 1 2999-01-01
try "a broken tool before the date: goes on"         0 1 a
said "facts NOT checked"
tool 1 2000-01-01
try "a broken tool after the date: stops"            6 0 a
try "a broken tool after the date, let through"      0 1 a --facts-ok "tool is broken"
rm -r "$HOME/agent-system"

mv "$T/origin" "$T/gone"
try "main cannot be read: refused, not guessed"      4 0 a
mv "$T/gone" "$T/origin"; rm -r "$T/a/.vercel"
try "a clone with no project is refused"             5 0 a
