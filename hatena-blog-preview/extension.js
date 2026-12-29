'use strict';
const vscode = require('vscode');
const crypto = require('node:crypto');
const path = require('node:path');
const {parseHatena,escapeHtml,safeUrl} = require('./src/hatena');

const config = () => vscode.workspace.getConfiguration('hatenaPreview');
const relative = uri => vscode.workspace.asRelativePath(uri, (vscode.workspace.workspaceFolders||[]).length>1);
const isArticle = document => document && (document.languageId==='hatena' || /\.(txt|hatena|hatenablog|md)$/i.test(document.uri.path) || document.uri.scheme==='untitled');
function fileMeta(uri) {
  const p=relative(uri).replace(/\\/g,'/');
  const name=path.posix.basename(p).replace(/\.[^.]+$/,'');
  const title=name.replace(/^\d+[_-]/,'');
  const date=p.split('/').find(x=>/^\d{8}$/.test(x));
  const year=date?.slice(0,4)||p.split('/').find(x=>/^\d{4}$/.test(x))||'その他';
  return {uri,p,title,year,date,dateLabel:date?date.slice(0,4)+'/'+date.slice(4,6)+'/'+date.slice(6,8):''};
}

class ArticleTree {
  constructor(context) {
    this.context=context;this.cache=null;this.change=new vscode.EventEmitter();
    this.onDidChangeTreeData=this.change.event;
    context.subscriptions.push(this.change);
  }
  refresh(){this.cache=null;this.change.fire(undefined);}
  async files(){
    if(this.cache)return this.cache;
    const settings=config();
    const uris=await vscode.workspace.findFiles(settings.get('filePattern','**/*.{txt,hatena,hatenablog,md}'),settings.get('excludePattern','**/{.git,node_modules,.vscode,dist,build,out}/**'));
    this.cache=uris.map(fileMeta).sort((a,b)=>b.p.localeCompare(a.p,'ja',{numeric:true}));
    return this.cache;
  }
  async getChildren(element){
    const articles=await this.files();
    if(!element){
      const years=[...new Set(articles.map(x=>x.year))].sort((a,b)=>b.localeCompare(a,'ja',{numeric:true}));
      return years.map(year=>({kind:'year',year,size:articles.filter(x=>x.year===year).length}));
    }
    if(element.kind==='year')return articles.filter(x=>x.year===element.year).map(x=>({...x,kind:'article'}));
    return [];
  }
  getTreeItem(element){
    if(element.kind==='year'){
      const item=new vscode.TreeItem(element.year==='その他'?element.year:element.year+'年',vscode.TreeItemCollapsibleState.Collapsed);
      item.id='year:'+element.year;item.description=element.size+'記事';item.iconPath=new vscode.ThemeIcon('calendar');
      return item;
    }
    const item=new vscode.TreeItem(element.title,vscode.TreeItemCollapsibleState.None);
    item.id=element.uri.toString();item.description=element.dateLabel;item.tooltip=element.p;item.resourceUri=element.uri;
    item.iconPath=new vscode.ThemeIcon('file-text');item.contextValue='hatenaArticle';
    item.command={command:'hatenaPreview.openArticle',title:'記事を開いてプレビュー',arguments:[element.uri]};
    return item;
  }
}

