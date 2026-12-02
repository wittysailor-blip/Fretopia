#!/usr/bin/env bash
# Publish GitHub Pages: the main app at the site root and Fretopia XT (the crosstalk test build) under /xt/.
#   tools/publish_pages.sh <main-ref> <xt-ref>      e.g. tools/publish_pages.sh origin/main origin/crosstalk-xt
# Builds one tree (main's files + xt/ = the XT branch's files) and commits it on top of gh-pages, so neither app
# overwrites the other. Pushes gh-pages.
set -euo pipefail
MAIN=${1:-origin/main}; XTREF=${2:-origin/crosstalk-xt}
git fetch -q origin +refs/heads/main:refs/remotes/origin/main +refs/heads/gh-pages:refs/remotes/origin/gh-pages +refs/heads/crosstalk-xt:refs/remotes/origin/crosstalk-xt
export GIT_INDEX_FILE=$(mktemp -u)
git read-tree --empty
git read-tree "$MAIN"
git read-tree --prefix=xt/ "$XTREF"
TREE=$(git write-tree)
unset GIT_INDEX_FILE
PARENT=$(git rev-parse origin/gh-pages)
COMMIT=$(git commit-tree "$TREE" -p "$PARENT" -m "Pages: main $(git rev-parse --short "$MAIN") at /, Fretopia XT $(git rev-parse --short "$XTREF") at /xt/")
git push -q origin "$COMMIT:refs/heads/gh-pages"
echo "published $COMMIT"
