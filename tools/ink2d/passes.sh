#!/bin/bash
# Render the 4 passes of one InkScene props file: beauty (no outlines), id, normal, depth.
# usage: passes.sh <bundle dir> <props.json> <out prefix>
set -e
B=$1; P=$2; O=$3
CHROME=/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell
for pass in beauty id normal depth char; do
  python3 -c "import json,sys; p=json.load(open('$P')); p['pass']='$pass'; p['outline']=False; json.dump(p,open('$O.$pass.props.json','w'))"
  npx remotion still "$B" InkScene "$O.$pass.png" --props="$O.$pass.props.json" --frame=0 --log=error --browser-executable=$CHROME --gl=swangle --timeout=240000 --image-format=png
done