class Preview {
  constructor(context){
    this.context=context;this.panel=null;this.document=null;this.editor=null;this.timer=null;this.scrollTimer=null;this.guardUntil=0;
    this.locked=false;this.ready=false;this.current=null;this.diagnostics=vscode.languages.createDiagnosticCollection('Hatena TeX');
    this.disposables=[];
    context.subscriptions.push(this.diagnostics,this);
    this.disposables.push(
      vscode.workspace.onDidChangeTextDocument(event=>{
        if(this.document && event.document.uri.toString()===this.document.uri.toString()){
          this.document=event.document;this.scheduleRender();
        }
      }),
      vscode.workspace.onDidCloseTextDocument(doc=>{
        if(this.document?.uri.toString()===doc.uri.toString())this.diagnostics.delete(doc.uri);
      }),
      vscode.window.onDidChangeActiveTextEditor(editor=>{
        if(!this.panel||this.locked||!config().get('followActiveEditor',true)||!isArticle(editor?.document))return;
        this.select(editor.document,editor);
      }),
      vscode.window.onDidChangeTextEditorVisibleRanges(event=>{
        if(!this.panel||!this.ready||Date.now()<this.guardUntil||!config().get('syncScroll',true)||event.textEditor.document.uri.toString()!==this.document?.uri.toString()||!event.visibleRanges.length)return;
        this.editor=event.textEditor;
        clearTimeout(this.scrollTimer);
        const key=event.textEditor.document.uri.toString();
        this.scrollTimer=setTimeout(()=>{
          if(!this.panel||!this.ready||Date.now()<this.guardUntil||!config().get('syncScroll',true)||this.document?.uri.toString()!==key)return;
          const start=event.textEditor.visibleRanges[0]?.start;
          if(!start)return;
          // A non-zero character can correspond to a wrapped source line.
          const length=event.textEditor.document.lineAt(start.line).text.length;
          const line=start.line+(length?start.character/length:0);
          this.panel.webview.postMessage({type:'scrollTo',line,key});
        },40);
      }),
      vscode.workspace.onDidChangeConfiguration(event=>{
        if(event.affectsConfiguration('hatenaPreview')&&this.panel){
          this.panel.webview.postMessage({type:'settings',theme:config().get('theme','light'),sync:config().get('syncScroll',true)});
          if(this.document){if(!config().get('mathDiagnostics',true))this.diagnostics.clear();else this.scheduleRender();}
        }
      })
    );
  }
  dispose(){
    clearTimeout(this.timer);clearTimeout(this.scrollTimer);
    this.disposables.forEach(x=>x.dispose());this.panel?.dispose();
  }
  select(document,editor) {
    if(!document)return;
    const changed=this.document?.uri.toString()!==document.uri.toString();
    if(changed){clearTimeout(this.scrollTimer);this.guardUntil=0;if(this.document)this.diagnostics.delete(this.document.uri);}
    this.document=document;
    if(editor)this.editor=editor;
    if(changed||!this.current)this.render(true);
    else this.render(false);
  }
  open(editor){
    if(!editor||!isArticle(editor.document)){
      vscode.window.showInformationMessage('はてな記法の記事ファイル（.txt など）を開いてください。');return;
    }
    if(!this.panel){
      this.ready=false;this.locked=false;this.current=null;
      this.panel=vscode.window.createWebviewPanel('hatenaBlogPreview','Hatena Blog Preview',{viewColumn:vscode.ViewColumn.Beside,preserveFocus:true},{
        enableScripts:true,retainContextWhenHidden:true,localResourceRoots:[this.context.extensionUri]
      });
      this.panel.iconPath=vscode.Uri.joinPath(this.context.extensionUri,'media','icon.png');
      this.panel.webview.html=this.html(this.panel.webview);
      this.panel.webview.onDidReceiveMessage(message=>this.receive(message),undefined,this.context.subscriptions);
      this.panel.onDidDispose(()=>{
        clearTimeout(this.timer);clearTimeout(this.scrollTimer);this.panel=null;this.ready=false;this.current=null;
        this.diagnostics.clear();
      },undefined,this.context.subscriptions);
    } else this.panel.reveal(this.panel.viewColumn,true);
    this.select(editor.document,editor);
  }
  html(webview) {
    const uri=(...parts)=>webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri,...parts)).toString();
    const nonce=crypto.randomBytes(16).toString('base64');
    const csp=webview.cspSource;
    return '<!doctype html><html lang="ja"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0">'+
      '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src '+csp+' \'unsafe-inline\'; font-src '+csp+'; img-src '+csp+' data:; script-src \'nonce-'+nonce+'\'; connect-src \'none\'; base-uri \'none\'; form-action \'none\';">'+
      '<title>Hatena Blog Preview</title><link rel="stylesheet" href="'+uri('node_modules','katex','dist','katex.min.css')+'"><link rel="stylesheet" href="'+uri('media','preview.css')+'"></head>'+
      '<body data-theme="light"><header class="toolbar"><div class="toolbar-brand"><span class="brand-mark">Σ</span><div><strong>Hatena Blog Preview</strong><span id="filename" class="toolbar-sub">記事を開いてください</span></div></div><div class="toolbar-actions">'+
      '<button id="pin" title="表示する記事を固定" aria-label="表示する記事を固定" aria-pressed="false">固定</button><button id="sync" aria-pressed="true" title="スクロール同期">同期</button><button id="theme" title="配色を変更" aria-label="配色を変更">ライト</button><button id="top" title="記事の先頭へ">先頭 ↑</button></div></header>'+
      '<main id="page"><div class="paper"><header class="article-header"><div id="date" class="date"></div><h1 id="title">Hatena Blog Preview</h1><div id="path" class="article-path"></div><div id="meta" class="article-meta"></div></header><section id="warnings" hidden></section><article id="article"><p>記事を読み込んでいます…</p></article><footer class="article-footer">Hatena Blog Preview · ローカル表示</footer></div></main>'+
      '<script nonce="'+nonce+'" src="'+uri('media','scroll-map.js')+'"></script>'+
      '<script nonce="'+nonce+'" src="'+uri('media','preview.js')+'"></script></body></html>';
  }
  scheduleRender(){
    clearTimeout(this.timer);this.timer=setTimeout(()=>this.render(false),180);
  }
  render(reset){
    if(!this.document||!this.panel)return;
    const doc=this.document, meta=fileMeta(doc.uri);
    // Avoid processing arbitrary very large log files.
    const source=doc.getText();
    let result;
    if(source.length>2_000_000)result={html:'<p>ファイルが大きすぎるためプレビューを停止しました（上限200万文字）。</p>',problems:[],mathCount:0,lineCount:doc.lineCount,headings:[]};
    else result=parseHatena(source);
    this.panel.title='Hatena: '+(meta.title||doc.fileName);
    this.current={type:'render',key:doc.uri.toString(),title:meta.title||'無題',path:meta.p,date:meta.dateLabel,
      html:result.html,headings:result.headings,problems:result.problems.map(x=>({line:x.line,message:x.message})),
      mathCount:result.mathCount,lineCount:result.lineCount,reset,theme:config().get('theme','light'),
      sync:config().get('syncScroll',true),locked:this.locked,
      startLine:reset?this.editor?.visibleRanges?.[0]?.start.line||0:undefined};
    this.setDiagnostics(doc,result.problems);
    if(this.ready)this.panel.webview.postMessage(this.current);
  }
  setDiagnostics(doc,problems){
    if(!config().get('mathDiagnostics',true)){this.diagnostics.delete(doc.uri);return;}
    const entries=problems.slice(0,500).map(p=>{
      const line=Math.min(p.line,doc.lineCount-1);
      const size=doc.lineAt(line).text.length;
      const start=Math.min(p.column||0,size),end=Math.min(size,start+Math.max(p.length||5,1));
      const diagnostic=new vscode.Diagnostic(new vscode.Range(line,start,line,end),p.message,vscode.DiagnosticSeverity.Warning);
      diagnostic.source=p.code==='hatena-raw-less-than'?'Hatena TeX':'Hatena TeX (KaTeX)';
      if(p.code)diagnostic.code=p.code;
      return diagnostic;
    });
    this.diagnostics.set(doc.uri,entries);
  }
  async receive(msg){
    if(!msg||typeof msg.type!=='string')return;
    if(msg.type==='ready'){
      this.ready=true;if(this.current)this.panel?.webview.postMessage(this.current);return;
    }
    if(msg.type==='pin'){
      this.locked=Boolean(msg.value);this.panel?.webview.postMessage({type:'pinned',value:this.locked});
      if(!this.locked&&config().get('followActiveEditor',true)&&isArticle(vscode.window.activeTextEditor?.document))
        this.select(vscode.window.activeTextEditor.document,vscode.window.activeTextEditor);
      return;
    }
    if(msg.type==='external'){
      const url=typeof msg.url==='string'?safeUrl(msg.url):null;
      if(url)await vscode.env.openExternal(vscode.Uri.parse(url));return;
    }
    if(msg.type==='sync'){
      await config().update('syncScroll',Boolean(msg.value),vscode.ConfigurationTarget.Global);return;
    }
    if(msg.type==='theme'&&['light','dark','auto'].includes(msg.value)){
      await config().update('theme',msg.value,vscode.ConfigurationTarget.Global);return;
    }
    if(!this.document||!Number.isFinite(msg.line)||!['scroll','reveal'].includes(msg.type))return;
    if(msg.type==='scroll'&&(!config().get('syncScroll',true)||Date.now()<this.guardUntil||(msg.key&&msg.key!==this.document.uri.toString())))return;
    const line=Math.max(0,Math.min(this.document.lineCount-1,Math.floor(msg.line)));
    let editor=vscode.window.visibleTextEditors.find(x=>x.document.uri.toString()===this.document.uri.toString());
    if(!editor&&msg.type==='reveal')editor=await vscode.window.showTextDocument(this.document,{viewColumn:vscode.ViewColumn.One,preserveFocus:false});
    if(!editor)return;
    clearTimeout(this.scrollTimer);
    this.guardUntil=Date.now()+160;
    const position=new vscode.Position(line,0);
    if(msg.type==='reveal'){
      await vscode.window.showTextDocument(editor.document,{viewColumn:editor.viewColumn,preserveFocus:false});
      editor.selection=new vscode.Selection(position,position);
      editor.revealRange(new vscode.Range(position,position),vscode.TextEditorRevealType.InCenter);
    }else{
      editor.revealRange(new vscode.Range(position,position),vscode.TextEditorRevealType.AtTop);
    }
  }
}

