#!/bin/sh
# Zet alleen de app-bestanden (geen PDF's, geen node_modules) online op Cloudflare Pages.
set -e
cd "$(dirname "$0")"
rm -rf dist && mkdir -p dist/lib
cp index.html app.mjs tellijst.mjs sw.js manifest.json icoon-192.png icoon-512.png dist/
cp lib/*.mjs lib/*.js dist/lib/
npx --yes wrangler@4 pages deploy dist --project-name tellijst --branch main --commit-dirty=true
