'use strict';
const katex = require('katex');

const escapeHtml = (x) => String(x).replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
const normalize = x => String(x).replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '');
const mathMarker = /\uE000(\d+)\uE001/g;
const cache = new Map();
const MAX_CACHE = 3500;

function scanMath(source) {
  source = normalize(source);
  const tokens = [];
  const problems = [];
  let out = '', cursor = 0, line = 0, column = 0;
  const move = (s) => {
    const parts = s.split('\n');
    if(parts.length > 1) { line += parts.length-1; column = parts.at(-1).length; }
    else column += s.length;
  };
  while (cursor < source.length) {
    const start = source.indexOf('[tex:', cursor);
    if(start < 0) {out += source.slice(cursor); break;}
    const before = source.slice(cursor,start);
    out += before; move(before);
    let end=start+5, depth=0, found=false;
    for(;end<source.length;end++){
      const c=source[end];
      if(c === '\\') {end++;continue;}
      // Hatena escapes literal brackets as \[ and \]. Also accept ordinary
      // balanced TeX brackets such as \sqrt[3]{x}.
      if(c==='[') depth++;
      else if(c===']') { if(depth===0){found=true;break;} depth--; }
      // A subsequent tag cannot belong to an unclosed formula.
      if(source.startsWith('[tex:',end)) break;
    }
    if(!found) {
      problems.push({line,column, length:5, message:'[tex: … ] の閉じ括弧がありません。'});
      out += '[tex:'; move('[tex:'); cursor=start+5; continue;
    }
    const raw=source.slice(start,end+1), tex=source.slice(start+5,end);
    const nLines=(raw.match(/\n/g)||[]).length;
    tokens.push({tex,raw,line,column,length:raw.split('\n')[0].length,endLine:line+nLines});
    out += '\uE000'+(tokens.length-1)+'\uE001'+'\n'.repeat(nLines);
    move(raw); cursor=end+1;
  }
  return {text:out,tokens,problems};
}

function prepareTex(tex) {
  return tex.trim()
    .replace(/\\([\[\]])/g,'$1')
    // Hatena historically accepts top-level \begin{align*} within a tex tag.
    .replace(/\\begin\{align\*?\}/g,'\\begin{aligned}')
    .replace(/\\end\{align\*?\}/g,'\\end{aligned}')
    .replace(/\\begin\{eqnarray\*?\}/g,'\\begin{aligned}')
    .replace(/\\end\{eqnarray\*?\}/g,'\\end{aligned}');
}
function renderMath(tex, display) {
  const normalized=prepareTex(tex);
  const key=(display?'D':'I')+normalized;
  if(cache.has(key)) return cache.get(key);
  let result;
  try {
    const html=katex.renderToString(normalized,{
      displayMode:display, throwOnError:true, trust:false, strict:'ignore',
      output:'htmlAndMathml', maxExpand:1000,maxSize:50,
      macros:{'\\lt':'<','\\gt':'>','\\gcd':'\\operatorname{gcd}','\\mbox':'\\text'}
    });
    result={html,error:null};
  } catch(error) {
    const message=String(error.message||error).replace(/^KaTeX parse error:\s*/,'');
    result={html:'<span class="math-error" title="'+escapeHtml(message)+'"><span class="math-error-label">TeX</span> '+escapeHtml(tex)+'</span>',error:message};
  }
  cache.set(key,result);
  if(cache.size>MAX_CACHE)cache.delete(cache.keys().next().value);
  return result;
}

