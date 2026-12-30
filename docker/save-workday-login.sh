#!/bin/sh
set -eu
test -t 0 || { echo "Run this command in an interactive terminal." >&2; exit 1; }
test "$#" = 2 || { echo "Provide a profile ID and saved job ID." >&2; exit 1; }
printf 'Enter the existing Workday password for the selected employer (hidden): '
original=$(stty -g)
trap 'stty "$original"' EXIT
stty -echo
IFS= read -r password
stty "$original"
printf '\n'
test -n "$password" || exit 1
printf '%s' "$password" | node --experimental-strip-types docker/save-workday-login.mjs "$1" "$2"
