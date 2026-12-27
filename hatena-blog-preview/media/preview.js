'use strict';
(() => {
  const vscode = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : {postMessage:()=>{},getState:()=>null,setState:()=>{}};
  const $=id=>document.getElementById(id);
  const page=$('page'), article=$('article'), warnings=$('warnings');
  let theme='light',sync=true,pinned=false,guardUntil=0,scrollTimeout=null,currentKey=null;
  const send=(type,payload={})=>vscode.postMessage({type,...payload});
  const nodes=()=>Array.from(article.querySelectorAll('[data-line]')).filter(x=>x.getClientRects().length);
  function applyTheme(value){
    theme=['light','dark','auto'].includes(value)?value:'light';
    document.body.dataset.theme=theme;
    $('theme').textContent={light:'ライト',dark:'ダーク',auto:'自動'}[theme];
  }
  function applySync(value){
    sync=Boolean(value);$('sync').setAttribute('aria-pressed',String(sync));
    $('sync').textContent=sync?'同期 ON':'同期 OFF';
  }
  function applyPinned(value){
    pinned=Boolean(value);$('pin').setAttribute('aria-pressed',String(pinned));$('pin').textContent=pinned?'固定中':'固定';
  }
  function getAnchor() {
    const all=nodes(), top=page.getBoundingClientRect().top+10;
    if(!all.length || page.scrollTop<35)return {line:0,offset:0};
    let closest=null,closestDiff=Infinity;
    for(const el of all){
      const rect=el.getBoundingClientRect();
      if(rect.bottom<top)continue;
      const d=Math.abs(rect.top-top);
      if(d<closestDiff){closest=el;closestDiff=d;}
    }
    if(!closest)closest=all.at(-1);
    return {line:Number(closest.dataset.line),offset:closest.getBoundingClientRect().top-top};
  }
  function scrollToLine(line,offset=0) {
    guardUntil=Date.now()+380;
    if(line<=0){page.scrollTop=0;return;}
    const all=nodes();if(!all.length)return;
    let best=all[0],d=Infinity;
    for(const el of all){
      const diff=Math.abs(Number(el.dataset.line)-line);
      if(diff<d){best=el;d=diff;if(!diff)break;}
    }
    const top=page.scrollTop+best.getBoundingClientRect().top-page.getBoundingClientRect().top-10-offset;
    page.scrollTop=Math.max(0,top);
  }
  function showProblems(problems) {
    const wasOpen=Boolean(warnings.querySelector('details[open]'));
    warnings.replaceChildren();warnings.hidden=!problems.length;
    if(!problems.length)return;
    const details=document.createElement('details');details.open=wasOpen;
    const summary=document.createElement('summary');
    summary.textContent='数式の構文警告 '+problems.length+' 件';
    const desc=document.createElement('p');
    desc.textContent='KaTeXで解釈できなかった式です。数学的な正しさを検証するものではありません。';
    const ul=document.createElement('ul');
    for(const p of problems.slice(0,100)){
      const li=document.createElement('li'),button=document.createElement('button');
      button.type='button';button.textContent='L'+(p.line+1)+'　'+p.message;
      button.addEventListener('click',()=>{scrollToLine(p.line);send('reveal',{line:p.line});});
      li.append(button);ul.append(li);
    }
    details.append(summary,desc,ul);
    if(problems.length>100){const note=document.createElement('small');note.textContent='残りの警告は VS Code の「問題」パネルで確認できます。';details.append(note);}
    warnings.append(details);
  }
  function render(data) {
    const old=getAnchor();
    const reset=data.reset||currentKey!==data.key;
    currentKey=data.key;
    $('filename').textContent=data.path;
    $('filename').title=data.path;
    $('title').textContent=data.title;
    $('path').textContent=data.path;
    $('date').textContent=data.date||'';
    $('date').hidden=!data.date;
    $('meta').textContent=Number(data.mathCount).toLocaleString('ja-JP')+' 数式  ·  '+Number(data.lineCount).toLocaleString('ja-JP')+' 行';
    // HTML is generated exclusively by the extension's allowlisted parser and
    // KaTeX with trust=false. No unchecked document HTML is passed through.
    guardUntil=Date.now()+400;
    article.innerHTML=data.html||'<p class="empty">空の記事です。</p>';
    showProblems(data.problems||[]);
    applyTheme(data.theme);applySync(data.sync);applyPinned(data.locked);
    requestAnimationFrame(()=>scrollToLine(reset?(data.startLine||0):old.line,reset?0:old.offset));
  }
  window.addEventListener('message',event=>{
    const data=event.data;
    if(!data||typeof data.type!=='string')return;
    if(data.type==='render')render(data);
    else if(data.type==='scrollTo'&&sync)scrollToLine(Number(data.line)||0);
    else if(data.type==='settings'){applyTheme(data.theme);applySync(data.sync);}
    else if(data.type==='pinned')applyPinned(data.value);
  });
  page.addEventListener('scroll',()=>{
    if(!sync||Date.now()<guardUntil)return;
    clearTimeout(scrollTimeout);
    scrollTimeout=setTimeout(()=>{if(Date.now()>=guardUntil)send('scroll',{line:getAnchor().line});},90);
  },{passive:true});
  document.addEventListener('click',event=>{
    const link=event.target.closest('a');
    if(!link)return;
    if(link.dataset.external){event.preventDefault();send('external',{url:link.dataset.external});}
    else if(link.dataset.heading){
      event.preventDefault();
      const target=document.getElementById(link.dataset.heading);
      if(target){const line=Number(target.dataset.line);scrollToLine(line);if(sync)send('scroll',{line});}
    }else event.preventDefault();
  });
  article.addEventListener('click',event=>{
    if(!event.altKey)return;
    const el=event.target.closest('[data-math-line],[data-line]');
    if(el){event.preventDefault();send('reveal',{line:Number(el.dataset.mathLine??el.dataset.line)});}
  });
  $('pin').addEventListener('click',()=>{applyPinned(!pinned);send('pin',{value:pinned});});
  $('sync').addEventListener('click',()=>{applySync(!sync);send('sync',{value:sync});});
  $('theme').addEventListener('click',()=>{const order=['light','dark','auto'];applyTheme(order[(order.indexOf(theme)+1)%order.length]);send('theme',{value:theme});});
  $('top').addEventListener('click',()=>{scrollToLine(0);if(sync)send('scroll',{line:0});});
  applyTheme('light');applySync(true);send('ready');
})();
