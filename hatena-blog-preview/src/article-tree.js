'use strict';

const path = require('node:path').posix;
const ascending = (a,b)=>a.localeCompare(b,'ja',{numeric:true});
const splitPath = p=>p.replace(/\\/g,'/').split('/').filter(Boolean);

function articlePathMeta(relativePath, workspaceRelativePath=relativePath, workspaceKey='') {
  const p=relativePath.replace(/\\/g,'/');
  const parts=splitPath(p);
  const directories=splitPath(workspaceRelativePath).slice(0,-1);
  const first=directories[0]||'';
  // Published articles keep the existing flat year groups when stored under
  // a year (or a date) at the workspace root. Nested draft folders retain
  // their real hierarchy, even if a subfolder is named after a year/date.
  const archiveYear=/^\d{4}$/.test(first)?first:/^\d{8}$/.test(first)?first.slice(0,4):null;
  const date=directories.find(part=>/^\d{8}$/.test(part));
  const name=path.basename(p).replace(/\.[^.]+$/,'');
  return {
    p,title:name.replace(/^\d+[_-]/,''),archiveYear,date,
    dateLabel:date?date.slice(0,4)+'/'+date.slice(4,6)+'/'+date.slice(6,8):'',
    folders:parts.slice(0,-1),workspaceKey
  };
}

function buildArticleTree(articles) {
  const years=new Map(),folders=new Map(),other=[];
  const roots=[];
  for(const article of articles) {
    const leaf={...article,kind:'article'};
    if(article.archiveYear) {
      if(!years.has(article.archiveYear))years.set(article.archiveYear,{kind:'year',year:article.archiveYear,id:'year:'+article.archiveYear,size:0,children:[]});
      const year=years.get(article.archiveYear);
      year.children.push(leaf);year.size++;
      continue;
    }
    if(!article.folders.length){other.push(leaf);continue;}
    let parent=null;
    for(let depth=0;depth<article.folders.length;depth++){
      const parts=article.folders.slice(0,depth+1);
      const id='folder:'+JSON.stringify([article.workspaceKey,...parts]);
      let folder=folders.get(id);
      if(!folder){
        folder={kind:'folder',id,name:parts.at(-1),p:parts.join('/'),size:0,children:[]};
        folders.set(id,folder);
        if(parent)parent.children.push(folder);else roots.push(folder);
      }
      folder.size++;parent=folder;
    }
    parent.children.push(leaf);
  }
  const sortFoldersAndArticles = (a,b)=>{
    if(a.kind!==b.kind)return a.kind==='folder'?-1:1;
    return ascending(a.name||a.title,b.name||b.title)||ascending(a.p,b.p);
  };
  for(const folder of folders.values())folder.children.sort(sortFoldersAndArticles);
  roots.sort(sortFoldersAndArticles);
  const yearNodes=[...years.values()].sort((a,b)=>ascending(b.year,a.year));
  for(const year of yearNodes)year.children.sort((a,b)=>ascending(b.p,a.p));
  if(other.length){
    other.sort(sortFoldersAndArticles);
    yearNodes.push({kind:'other',id:'other:root',name:'その他',size:other.length,children:other});
  }
  return [...roots,...yearNodes];
}

module.exports={articlePathMeta,buildArticleTree};