async function openArticle(preview,input,line=0){
  const uri=input instanceof vscode.Uri?input:input?.uri;
  if(!uri)return;
  const doc=await vscode.workspace.openTextDocument(uri);
  const editor=await vscode.window.showTextDocument(doc,{viewColumn:vscode.ViewColumn.One,preview:false});
  if(Number.isInteger(line)&&line>0){
    const safe=Math.min(line,doc.lineCount-1);
    const position=new vscode.Position(safe,0);editor.selection=new vscode.Selection(position,position);
    editor.revealRange(new vscode.Range(position,position),vscode.TextEditorRevealType.InCenter);
  }
  preview.open(editor);
}

async function searchArticles(tree,preview){
  const query=await vscode.window.showInputBox({title:'Hatena Blog: 記事の全文検索',prompt:'タイトル・本文から検索する文字列',placeHolder:'例：ラマヌジャン、円周率、\\\\zeta',ignoreFocusOut:true});
  if(!query||!query.trim())return;
  const needle=query.trim().toLocaleLowerCase();
  const matches=await vscode.window.withProgress({location:vscode.ProgressLocation.Notification,title:'ブログ記事を検索中',cancellable:true},async(progress,cancel)=>{
    const all=await tree.files(), found=[];
    for(let i=0;i<all.length;i+=8){
      if(cancel.isCancellationRequested)break;
      const batch=all.slice(i,i+8);
      const results=await Promise.all(batch.map(async item=>{
        try{
          const open=vscode.workspace.textDocuments.find(d=>d.uri.toString()===item.uri.toString());
          const content=open?open.getText():new TextDecoder('utf-8').decode(await vscode.workspace.fs.readFile(item.uri));
          const lower=content.toLocaleLowerCase();
          const index=lower.indexOf(needle);
          if(index<0&&!item.p.toLocaleLowerCase().includes(needle))return null;
          const line=index<0?0:content.slice(0,index).split('\n').length-1;
          const snippet=index<0?'ファイル名に一致':content.slice(Math.max(0,index-45),index+needle.length+75).replace(/\s+/g,' ').trim();
          return {label:item.title,description:item.dateLabel,detail:(index<0?'':'L'+(line+1)+' · ')+snippet,uri:item.uri,line};
        }catch{return null;}
      }));
      found.push(...results.filter(Boolean));progress.report({increment:Math.min(8,all.length-i)*100/Math.max(all.length,1)});
    }
    return found;
  });
  if(!matches.length){vscode.window.showInformationMessage('「'+query+'」に一致する記事はありません。');return;}
  const selected=await vscode.window.showQuickPick(matches,{title:'検索結果 '+matches.length+'記事',placeHolder:'記事を選択すると該当箇所を開きます',matchOnDescription:true,matchOnDetail:true});
  if(selected)await openArticle(preview,selected.uri,selected.line);
}

