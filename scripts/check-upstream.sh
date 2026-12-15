#!/usr/bin/env bash
# Checks the integrations the card reads, listed in test/upstream.json: is there a newer version than the one
# tested, and does its code still contain the names the card relies on (translation keys, attributes, states)?
# Prints a Markdown report and exits 3 when there is something to look at. Needs gh (signed in), jq and tar.
# shortcut: a name being in the code does not prove it still means the same; a new version is flagged for a look.
set -euo pipefail
list=${1:-test/upstream.json}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
found=0

for i in $(seq 0 $(($(jq length "$list") - 1))); do
  repo=$(jq -r ".[$i].repo" "$list")
  tested=$(jq -r ".[$i].tested" "$list")
  # Releases where there are any, else the newest commit of the default branch.
  if ! latest=$(gh api "repos/$repo/releases/latest" --jq .tag_name 2>/dev/null); then
    latest=$(gh api "repos/$repo/commits/HEAD" --jq .sha | cut -c1-7)
  fi
  mkdir "$work/$i"
  gh api "repos/$repo/tarball/$latest" >"$work/$i.tgz"
  tar -xzf "$work/$i.tgz" -C "$work/$i"
  missing=()
  while IFS= read -r name; do
    grep -rqF -- "$name" "$work/$i" || missing+=("$name")
  done < <(jq -r ".[$i].names[]" "$list")

  line="- [$repo](https://github.com/$repo): tested \`$tested\`"
  if [ "$latest" != "$tested" ]; then
    line+=", new \`$latest\` ([changes](https://github.com/$repo/compare/$tested...$latest))"
    found=1
  else
    line+=", up to date"
  fi
  if [ ${#missing[@]} -gt 0 ]; then
    line+=". **Missing from the code:** $(printf '`%s` ' "${missing[@]}")"
    found=1
  fi
  echo "$line"
done

if [ $found = 1 ]; then
  echo
  echo "Check the card against the new versions (test HA, unit tests in test/chargespot-card.test.ts), then update \`tested\` in test/upstream.json."
  exit 3
fi
