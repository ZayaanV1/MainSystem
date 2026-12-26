#!/usr/bin/env bash
#
# Copies the built desktop apps from this repo's `desktop` release to the public
# Knott repo, where the welcome page links to them. Run it after the desktop
# workflow finishes. It uses your own `gh` sign-in, so no token is stored.
#
#   scripts/publish-desktop.sh           copy both files, then check them
#   scripts/publish-desktop.sh --check   only check that the public files match

set -euo pipefail

SOURCE="ZayaanV1/MainSystem"
PUBLIC="ZayaanV1/Knott"
TAG="desktop"
FILES=(Knott-mac.dmg Knott-windows.msi)

work="$(mktemp -d)"
trap 'rm -rf "${work:?}"' EXIT
mkdir "$work/built" "$work/public"

for file in "${FILES[@]}"; do
  gh release download "$TAG" --repo "$SOURCE" --pattern "$file" --dir "$work/built"
done

if [ "${1:-}" != "--check" ]; then
  gh release view "$TAG" --repo "$PUBLIC" >/dev/null 2>&1 ||
    gh release create "$TAG" --repo "$PUBLIC" --title "Knott for desktop" \
      --notes "Knott for macOS and Windows. The app opens the planner in its own window."
  for file in "${FILES[@]}"; do
    gh release upload "$TAG" "$work/built/$file" --repo "$PUBLIC" --clobber
  done
fi

# Fetched without signing in, the way someone on the welcome page gets them.
for file in "${FILES[@]}"; do
  curl --fail --silent --show-error --location --output "$work/public/$file" \
    "https://github.com/$PUBLIC/releases/download/$TAG/$file"
  cmp "$work/built/$file" "$work/public/$file"
  echo "$file is public and matches the build."
done