function activate(context){
  const tree=new ArticleTree(context);context.subscriptions.push(vscode.window.registerTreeDataProvider('hatenaPreview.articles',tree));
  const preview=new Preview(context);
  const watcher=vscode.workspace.createFileSystemWatcher('**/*.{txt,hatena,hatenablog,md}');
  context.subscriptions.push(watcher,watcher.onDidCreate(()=>tree.refresh()),watcher.onDidDelete(()=>tree.refresh()),
    vscode.workspace.onDidChangeWorkspaceFolders(()=>tree.refresh()),
    vscode.workspace.onDidChangeConfiguration(event=>{if(event.affectsConfiguration('hatenaPreview.filePattern')||event.affectsConfiguration('hatenaPreview.excludePattern'))tree.refresh();}),
    vscode.commands.registerCommand('hatenaPreview.open',()=>preview.open(vscode.window.activeTextEditor)),
    vscode.commands.registerCommand('hatenaPreview.openArticle',(arg)=>openArticle(preview,arg)),
    vscode.commands.registerCommand('hatenaPreview.search',()=>searchArticles(tree,preview)),
    vscode.commands.registerCommand('hatenaPreview.refresh',()=>tree.refresh()),
    vscode.commands.registerCommand('hatenaPreview.enableLanguage',async()=>{
      const doc=vscode.window.activeTextEditor?.document;if(doc)await vscode.languages.setTextDocumentLanguage(doc,'hatena');
    })
  );
}
function deactivate(){}
module.exports={activate,deactivate};
