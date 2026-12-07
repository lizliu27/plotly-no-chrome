#!/bin/sh
# Reference only: render the same figure in installed Chrome, same plotly.js file.
# usage: ./ref.sh figs/line.json out/line  -> out/line.chrome.svg (Plotly.toImage svg) + out/line.chrome.png (Chrome screenshot)
set -e
FIG=$1; OUT=$2; DIR=$(cd "$(dirname "$0")/.." && pwd)
CHROME=${CHROME:-"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"}
TMP=$(mktemp -d)
read W H <<SIZE
$(node -e 'const l=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).layout||{};const a=l.autosize===true;console.log((!a&&l.width)||700,(!a&&l.height)||500)' "$FIG")
SIZE
for MODE in svg shot; do
cat > $TMP/$MODE.html <<HTML
<!DOCTYPE html><html><head><style>body{margin:0}
@font-face{font-family:"Open Sans";src:url(file://$DIR/fonts/OpenSans-Regular.ttf);font-weight:400;font-style:normal}
@font-face{font-family:"Open Sans";src:url(file://$DIR/fonts/OpenSans-Bold.ttf);font-weight:700;font-style:normal}
@font-face{font-family:"Open Sans";src:url(file://$DIR/fonts/OpenSans-Italic.ttf);font-weight:400;font-style:italic}
@font-face{font-family:"Open Sans";src:url(file://$DIR/fonts/OpenSans-BoldItalic.ttf);font-weight:700;font-style:italic}
</style>
<script src="file://$DIR/node_modules/plotly.js-dist-min/plotly.min.js"></script></head><body><div id="gd"></div><script>document.fonts.load('12px "Open Sans"').then(()=>document.fonts.load('bold 12px "Open Sans"')).then(()=>{
const fig = $(cat $FIG);
Plotly.newPlot('gd', fig.data, Object.assign({}, fig.layout, {width:$W, height:$H}), {staticPlot:true}).then(gd => {
  if ('$MODE' === 'svg') return Plotly.toImage(gd, {format:'svg', width:$W, height:$H}).then(u => {
    document.body.innerHTML = '<pre id="out"></pre>';
    document.getElementById('out').textContent = btoa(unescape(encodeURIComponent(decodeURIComponent(u.replace(/^data:image\/svg\+xml,/, '')))));
  });
});});
</script></body></html>
HTML
done
"$CHROME" $CHROME_FLAGS --headless --disable-gpu --allow-file-access-from-files --virtual-time-budget=5000 --dump-dom "file://$TMP/svg.html" 2>/dev/null \
  | sed -n 's/.*<pre id="out">\([^<]*\)<\/pre>.*/\1/p' | base64 -d > $OUT.chrome.svg
"$CHROME" $CHROME_FLAGS --headless --disable-gpu --allow-file-access-from-files --hide-scrollbars --window-size=$W,$H --force-device-scale-factor=1 --virtual-time-budget=5000 --screenshot=$OUT.chrome.png "file://$TMP/shot.html" >/dev/null 2>&1
rm -rf $TMP
