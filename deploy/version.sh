#!/usr/bin/env bash
# The version being released: MM-DD-YY-NN, NN counting the day's releases from 00. Releases are
# git tags (v12-29-26-00); a commit that already has today's tag keeps it.
set -euo pipefail
day=${1:-$(date +%m-%d-%y)}
have=$(git tag --points-at HEAD --list "v$day-*" | sort | tail -1)
if [ -n "$have" ]; then echo "${have#v}"; exit; fi
last=$(git tag --list "v$day-*" | sort | tail -1)
if [ -n "$last" ]; then n=$((10#${last##*-} + 1)); else n=0; fi
printf '%s-%02d\n' "$day" "$n"
