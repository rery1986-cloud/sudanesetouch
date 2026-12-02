#!/bin/sh
set -e
rm -rf _site && mkdir _site
cp index.html sw.js manifest.json apple-touch-icon.png _site/
cp -r assets _site/assets
