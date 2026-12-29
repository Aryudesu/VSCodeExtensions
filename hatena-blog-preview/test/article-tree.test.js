'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {articlePathMeta,buildArticleTree}=require('../src/article-tree');

const article=(p,relative=p,workspaceKey='workspace')=>({...articlePathMeta(p,relative,workspaceKey),uri:p});

test('archive years are preserved, with articles in descending date order',()=>{
  const roots=buildArticleTree([
    article('2025/20251227/1_古い記事.txt'),
    article('2026/20261220/2_記事.txt'),
    article('2026/20261228/1_新しい記事.txt'),
    article('20261229/日付直下の記事.txt')
  ]);
  assert.deepEqual(roots.map(x=>[x.kind,x.year,x.size]),[['year','2026',3],['year','2025',1]]);
  assert.deepEqual(roots[0].children.map(x=>x.title),['日付直下の記事','新しい記事','記事']);
  assert.equal(roots[0].children[0].dateLabel,'2026/12/29');
});
test('draft and temporary folder trees preserve real nested paths and count articles',()=>{
  const roots=buildArticleTree([
    article('2026/20261227/1_公開済み.txt'),
    article('執筆中/数論/1_記事.txt'),
    article('執筆中/数論/2027/2_別の記事.hatena'),
    article('執筆中/メモ.md'),
    article('drafts/notes/積分.txt'),
    article('README.md')
  ]);
  const drafts=roots.find(n=>n.name==='執筆中');
  assert.equal(drafts.size,3);
  assert.deepEqual(drafts.children.map(x=>x.kind),['folder','article']);
  assert.equal(drafts.children[0].name,'数論');
  assert.equal(drafts.children[0].size,2);
  assert.equal(drafts.children[0].children[0].name,'2027');
  assert.equal(drafts.children[0].children[0].children[0].title,'別の記事');
  assert.equal(roots.find(n=>n.name==='drafts').children[0].name,'notes');
  assert.equal(roots.find(n=>n.kind==='year').size,1);
  assert.equal(roots.find(n=>n.kind==='other').children[0].title,'README');
  assert.equal(roots[0].kind,'folder');
});
test('root paths use the workspace-relative classification in multi-root workspaces',()=>{
  const roots=buildArticleTree([
    article('Blog/2026/20261227/1_公開.txt','2026/20261227/1_公開.txt','a'),
    article('Blog/drafts/数論/1_下書き.txt','drafts/数論/1_下書き.txt','b'),
    article('Blog/drafts/2_別の下書き.txt','drafts/2_別の下書き.txt','a')
  ]);
  const folders=roots.filter(n=>n.kind==='folder');
  assert.equal(folders.length,2);
  assert.notEqual(folders[0].id,folders[1].id);
  assert.equal(roots.find(n=>n.kind==='year').year,'2026');
});
test('Windows path separators and date-like draft names are handled',()=>{
  const p=articlePathMeta('drafts\\20270101\\1_執筆中.txt');
  assert.equal(p.archiveYear,null);
  assert.deepEqual(p.folders,['drafts','20270101']);
  assert.equal(p.title,'執筆中');
  assert.equal(p.dateLabel,'2027/01/01');
  assert.deepEqual(buildArticleTree([]),[]);
});
