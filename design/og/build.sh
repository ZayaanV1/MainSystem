#!/bin/sh
# Renders public/og.png, the picture shown when someone shares a link to
# getknott.dev: the welcome page's warm ground and green glow behind the KNOTT
# wordmark (design/og/og.mvg). Needs ImageMagick 6 or later.
# Colours are written here, not in src/styles/tokens.css, because this is a
# picture, not app UI.
set -e
cd "$(dirname "$0")/../.."
convert -size 1200x1200 radial-gradient:'#94BBA7-#EAE4DE' -resize '1200x630!' \
  -gravity northwest -draw "$(grep -v '^#' design/og/og.mvg)" \
  -dither FloydSteinberg -colors 200 -strip -define png:compression-level=9 public/og.png
echo "public/og.png: $(identify -format '%wx%h' public/og.png)"
