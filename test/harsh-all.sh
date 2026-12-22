#!/bin/sh
# Runs the harsh test on all cores and joins the results.   sh test/harsh-all.sh
cd "$(dirname "$0")"; for z in Balkans California Utah rest; do ONLY=$z node harsh.js > /tmp/harsh_$z.json & done; wait
node -e "const fs=require('fs');const R=Object.assign({},...['Balkans','California','Utah','rest'].map(z=>JSON.parse(fs.readFileSync('/tmp/harsh_'+z+'.json'))));R.quakes_per_row=+(process.env.N||200);fs.writeFileSync('harsh-results.json',JSON.stringify(R,null,1));console.log(JSON.stringify(R).replace(/},\"/g,'},\n\"'))"
