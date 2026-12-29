'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {buildScrollMap}=require('../media/scroll-map');
const {parseHatena}=require('../src/hatena');

test('actual anchor heights and gaps interpolate in both directions',()=>{
  const map=buildScrollMap([
    {start:0,end:0,top:80,bottom:100},
    {start:3,end:3,top:140,bottom:175},
    {start:7,end:7,top:360,bottom:390},
  ],12,560);
  assert.equal(map.offsetAt(1.5),110);
  assert.equal(map.offsetAt(5),250);
  assert.equal(map.lineAt(250),5);
  assert.equal(map.lineAt(50),0);
});
test('multiline math uses the range bottom, not the nearest start',()=>{
  const map=buildScrollMap([
    {start:2,end:5,top:100,bottom:220},
    {start:8,end:8,top:300,bottom:320},
  ],10,380);
  assert.equal(map.offsetAt(4),160);
  assert.equal(map.lineAt(160),4);
  assert.equal(map.offsetAt(6),220);
  assert.equal(map.offsetAt(7),260);
});
test('real starts outrank a range end and container duplicate',()=>{
  const map=buildScrollMap([
    {start:1,end:3,top:50,bottom:200},
    {start:4,end:4,top:210,bottom:255,priority:1},
    {start:4,end:4,top:225,bottom:250,priority:2},
  ],10,500);
  assert.equal(map.offsetAt(4),225);
  assert.equal(map.lineAt(225),4);
});
test('overlapping rects and compressed ranges remain monotonic',()=>{
  const map=buildScrollMap([
    {start:1,end:4,top:90,bottom:200},
    {start:2,end:2,top:75,bottom:78},
    {start:6,end:6,top:250,bottom:260},
  ],8,300);
  for(let i=0;i<8;i+=.25){
    assert.ok(map.offsetAt(i)<=map.offsetAt(i+.25));
    assert.ok(Number.isFinite(map.lineAt(map.offsetAt(i))));
  }
});
test('rerender restores interpolated line, header, and tail scroll position',()=>{
  const old=buildScrollMap([{start:0,end:0,top:100,bottom:130},{start:2,end:2,top:200,bottom:260}],4,300);
  const next=buildScrollMap([{start:0,end:0,top:120,bottom:140},{start:2,end:2,top:320,bottom:380}],4,420);
  assert.equal(next.offsetForAnchor(old.anchorAt(50)),60);
  assert.equal(next.offsetForAnchor(old.anchorAt(150)),220);
  assert.equal(next.offsetForAnchor(old.anchorAt(275)),395);
  assert.equal(next.offsetForAnchor(old.anchorAt(315)),435);
});
test('empty or single-line article maps safely',()=>{
  const map=buildScrollMap([],1,20);
  assert.equal(map.offsetAt(0),0);
  assert.equal(map.lineAt(100),0);
  assert.ok(Number.isFinite(map.lineAt(10)));
});
test('parser supplies ranges for multiline formula, code and details',()=>{
  const source=String.raw`[tex:
\begin{align*}
a&=b\\
c&=d
\end{align*}]
>||
code
||<
<details>
<summary>補足</summary>
本文
</details>
* 次`;
  const p=parseHatena(source);
  assert.equal(p.problems.length,0);
  assert.match(p.html,/<div data-line="0" data-line-end="4" class="equation">/);
  assert.match(p.html,/data-math-line="0" data-math-end-line="4"/);
  assert.match(p.html,/<pre data-line="5" data-line-end="7">/);
  assert.match(p.html,/<details data-line="8" data-line-end="11">/);
  assert.equal(p.headings[0].line,12);
});
