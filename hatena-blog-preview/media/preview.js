'use strict';
(() => {
  const vscode = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : {postMessage:()=>{},getState:()=>null,setState:()=>{}};
  const $=id=>document.getElementById(id);
  const page=$('page'), article=$('article'), warnings=$('warnings');
  let theme='light',sync=true,pinned=false,guardUntil=0,scrollTimeout=null,currentKey=null,lineCount=1,renderFrame=0,actionId=0;
  const send=(type,payload={})=>vscode.postMessage({type,...payload});
  // Measure the rendered DOM on each synchronization rather than assuming
  // constant line heights. Hidden detail content must not create anchors.
  function getMap(){
    const origin=page.getBoundingClientRect().top-page.scrollTop+10;
    const ranges=[];
    for(const el of article.querySelectorAll('[data-line]')){
      if(!el.getClientRects().length)continue;
      const closed=el.closest('details:not([open])');
      if(closed&&closed!==el)continue;
      if(el.matches('p,ul,ol,.table-wrap')&&el.querySelector('[data-line]'))continue;
      const rect=el.getBoundingClientRect();
      const start=Number(el.dataset.line);
      const end=el.matches('details[open]')?start:Number(el.dataset.lineEnd??start);
      // Container edges are useful for their own source line but should not
      // override the real text on that same line.
      const priority=el.matches('blockquote,details')?1:2;
      ranges.push({start,end,top:rect.top-origin,bottom:rect.bottom-origin,priority});
    }
    return HatenaScrollMap.buildScrollMap(ranges,lineCount,article.getBoundingClientRect().bottom-origin);
  }
  function applyTheme(value){
    theme=['light','dark','auto'].includes(value)?value:'light';
    document.body.dataset.theme=theme;
    $('theme').textContent={light:'ライト',dark:'ダーク',auto:'自動'}[theme];
  }
  function applySync(value){
    sync=Boolean(value);if(!sync)clearTimeout(scrollTimeout);$('sync').setAttribute('aria-pressed',String(sync));
    $('sync').textContent=sync?'同期 ON':'同期 OFF';
  }
  function applyPinned(value){
    pinned=Boolean(value);$('pin').setAttribute('aria-pressed',String(pinned));$('pin').textContent=pinned?'固定中':'固定';
  }
  function getAnchor() {
    return getMap().anchorAt(page.scrollTop);
  }
  function setScrollTop(top){
    clearTimeout(scrollTimeout);
    guardUntil=Date.now()+160;
    page.scrollTop=Math.max(0,top);
  }
  function scrollToLine(line){
    actionId++;
    setScrollTop(line<=0?0:getMap().offsetAt(line));
  }
  function restoreAnchor(anchor){
    setScrollTop(getMap().offsetForAnchor(anchor));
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
    currentKey=data.key;lineCount=Math.max(1,Number(data.lineCount)||1);
    $('filename').textContent=data.path;
    $('filename').title=data.path;
    $('title').textContent=data.title;
    $('path').textContent=data.path;
    $('date').textContent=data.date||'';
    $('date').hidden=!data.date;
    $('meta').textContent=Number(data.mathCount).toLocaleString('ja-JP')+' 数式  ·  '+Number(data.lineCount).toLocaleString('ja-JP')+' 行';
    // HTML is generated exclusively by the extension's allowlisted parser and
    // KaTeX with trust=false. No unchecked document HTML is passed through.
    clearTimeout(scrollTimeout);
    guardUntil=Date.now()+160;
    article.innerHTML=data.html||'<p class="empty">空の記事です。</p>';
    showProblems(data.problems||[]);
    applyTheme(data.theme);applySync(data.sync);applyPinned(data.locked);
    cancelAnimationFrame(renderFrame);
    const id=++actionId;
    const anchor=reset?{line:Number(data.startLine)||0}:old;
    const apply=()=>{
      if(id!==actionId)return;
      if(reset&&anchor.line<=0)setScrollTop(0);else restoreAnchor(anchor);
    };
    renderFrame=requestAnimationFrame(apply);
    // KaTeX fonts may alter the layout after initial HTML insertion. Repeat
    // only if the user has not scrolled or requested another position.
    if(document.fonts)document.fonts.ready.then(()=>requestAnimationFrame(apply));
  }
  window.addEventListener('message',event=>{
    const data=event.data;
    if(!data||typeof data.type!=='string')return;
    if(data.type==='render')render(data);
    else if(data.type==='scrollTo'&&sync&&(!data.key||data.key===currentKey))scrollToLine(Number(data.line)||0);
    else if(data.type==='settings'){applyTheme(data.theme);applySync(data.sync);}
    else if(data.type==='pinned')applyPinned(data.value);
  });
  page.addEventListener('scroll',()=>{
    if(!sync||Date.now()<guardUntil)return;
    actionId++;
    clearTimeout(scrollTimeout);
    scrollTimeout=setTimeout(()=>{
      if(sync&&Date.now()>=guardUntil)send('scroll',{line:getMap().lineAt(page.scrollTop),key:currentKey});
    },65);
  },{passive:true});
  // A real scroll gesture supersedes a previous programmatic scroll.
  const userScroll=()=>{guardUntil=0;actionId++;clearTimeout(scrollTimeout);};
  page.addEventListener('wheel',userScroll,{passive:true});
  page.addEventListener('touchstart',userScroll,{passive:true});
  page.addEventListener('pointerdown',userScroll,{passive:true});
  page.addEventListener('keydown',event=>{
    if(['ArrowUp','ArrowDown','PageUp','PageDown','Home','End',' '].includes(event.key))userScroll();
  });
  document.addEventListener('click',event=>{
    const link=event.target.closest('a');
    if(!link)return;
    if(link.dataset.external){event.preventDefault();send('external',{url:link.dataset.external});}
    else if(link.dataset.heading){
      event.preventDefault();
      const target=document.getElementById(link.dataset.heading);
      if(target){const line=Number(target.dataset.line);scrollToLine(line);if(sync)send('scroll',{line,key:currentKey});}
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
  $('top').addEventListener('click',()=>{scrollToLine(0);if(sync)send('scroll',{line:0,key:currentKey});});
  applyTheme('light');applySync(true);send('ready');
})();
