'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {parseHatena,scanMath,prepareTex,safeUrl}=require('../src/hatena');

test('Hatena inline and standalone math, escaped and nested brackets, preserving line numbers',()=>{
  const s=String.raw`説明[tex:\sqrt[3]{x}] です。
[tex:\left\[x\right\]]
[tex:
\begin{align*}
a &= b\\
c &= d
\end{align*}]
* 次の節`;
  const p=parseHatena(s);
  assert.equal(p.mathCount,3);assert.equal(p.problems.length,0);
  assert.equal((p.html.match(/class="katex"/g)||[]).length,3);
  assert.equal(p.headings[0].line,7);
  assert.match(p.html,/class="math-inline"/);assert.match(p.html,/class="math-block"/);
});
test('unclosed formula does not absorb later tags',()=>{
  const p=parseHatena('a [tex:x\nb [tex:y]\n* 見出し');
  assert.equal(p.mathCount,1);assert.equal(p.problems.length,1);
  assert.equal(p.problems[0].line,0);assert.equal(p.problems[0].column,2);
  assert.equal(p.headings[0].line,2);
});
test('invalid KaTeX is visible and diagnosed, mbox is supported',()=>{
  const p=parseHatena(String.raw`[tex:\unknowncommand{x}]
[tex:\mbox{文字}]`);
  assert.equal(p.mathCount,2);assert.equal(p.problems.length,1);
  assert.match(p.html,/math-error/);assert.equal(p.problems[0].line,0);
});
test('formatting, TOC, lists, tables, quote, code and details',()=>{
  const p=parseHatena('[:contents]\n* 定理\n** 証明\n- 一\n-- 二\n\n|*項目|*値|\n|a|b|\n>>\n引用\n<<\n>||\nconst x = "<script>";\n||<\n<details>\n<summary>補足</summary>\n説明\n</details>\n====');
  for(const tag of ['<nav','<h2','<h3','<ul','<li','<table','<th','<blockquote','<pre','<details','<summary','<hr'])assert.ok(p.html.includes(tag),tag);
  assert.match(p.html,/href="#section-2"/);assert.match(p.html,/&lt;script&gt;/);
  assert.equal(p.headings.length,2);
});
test('arbitrary HTML and dangerous URL schemes do not execute',()=>{
  const p=parseHatena('<script>alert(1)</script>\n<img src=x onerror=alert(1)>\n<a href="javascript:alert(1)">x</a>\n<b onclick="alert(1)">強調</b>\n[https://example.com:title=リンク]\n[f:id:author:20260101000000j:plain]');
  assert.doesNotMatch(p.html,/<script|<img|<a href="javascript:|<strong onclick=/i);
  assert.match(p.html,/<strong>強調<\/strong>/);
  assert.match(p.html,/data-external="https:\/\/example.com\//);
  assert.match(p.html,/https:\/\/f.hatena.ne.jp\/author\/20260101000000/);
  assert.equal(safeUrl('javascript:alert(1)'),null);
});
test('BOM and CRLF normalized',()=>{
  const p=parseHatena('\uFEFF* タイトル\r\n\r\n[tex:x]\r\n');
  assert.equal(p.lineCount,4);assert.equal(p.headings[0].line,0);assert.equal(p.mathCount,1);
});

test('literal less-than in rendered TeX is warned at each exact source position',()=>{
  const source=String.raw`説明 [tex:a<b<c] と [tex:x<y]
[tex:
  \begin{align*}
  A &< B\\
  C &< D
  \end{align*}]
[tex:\sqrt[3]{x}<y]`;
  const p=parseHatena(source);
  assert.equal(p.mathCount,4);
  assert.equal((p.html.match(/class="katex"/g)||[]).length,4);
  assert.equal(p.problems.length,6);
  const lines=source.split('\n');
  const expected=lines.flatMap((text,line)=>Array.from(text.matchAll(/</g),match=>[line,match.index,1]));
  assert.deepEqual(p.problems.map(({line,column,length})=>[line,column,length]),expected);
  for(const warning of p.problems){
    assert.equal(warning.code,'hatena-raw-less-than');
    assert.match(warning.message,/\\lt/);
  }
});
test('less-than warnings ignore body text, HTML, code blocks and TeX commands',()=>{
  const p=parseHatena(String.raw`x < y
<b>強調</b>
[tex:a\lt b\leq c>d]
>||
[tex:a<b]
||<
[tex:x\lt y]`);
  assert.equal(p.problems.length,0);
  assert.doesNotMatch(p.html,/math-error/);
});
test('less-than compatibility warning coexists with a KaTeX error',()=>{
  const p=parseHatena(String.raw`[tex:a<\unknowncommand{b}]`);
  assert.equal(p.problems.length,2);
  assert.equal(p.problems.filter(problem=>problem.code==='hatena-raw-less-than').length,1);
  assert.match(p.html,/math-error/);
});
test('less-than warning positions survive CRLF line endings',()=>{
  const p=parseHatena('前置き\r\n[tex:a\r\n < b]');
  assert.deepEqual(p.problems.map(({line,column,length})=>[line,column,length]),[[2,1,1]]);
});
