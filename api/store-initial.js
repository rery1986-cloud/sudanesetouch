"use strict";

const zlib = require("zlib");
const GLYPHS = {
  A:["01110","10001","10001","11111","10001","10001","10001"],
  B:["11110","10001","10001","11110","10001","10001","11110"],
  C:["01111","10000","10000","10000","10000","10000","01111"],
  D:["11110","10001","10001","10001","10001","10001","11110"],
  E:["11111","10000","10000","11110","10000","10000","11111"],
  F:["11111","10000","10000","11110","10000","10000","10000"],
  G:["01111","10000","10000","10111","10001","10001","01111"],
  H:["10001","10001","10001","11111","10001","10001","10001"],
  I:["11111","00100","00100","00100","00100","00100","11111"],
  J:["00111","00010","00010","00010","10010","10010","01100"],
  K:["10001","10010","10100","11000","10100","10010","10001"],
  L:["10000","10000","10000","10000","10000","10000","11111"],
  M:["10001","11011","10101","10101","10001","10001","10001"],
  N:["10001","11001","10101","10011","10001","10001","10001"],
  O:["01110","10001","10001","10001","10001","10001","01110"],
  P:["11110","10001","10001","11110","10000","10000","10000"],
  Q:["01110","10001","10001","10001","10101","10010","01101"],
  R:["11110","10001","10001","11110","10100","10010","10001"],
  S:["01111","10000","10000","01110","00001","00001","11110"],
  T:["11111","00100","00100","00100","00100","00100","00100"],
  U:["10001","10001","10001","10001","10001","10001","01110"],
  V:["10001","10001","10001","10001","10001","01010","00100"],
  W:["10001","10001","10001","10101","10101","10101","01010"],
  X:["10001","10001","01010","00100","01010","10001","10001"],
  Y:["10001","10001","01010","00100","00100","00100","00100"],
  Z:["11111","00001","00010","00100","01000","10000","11111"]
};
function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) {
    c ^= byte;
    for (let k=0;k<8;k++) c = (c >>> 1) ^ ((c & 1) ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const name = Buffer.from(type);
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length,0); name.copy(out,4); data.copy(out,8);
  out.writeUInt32BE(crc32(Buffer.concat([name,data])),8+data.length);
  return out;
}
function makePng(letter) {
  const size=256, pixels=Buffer.alloc((size*4+1)*size);
  const bg=[250,247,242,255], fg=[109,26,54,255];
  for(let y=0;y<size;y++) {
    const row=y*(size*4+1); pixels[row]=0;
    for(let x=0;x<size;x++) {
      const dx=x-127.5, dy=y-127.5;
      const inside=dx*dx+dy*dy<=122*122;
      const color=inside?bg:[255,255,255,0];
      const p=row+1+x*4;
      pixels[p]=color[0]; pixels[p+1]=color[1]; pixels[p+2]=color[2]; pixels[p+3]=color[3];
    }
  }
  const glyph=GLYPHS[letter] || GLYPHS["?"] || ["11111","10001","00110","00100","00100","00000","00100"];
  const scale=18, gw=5*scale, gh=7*scale, left=Math.floor((size-gw)/2), top=Math.floor((size-gh)/2);
  for(let gy=0;gy<glyph.length;gy++) for(let gx=0;gx<glyph[gy].length;gx++) if(glyph[gy][gx]==="1") {
    for(let yy=0;yy<scale;yy++) for(let xx=0;xx<scale;xx++) {
      const x=left+gx*scale+xx,y=top+gy*scale+yy, p=y*(size*4+1)+1+x*4;
      pixels[p]=fg[0];pixels[p+1]=fg[1];pixels[p+2]=fg[2];pixels[p+3]=fg[3];
    }
  }
  const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(size,0);ihdr.writeUInt32BE(size,4);ihdr[8]=8;ihdr[9]=6;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk("IHDR",ihdr),chunk("IDAT",zlib.deflateSync(pixels)),chunk("IEND",Buffer.alloc(0))]);
}
module.exports = function handler(req,res) {
  const method=String(req.method||"").toUpperCase();
  if(method!=="GET"&&method!=="HEAD"){res.setHeader("Allow","GET, HEAD");res.statusCode=405;return res.end();}
  const raw=String((req.query&&req.query.letter)||"").trim();
  const letter=Array.from(raw)[0]||"م";
  const png=makePng(letter.toUpperCase());
  res.statusCode=200;
  res.setHeader("Content-Type","image/png");
  res.setHeader("Content-Length",String(png.length));
  res.setHeader("Cache-Control","public, max-age=300, s-maxage=300");
  res.setHeader("X-Content-Type-Options","nosniff");
  return res.end(method==="HEAD"?undefined:png);
};
