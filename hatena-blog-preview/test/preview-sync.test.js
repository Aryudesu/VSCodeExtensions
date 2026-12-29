'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const scripts=['scroll-map.js','preview.js'].map(f=>fs.readFileSync(path.join(__dirname,'..','media',f),'utf8'));

function harness(){
  let now=0,timerId=0,geometry=[],timers=new Map(),messages=[],height=900;
  const listeners={};
  const makeElement=()=>({
    dataset:{},hidden:false,textContent:'',innerHTML:'',
    setAttribute(){},querySelector(){return null},replaceChildren(){},
    addEventListener(event,fn){this.events??={};this.events[event]=fn}
  });
  const els=Object.fromEntries(['page','article','warnings','theme','sync','pin','filename','title','path','date','meta','top'].map(id=>[id,makeElement()]));
  const page=els.page;page.scrollTop=0;page.getBoundingClientRect=()=>({top:50});
  const article=els.article;article.getBoundingClientRect=()=>({bottom:height+50-page.scrollTop+10});
  article.querySelectorAll=()=>geometry.map(r=>({
    dataset:{line:String(r.start),lineEnd:String(r.end??r.start)},
    getClientRects:()=>[{}],querySelector:()=>null,closest:()=>null,matches:()=>false,
    getBoundingClientRect:()=>({top:r.top+60-page.scrollTop,bottom:r.bottom+60-page.scrollTop})
  }));
  const context=vm.createContext({
    document:{getElementById:id=>els[id],body:{dataset:{}},addEventListener(){}},
    window:{addEventListener:(type,fn)=>listeners[type]=fn},
    acquireVsCodeApi:()=>({postMessage:m=>messages.push(m)}),
    Date:{now:()=>now},
    requestAnimationFrame:fn=>{fn();return ++timerId},cancelAnimationFrame(){},
    setTimeout:(fn)=>{timers.set(++timerId,fn);return timerId},
    clearTimeout:id=>timers.delete(id)
  });
  for(const script of scripts)vm.runInContext(script,context);
  const send=data=>listeners.message({data});
  const render=(reset=true,key='article')=>send({type:'render',key,reset,html:'',title:'Test',path:'test.txt',lineCount:25,mathCount:2,problems:[],theme:'light',sync:true,locked:false});
  const advance=ms=>{now+=ms;const callbacks=[...timers.values()];timers.clear();for(const fn of callbacks)fn()};
  const userScroll=y=>{page.events.wheel({});page.scrollTop=y;page.events.scroll({});advance(70)};
  return {page,send,render,advance,userScroll,messages,setGeometry:rows=>geometry=rows};
}
test('webview uses measured ranges, accepts user scroll and ignores stale messages',()=>{
  const h=harness();
  h.setGeometry([{start:0,top:60,bottom:80},{start:2,end:5,top:120,bottom:240},{start:8,top:320,bottom:350}]);
  h.render();
  h.send({type:'scrollTo',line:4,key:'article'});
  assert.equal(h.page.scrollTop,180);
  h.send({type:'scrollTo',line:8,key:'another-article'});
  assert.equal(h.page.scrollTop,180);
  h.userScroll(260+1);
  const msg=h.messages.filter(m=>m.type==='scroll').at(-1);
  assert.equal(msg.key,'article');
  assert.ok(msg.line>6&&msg.line<8);
  // No drift in the same rendered document during a content refresh.
  const old=h.page.scrollTop;
  h.render(false);
  assert.equal(h.page.scrollTop,old);
  // Re-measure if the viewport/layout changes.
  h.setGeometry([{start:0,top:60,bottom:90},{start:2,end:5,top:180,bottom:360},{start:8,top:470,bottom:500}]);
  h.send({type:'scrollTo',line:4,key:'article'});
  assert.equal(h.page.scrollTop,270);
});
test('programmatic scroll cancels pending reverse message',()=>{
  const h=harness();
  h.setGeometry([{start:0,top:50,bottom:75},{start:5,top:150,bottom:170},{start:10,top:280,bottom:300}]);
  h.render();
  h.advance(200);
  h.page.events.wheel({});
  h.page.scrollTop=155;
  h.page.events.scroll({});
  h.send({type:'scrollTo',line:10,key:'article'});
  h.advance(200);
  assert.equal(h.messages.filter(m=>m.type==='scroll').length,0);
  assert.equal(h.page.scrollTop,280);
});