function safeUrl(raw) {
  try {const u=new URL(raw); return ['http:','https:'].includes(u.protocol) ? u.href : null;} catch {return null;}
}
function linkHtml(url,label,klass='') {
  const safe=safeUrl(url);
  if(!safe)return escapeHtml(label);
  return '<a'+(klass?' class="'+klass+'"':'')+' href="'+escapeHtml(safe)+'" data-external="'+escapeHtml(safe)+'" rel="noopener noreferrer">'+escapeHtml(label)+'</a>';
}
function renderImageRef(author,id,kind='') {
  // An external Fotolife reference, not downloaded automatically.
  const url='https://f.hatena.ne.jp/'+encodeURIComponent(author)+'/'+encodeURIComponent(id.replace(/[a-z]$/i,''));
  return '<span class="image-reference"><span class="image-ref-icon" aria-hidden="true">▧</span><span><span class="image-ref-label">はてなフォトライフ</span>'+linkHtml(url,author+' / '+id,'image-ref-link')+'</span><small>'+escapeHtml(kind||'外部画像')+'</small></span>';
}
function parseHatena(source, options={}) {
  const scanned=scanMath(source);
  const {tokens}=scanned;
  const problems=scanned.problems.slice();
  const headings=[];
  const emittedProblems=new Set();
  const tokenPattern=/\uE000(\d+)\uE001/;
  const rawMarkers = s => s.replace(mathMarker, (_,i)=>tokens[Number(i)]?.raw||'');
  const plain = s => rawMarkers(s).replace(/<[^>]*>/g,'').replace(/\[tex:([^\]]*)\]/g,'$1').trim();

  function math(i,display) {
    const tok=tokens[Number(i)]; if(!tok)return '';
    const r=renderMath(tok.tex, display);
    if(!emittedProblems.has(i)){
      emittedProblems.add(i);
      if(r.error)problems.push({...tok,message:r.error});
      // Hatena Blog may interpret a literal '<' as the start of HTML even
      // inside a TeX tag. Warn without changing the locally rendered math.
      // Use source coordinates, not the trimmed/normalized TeX used by KaTeX.
      tok.tex.split('\n').forEach((text, offset)=>{
        for(let column=text.indexOf('<');column!==-1;column=text.indexOf('<',column+1)){
          problems.push({
            line:tok.line+offset,
            column:column+(offset===0?tok.column+5:0),
            length:1,
            code:'hatena-raw-less-than',
            message:'[tex: … ] 内の半角 < ははてなブログで HTML と解釈される可能性があります。\\lt を使用してください。'
          });
        }
      });
    }
    return '<span class="'+(display?'math-block':'math-inline')+'" data-math-line="'+tok.line+'" data-math-end-line="'+tok.endLine+'">'+r.html+'</span>';
  }

  function inline(input, display=false) {
    let result='', i=0;
    // Explicit whitelist of non-executable inline formatting. All other HTML
    // is displayed literally rather than interpreted by the webview.
    const fmt={b:'strong',strong:'strong',i:'em',em:'em',s:'s',del:'s',code:'code',span:'span',sub:'sub',sup:'sup',u:'u',mark:'mark'};
    while(i<input.length){
      const rest=input.slice(i);
      let m;
      if((m=rest.match(/^\uE000(\d+)\uE001/))){
        result+=math(m[1],display); i+=m[0].length; continue;
      }
      if((m=rest.match(/^\[f:id:([^:\]\s]+):([^:\]\s]+)(?::([^\]]+))?\]/))){
        result+=renderImageRef(m[1],m[2],m[3]);i+=m[0].length;continue;
      }
      if((m=rest.match(/^\[(https?:\/\/[^\]\r\n]+)\]/))){
        let url=m[1], label='';
        const title=url.match(/:title=(.+)$/);
        if(title){label=title[1];url=url.slice(0,title.index);}
        else {
          const suffix=url.match(/:(embed:cite|embed|cite|title|image|plain)$/);
          if(suffix){url=url.slice(0,suffix.index);label=suffix[1].includes('embed')?'記事・外部リンク':'';}
        }
        result+=linkHtml(url,label?label+' · '+url:url,'blog-link');i+=m[0].length;continue;
      }
      if((m=rest.match(/^(https?:\/\/[^\s<>\]\uE000]+?)(?=\s|<|>|\]|\uE000|$)/))){
        result+=linkHtml(m[1],m[1]);i+=m[0].length;continue;
      }
      if((m=rest.match(/^<(\/?)([a-zA-Z]+)(?:\s+[^<>]*)?\/?>/))){
        const name=m[2].toLowerCase();
        if(fmt[name])result+='<'+m[1]+fmt[name]+'>';
        else if(name==='br'&&!m[1])result+='<br>';
        else result+=escapeHtml(m[0]);
        i+=m[0].length;continue;
      }
      result+=escapeHtml(input[i]);i++;
    }
    return result;
  }

  const lines=scanned.text.split('\n');
  const chunks=[];
  let paragraph=[];
  let quote=false, code=null, detailsDepth=0, list=null, table=null;
  const detailsStack=[];
  const endOfMath=(text,line)=>{
    let end=line;
    for(const match of text.matchAll(mathMarker)) end=Math.max(end,tokens[Number(match[1])]?.endLine??line);
    return end;
  };
  const add=(tag,line,inner,cls='',endLine=line)=>chunks.push('<'+tag+' data-line="'+line+'" data-line-end="'+endLine+'"'+(cls?' class="'+cls+'"':'')+'>'+inner+'</'+tag+'>');
  const flushParagraph=()=>{
    if(!paragraph.length)return;
    const first=paragraph[0].line;
    const inner=paragraph.map(p=>'<span class="source-line" data-line="'+p.line+'" data-line-end="'+endOfMath(p.text,p.line)+'">'+inline(p.text)+'</span>').join('<br>');
    add('p',first,inner); paragraph=[];
  };
  const flushList=()=>{
    if(!list)return;
    const {line,items,tag}=list;
    const renderItems=(start,level)=>{
      let html='',i=start;
      while(i<items.length){
        const item=items[i];
        if(item.depth<level)break;
        if(item.depth>level){
          const nested=renderItems(i,item.depth);html+='<'+tag+'>'+nested.html+'</'+tag+'>'; i=nested.i; continue;
        }
        html+='<li data-line="'+item.line+'" data-line-end="'+endOfMath(item.text,item.line)+'">'+inline(item.text); i++;
        if(i<items.length&&items[i].depth>level){const nested=renderItems(i,items[i].depth);html+='<'+tag+'>'+nested.html+'</'+tag+'>';i=nested.i;}
        html+='</li>';
      }
      return {html,i};
    };
    add(tag,line,renderItems(0,items[0].depth).html);list=null;
  };
  const flushTable=()=>{
    if(!table)return;
    const html=table.rows.map(r=>'<tr data-line="'+r.line+'" data-line-end="'+endOfMath(r.cells.join('|'),r.line)+'">'+r.cells.map(c=>{
      const head=c.startsWith('*');const tag=head?'th':'td';return '<'+tag+'>'+inline(head?c.slice(1):c)+'</'+tag+'>';
    }).join('')+'</tr>').join('');
    add('div',table.line,'<table><tbody>'+html+'</tbody></table>','table-wrap');table=null;
  };
  const flush=()=>{flushParagraph();flushList();flushTable();};
  let headingCount=0;
  for(let line=0;line<lines.length;line++){
    const text=lines[line], trim=text.trim();
    if(code){
      if(trim===code.end){add('pre',code.line,'<code>'+escapeHtml(rawMarkers(code.body.join('\n')))+'</code>','',line);code=null;}
      else code.body.push(text);
      continue;
    }
    let m;
    if((m=trim.match(/^>\|([^|]*)\|$/))||trim==='>||'){
      flush();code={line,body:[],end:'||<'};continue;
    }
    if(trim==='>|'){flush();code={line,body:[],end:'|<'};continue;}
    if(/^<pre(?:\s[^>]*)?>$/i.test(trim)){flush();code={line,body:[],end:'</pre>'};continue;}
    if(trim==='>>'||trim==='<<'){
      flush();
      if(trim==='>>'&&!quote){chunks.push('<blockquote data-line="'+line+'">');quote=true;}
      else if(trim==='<<'&&quote){chunks.push('</blockquote>');quote=false;}
      else add('p',line,escapeHtml(trim));
      continue;
    }
    if(trim==='[:contents]'){flush();chunks.push({toc:true,line});continue;}
    if(/^={4,}$/.test(trim)||/^<hr(?:\s[^>]*)?\s*\/?>$/i.test(trim)){flush();chunks.push('<hr data-line="'+line+'">');continue;}
    if((m=trim.match(/^\*{1,6}\s*(.+)$/))){
      // Hatena headings commonly have a space, but older posts also use *Title.
      flush();
      const stars=trim.match(/^\*+/)[0].length;
      const label=trim.slice(stars).trim();
      const level=Math.min(stars+1,6), id='section-'+(++headingCount);
      headings.push({id,line,level,label:plain(label)});
      chunks.push('<h'+level+' id="'+id+'" data-line="'+line+'" data-line-end="'+endOfMath(label,line)+'">'+inline(label)+'</h'+level+'>');continue;
    }
    if((m=trim.match(/^([-+]+)\s+(.+)$/))){
      flushParagraph();flushTable();
      const tag=m[1][0]==='-'?'ul':'ol';
      if(list&&list.tag!==tag)flushList();
      if(!list)list={line,tag,items:[]};
      list.items.push({line,depth:m[1].length,text:m[2]});continue;
    }
    if(trim.startsWith('|') && trim.endsWith('|') && trim.length>2){
      flushParagraph();flushList();
      if(!table)table={line,rows:[]};
      table.rows.push({line,cells:trim.slice(1,-1).split('|')});continue;
    }
    if(!trim){flush();continue;}
    if(/^<details(?:\s[^>]*)?>$/i.test(trim)){flush();detailsStack.push({index:chunks.length,line});chunks.push('<details data-line="'+line+'">');detailsDepth++;continue;}
    if(/^<\/details>$/i.test(trim)&&detailsDepth){flush();const open=detailsStack.pop();chunks[open.index]='<details data-line="'+open.line+'" data-line-end="'+line+'">';chunks.push('</details>');detailsDepth--;continue;}
    if((m=trim.match(/^<summary>([\s\S]*)<\/summary>$/i))&&detailsDepth){flush();add('summary',line,inline(m[1]));continue;}
    // Hatena's figure-image wrappers are common for legacy archive photos.
    if((m=trim.match(/^>?\s*<figure(?:\s[^>]*?)?>([\s\S]*?)<\/figure>\s*<?$/i))){
      flush();const body=m[1], caption=body.match(/<figcaption>([\s\S]*?)<\/figcaption>/i);
      const image=body.replace(/<figcaption>[\s\S]*?<\/figcaption>/i,'');
      add('figure',line,inline(image)+(caption?'<figcaption>'+inline(caption[1])+'</figcaption>':''));continue;
    }
    if(/^(?:\uE000\d+\uE001\s*)+$/.test(trim)){
      flush();add('div',line,inline(trim,true),'equation',endOfMath(trim,line));continue;
    }
    if(/^\[f:id:/.test(trim)||/^\[https?:\/\/.*:(?:embed(?::cite)?|cite)\]$/.test(trim)){
      flush();add('div',line,inline(trim),'reference-block');continue;
    }
    flushList();flushTable();paragraph.push({line,text});
  }
  if(code)add('pre',code.line,'<code>'+escapeHtml(rawMarkers(code.body.join('\n')))+'</code>','',lines.length-1);
  flush();
  while(detailsDepth-->0){const open=detailsStack.pop();chunks[open.index]='<details data-line="'+open.line+'" data-line-end="'+(lines.length-1)+'">';chunks.push('</details>');}
  if(quote)chunks.push('</blockquote>');
  const tocHtml=(line,headings)=>headings.length
    ? '<nav class="contents" data-line="'+line+'" aria-label="目次"><div class="contents-title">目次</div><ul>'+headings.map(h=>'<li class="toc-level-'+Math.min(h.level,6)+'"><a href="#'+h.id+'" data-heading="'+h.id+'">'+escapeHtml(h.label)+'</a></li>').join('')+'</ul></nav>'
    :'';
  return {
    html: chunks.map(x=>typeof x==='string'?x:tocHtml(x.line,headings)).join('\n'),
    headings, problems, mathCount:tokens.length, lineCount:normalize(source).split('\n').length
  };
}

module.exports={parseHatena,scanMath,prepareTex,renderMath,escapeHtml,safeUrl};
