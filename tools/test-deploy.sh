#!/usr/bin/env bash
# Tests for deploy.sh's stale-clone check, in a throwaway repo with a fake `vercel`. Nothing real is deployed.
#   bash tools/test-deploy.sh
set -euo pipefail
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
export GIT_CONFIG_GLOBAL=/dev/null GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t
mkdir "$T/bin"; printf '#!/bin/sh\necho x >> "%s/deployed"\n' "$T" > "$T/bin/vercel"; chmod +x "$T/bin/vercel"
export PATH="$T/bin:$PATH"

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
mv "$T/origin" "$T/gone"
try "main cannot be read: refused, not guessed"      4 0 a
mv "$T/gone" "$T/origin"; rm -r "$T/a/.vercel"
try "a clone with no project is refused"             5 0 a
