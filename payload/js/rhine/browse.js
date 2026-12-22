if(window.Web1Edition==="b"&&window.Web1UiVersion?.isV3Desktop()){
(() => {
'use strict';
if(document.querySelector('#nine-palette'))return;
const key='rhine.nine.v1', defaults={mode:'seam',editorial:false,labels:true,keys:true,tint:35,dim:66,glint:30,quiet:false};
function read(){
 try{return {...defaults,...JSON.parse(localStorage.getItem(key))};}catch{return {...defaults};}
}
let settings=read(), previous, active=0, loading=false, rows=null, items=[], failed=false;
const dialog=document.createElement('dialog'), launcher=document.createElement('button');
const glyph={
 search:'M17 17l5 5 M19 11a8 8 0 1 1-16 0a8 8 0 1 1 16 0',
 tune:'M3 6h4m4 0h10M3 17h10m4 0h4M7 3h4v6H7zM13 14h4v6h-4z',
 wall:'M3 4h7v10H3zM14 4h7v5h-7zM14 13h7v7h-7zM3 18h7',
 star:'M12 2l3 7 7 .6-5.4 4.7L18 22l-6-4-6 4 1.4-7.7L2 9.6 9 9z',
 order:'M4 6h16M4 12h11M4 18h6',
 close:'M6 6l12 12M6 18L18 6',
 back:'M20 12H4M11 5l-7 7 7 7',
 play:'M6 4l13 8-13 8z',
 home:'M3 11l9-8 9 8M5 10v11h14V10',
 moon:'M21 14A9.6 9.6 0 0 1 10 3a9 9 0 1 0 11 11',
 file:'M3 6h7l2 2h9v12H3z',
 cmd:'M3 5h18v14H3zM7 10h1m4 0h1m4 0h.1M8 14h8'
};
const icon=k=>'<svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="'+glyph[k]+'"/></svg>';
const button=(k,title)=>'<button type="button" data-tool="'+k+'" aria-label="'+title+'" title="'+title+'">'+icon(k)+'</button>';
launcher.id='nine-launch';launcher.type='button';launcher.title='搜索与命令 · Ctrl + K';launcher.setAttribute('aria-label',launcher.title);
launcher.innerHTML=icon('cmd')+'<span>Ctrl K</span>';
dialog.id='nine-palette';dialog.setAttribute('aria-label','搜索与命令');
dialog.innerHTML='<div class="np-head">'+icon('search')+'<input type="search" autocomplete="off" spellcheck="false" placeholder="搜作品、命令或设置" aria-label="搜索作品与命令" role="combobox" aria-controls="np-rows" aria-expanded="true" aria-autocomplete="list">'+button('tune','个性化')+button('close','关闭')+'</div>'+
'<div id="np-rows" role="listbox" aria-label="搜索结果"></div><div id="np-prefs" hidden><div class="np-head">'+button('back','返回命令')+'<b>个性化</b><button type="button" data-reset>恢复默认</button>'+button('close','关闭')+'</div>'+
'<div class="np-settings"><div class="np-option"><span>换一批</span><div id="np-modes">'+['wave','flip','seam'].map((m,i)=>'<button type="button" data-motion="'+m+'">'+['散落','翻牌','开幕'][i]+'</button>').join('')+'</div></div>'+
[['tint','环境染色'],['dim','搜索时背景压暗'],['glint','盒面反光']].map(([k,label])=>'<label class="np-option"><span>'+label+'</span><input type="range" min="0" max="100" step="1" data-pref="'+k+'"><output></output></label>').join('')+
'<div class="np-option"><span>减少动态效果</span><button type="button" role="switch" aria-label="减少动态效果" data-quiet></button></div></div></div>'+
'<div class="np-foot"></div>';
document.body.append(dialog);
const nav=document.querySelector('.idx-nav__end,.app-nav__end');
(nav||document.body).prepend(launcher);
const $=s=>dialog.querySelector(s), input=$('input'),head=$('.np-head'),list=$('#np-rows'),prefs=$('#np-prefs'),foot=$('.np-foot');
const wall=()=>document.querySelector('.rw');
const gear=document.createElement('button');
gear.className='hub-gear';gear.title='浏览设置';gear.setAttribute('aria-label','浏览设置');gear.innerHTML=icon('tune');
if(nav){
 nav.append(gear);
 nav.querySelector('#userAvatar')?.style.setProperty('display','none','important');
}
const tools=prefs.querySelector('.np-settings');
tools.insertAdjacentHTML('beforeend',
 [['editorial','正墙画报模式'],['labels','显示书架分隔标签'],['keys','Shift 快捷切换筛选']].map(([k,t])=>'<div class="np-option"><span>'+t+'</span><button type="button" role="switch" aria-label="'+t+'" data-opt="'+k+'"></button></div>').join('')+
 '<div class="np-support"><small>按键</small><p>Tab 切换视图　/ 搜盒海<br>轻按 Shift 切换排列　Shift + ← → 切换分组</p></div>'+
 '<details class="np-support"><summary>更多选项与旧版入口</summary><div class="np-extra"></div></details>');
const extra=tools.querySelector('.np-extra');
for(const [selector,label] of [['.ui-version-toggle--v4','切换界面版本'],['#theme-toggle','回退到稳定版'],['#heroModeToggle','更换背景图'],['#userAvatar','退出登录']]){
 const b=document.createElement('button');b.type='button';b.textContent=label;
 b.onclick=()=>{const origin=document.querySelector(selector);if(origin){close();origin.click()}};b.dataset.origin=selector;extra.append(b);
}
function toggleLauncher(){
 launcher.classList.toggle('np-float',!nav||!nav.getClientRects().length);
 if(launcher.classList.contains('np-float')&&launcher.parentNode!==document.body)document.body.append(launcher);
 else if(nav&&!launcher.classList.contains('np-float')&&launcher.parentNode!==nav)nav.prepend(launcher);
}
toggleLauncher();window.addEventListener('resize',toggleLauncher);
function sync(){
 for(const el of prefs.querySelectorAll('[data-opt]'))el.setAttribute('aria-checked',String(!!settings[el.dataset.opt]));
 for(const b of extra.children)b.hidden=!document.querySelector(b.dataset.origin);
 document.documentElement.classList.toggle('no-filter-keys',settings.keys===false);
 window.DandanHero3?.scene?.labelsVisible?.(settings.labels!==false);
 for(const el of prefs.querySelectorAll('[data-pref]')){
  el.value=settings[el.dataset.pref];
  el.nextElementSibling.textContent=el.value+'%';
 }
 for(const el of prefs.querySelectorAll('[data-motion]'))el.setAttribute('aria-pressed',String(settings.mode===el.dataset.motion));
 $('[data-quiet]').setAttribute('aria-checked',String(settings.quiet));
}
sync();document.addEventListener('ddp:hero-ready',sync);
function change(patch){
 settings={...read(),mode:settings.mode,...patch};
 try{localStorage.setItem(key,JSON.stringify(settings));}catch{foot.textContent='本次生效，浏览器未保存设置';}
 document.dispatchEvent(new CustomEvent('rhine-nine',{detail:{...settings}}));
 sync();
}
document.addEventListener('rhine-nine',e=>{settings={...settings,...e.detail};sync();});
window.addEventListener('storage',e=>{
 if(e.key===key)document.dispatchEvent(new CustomEvent('rhine-nine',{detail:read()}));
});
function customize(on){
 dialog.classList.toggle('np-edit',on);
 head.hidden=list.hidden=on;prefs.hidden=!on;
 if(on){
  sync();foot.textContent='实时预览 · 仅保存在本机浏览器';$('[data-tool=back]').focus();
 }else{render();input.focus();}
}
function close(){
 dialog.close();
 if(previous?.isConnected)previous.focus({preventScroll:true});
}
function navigate(url){close();location.assign(url);}
function go(order='name',title=''){
 if(!wall()&&title&&window.openCaseFinder){close();if(window.openCaseFinder()){const q=document.querySelector('.case-finder input');q.value=title;q.dispatchEvent(new Event('input'));return}}
 if(!wall())return navigate('/web1/bangumi.html?nav='+order+'&ui=rhine&wall=1'+(title?'&find='+encodeURIComponent(title):''));
 close();
 const field=wall().querySelector('.rw-filter input');
 const group=wall().querySelector('[data-group=""]');
 if(group?.getAttribute('aria-pressed')==='false')group.click();
 if(!title)wall().querySelector('[data-sort="'+order+'"]')?.click();
 field.value=title;field.dispatchEvent(new Event('input',{bubbles:true}));
 if(title)field.focus({preventScroll:true});
}
const commands=[
 ['tune','个性化','动效 染色 反光 设置 换一批 背景 外观 自定义 偏好','调整',()=>customize(true)],
 ['wall','我想随便看看','海报墙 全部 番剧 片库','全部',()=>go()],
 ['star','按评分浏览','排行 分组','评分',()=>go('rating')],
 ['order','按类型浏览','分类 分组','分类',()=>go('category')],
 ['moon','减少动态效果','静止 动画 低动效','',()=>{change({quiet:!settings.quiet});render();}],
 ['home','最近更新','首页 返回 唱片','首页',()=>navigate('/web1/index.html?ui=rhine#/recent-update')],
 ['file','文件列表','文件夹','文件',()=>navigate('/web1/filelist.html?ui=rhine')]
];
function select(i){
 active=(i+items.length)%items.length||0;
 Array.from(list.children).forEach((node,j)=>node.setAttribute('aria-selected',String(active===j)));
 const node=list.children[active];
 if(node?.id){input.setAttribute('aria-activedescendant',node.id);node.scrollIntoView({block:'nearest'});}
 else input.removeAttribute('aria-activedescendant');
}
function render(){
 const q=input.value.trim().toLowerCase();
 const cmd=commands.filter(c=>(c[1]+' '+c[2]).toLowerCase().includes(q));
 let works=[];
 if(q){
  works=(window.Web1LibrarySearch||window.WallSearch)?.search(q)||[];
  if(!works.length)works=(rows||[]).filter(x=>x.Title.toLowerCase().includes(q));
  works=works.slice(0,24).map(row=>['play',row.Title,'',row.TypeDescription||'作品',()=>go('name',row.Title)]);
 }
 if(wall()?.querySelector('.rw-feature-toggle')&&'画报模式 大幅海报'.includes(q))cmd.push(['wall','切换画报模式','','画报',()=>{close();wall()?.querySelector('.rw-feature-toggle')?.click();}]);
 items=cmd.concat(works);
 list.replaceChildren();
 items.forEach(([symbol,label,,hint],i)=>{
  const el=document.createElement('button');el.type='button';el.id='np-choice-'+i;el.tabIndex=-1;el.dataset.choice=i;el.setAttribute('role','option');
  el.innerHTML=icon(symbol)+'<span></span><small></small>';
  el.querySelector('span').textContent=label;
  el.querySelector('small').textContent=symbol==='moon'?(settings.quiet?'开':'关'):hint;
  list.append(el);
 });
 if(!items.length)list.textContent=loading?'正在读取片库…':failed?'片库暂时不可用，重开面板可重试':'没有匹配项，换个词试试';
 foot.textContent=q?'↑ ↓  选择　　Enter  执行　　Esc  关闭':'↑ ↓  选择　　Enter  执行　　Ctrl K  开关';
 select(0);
}
async function load(){
 if(rows||loading||window.Web1LibrarySearch?.search('').length)return;
 loading=true;failed=false;
 try{
  const r=await fetch('/api/v1/library/v2/bangumi?nav=name');
  if(!r.ok)throw Error();
  rows=(await r.json()).filter(row=>typeof row.Title==='string');window.WallSearch?.use(rows);
 }catch{failed=true;}
 loading=false;
 if(dialog.open&&prefs.hidden&&input.value)render();
}
function open(trigger){
 if(dialog.open)return close();
 if(document.querySelector('#bangumiModal[aria-hidden=false]'))return;
 previous=trigger||document.activeElement;
 settings=read();settings.mode=wall()?.querySelector('.rw-variants [aria-pressed=true]')?.dataset.mode||settings.mode;input.value='';
 dialog.showModal();customize(false);load();
}
document.addEventListener('click',e=>{
 const gear=e.target.closest('.rw-command,.hub-gear');
 if(gear){e.preventDefault();e.stopImmediatePropagation();open(gear);customize(true);return}
 const trigger=e.target.closest('#nine-launch');
 if(trigger){e.preventDefault();e.stopPropagation();open(trigger);}
},true);
window.addEventListener('keydown',e=>{
 if(e.isComposing||document.querySelector('dialog[open]:not(#nine-palette)'))return;
 if((e.ctrlKey||e.metaKey)&&!e.altKey&&e.key.toLowerCase()==='k'){
  e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)open();return;
 }
 if(!dialog.open)return;
 if(e.key==='Escape'){
  e.preventDefault();e.stopImmediatePropagation();if(prefs.hidden)close();else customize(false);return;
 }
 if(e.target!==input)return;
 if(e.key==='ArrowDown'||e.key==='ArrowUp'){
  e.preventDefault();select(active+(e.key==='ArrowDown'?1:-1));
 }else if(e.key==='Enter'){e.preventDefault();items[active]?.[4]();}
},true);
dialog.addEventListener('keydown',e=>e.stopPropagation());
dialog.addEventListener('cancel',e=>{e.preventDefault();if(!prefs.hidden)customize(false);else close();});
dialog.addEventListener('click',e=>{
 const b=e.target.closest('button');
 if(e.target===dialog&&!b){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close();}
 if(!b)return;
 if(b.dataset.tool==='close')close();
 if(b.dataset.tool==='back')customize(false);
 if(b.dataset.tool==='tune')customize(true);
 if('choice' in b.dataset)items[+b.dataset.choice]?.[4]();
 if('opt' in b.dataset)change({[b.dataset.opt]:!settings[b.dataset.opt]});
 if('motion' in b.dataset)change({mode:b.dataset.motion});
 if('quiet' in b.dataset)change({quiet:!settings.quiet});
 if('reset' in b.dataset)change(defaults);
});
prefs.addEventListener('input',e=>{if(e.target.dataset.pref)change({[e.target.dataset.pref]:+e.target.value});});
input.addEventListener('input',e=>{if(!e.isComposing)render();});
input.addEventListener('compositionend',render);
})();













(() => {
'use strict';

const root=document.documentElement,os=matchMedia('(prefers-reduced-motion: reduce)');
let prefs={glint:30,tint:35,quiet:false};
const number=(v,d)=>Number.isFinite(v)?Math.min(100,Math.max(0,v))/100:d;
const reduce=new EventTarget();
function update(opts){
 const previous=reduce.matches;
 prefs={...prefs,...opts};
 reduce.matches=!!prefs.quiet||os.matches;
 root.classList.toggle('nine-calm',reduce.matches);
 root.style.setProperty('--nine-film',number(prefs.glint,.3));
 root.style.setProperty('--nine-ambient',number(prefs.tint,.35));
 if(previous!==undefined&&previous!==reduce.matches)reduce.dispatchEvent(new Event('change'));
}
try{update(JSON.parse(localStorage.getItem('rhine.nine.v1')))}catch{update()}
document.addEventListener('rhine-nine',e=>update(e.detail));
os.addEventListener('change',()=>update());
// Only the local preview's current artwork, never a remote or full catalogue fetch.
function mount(title){
 const pane=title.closest('.rh');
 if(!pane)return;
 const hues=new Map();
 let active='',timer;
 function applyHue(id,hue){
  if(active!==id||!pane.isConnected)return;
  pane.style.setProperty('--nine-rgb',hue);
  pane.dataset.ambient=id;
 }
 async function sample(){
  const id=String(window.DandanHero3?.debugState?.().activeId||'');
  if(!/^\d+$/.test(id)||id===active)return;
  active=id;
  if(hues.has(id))return applyHue(id,hues.get(id));
  try{
   const pic=new Image();
   const cover=window.DandanHero3?.currentCover?.();if(!cover)return;pic.src=cover;
   await pic.decode();
   if(active!==id)return;
   const c=document.createElement('canvas');c.width=c.height=16;
   const ctx=c.getContext('2d');
   ctx.drawImage(pic,0,0,16,16);
   const bytes=ctx.getImageData(0,0,16,16).data;
   const bins=Array.from({length:12},()=>[0,0,0,0]);
   for(let i=0;i<bytes.length;i+=4){
    const [r,g,b]=bytes.subarray(i,i+3);
    const hi=Math.max(r,g,b),lo=Math.min(r,g,b),d=hi-lo;
    if(d<22||hi<62||lo>207)continue;
    const h=hi===r?(g-b)/d:hi===g?2+(b-r)/d:4+(r-g)/d;
    const bucket=bins[(Math.round(h*2)+12)%12],weight=d*Math.sqrt(hi);
    bucket[0]+=weight;bucket[1]+=r*weight;bucket[2]+=g*weight;bucket[3]+=b*weight;
   }
   const best=bins.sort((a,b)=>b[0]-a[0])[0];
   const rgb=best[0]?best.slice(1).map(n=>Math.round(32+n*.84/best[0])).join(' '):'115 152 172';
   hues.set(id,rgb);applyHue(id,rgb);
  }catch{applyHue(id,'115 152 172')}
 }
 function queue(){clearTimeout(timer);timer=setTimeout(sample,130)}
 new MutationObserver(queue).observe(title,{childList:true,characterData:true,subtree:true});
 queue();
}
const title=document.querySelector('#rhineTitle');
if(title)mount(title);
else{
 const wait=new MutationObserver(()=>{
  const node=document.querySelector('#rhineTitle');if(node){wait.disconnect();mount(node)}
 });
 wait.observe(document.body,{childList:true,subtree:true});
 window.addEventListener('pagehide',()=>wait.disconnect(),{once:true});
}
})();
(()=>{    function normalizeSearchText(value) {
        var text = String(value == null ? '' : value);
        if (typeof text.normalize === 'function') text = text.normalize('NFKC');
        return text.toLowerCase().replace(/[\s\p{P}\p{S}_]+/gu, '');
    }

    function getSearchTitleSource(bangumi) {
        return [
            bangumi.Title,
            bangumi.Name,
            bangumi.NameCn,
            bangumi.OriginalTitle,
            bangumi.Aliases,
            bangumi.GroupName
        ].filter(Boolean).join(' ');
    }

    function getSearchLiteralSource(bangumi) {
        return [getSearchTitleSource(bangumi), bangumi.Details].filter(Boolean).join(' ');
    }

    function toPinyin(value, initials) {
        if (!window.pinyinPro || typeof window.pinyinPro.pinyin !== 'function') return '';
        try {
            return window.pinyinPro.pinyin(String(value || ''), {
                pattern: initials ? 'first' : 'pinyin',
                toneType: 'none',
                type: 'string',
                separator: '',
                nonZh: 'consecutive',
                v: true
            });
        } catch (error) {
            return '';
        }
    }

    function buildBangumiSearchRecord(bangumi, index) {
        var titleSource = getSearchTitleSource(bangumi);
        return {
            bangumi: bangumi,
            index: index,
            literal: normalizeSearchText(getSearchLiteralSource(bangumi)),
            titleLiteral: normalizeSearchText(titleSource),
            pinyin: normalizeSearchText(toPinyin(titleSource, false)),
            initials: normalizeSearchText(toPinyin(titleSource, true))
        };
    }

    function boundedEditDistance(left, right, limit) {
        if (Math.abs(left.length - right.length) > limit) return limit + 1;
        var previous = [];
        var current = [];
        var column;
        for (column = 0; column <= right.length; column += 1) previous[column] = column;

        for (var row = 1; row <= left.length; row += 1) {
            current[0] = row;
            var rowMinimum = current[0];
            for (column = 1; column <= right.length; column += 1) {
                var cost = left.charAt(row - 1) === right.charAt(column - 1) ? 0 : 1;
                current[column] = Math.min(
                    previous[column] + 1,
                    current[column - 1] + 1,
                    previous[column - 1] + cost
                );
                rowMinimum = Math.min(rowMinimum, current[column]);
            }
            if (rowMinimum > limit) return limit + 1;
            var swap = previous;
            previous = current;
            current = swap;
        }
        return previous[right.length];
    }

    function fuzzyDistance(query, candidate, limit) {
        if (!candidate || query.length < 3) return limit + 1;
        if (candidate.length <= query.length + limit) {
            return boundedEditDistance(query, candidate, limit);
        }

        var best = limit + 1;
        var minLength = Math.max(1, query.length - limit);
        var maxLength = Math.min(candidate.length, query.length + limit);
        var anchorLength = Math.min(3, Math.max(2, query.length - limit));
        var anchor = query.slice(0, anchorLength);
        var anchorIndex = candidate.indexOf(anchor);
        // Long unrelated titles used to create every possible substring and
        // run edit distance against all of them. A typo-tolerant candidate
        // must at least share the stable leading anchor; exact substring and
        // subsequence matching are handled before/after this path.
        if (anchorIndex < 0) return best;
        var startMinimum = Math.max(0, anchorIndex - limit);
        var startMaximum = Math.min(candidate.length - minLength, anchorIndex + limit);
        for (var length = minLength; length <= maxLength; length += 1) {
            for (var start = startMinimum; start <= startMaximum && start + length <= candidate.length; start += 1) {
                best = Math.min(best, boundedEditDistance(query, candidate.slice(start, start + length), limit));
                if (best === 0) return 0;
            }
        }
        return best;
    }

    function subsequenceGap(query, candidate) {
        if (!candidate || query.length < 2) return -1;
        var cursor = 0;
        var first = -1;
        for (var index = 0; index < candidate.length && cursor < query.length; index += 1) {
            if (candidate.charAt(index) !== query.charAt(cursor)) continue;
            if (first < 0) first = index;
            cursor += 1;
        }
        return cursor === query.length ? candidate.length - query.length + Math.max(0, first) : -1;
    }

    function scoreSearchRecord(record, query) {
        var exactFields = [record.literal, record.pinyin, record.initials];
        var fuzzyFields = [record.titleLiteral, record.pinyin, record.initials];
        var best = Infinity;
        exactFields.forEach(function (field, fieldIndex) {
            if (!field) return;
            if (field === query) best = Math.min(best, fieldIndex);
            else if (field.indexOf(query) === 0) best = Math.min(best, 10 + fieldIndex);
            else if (field.indexOf(query) >= 0) best = Math.min(best, 20 + fieldIndex);
        });
        if (isFinite(best)) return best;

        var limit = query.length >= 8 ? 2 : 1;
        // Fuzzy matching is intentionally title-only. Running edit-distance
        // windows over long synopsis text makes each keystroke quadratic and
        // can also surface semantically unrelated works that merely mention
        // the query in their description.
        fuzzyFields.forEach(function (field, fieldIndex) {
            if (!field || field.indexOf(query.charAt(0)) < 0) return;
            var distance = fuzzyDistance(query, field, limit);
            if (distance <= limit) best = Math.min(best, 40 + distance * 4 + fieldIndex);
            var gap = subsequenceGap(query, field);
            if (gap >= 0) best = Math.min(best, 70 + Math.min(20, gap) + fieldIndex);
        });
        return best;
    }

    function searchBangumi(queryValue) {
        var query = normalizeSearchText(queryValue);
        if (!query) return bangumiList.slice();
        return bangumiSearchRecords.map(function (record) {
            return { record: record, score: scoreSearchRecord(record, query) };
        }).filter(function (entry) {
            return isFinite(entry.score);
        }).sort(function (left, right) {
            return left.score - right.score || left.record.index - right.record.index;
        }).map(function (entry) {
            return entry.record.bangumi;
        });
    }

let bangumiList=[],bangumiSearchRecords=[];
function build(end){
 while(bangumiSearchRecords.length<end){
  const i=bangumiSearchRecords.length;
  bangumiSearchRecords.push(buildBangumiSearchRecord(bangumiList[i],i));
 }
}
function chunk(deadline){
 if(document.querySelector('.lift-stage[data-mode=animating]'))return schedule();
 do{build(Math.min(bangumiList.length,bangumiSearchRecords.length+4))}
 while(bangumiSearchRecords.length<bangumiList.length&&deadline.timeRemaining()>5);
 if(bangumiSearchRecords.length<bangumiList.length)schedule();
}
function schedule(){if(window.requestIdleCallback)requestIdleCallback(chunk)}
window.WallSearch={
 use(rows){if(!bangumiList.length){bangumiList=rows;schedule()}},
 search(q){if(q.trim())build(bangumiList.length);return searchBangumi(q)}
};})();




function wallOptions(pool,order,group,panel,sort,lastGroupKey){
 const get=s=>panel.querySelector(s);
        function category(row){
            if(order==='rating')return Number(row.Rating)>0?Math.floor(row.Rating)+' 分段':'未评分';
            return row.TypeDescription||'其他';
        }
        function options(){
            const counts=new Map();
            for(const item of pool){
                const k=category(item);
                counts.set(k,(counts.get(k)||0)+1);
            }
            const entries=[...counts];
            if(order==='rating')entries.sort((a,b)=>(parseInt(b[0])||0)-(parseInt(a[0])||0));
            else entries.sort((a,b)=>b[1]-a[1]);
            if(!counts.has(group))group='';
            const key=JSON.stringify([entries,order]);
            if(key!==lastGroupKey){
                lastGroupKey=key;
                const box=get('.rw-groups');
                box.replaceChildren();
                for(const [label,count] of [['',pool.length],...entries]){
                    const b=document.createElement('button'),n=document.createElement('small');
                    b.type='button';b.dataset.group=label;b.textContent=label||'全部结果';
                    n.textContent=count;b.append(n);box.append(b);
                }
            }
            for(const b of panel.querySelectorAll('[data-group]'))b.setAttribute('aria-pressed',String(b.dataset.group===group));
            for(const b of sort.children)b.setAttribute('aria-pressed',String(b.dataset.sort===order));
        }

 options();return {group,lastGroupKey,category};
}
function embed(host,items,go,enabledWall,seed,filters,openTitle){
 const drawer=()=>false,$=s=>document.querySelector(s);
 let backPending=false,debuted=true;
 const search=q=>WallSearch.search(q);
 function mount(state,fresh=false) {
        const element=document.createElement('section');
        element.className='rw';
        if(new URL(location.href).searchParams.get('motion')!=='quiet')element.classList.add('rw-motion');
        element.setAttribute('role','dialog');
        element.setAttribute('aria-modal','true');
        element.setAttribute('aria-label','海报墙');
        element.innerHTML=`
          <div class="rw-bar">
            <button type="button" class="rw-back" title="返回原列表" aria-label="返回原列表"><i class="fas fa-arrow-left"></i><span>列表</span></button>
            <div class="rw-caption"><strong></strong><span>随便看看</span></div>
            <div class="rw-order" role="group" aria-label="排列作品"><button type="button" data-sort="name">全部</button><button type="button" data-sort="rating">评分</button><button type="button" data-sort="category">分类</button></div>
            <div class="rw-variants" role="group" aria-label="换一批动效">
              <button type="button" data-mode="wave" title="散落">A<span> 散落</span></button>
              <button type="button" data-mode="flip" title="翻牌">B<span> 翻牌</span></button>
              <button type="button" data-mode="seam" title="开幕">C<span> 开幕</span></button>
            </div>
            <button type="button" class="rw-feature-toggle" aria-pressed="false" title="画报模式"><i class="fas fa-image" aria-hidden="true"></i><span>画报</span></button>
            <button type="button" class="rw-command" aria-label="全局搜索与设置" title="全局搜索与设置 Ctrl+K"><i class="fas fa-sliders" aria-hidden="true"></i><kbd>Ctrl K</kbd></button>
            <output class="rw-count"></output>
            <label class="rw-filter"><i class="fas fa-search" aria-hidden="true"></i>
              <input type="search" placeholder="搜索作品" aria-label="搜索墙上的作品" autocomplete="off">
            </label>
            <div class="rw-scale" role="group" aria-label="海报大小">
              <button type="button" aria-label="缩小海报" title="缩小"><i class="fas fa-minus"></i></button>
              <button type="button" aria-label="恢复原始大小" title="恢复原始大小">100%</button>
              <button type="button" aria-label="放大海报" title="放大"><i class="fas fa-plus"></i></button>
            </div>
          </div>
          <div class="rw-strip">
              <div class="rw-groups" role="group" aria-label="选择分组"></div>
              <div class="rw-find" hidden><button type="button" data-step="-1" aria-label="上一个匹配">‹</button><output class="rw-result"></output><button type="button" data-step="1" aria-label="下一个匹配">›</button></div>
          </div>
          <aside class="rw-feature" hidden>
            <div class="rw-paper"></div>
            <div class="rw-byline"><small></small><h2></h2><p></p><button type="button">展开作品　↗</button></div>
          </aside>
          <div class="rw-curtain" aria-hidden="true"></div>
          <div class="rw-stage" tabindex="0" role="region" aria-label="作品。拖动或用方向键移动，按回车展开，按 Esc 收起。">
            <div class="rw-track"></div>
          </div>
          <div class="rw-empty" hidden>没有找到作品<button type="button">清空搜索</button></div>`;
        const ctrl=new AbortController(), {signal}=ctrl;
        const get=q=>element.querySelector(q);
        const stage=get('.rw-stage'), input=get('input');
        const [minus,reset,plus]=element.querySelectorAll('.rw-scale button');
        const background=Array.from(document.querySelectorAll('main,.app-nav,#quickNavContainer'),el=>[el,el.inert]);
        const root=document.documentElement, previousOverflow=root.style.overflow;
        const listener=(el,type,fn,options)=>el.addEventListener(type,fn,{signal,...options});
        let saveTimer,searchTimer,query='',restoreFocus=null;
        get('.rw-caption strong').textContent='全部作品';
        input.value=state.query;
        root.style.overflow='hidden';
        for(const [el] of background)el.inert=true;
        host.append(element);
        window.filterDock(element,element.querySelector('.rw-bar'),element.querySelector('.rw-strip'));

        const view=new window.RhineWallViewport(stage,get('.rw-track'),signal,later,tile=>{
            save();
            restoreFocus=tile.action;
            tile.action.focus({preventScroll:true});
            openTitle(tile.item.AnimeId);
        });
        const params=new URLSearchParams('variant=seam');
        const initial=params.get('nav')||'name';
        let order=state.order||initial, group=state.group||'', pool=[], lastGroupKey='';
        const panel=get('.rw-strip'), sort=get('.rw-order');
        const baseNav=['rating','name','category'].includes(initial)?'name':initial;
        const originalLabel=baseNav==='name'?'全部':'原序';
        sort.firstElementChild.textContent=originalLabel;
        sort.firstElementChild.dataset.sort=baseNav;
        const reduced=matchMedia('(prefers-reduced-motion: reduce)');
        const enabled=()=>!reduced.matches&&element.classList.contains('rw-motion')&&!!Element.prototype.animate;
        const animations=new Set();
        const ease='cubic-bezier(.22,.72,.2,1)';
        function animate(node,frames,ms,delay=0,done=()=>{}){
            if(!enabled()){done();return;}
            const a=node.animate(frames,{duration:ms,delay,easing:ease,fill:'backwards'});
            animations.add(a);
            const finish=()=>{if(animations.delete(a))done();};
            a.onfinish=a.oncancel=finish;
            a.release=finish;
            return a;
        }
        function interrupt(){
            stopCamera();
            for(const a of animations){a.cancel();a.release();}
        }
        const category=row=>order==='rating'?(+row.Rating>0?Math.floor(row.Rating)+' 分段':'未评分'):row.TypeDescription||'其他';
        function arrange(){
            pool=search('').slice();
            if(order!==initial){
                if(order==='rating')pool.sort((a,b)=>(+b.Rating||0)-(+a.Rating||0));
                if(order==='category')pool.sort((a,b)=>category(a).localeCompare(category(b),'zh-CN'));
                if(order==='name')pool.sort((a,b)=>a.Title.localeCompare(b.Title,'zh-CN'));
            }
            ({group,lastGroupKey}=wallOptions(pool,order,group,panel,sort,lastGroupKey));Object.assign(filters,{order,group});
            return group?pool.filter(x=>category(x)===group):pool;
        }
        function visibleCells(){
            const result=new Map();
            for(const t of view.tiles.values()){
                if(t.priority<=0)continue;
                result.set(t.block.key+'/'+t.slot,{t,r:t.el.getBoundingClientRect()});
            }
            return result;
        }
        function arrive(){
            if(!enabled())return;
            for(const {t,r} of visibleCells().values()){
                const delay=Math.max(0,Math.min(160,75*(r.x/innerWidth+r.y/innerHeight)));
                animate(t.el,[{opacity:.16,transform:'translateY(-22px)'},{opacity:1,transform:'none'}],325,delay);
            }
        }


        function exchange(button){
            interrupt();
            const old=visibleCells(),start=button.getBoundingClientRect(),before=view.snapshot();
            if(enabled())for(const cell of old.values()){
                if(cell.t.img.naturalWidth)cell.pic=cell.t.img.cloneNode(false);
                cell.alpha=getComputedStyle(cell.t.img).opacity;
            }
            if(button.hasAttribute('data-sort')){
                order=button.dataset.sort;group='';
            }else group=button.dataset.group;
            originOrder=order;returnPoint=null;
            apply({zoom:before.zoom,center:before.small?undefined:before.center,small:before.small},true);
            save();
            if(!enabled())return;
            const curtain=get('.rw-curtain'),port=curtain.getBoundingClientRect(),next=visibleCells();
            const fixed=new Set(),kind=mode;
            for(const [key,{t,r}] of next){
                const prev=old.get(key);
                if(prev?.t.item.AnimeId===t.item.AnimeId&&['x','y','width','height'].every(k=>Math.abs(r[k]-prev.r[k])<1))fixed.add(key);
            }
            const glide='cubic-bezier(.18,.76,.23,1)';
            function play(node,frames,ms,delay,out=false){
                const a=animate(node,frames,ms,delay,()=>{if(out)node.remove();});
                if(a)a.effect.updateTiming({fill:out?"both":"backwards",easing:out?'cubic-bezier(.52,0,.84,.45)':glide});
            }
            function move(node,r,out){
                const x=r.x+r.width*.5-port.left,y=r.y+r.height*.5-port.top;
                const fx=Math.max(0,Math.min(1,x/port.width)),fy=Math.max(0,Math.min(1,y/port.height));
                const side=fx<.5?-1:1;
                if(kind==='wave'){
                    const d=Math.round(145*fx+145*fy);
                    const lift='translate3d(0,-90px,0) scale(.78)';
                    play(node,out?[{transform:'none',opacity:1},{transform:lift,opacity:0}]:
                        [{transform:lift,opacity:0},{transform:'none',opacity:1}],out?280:420,out?290-d:570+d,out);
                }else if(kind==='flip'){
                    const cx=start.left+start.width/2-port.left,cy=start.top+start.height/2-port.top;
                    const delay=Math.min(420,18*Math.hypot(x-cx,y-cy)/Math.max(48,view.u));
                    const edge='perspective(1400px) rotateY('+(out?90:-90)+'deg)';
                    const face='perspective(1400px) rotateY(0deg)';
                    play(node,out?[{transform:face},{transform:edge,filter:'brightness(.48)'}]:
                        [{transform:edge,filter:'brightness(.48)'},{transform:face}],out?150:210,out?delay:delay+150,out);
                }else{
                    const d=Math.abs(fx-.5)*270+fy*60;
                    const away='translate3d('+side*(port.width*.64+60)+'px,'+(-side*42)+'px,0) rotate(-5deg)';
                    play(node,out?[{transform:'none'},{transform:away,opacity:.1}]:
                        [{transform:away,opacity:0},{transform:'none',opacity:1}],out?375:495,out?d:440+(195-d),out);
                }
            }
            for(const [key,{pic,r,alpha}] of old){
                if(fixed.has(key)||!pic)continue;
                const shell=document.createElement('div');
                shell.className='rw-shutter';pic.alt='';pic.style.opacity=alpha;shell.append(pic);
                Object.assign(shell.style,{left:(r.x-port.x)+'px',top:(r.y-port.y)+'px',width:r.width+'px',height:r.height+'px'});
                curtain.append(shell);move(shell,r,true);
            }
            for(const [key,{t,r}] of next)if(!fixed.has(key))move(t.el,r,false);
            if(kind==='seam'&&fixed.size<next.size){
                const title=document.createElement('div');
                title.className='rw-marquee';
                const label=document.createElement('b'),counts=document.createElement('span');
                label.textContent=group||sort.querySelector('[aria-pressed=true]')?.textContent||'全部';
                counts.textContent=String(view.items.length).padStart(3,'0')+'  /  部';
                title.append(label,counts);curtain.append(title);
                const a=animate(title,[{transform:'rotate(-5deg) translateY(26px)',opacity:0},{transform:'rotate(-5deg)',opacity:1,offset:.29},{opacity:1,offset:.65},{transform:'rotate(-5deg) translateY(-20px)',opacity:0}],565,135,()=>title.remove());
                if(a)a.effect.updateTiming({easing:'linear'});
            }
        }

        listener(sort,'click',e=>{
            const b=e.target.closest('[data-sort]');
            if(b&&(b.dataset.sort!==order||group))exchange(b);
        });
        listener(panel,'click',e=>{
            const b=e.target.closest('[data-group]');
            if(b&&b.dataset.group!==group)exchange(b);
        });
        listener(input,'focus',()=>animate(get('.rw-filter'),[{transform:'translateY(-6px)',opacity:.55},{transform:'none',opacity:1}],170));
        for(const event of ['pointerdown','wheel','keydown'])listener(element,event,interrupt,{capture:true,passive:true});
        listener(reduced,'change',()=>{interrupt();if(reduced.matches)view.stopGlide();});
        listener(window,'resize',interrupt);
        listener(window,'pagehide',interrupt);

        function save(){
            clearTimeout(saveTimer);
            if(!history.state?.rhWall||drawer()||backPending)return;
            const rhWall={...view.snapshot(),query,order,group,returnPoint,editorial:!feature.hidden};
            history.replaceState({...history.state,rhWall},'',location.href);
        }
        function later() {
            settleArt();
            clearTimeout(saveTimer);
            saveTimer=setTimeout(save,180);
        }
        function numbers() {
            host.syncScale?.();
            reset.textContent=Math.round(view.zoom*100)+'%';
            minus.disabled=view.zoom<=.7;
            plus.disabled=view.zoom>=1.7;
        }
        const finder=get('.rw-find'), status=get('.rw-result');
        let hits=[],cursor=0,flight=0,returnPoint=state.returnPoint,originOrder=order;
        function stopCamera(){cancelAnimationFrame(flight);flight=0;stage.classList.remove('seeking');}
        function pan(center,instant=false){
            stopCamera();view.stopGlide();
            const from=view.center(),dx=center[0]-from[0],dy=center[1]-from[1];
            const start=performance.now(),ms=Math.min(780,315+Math.hypot(dx,dy)*9);
            function frame(now){
                const t=instant||!enabled()?1:Math.min(1,Math.max(0,(now-start)/ms));
                const f=t*t*t*(10+t*(-15+6*t)),here=view.center();
                stage.scrollBy({left:(from[0]+dx*f-here[0])*view.u,top:(from[1]+dy*f-here[1])*view.u,behavior:'instant'});
                view.render(false);
                if(t<1)flight=requestAnimationFrame(frame);
                else{stopCamera();later();}
            }
            stage.classList.add('seeking');frame(start);
        }
        function locate(step=0,instant=false){
            if(!hits.length)return;
            if(step)cursor=(cursor+step+hits.length)%hits.length;
            const pick=step?[hits[cursor]]:hits;
            if(view.small){
                cursor=hits.indexOf(pick[0]);
                const rect=view.finite[pick[0]];
                stage.scrollTo({top:(rect[1]+rect[3]-view.h)/2,behavior:'instant'});
                view.render(false);
            }else{
                const best=window.RhineWallLayout.locate(pick,view.items.length,view.offset,view.center(),[view.w/view.u,view.h/view.u],!!step);
                cursor=hits.indexOf(best.id);
                pan(best.center,instant);
            }
            status.textContent=(cursor+1)+' / '+hits.length;
        }
        function find(restore=false,swap=false){
            stopCamera();
            const searching=!!query.trim();
            if(searching&&!returnPoint)returnPoint=view.center();
            const ids=searching?new Set(search(query).map(x=>x.AnimeId)):null;
            hits=[];cursor=0;
            if(ids)view.items.forEach((x,i)=>{if(ids.has(x.AnimeId))hits.push(i);});
            view.matches=ids;
            stage.classList.toggle('searching',searching);
            finder.hidden=!searching;
            for(const b of finder.querySelectorAll('button'))b.disabled=hits.length<2;
            get('.rw-empty').hidden=searching?!!hits.length:!!view.items.length;
            get('.rw-empty button').hidden=!searching;
            status.textContent=hits.length?'1 / '+hits.length:'0 / 0';
            if(!view.items.length)return;
            view.render(false);
            if(searching&&hits.length){
                if(!restore||swap)locate(0,swap);
                else{
                    cursor=Math.max(0,hits.indexOf(view.nearest?.index));
                    status.textContent=(cursor+1)+' / '+hits.length;
                }
            }else if(!searching&&returnPoint){
                if(!view.small&&originOrder===order)pan(returnPoint);
                else if(view.small)stage.scrollTop=returnPoint[1];
                returnPoint=null;
            }
        }
        listener(finder,'click',e=>{const b=e.target.closest('button');if(b){if(view.selected)view.select(null);locate(+b.dataset.step);}});
        signal.addEventListener('abort',stopCamera);
        function apply(snapshot,swap=false) {
            clearTimeout(searchTimer);
            query=input.value;
            const items=arrange();
            get('.rw-count').textContent=items.length+' 部';
            stage.hidden=!items.length;
            if(seed?.length&&items.length>=36){
                // Rank the initial visible slots before creating any poster nodes.
                const L=window.RhineWallLayout,w=stage.clientWidth,h=stage.clientHeight,u=L.unitFor(w,h,1);
                const ranked=[],seen=new Set();
                for(const [bx,by] of L.visible(6,4,w,h,u)){
                    const rects=L.resolve(L.spread(bx,by),-1,(w-24)/u,(h-24)/u);
                    rects.forEach(([x,y,r,b],slot)=>{
                        const px=(bx*L.width-6)*u+w/2,py=(by*L.height-4)*u+h/2;
                        if(px+r*u<=0||px+x*u>=w||py+b*u<=0||py+y*u>=h)return;
                        ranked.push([Math.hypot(px+(x+r)*u/2-w*.55,py+(y+b)*u/2-h*.52),L.index(bx,by,slot,items.length)]);
                    });
                }
                const pos=new Map(items.map((x,i)=>[String(x.AnimeId),i]));
                ranked.sort((a,b)=>a[0]-b[0]).forEach(([,j],i)=>{
                    const k=pos.get(String(seed[i]?.id));
                    if(k==null||seen.has(j))return;
                    seen.add(j);
                    pos.set(String(items[k].AnimeId),j);pos.set(String(items[j].AnimeId),k);
                    [items[k],items[j]]=[items[j],items[k]];
                });
                seed=null;
            }
            view.set(items,{...snapshot,query:''});
            numbers();find(!!snapshot.center,swap);settleArt();
        }
        function filter() {
            interrupt();view.stopGlide();
            if(view.selected)view.select(null);
            query=input.value;
            find();save();
        }

        function exit() {
            if(backPending||drawer())return;
            save();
            backPending=true;
            backPending=false;go("sea");
        }
        listener(get('.rw-back'),'click',exit);
        listener(input,'input',e=>{
            clearTimeout(searchTimer);
            if(!e.isComposing)searchTimer=setTimeout(filter,120);
        });
        listener(input,'compositionend',()=>{clearTimeout(searchTimer);searchTimer=setTimeout(filter,120);});
        listener(get('.rw-empty button'),'click',()=>{input.value='';filter();element.openFilters();input.focus();});
        for(const [button,step] of [[minus,-.2],[reset,0],[plus,.2]])
            listener(button,'click',()=>{view.zoomBy(step);numbers();});
        listener(window,'keydown',e=>{if(!enabledWall())return;
            if(document.querySelector('#nine-palette[open]')||drawer()||e.altKey||e.metaKey||e.ctrlKey||e.isComposing||e.defaultPrevented)return;
            if(e.key==='/'&&e.target!==input) {
                e.preventDefault();e.stopPropagation();interrupt();
                element.openFilters();input.focus();input.select();
            } else if(e.target===input&&(e.key==='Enter'||e.key==='ArrowDown')){
                e.preventDefault();
                if(input.value!==query)filter();
                const target=query.trim()?hits[cursor]:undefined;
                if(query.trim()&&target===undefined)return;
                if(target!==undefined&&view.nearest?.index!==target){
                    const keep=cursor;
                    cursor=(cursor+hits.length-1)%hits.length;
                    locate(1,true);
                    cursor=keep;
                }
                const tile=target===undefined?view.nearest:view.nearest?.index===target?view.nearest:Array.from(view.tiles.values()).find(t=>t.index===target);
                if(!tile)return;
                tile.button.focus({preventScroll:true});
                if(e.key==='Enter'){
                    if(!tile.active)view.select(tile);
                    tile.action.focus({preventScroll:true});
                }
            } else if(e.key==='Escape'){
                e.preventDefault();e.stopPropagation();interrupt();
                if(input.value&&!view.selected){input.value='';filter();element.openFilters();input.focus();}
                else if(view.selected){
                    get('.expanded .rw-cover')?.focus({preventScroll:true});
                    view.select(null);
                }
                else exit();
            } else if(e.key==='Tab') {
                const all=Array.from(element.querySelectorAll('button:not(:disabled):not([hidden]),input,[tabindex="0"]'))
                    .filter(el=>el.tabIndex>=0&&el.getClientRects().length);
                const end=all.at(-1);
                if(e.shiftKey&&e.target===all[0]){e.preventDefault();end.focus();}
                else if(!e.shiftKey&&e.target===end){e.preventDefault();all[0].focus();}
            }
        },{capture:true});
        host.syncScale=window.makeWallZoom(get('.rw-bar'),()=>view.zoom,n=>{if(n!==view.zoom)view.zoomBy(n-view.zoom);numbers();save()});
        const feature=get('.rw-feature'),toggle=get('.rw-feature-toggle'),paper=get('.rw-paper');
        const variants=get('.rw-variants');
        const storeKey='rhine.nine.v1';
        const modes=['wave','flip','seam'];
        const preference=()=>{try{return JSON.parse(localStorage.getItem(storeKey))||{};}catch{return {};}};
        let mode='seam',prefs=preference(),highlight=null,lastArt='',atmosphere;
        const systemMotion=matchMedia('(prefers-reduced-motion: reduce)');
        function settings(data){
            prefs={...prefs,...data};if('editorial' in data)featureOn(!!data.editorial);
            mode=modes.includes(prefs.mode)?prefs.mode:'seam';
            const percent=(value,dflt)=>Math.min(100,Math.max(0,Number.isFinite(+value)?+value:dflt))*.01;
            element.style.setProperty('--mist',percent(prefs.tint,35));
            element.style.setProperty('--shade',1-percent(prefs.dim,66));
            const quiet=!!prefs.quiet||params.get('motion')==='quiet'||systemMotion.matches;
            element.classList.toggle('rw-motion',!quiet);
            view.motion=!quiet;view.reduced=quiet?{matches:true}:systemMotion;
            if(quiet)view.stopGlide();
            for(const b of variants.children)b.setAttribute('aria-pressed',String(mode===b.dataset.mode));
        }
        function useMode(next){
            if(!modes.includes(next))return;
            const data={...prefs,...preference(),mode:next};
            try{localStorage.setItem(storeKey,JSON.stringify(data));}catch{}
            document.dispatchEvent(new CustomEvent('rhine-nine',{detail:data}));
        }
        listener(variants,'click',e=>useMode(e.target.closest('button')?.dataset.mode));
        listener(document,'rhine-nine',e=>{interrupt();settings(e.detail||{});});
        listener(systemMotion,'change',()=>settings(prefs));
        listener(window,'storage',e=>{if(e.key===storeKey)settings(preference());});
        function palette(pic){
            if(!pic?.naturalWidth)return;
            try{
                const canvas=document.createElement('canvas');canvas.width=canvas.height=9;
                const c=canvas.getContext('2d');c.drawImage(pic,0,0,9,9);
                const data=c.getImageData(0,0,9,9).data;
                let r=0,g=0,b=0,total=0;
                for(let i=0;i<data.length;i+=4){
                    const rgb=[data[i],data[i+1],data[i+2]];
                    const w=(Math.max(...rgb)-Math.min(...rgb)+8)**2;
                    r+=w*rgb[0];g+=w*rgb[1];b+=w*rgb[2];total+=w;
                }
                const avg=(r+g+b)/(3*total);
                const tint=[r,g,b].map(v=>Math.round(Math.min(236,Math.max(38,127+(v/total-avg)*1.4))));
                element.style.setProperty('--pigment','rgb('+tint.join(' ')+')');
            }catch{}
        }
        function updateArt(){
            const t=highlight?.el.isConnected&&!stage.classList.contains('seeking')&&!view.selected&&!view.matches?highlight:view.nearest;
            if(!t?.img?.naturalWidth||!t.priority)return;
            const key=t.item.AnimeId+'-'+t.img.naturalWidth;
            if(key===lastArt)return;
            lastArt=key;palette(t.img);
            if(feature.hidden)return;
            const prev=paper.lastElementChild,pic=t.img.cloneNode(false);
            pic.alt='';pic.draggable=false;
            paper.replaceChildren(pic);
            if(prev&&enabled()){
                paper.prepend(prev);
                const a=pic.animate([{opacity:0,transform:'scale(1.045)'},{opacity:1,transform:'none'}],{duration:385,easing:ease});
                a.oncancel=a.onfinish=()=>prev.remove();
            }
            feature.dataset.id=t.item.AnimeId;
            feature.querySelector('small').textContent='RHINE   /   '+String(t.index+1).padStart(3,'0');
            feature.querySelector('h2').textContent=t.item.Title;
            feature.querySelector('p').textContent=[t.item.TypeDescription,t.item.Rating>0?'★ '+(+t.item.Rating).toFixed(1):'',t.item.EpisodeTotal?t.item.EpisodeTotal+' 集':''].filter(Boolean).join('　');
        }
        function settleArt(){
            clearTimeout(atmosphere);
            atmosphere=setTimeout(updateArt,110);
        }
        function featureOn(active){
            feature.hidden=!active;toggle.setAttribute('aria-pressed',String(active));
            element.classList.toggle('editorial',active);
            lastArt='';highlight=null;settleArt();
        }
        listener(toggle,'click',()=>{featureOn(feature.hidden);save();});
        listener(feature.querySelector('button'),'click',()=>{
            const t=[...view.tiles.values()].find(t=>t.priority&&String(t.item.AnimeId)===feature.dataset.id)||view.nearest;
            if(t){if(!t.active)view.select(t);t.action.focus({preventScroll:true});}
        });
        listener(stage,'pointerover',e=>{
            if(e.pointerType!=='mouse'||e.buttons||view.drag)return;
            highlight=view.tiles.get(e.target.closest('.rw-tile'));settleArt();
        });
        listener(stage,'pointerleave',()=>{highlight=null;settleArt();});
        listener(stage,'scroll',()=>{highlight=null;settleArt();},{passive:true});
        listener(stage,'load',settleArt,{capture:true});
        signal.addEventListener('abort',()=>clearTimeout(atmosphere));
        settings(prefs);
        
        featureOn(prefs.editorial??state.editorial??false);

        listener(window,'pagehide',save);
        apply(state);host.syncScale();
        if(fresh&&!debuted&&!query.trim()){debuted=true;arrive();}
        {
            host.orbitView=view;
            host.orbitFocus=id=>{
                const k=view.items.findIndex(x=>String(x.AnimeId)===String(id));
                if(k<0)return;
                if(query){input.value='';filter()}
                if(view.selected?.id===String(id))return;
                if(view.selected)view.select(null);
                if(!view.small){
                    const point=window.RhineWallLayout.locate([k],view.items.length,view.offset,view.center(),[view.w/view.u,view.h/view.u],false);
                    pan(point.center,true);
                }
                const candidate=[...view.tiles.values()].filter(t=>t.index===k).sort((a,b)=>b.priority-a.priority)[0];
                if(candidate)view.select(candidate);
            };
            get('.rw-back').querySelector('span').textContent='盒海';
            get('.rw-back').title='返回盒海';
            get('.rw-back').setAttribute('aria-label','返回盒海');
        }
        return function unmount() {
            clearTimeout(saveTimer);clearTimeout(searchTimer);
            interrupt();
            ctrl.abort();
            element.remove();
            for(const [el,inert] of background)el.inert=inert;
            root.style.overflow=previousOverflow;
            
            
        };
    }
    
 return mount({query:'',...filters});
}







(()=>{
'use strict';
const entry=document.createElement('button');
entry.className='lift-entry';entry.textContent='我想随便看看';
const wall='/web1/bangumi.html?nav=name&ui=rhine&wall=1&variant=seam';
let active=false;
const style=3;
const modes=['sea','tilt','flat'];
let shown='sea',turning=false;
const bar=document.createElement('nav');bar.className='folio-switch';bar.setAttribute('aria-label','浏览模式');
bar.hidden=true;
bar.innerHTML=['盒海','斜墙','正墙'].map((t,i)=>'<button type="button" data-view="'+modes[i]+'" title="'+(i===1?'我想随便看看 · ':'')+'Tab 下一个视图，Shift + Tab 上一个视图"><i></i>'+t+'</button>').join('')+'<kbd>Tab</kbd>';
document.body.append(bar);
function mark(m){
 shown=m;
 for(const btn of bar.querySelectorAll('button'))btn.setAttribute('aria-pressed',String(btn.dataset.view===m));
}
mark('sea');
function change(m){
 if(m===shown||turning)return;
 if(active)window.orbitGo?.(m);else launch(m);
}
bar.onclick=e=>{const btn=e.target.closest('button');if(btn){btn.blur();change(btn.dataset.view)}};
window.addEventListener('keydown',e=>{
 if(e.key!=='Tab'||bar.hidden||e.ctrlKey||e.metaKey||e.altKey||e.defaultPrevented||e.isComposing)return;
 if(document.querySelector('dialog[open],#bangumiModal[aria-hidden=false]')||e.target.closest?.('input,textarea,select,[contenteditable=true],.rw-filter,.rw-bar,.rw-strip,.tilt-tools,[role=menu]'))return;
 if(!active&&(!window.DandanHero3?.scene||DandanHero3.debugState().detail))return;
 e.preventDefault();e.stopImmediatePropagation();
 if(!e.repeat)change(modes[(modes.indexOf(shown)+(e.shiftKey?2:1))%3]);
},true);
let tapped=0;
function available(e){
 return !document.documentElement.classList.contains('no-filter-keys')&&active&&!turning&&!e.isComposing&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&!document.querySelector('dialog[open]')&&!e.target.closest?.('input,textarea,select,[contenteditable=true]');
}
function cycleFilter(sub,dir=1){
 const root=document.querySelector(shown==='tilt'?'.tilt-tools':'.lift-flat .rw');
 const buttons=[...root.querySelectorAll(sub?'[data-group]':'[data-sort]')].filter(x=>x.getClientRects().length);
 const i=buttons.findIndex(b=>b.getAttribute('aria-pressed')==='true');
 const b=buttons[(i+dir+buttons.length)%buttons.length];if(b){root.flashFilters();b.click();if(sub)b.scrollIntoView({inline:'nearest',block:'nearest'})}
}
window.addEventListener('keydown',e=>{
 if(e.key==='Shift'&&!e.repeat&&available(e)){tapped=performance.now();return}
 tapped=0;
 if(available(e)&&e.shiftKey&&['ArrowRight','ArrowLeft'].includes(e.key)){
  e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)cycleFilter(true,e.key==='ArrowRight'?1:-1)
 }
},true);
window.addEventListener('keyup',e=>{
 if(e.key==='Shift'){const run=tapped&&performance.now()-tapped<550;tapped=0;if(run&&available(e))cycleFilter(false)}
},true);
window.addEventListener('blur',()=>tapped=0);
window.addEventListener('pointerdown',()=>tapped=0,true);
function filterDock(root,bar,strip){
 const trigger=document.createElement('button');
 trigger.type='button';trigger.className='filter-peek';
 trigger.innerHTML='<i class="fas fa-filter" aria-hidden="true"></i> 筛选';
 trigger.title='筛选与缩放 · F';
 root.prepend(trigger);
 let timer,pinned=false;
 trigger.onpointerdown=e=>{
  if(e.pointerType==='touch'){e.preventDefault();pinned=true;show(true)}
 };
 function show(on){
  if(!on)pinned=false;
  clearTimeout(timer);
  root.classList.toggle('filters-out',on);
  trigger.setAttribute('aria-expanded',String(on));
 }
 const leave=()=>{
  clearTimeout(timer);
  timer=setTimeout(()=>{
   if(!pinned&&![bar,strip].some(el=>el.querySelector('input[type=search]:focus,:focus-visible'))&&!([bar,strip].some(el=>el.matches(':hover'))))show(false)
  },225)
 };
 for(const el of [trigger,bar,strip]){
  el.onpointerenter=e=>{if(e.pointerType==='mouse'){pinned=false;show(true)}};
  el.onpointerleave=leave;
  el.addEventListener('focusin',()=>show(true));
  el.addEventListener('focusout',leave);
 }
 trigger.onclick=()=>show(true);
 root.flashFilters=()=>{show(true);leave()};
 root.touchOpen=()=>pinned;
 root.hideFilters=()=>show(false);
 root.openFilters=()=>{show(true);bar.querySelector('[data-sort][aria-pressed=true]')?.focus()};
 show(false);
}
window.filterDock=filterDock;
window.addEventListener('keydown',e=>{
 if(!active||turning||document.querySelector('dialog[open]'))return;
 const dock=e.target.closest?.('.tilt-tools,.rw-bar,.rw-strip');
 if(dock&&e.key==='Escape'&&!e.target.matches('input[type=search]')){
  e.preventDefault();e.stopImmediatePropagation();
  (dock.closest('.rw')||dock).hideFilters();document.querySelector('.lift-stage').focus();return
 }
 if(dock&&e.key==='Tab'){
  const scope=dock.closest('.rw')||dock;
  const list=[...scope.querySelectorAll(':is(.tilt-row,.rw-bar,.rw-strip,.rw-groups) :is(button,input):enabled')].filter(b=>b.getClientRects().length);
  e.preventDefault();e.stopImmediatePropagation();
  list[(list.indexOf(e.target)+(e.shiftKey?-1:1)+list.length)%list.length]?.focus();return
 }
 if(!available(e)||e.key.toLowerCase()!=='f')return;
 const root=document.querySelector(shown==='tilt'?'.tilt-tools':'.lift-flat .rw');
 if(root?.openFilters){e.preventDefault();e.stopImmediatePropagation();root.openFilters()}
},true);
function zoomPill(node,read,write){
 const z=document.createElement('div');z.className='zoom-pill';
 z.innerHTML='<i class="fas fa-expand" aria-hidden="true"></i><input type="range" min="70" max="170" step="10" aria-label="海报缩放"><button type="button" title="恢复 100%" aria-label="重置缩放"></button>';
 const range=z.querySelector('input'),button=z.querySelector('button');
 const sync=()=>{const n=Math.round(read()*100);range.value=n;button.textContent=n+'%';range.setAttribute('aria-valuetext',n+'%')};
 range.oninput=()=>{write(+range.value/100);sync()};
 button.onclick=()=>{write(1);sync();button.blur()};
 node.append(z);sync();return sync;
}
window.makeWallZoom=zoomPill;
const finder=document.createElement('dialog');
finder.className='case-finder';finder.setAttribute('aria-label','从盒海搜索');
finder.innerHTML='<header><i class="fas fa-search"></i><input type="search" autocomplete="off" placeholder="搜索片库，抽出匹配的盒子" aria-label="搜索盒海"><output></output><button type="button">Esc</button></header><div class="case-hits"></div>';
document.body.append(finder);
const query=finder.querySelector('input'),hits=finder.querySelector('.case-hits'),amount=finder.querySelector('output');
let timer,selected=0,revision=0;
function choose(n){
 const b=hits.children[n];if(!b)return;
 finder.close();window.DandanHero3.stageWork(b.dataset.id);
}
function highlight(n){
 const len=hits.children.length;if(!len)return;
 selected=(n+len)%len;
 Array.from(hits.children).forEach((b,i)=>b.setAttribute('aria-pressed',String(i===selected)));
 hits.children[selected].scrollIntoView({block:'nearest',inline:'nearest'});
}
async function find(){
 const token=++revision,q=query.value.trim();
 hits.replaceChildren();amount.textContent='';selected=0;
 if(!q)return;
 try{await warm()}catch{if(token===revision)amount.textContent='片库读取失败';return}
 if(!finder.open||token!==revision||query.value.trim()!==q)return;
 const result=WallSearch.search(q);
 amount.textContent=result.length?result.length+' 部':'没有匹配';
 const scene=DandanHero3.scene,from=scene.liftSources().rows;
 const positions=new Map(from.map(x=>[String(x.id),x]));
 for(const r of result){
  const b=document.createElement('button');b.dataset.id=r.AnimeId;b.type='button';
  const art=new Image();art.loading='lazy';art.alt='';art.src=r.Cover;
  const title=document.createElement('b');title.textContent=r.Title;
  b.title=r.Title;b.append(art,title);hits.append(b);
 }
 hits.scrollLeft=0;highlight(0);
 if(!result.length||matchMedia('(prefers-reduced-motion: reduce)').matches||document.documentElement.classList.contains('nine-calm'))return;
 const count=Math.min(result.length,8);
 const tiles=[...hits.children].slice(0,count);
 const rects=tiles.map(el=>el.getBoundingClientRect());
 tiles.forEach((el,i)=>{
  const r=rects[i],p=positions.get(el.dataset.id);
  const x=(p?.x??innerWidth*(.39+.04*i))-r.left-r.width/2;
  const y=(p?.y??innerHeight*.85)-r.top-r.height/2;
  el.animate([{transform:'translate3d('+x+'px,'+y+'px,0) rotateY(-65deg) scale(.56)',opacity:0},
   {transform:'translate3d('+x*.38+'px,'+(y*.26-35)+'px,0) rotateY(-23deg) scale(.92)',opacity:1,offset:.56},
   {transform:'none',opacity:1}],{duration:445,delay:Math.min(i*40,210),easing:'cubic-bezier(.18,.72,.24,1)',fill:'backwards'});
 });
}
function openFind(){
 if(active||!window.DandanHero3?.scene||DandanHero3.debugState().detail||DandanHero3.debugState().busy||document.querySelector('dialog[open]'))return false;
 query.value='';hits.replaceChildren();amount.textContent='';finder.showModal();query.focus();warm().catch(()=>{});return true;
}
window.openCaseFinder=openFind;
finder.querySelector('header button').onclick=()=>finder.close();
finder.onclose=()=>{revision++;clearTimeout(timer);hits.replaceChildren();monitor()};
finder.onclick=e=>{if(e.target===finder)finder.close();const b=e.target.closest('[data-id]');if(b)choose(Array.prototype.indexOf.call(hits.children,b))};
query.oninput=e=>{if(!e.isComposing){revision++;clearTimeout(timer);timer=setTimeout(find,90)}};
query.oncompositionend=()=>{clearTimeout(timer);timer=setTimeout(find,90)};
hits.onwheel=e=>{if(Math.abs(e.deltaY)>Math.abs(e.deltaX)){e.preventDefault();hits.scrollLeft+=e.deltaY}};
window.addEventListener('keydown',e=>{
 if(e.isComposing||e.ctrlKey||e.metaKey||e.altKey)return;
 if(finder.open){
  const dir={ArrowDown:1,ArrowRight:1,ArrowUp:-1,ArrowLeft:-1}[e.key];
  if(dir||e.key==='Enter'||e.key==='Escape'){
   e.preventDefault();e.stopImmediatePropagation();
   if(dir)highlight(selected+dir);else if(e.key==='Escape')finder.close();else if(e.target===query)choose(selected);else e.target.click();
  }
 }else if(e.key==='/'&&!e.target.closest('input,textarea,[contenteditable=true]')&&openFind()){
   e.preventDefault();e.stopImmediatePropagation();
 }
},true);
document.addEventListener('click',e=>{
 if(e.target.closest('.idx-nav__search-btn')&&openFind()){e.preventDefault();e.stopImmediatePropagation()}
},true);

let catalogue;
function warm(){return catalogue??=fetch('/api/v1/library/v2/bangumi?nav=name').then(r=>r.json()).then(rows=>{WallSearch.use(rows);return rows})}
bar.onpointerenter=warm;
const decoded=new Map();
function decodeOnce(url){
 const prior=decoded.get(url);if(prior)return prior;
 const pic=new Image();pic.src=url;
 const task=pic.decode().then(()=>pic).catch(()=>{decoded.delete(url);return false});
 decoded.set(url,task);
 if(decoded.size>96)decoded.delete(decoded.keys().next().value);
 return task;
}
const fullPrints=new Map();
window.wallPrints={
 keep(url,img){
   if(!img.naturalWidth||!img.naturalHeight)return;
   const cost=img.naturalWidth*img.naturalHeight*4;
   if(cost>24*1024*1024)return;
   fullPrints.delete(url); fullPrints.set(url,{img,cost});
   while([...fullPrints.values()].reduce((s,x)=>s+x.cost,0)>32*1024*1024)fullPrints.delete(fullPrints.keys().next().value);
 },
 has:url=>fullPrints.has(url)
};
let lastId=0;
function prime(gl){
 if(active||!gl?.liftSources)return;
 const {rows}=gl.liftSources(),hero=rows.find(t=>t.hero);
 if(!hero||lastId===hero.id)return;
 lastId=hero.id;
 rows.sort((a,b)=>Number(b.hero)-Number(a.hero)||b.w-a.w);
 for(const row of rows.slice(0,18)){decodeOnce(row.cover)}
}
setTimeout(()=>{if(!bar.hidden)prime(window.DandanHero3?.scene)},2500);
const direct=entry.cloneNode(false);direct.textContent='正墙';direct.classList.add('direct');
direct.onpointerenter=warm;direct.onclick=()=>launch('flat');
function monitor(){
 const h=window.DandanHero3,d=!active&&h?.debugState?.();
 const hidden=!!document.querySelector('dialog[open],#bangumiModal[aria-hidden=false]')||(!active&&!(h?.scene?.liftSources&&d.phase==='closed'&&!d.detail&&scrollY<40));if(bar.hidden!==hidden)bar.hidden=hidden;
}
document.addEventListener('close',monitor,true);setInterval(monitor,240);
entry.onclick=()=>launch('tilt');
async function launch(first){
 if(active)return;
 const launchAt=performance.now();
 const gl=window.DandanHero3?.scene;
 if(!gl?.liftSources)return location.assign(wall);
 const {rows,extra}=gl.liftSources();
 if(!rows.length)return location.assign(wall);
 active=true;turning=true;gl.freeze(true);
 const initial=rows.find(t=>t.hero)||rows[0];
 let landing=initial,prepared=true;
 function prepare(t){
  if(prepared&&landing.id===t.item.id)return;
  const next=window.DandanHero3.stageWork(t.item.id);
  if(next){landing=next;prepared=true;masked=false}
 }
 const stage=document.createElement('div');
 stage.className='lift-stage';stage.tabIndex=-1;stage.setAttribute('role','dialog');stage.setAttribute('aria-label','随便看看');
 stage.innerHTML='<div class="lift-night"></div><div class="lift-sky"><section class="lift-story"><div class="lift-copy"><small></small><h2></h2></div></section></div><div class="lift-ui"><button class="lift-back">←　回到唱片架</button><div class="lift-nav"><button class="to-flat">展开正墙 ↗</button></div><span class="lift-note">拖动浏览　·　点选封面　·　Esc 返回</span></div>';
 const $=s=>stage.querySelector(s),sky=$('.lift-sky'),story=$('.lift-story'),ui=$('.lift-ui'),night=$('.lift-night');

 const W=innerWidth,H=innerHeight,a=-Math.PI/20,c=Math.cos(a),s=Math.sin(a),u=Math.max(W/9.7,H/6.8),gap=u*.069;
 const cols=Math.ceil((W*.72+H*.12)/u)+5,n=Math.ceil((H+W*.18)/u/2)+3;
 let x0=W*.69-1.5*u,y0=H*.54-1.5*u;
 const slots=[],used=new Set();
 function put(x,y,w,h){
  for(let i=x;i<x+w;i++)for(let j=y;j<y+h;j++)if(used.has(i+'_'+j))return false;
  for(let i=x;i<x+w;i++)for(let j=y;j<y+h;j++)used.add(i+'_'+j);
  const X=x0+(x+w/2)*u,Y=y0+(y+h/2)*u;
  slots.push({X,Y,w:w*u-gap,h:h*u-gap,rank:Math.hypot(X-W*.69,Y-H*.53)+(X<W*.31?W:0)});
  return true;
 }
 put(0,0,3,3);
 const left=Math.floor((W*.31-x0)/u)-2;
 for(let j=-n;j<n;j++)for(let i=left;i<left+cols;i++){
  const v=Math.abs(i*31+j*13+123)%11;
  if(v<=4&&i+1<left+cols&&j+1<n&&put(i,j,2,2))continue;
  if(v===6&&j+1<n&&put(i,j,1,2))continue;
  if(v===8&&i+1<left+cols&&put(i,j,2,1))continue;
  put(i,j,1,1);
 }
 slots.sort((a,b)=>a.rank-b.rank);
 rows.sort((a,b)=>Number(b.hero)-Number(a.hero)||b.w-a.w);
 const list=rows.concat(extra),cards=[],pre=[];
 let current,dx=0,dy=0,done=false,closing=false;
 let expanded=null,zoom=1;try{zoom=Math.min(1.7,Math.max(.7,Number(localStorage.getItem('tilt-zoom'))||1))}catch{}
 function setFrame(t,x,y,w,h,animate=true){
  if(!t.el)return;
  const el=t.el;
  // Translation during a pan does not need size CSS serialization.
  if(!animate&&!t.anim&&w===t.frameW&&h===t.frameH){
   el.style.transform='translate3d('+(x-w/2)+'px,'+(y-h/2)+'px,0)';
   return;
  }
  t.frameW=w;t.frameH=h;
  const from=el.style.transform,prevW=el.style.width,prevH=el.style.height;
  t.anim?.cancel();t.anim=null;
  const transform='translate3d('+(x-w/2)+'px,'+(y-h/2)+'px,0)';
  Object.assign(el.style,{transform,width:w+'px',height:h+'px'});
  if(animate&&from&&!quiet()&&(from!==transform||prevW!==el.style.width||prevH!==el.style.height)){
   t.anim=el.animate([{transform:from,width:prevW,height:prevH},{transform,width:w+'px',height:h+'px'}],{duration:335,easing:'cubic-bezier(.2,.75,.15,1)'});
  }
 }
 function collapse(animate=true){
  if(!expanded)return;
  const old=expanded;expanded=null;
  old.el.classList.remove('opened');old.el.removeAttribute('aria-expanded');old.el.querySelector('.tilt-action')?.remove();
  sky.classList.remove('picking');
  for(const t of cards)setFrame(t,t.x,t.y,t.w,t.h,animate);
 }
 function expand(t){
  if(t===expanded){openTitle(t.item.id);return}
  collapse(false);select(t);expanded=t;
  fitAround(t,true);
  showAction(t);
 }
 function fitAround(t,animate){
  const w=Math.min(W*.51,H*.53,Math.max(t.w*1.28,H*.43)),h=Math.min(H*.68,w*1.39);
  const X=Math.max(.34*W+w/2,Math.min(W-w/2-H*.07,t.x));
  const Y=Math.min(H-h/2-w*.08-20+(X-W/2)*.156,Math.max(116+h/2+w*.08+(X-W/2)*.156,t.y));
  // Grow into immediate neighbours. A tile absorbs pressure by shrinking
  // before it pushes the next edge. Keep one separating axis per pair.
  const boxes=cards.filter(p=>p.el).map(p=>({p,x:p.x,y:p.y,w:p.w,h:p.h}));
  const hero=boxes.find(b=>b.p===t);
  Object.assign(hero,{x:X,y:Y,w,h});
  function push(axis,size,across){
   for(const d of [-1,1]){
    const front=[hero];
    const edge=(b,k)=>d*b[axis]+k*b[size]/2;
    const targets=boxes.filter(b=>edge(b.p,-1)>=edge(t,1)-.01)
     .sort((a,b)=>edge(a.p,-1)-edge(b.p,-1));
    for(const b of targets){
     const start=edge(b,-1),end=edge(b,1);
     let next=start;
     for(const a of front){
      if(edge(a.p,1)>start+.01||!across(a,b))continue;
      next=Math.max(next,edge(a,1)+Math.min(6*zoom,start-edge(a.p,1)));
     }
     if(next<=start+.01)continue;
     b[size]=Math.max(b[size]*.48,end-next);
     b[axis]=d*(next+b[size]/2);
     front.push(b);
    }
   }
  }
  push('x','w',(a,b)=>Math.abs(a.p.y-b.p.y)<(a.p.h+b.p.h)/2);
  const left=b=>Math.min(b.p.x-b.p.w/2,b.x-b.w/2);
  const right=b=>Math.max(b.p.x+b.p.w/2,b.x+b.w/2);
  push('y','h',(a,b)=>left(a)<right(b)+2&&left(b)<right(a)+2);
  for(const b of boxes)if(b.x!==b.p.x||b.y!==b.p.y||b.w!==b.p.w||b.h!==b.p.h)
   setFrame(b.p,b.x,b.y,b.w,b.h,animate);
 }
 function showAction(t){
  t.el.classList.add('opened');sky.classList.add('picking');t.el.setAttribute('aria-expanded','true');
  const action=document.createElement('button');
  action.type='button';action.className='tilt-action';action.textContent='选集　›';
  action.setAttribute('aria-label','展开选集 · '+t.item.title);
  action.onclick=e=>{e.stopPropagation();openTitle(t.item.id)};
  t.el.append(action);
 }
 function openTitle(id){
  if(closing||busy||!done)return;
  const hero=window.DandanHero3;
  if(String(hero.debugState().activeId)!==String(id))hero.stageWork(id);
  if(String(hero.debugState().activeId)!==String(id))return;
  hero.openFromWall(id);monitor();
 }
 function select(t){
  if(done)prepare(t);
  current?.el?.classList.remove('current');current=t;t.el.classList.add('current');if(done)upgrade();
  story.style.setProperty('--cover',t.art.style.backgroundImage);
  story.querySelector('h2').textContent=t.item.title;
  story.querySelector('.lift-copy small').textContent='COLLECTION   /   '+String(t.i+1).padStart(3,'0');

 }
 function make(t){
  const {item,i}=t,slot=t;
  const el=document.createElement('div');
  el.className='lift-card'+(slot.w>2.5*u?' large':'');
  el.innerHTML='<div class="lift-art"></div><div class="lift-coat"><i></i></div><div class="lift-name"><small></small><b></b></div>';
  el.style.width=slot.w+'px';el.style.height=slot.h+'px';
  el.style.setProperty('--d',slot.w*.044+'px');
  el.dataset.i=i;el.dataset.id=item.id;
  const [art,coat,name]=el.children;
  if(i<18||t===current)art.style.backgroundImage='url("'+item.cover+'")';
  name.firstChild.textContent=String(i+1).padStart(2,'0');name.lastChild.textContent=item.title;
  sky.append(el);
  coat.style.opacity=0;Object.assign(t,{el,art,coat,name});
  if(t===current)select(t);
  if(i<18&&!done)pre.push(decodeOnce(item.cover));
 }
 list.forEach((item,i)=>{const slot=slots[i%slots.length];cards.push({...slot,Y:slot.Y+Math.floor(i/slots.length)*n*2*u,item,i})});
 current=cards[0];
 const mod=(x,n)=>x-Math.floor(x/n)*n;
 function place(){
  for(const t of cards){
   t.baseW??=t.w;t.baseH??=t.h;t.w=t.baseW*zoom;t.h=t.baseH*zoom;
   const px=compact?t.X+dx:x0+left*u+mod(t.X+dx-x0-left*u,cols*u);
   const py=compact?t.Y+dy:y0-n*u+mod(t.Y+dy-y0+n*u,n*2*u*Math.ceil(cards.length/slots.length));
   const x=W*.66+(px-W*.66)*zoom-t.w/2,y=H*.54+(py-H*.54)*zoom-t.h/2;
   if(!t.el){
    if(t!==current&&(x+t.w<W*.31-H*.2||x>W+u||y+t.h<-W*.16-u||y>H+W*.16+u))continue;
    make(t);
   }
   if(x+t.w>W*.31-H*.2&&x<W+u&&y+t.h>-W*.16-u&&y<H+W*.16+u&&!t.art.style.backgroundImage)t.art.style.backgroundImage='url("'+t.item.cover+'")';
   t.x=x+t.w/2;t.y=y+t.h/2;setFrame(t,t.x,t.y,t.w,t.h,false);
  }
 }
  const filters={order:'name',group:''};
 const tools=document.createElement('div');
 tools.className='tilt-tools';
 tools.innerHTML='<div class="tilt-row"><strong>随便看看</strong><div class="tilt-sort"><button data-sort="name">全部</button><button data-sort="rating">评分</button><button data-sort="category">分类</button></div><small></small></div><div class="rw-groups"></div>';
 stage.append(tools);
 const row=tools.querySelector('.tilt-row');
 row.insertAdjacentHTML('beforeend','<button class="rw-command" title="浏览设置" aria-label="浏览设置"><i class="fas fa-sliders"></i></button>');
 filterDock(tools,row,tools.lastElementChild);
 zoomPill(row,()=>zoom,n=>{const focus=expanded||current;

 if(expanded||focus&&focus.x>W*.32&&focus.x<W&&focus.y>0&&focus.y<H){
  dx+=(focus.x-W*.66)*(1/n-1/zoom);
  dy+=(focus.y-H*.54)*(1/n-1/zoom);
 }
 zoom=n;place();if(expanded)fitAround(focus,false);try{localStorage.setItem('tilt-zoom',String(n))}catch{}});
 let signature='name|', compact=false,raw,groupKey='',filtered=list;
 let fx=[],gone=[],banner;
 function haltFx(){
  if(!fx.length&&!gone.length&&!banner)return;
  for(const a of fx)a.cancel();
  fx=[];for(const el of gone)el.remove();gone=[];banner?.remove();banner=null;
 }
 function curtain(label){
  const play=(node,frames,ms,delay=0,easing='cubic-bezier(.17,.76,.18,1)')=>{
   const a=node.animate(frames,{duration:ms,delay,fill:'both',easing});
   fx.push(a);return a;
  };
  const inRange=t=>t.el&&t.x+t.w/2>W*.25&&t.y+t.h/2>-W*.1&&t.x-t.w/2<W+100&&t.y-t.h/2<H+W*.1;
  for(const t of cards){
   if(!inRange(t)){t.el?.remove();continue}
   const el=t.el;gone.push(el);
   el.className='lift-card departing';el.removeAttribute('data-id');
   const d=t.y<H*.54?-1:1;
   play(el,[{translate:'0 0',opacity:1},{translate:(d*32)+'px '+(d*H*.31)+'px',opacity:0}],240,Math.min(80,Math.abs(t.x-W*.62)*.065),'cubic-bezier(.5,0,.85,.45)');
  }
  banner=document.createElement('div');banner.className='tilt-chapter';
  const title=document.createElement('strong');title.textContent=label;
  const sub=document.createElement('span');sub.textContent=String(filtered.length).padStart(3,'0')+'   /   部';
  banner.append(title,sub);sky.append(banner);
  const end=play(banner,[{translate:'14% 0',opacity:0,offset:0},{translate:'2% 0',opacity:1,offset:.28},{translate:'-2% 0',opacity:1,offset:.55},{translate:'-16% 0',opacity:0}],535,55,'linear');
  play(story.querySelector('.lift-copy'),[{translate:'0 16px',opacity:0},{translate:'0 0',opacity:1}],350,240);
  return ()=>{
   for(const t of cards)if(inRange(t)){
    const delay=280+Math.max(0,Math.min(155,(t.x/W-.25)*170+(t.y/H)*40));
    play(t.el,[{translate:'0 '+(t.y<H*.54?-H*.33:H*.33)+'px',opacity:0},{translate:'0 0',opacity:1}],345,delay);
   }
   const tail=play(title,[{letterSpacing:'-.08em'},{letterSpacing:'-.025em'}],790);
   tail.onfinish=()=>{if(fx.includes(tail))haltFx()};
  };
 }
 let timer,job;
 function stopHD(){clearTimeout(timer);if(job){job.onload=job.onerror=null;job.removeAttribute('src');job=null}}
 function upgrade(){
  stopHD();
  if(!done||mode!=='tilt'||!raw||!current?.el)return;
  const t=current,row=raw.find(r=>String(r.AnimeId)===String(t.item.id));
  const url=row&&window.RhineWallViewport.localPoster(row);
  if(!url||t.hd)return;
  timer=setTimeout(async()=>{
   
   if((window.wallPrints.has(url)||decoded.has(url))){
    if((window.wallPrints.has(url)||await decoded.get(url))&&!closing&&mode==='tilt'&&current===t&&done){
     t.hd=true;t.el.dataset.hd='cached';
     t.art.style.backgroundImage='url("'+url+'")';story.style.setProperty('--cover',t.art.style.backgroundImage);
    }
    return;
   }
   const img=job=new Image(),base=new Image();
   img.decoding='async';img.fetchPriority='low';base.src=t.item.cover;img.src=url;
   try{
    await Promise.all([base.decode(),img.decode()]);
    if(job!==img||closing||current!==t||mode!=='tilt'||!done||!t.el.isConnected)return;
    if(img.naturalWidth<=base.naturalWidth||img.naturalHeight<=base.naturalHeight)return;
    window.wallPrints.keep(url,img);t.hd=true;t.el.dataset.hd=img.naturalWidth+'x'+img.naturalHeight;
    t.art.style.backgroundImage='url("'+url+'")';
    story.style.setProperty('--cover',t.art.style.backgroundImage);
   }catch{}finally{if(job===img)job=null}
  },180);
 }
 function renderTilt(force=false){
  if(!raw||closing)return;
  const {order,group}=filters;
  const opts=wallOptions(raw,order,group,tools,tools.querySelector('.tilt-sort'),groupKey);
  groupKey=opts.lastGroupKey;
  const sig=order+'|'+group;
  const batch=group?raw.filter(x=>opts.category(x)===group):raw.slice();
  tools.querySelector('small').textContent=batch.length+' 部';
  if(sig===signature&&!force)return;
  signature=sig;
  if(order==='rating')batch.sort((a,b)=>b.Rating-a.Rating);
  if(order==='category')batch.sort((a,b)=>opts.category(a).localeCompare(opts.category(b),'zh-CN'));
  const map=new Map(list.map(x=>[String(x.id),x]));
  filtered=sig==='name|'?list:batch.map(x=>map.get(String(x.AnimeId))||{id:x.AnimeId,title:x.Title,cover:x.PosterLarge||x.Cover});
  if(!filtered.length)return;
  collapse();const old=current?.item.id;
  haltFx();
  const reveal=done&&!quiet()?curtain(group||({name:'全部',category:'分类',rating:'评分'})[order]):null;
  if(!reveal)cards.forEach(t=>t.el?.remove());cards.length=0;dx=dy=0;
  compact=filtered.length<36;
  const frames=compact?RhineWallLayout.finite(filtered.length,W*.65,H*.74,1).map(([l,t,r,b])=>({
    X:W*.324+(l+r)/2,Y:H*.19+(t+b)/2,w:r-l-8,h:b-t-8
  })):slots;
  const focus=filtered.findIndex(t=>t.id===old);
  const data=filtered.slice();
  if(focus>0&&!compact)[data[0],data[focus]]=[data[focus],data[0]];
  data.forEach((item,i)=>{
   const slot=frames[i%frames.length];
   cards.push({...slot,Y:slot.Y+Math.floor(i/frames.length)*n*2*u,item,i});
  });
  current=cards[compact&&focus>0?focus:0];place();
  reveal?.();
 }
 tools.onclick=e=>{
  const b=e.target.closest('[data-sort],[data-group]');if(!b||!done||mode!=='tilt')return;
  b.blur();
  const order=b.dataset.sort||filters.order,group=b.dataset.group||'';
  if(filters.order===order&&filters.group===group)return;
  Object.assign(filters,{order,group});
  if(unmount){unmount();unmount=null;flat.orbitView=flat.orbitFocus=null;flat.remove()}
  renderTilt();
 };
 warm().then(data=>{if(!closing){raw=data;renderTilt();upgrade()}}).catch(()=>{tools.hidden=true});
 if(first==='tilt')place();
 const flat=document.createElement('div'),tilt=document.createElement('button');
 flat.className='lift-flat';flat.title='全库海报墙';flat.tabIndex=-1;
 tilt.className='to-tilt';tilt.textContent='↙  斜墙';
 let mode='sea',busy=false,pending='',runs=[],movingTo='',reverseNow=false;
 const tick=()=>new Promise(r=>requestAnimationFrame(r));
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 let unmount;
 const ready=async()=>{
  if(!unmount){
   stage.insertBefore(flat,sky);
   const items=await warm();
   if(closing)return false;
   unmount=embed(flat,items,go,()=>mode==='flat'&&!busy&&!document.querySelector('.glass-episodes[open]'),filters.order==='name'&&!filters.group?list:null,filters,openTitle);
   await tick();
  }
  return !!flat.orbitView;
 };

 const ease='cubic-bezier(.19,.75,.2,1)',snap='cubic-bezier(.45,.02,.14,1)';
 function play(el,k,d,delay=0,easing=ease){
  const r=el.animate(k,{duration:d,delay,fill:'both',easing});r.pause();runs.push(r);
 }
 const slide=(el,from,to,d,delay=0)=>play(el,[{transform:from},{transform:to}],d,delay);
 const wipe=(el,a,b,d,delay)=>play(el,[{clipPath:a},{clipPath:b}],d,delay,snap);
let finishTrack=null,masked=false;
 function dock(t,planeFrames,len,curve){
  const returning=movingTo==='sea',p=returning?landing:t.item,el=t.el;
  const base=document.createElement('div'),track=document.createElement('div');
  base.className='duet-base';track.className='duet-track';
  stage.append(base,track);base.append(night,sky,ui);
  const sibling=el.nextSibling;
  const seat=document.createElement('div');seat.className='duet-seat';
  seat.style.width=t.w+'px';seat.style.height=t.h+'px';seat.style.transform=el.style.transform;
  seat.style.setProperty('--art',t.art.style.backgroundImage);
  sky.insertBefore(seat,el);
  track.append(el);
  const glint=document.createElement('div');glint.className='lift-sheen';el.append(glint);
  stage.dataset.flying=String(p.id);
  finishTrack=()=>{
   sky.insertBefore(el,sibling);glint.remove();seat.remove();
   stage.insertBefore(night,base);stage.insertBefore(sky,base);stage.insertBefore(ui,base);
   base.remove();track.remove();delete stage.dataset.flying;finishTrack=null;
  };
  if(returning){
   // The restored real actor is already rendered. Hand off before the last frame.
   play(el,[{opacity:0},{opacity:1}],len*.10,len*.055,'linear');
   if(initial.id!==p.id){
    const rack=document.querySelector('.rh-world');
    if(rack)play(rack,[{translate:'0% 0%',rotate:'0deg'},{translate:'-5% 0%',rotate:'-2.4deg'}],len*.38,0,'cubic-bezier(.55,0,.85,.4)');
   }
  }
  if(!returning&&!quiet()&&!masked){gl.liftMask([p.key]);masked=true}
  // The moving card rides an identical parent transform to the wall.
  // Map the launch point into that moving coordinate space.
  play(track,planeFrames,len,0,curve);
  const ox=W*.53,oy=H*.54;
  const easeAt=k=>{
   let l=0,r=1;
   const bez=(v,a,b)=>3*v*(1-v)*(1-v)*a+3*v*v*(1-v)*b+v*v*v;
   for(let n=0;n<17;n++){const m=(l+r)/2;if(bez(m,.35,.16)<k)l=m;else r=m}
   return bez((l+r)/2,.05,1);
  };
  const path=[],smooth=x=>x*x*(3-2*x);
  for(let j=0;j<=48;j++){
   const k=j/48,wall=easeAt(k),u=1-wall,rot=(3-12*wall)*Math.PI/180,z=1+.13*u;
   const vx=(p.x-ox-W*.14*u)/z,vy=(p.y-oy-H*.04*u)/z;
   const x=ox+vx*Math.cos(rot)+vy*Math.sin(rot),y=oy+vy*Math.cos(rot)-vx*Math.sin(rot);
   const f=smooth(Math.max(0,Math.min(1,(k-.035)/.855))),lift=Math.sin(Math.PI*Math.min(1,k/.86))**2;
   const size=(1-f)*Math.max(p.w/t.w,p.h/t.h)/z+f+.115*lift;
   const cx=x+(t.x-x)*f,cy=y+(t.y-y)*f-lift*Math.min(H*.161,p.h*.52);
   const rz=(p.rz-rot)*(1-f)-lift*.06;
   const ry=p.ry*(1-f)+.31*lift,rx=p.rx*(1-f)-.08*lift;
   path.push({transform:'translate3d('+(cx-t.w/2)+'px,'+(cy-t.h/2)+'px,0) rotateZ('+rz+'rad) rotateY('+ry+'rad) rotateX('+rx+'rad) scale('+size+')'});
  }
  play(el,path,len,0,'linear');
  const cropX=50*Math.max(0,1-p.w*t.h/(p.h*t.w)),cropY=50*Math.max(0,1-p.h*t.w/(p.w*t.h));
  play(el,[{clipPath:'inset('+cropY+'% '+cropX+'% round 2%)'},{clipPath:'inset(0% 0% round 0%)'}],len*.46,len*.21,snap);
  play(t.coat,[{opacity:1},{opacity:.88,offset:.33},{opacity:0}],len*.46,len*.16,snap);
  play(glint,[{opacity:0,transform:'translateX(-32%)'},{opacity:.52,transform:'translateX(0)'},{opacity:0,transform:'translateX(28%)'}],len*.48,len*.08,'linear');
  play(t.name,[{opacity:0},{opacity:1}],len*.23,len*.67);
  return base;
 }
 function build(sea,straight){
  if(sea&&straight){
   // A direct flat/sea transition never paints a rotated surface.
   flat.orbitView.stopGlide();
   sky.remove();ui.remove();
   flat.style.visibility='';
   const start='translate3d(0,0,0)',outside='translate3d(0,-101%,0)';
   if(movingTo==='sea')play(stage,[{transform:start},{transform:outside}],530,0,'cubic-bezier(.83,0,.62,.98)');
   else play(stage,[{transform:outside},{transform:start}],530,0,'cubic-bezier(.38,.02,.17,1)');
   return 530;
  }
  if(!sky.isConnected){stage.append(sky,ui);place()}
  sky.style.visibility='';flat.style.visibility='';ui.style.visibility='';
  const duet=style===3&&sea&&!straight?(movingTo==="sea"?current:cards.find(t=>t.item.hero)):null;
  const len=duet?780:[690,680,740,690][style];
  const surface=sea?stage:flat;
  const dest=straight?flat:sky;
  const plane=straight?'rotate(0deg)':'rotate(-9deg)';
  if(straight)flat.orbitView.stopGlide();
  if(!straight&&flat.isConnected)flat.style.visibility='hidden';
  story.style.zIndex=200;
  if(!straight)play(ui,[{opacity:0},{opacity:1}],180,len-200);
  if(!sea){
   slide(sky,'rotate(-9deg) scale(1)','rotate(1deg) scale(.93)',len);
   slide(story,'translateX(0)','translateX(-50%)',len);
   play(ui,[{opacity:1},{opacity:0}],150);
  }
  if(style===0||style===3){
   const start=straight?'translate3d(9%,-3%,0) rotate(-9deg) scale(1.16)':'translate3d(14%,4%,0) rotate(3deg) scale(1.13)';
   const frames=[{transform:start},{transform:'translate3d(0,0,0) '+plane+' scale(1)'}],curve='cubic-bezier(.35,.05,.16,1)';
   const reveal=duet?dock(duet,frames,len,curve):surface;
   wipe(reveal,'polygon(0 0,0 0,-14% 100%,-14% 100%)','polygon(0 0,118% 0,100% 100%,0 100%)',340,duet?52:0);
   play(dest,frames,len,0,curve);
   if(!straight)slide(story,'translate3d(-26%,0,0)','translate3d(0,0,0)',515,30);

  }
  return len;
 }
 const quiet=()=>matchMedia('(prefers-reduced-motion: reduce)').matches||document.documentElement.classList.contains('nine-calm');
 function cleanup(){
  if(closing)return;closing=true;haltFx();stopHD();
  window.removeEventListener('keydown',hot,true);window.removeEventListener('resize',resize);
  stage.remove();
  runs.forEach(r=>r.cancel());runs=[];finishTrack?.();unmount?.();unmount=null;
  stage.onwheel=stage.onpointerdown=stage.onpointerup=stage.onpointermove=stage.onpointercancel=null;
  flat.orbitView=flat.orbitFocus=null;flat.replaceChildren();sky.replaceChildren();stage.replaceChildren();
  cards.length=pre.length=0;
  if(masked)gl.liftMask([]);if(!thawed)gl.freeze(false);delete window.orbitGo;
  active=false;turning=false;mark('sea');monitor();
 }
 function resize(){if(Math.abs(W-innerWidth)>8||Math.abs(H-innerHeight)>8)cleanup()}
 function hot(e){
  if(document.querySelector('.glass-episodes[open]'))return;
  if(document.querySelector('dialog[open]')||mode==='flat'&&!busy)return;
  e.stopImmediatePropagation();
  if(e.key==='Escape'){e.preventDefault();if(expanded)collapse();else go('sea')}
  if(e.key==='Tab'&&mode!=='flat'){e.preventDefault();const controls=[...ui.querySelectorAll('button')];controls[(controls.indexOf(document.activeElement)+1)%2].focus()}
  if(e.key==='Enter'&&document.activeElement===stage&&done&&mode==='tilt'){e.preventDefault();expand(current)}
 }
 window.addEventListener('keydown',hot,true);window.addEventListener('resize',resize);
 $('.lift-back').onclick=()=>go('sea');
 $('.to-flat').onclick=()=>go('flat');
 tilt.onclick=()=>go('tilt');window.orbitGo=go;
 
 let drag,thawed=false;
 stage.addEventListener('pointerdown',e=>{
  if(!e.target.closest('.filter-peek,.tilt-row,.rw-groups,.rw-bar,.rw-strip')){
   const panel=flat.querySelector('.rw');
   const dismiss=e.pointerType==='touch'&&(tools.touchOpen()||panel?.touchOpen?.());
   tools.hideFilters();panel?.hideFilters?.();
   if(dismiss){e.preventDefault();e.stopImmediatePropagation()}
  }
 },true);
 stage.onpointerdown=e=>{
  if(drag||e.button!==0||mode!=="tilt"||!done||ui.contains(e.target)||tools.contains(e.target)||e.target.closest('.tilt-action'))return;
  haltFx();drag={id:e.pointerId,moved:false,x:e.clientX,y:e.clientY,dx,dy,el:e.target.closest('.lift-card')};stage.setPointerCapture(e.pointerId);
 };
 function move(x,y,tracking=false){if(!tracking&&Math.hypot(x,y)<5)return;collapse(false);if(compact&&zoom<=1)return;haltFx();dx+=(x*c+y*s)/zoom;dy+=(-x*s+y*c)/zoom;place()}
  stage.onpointermove=e=>{
  if(drag?.id!==e.pointerId)return;
  const x=e.clientX-drag.x,y=e.clientY-drag.y;
  if(!drag.moved&&Math.hypot(x,y)<5)return;
  drag.moved=true;dx=drag.dx;dy=drag.dy;move(x,y,true);
 };
 stage.onpointerup=e=>{
  if(drag?.id!==e.pointerId)return;
  if(!drag.moved&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<5){if(drag.el)expand(cards[+drag.el.dataset.i]);else collapse()}
  drag=null;
 };
 stage.onpointercancel=e=>{if(drag?.id===e.pointerId)drag=null};
 stage.onwheel=e=>{if(tools.contains(e.target)){tools.lastChild.scrollLeft+=e.deltaY;return}if(mode==='flat')return;e.preventDefault();if(done&&mode==="tilt")move(-e.deltaX,-e.deltaY)};

 stage.append(tilt);
 stage.style.opacity=0;document.body.append(stage);stage.focus({preventScroll:true});
 async function go(to){
  if(closing)return;
  if(busy){
   if(to===mode&&runs.length&&!reverseNow){
    reverseNow=true;
    for(const r of runs)r.reverse();
   }else pending=to;
   return;
  }
  if(to===mode)return;collapse(false);tools.hideFilters();flat.querySelector('.rw')?.hideFilters?.();
  haltFx();stopHD();flat.orbitView?.quality.reset();
  const began=mode==="sea"?launchAt:performance.now();busy=true;turning=true;done=false;drag=null;movingTo=to;reverseNow=false;
  const sea=mode==='sea'||to==='sea',straight=mode==='flat'||to==='flat',back=to==='sea'&&!straight||(!sea&&mode==='flat');
  if(mode==='sea'&&!straight)await Promise.race([Promise.all(pre),sleep(48)]);
  if(straight&&!await ready()){if(!closing){cleanup();location.assign(wall)}return}
  if(closing)return;
  if(to==='tilt'&&mode==='flat')renderTilt();
  if(to==='flat')flat.orbitFocus(mode==='sea'?DandanHero3.debugState().activeId:current.item.id);
  if(sea&&straight){sky.remove();ui.remove()}
  if(!(mode==='flat'&&to==='sea')){stage.classList.remove('landed');stage.dataset.mode='animating'}
  else stage.classList.add('leaving-flat');
  stage.focus({preventScroll:true});
  if(to==='sea')prepare(current);
  if(to==='sea'&&mode==='flat'&&!quiet()){
   // Wake the WebGL renderer behind the moving sheet, away from the first arrow.
   gl.freeze(false);thawed=true;
  }
  mark(to);
  const d=build(sea,straight);
  
  for(const r of runs){
   r.effect.updateTiming({endDelay:d-r.effect.getComputedTiming().endTime});
   r.playbackRate=back?-1:1;r.currentTime=back?d:0;
  }
  stage.style.opacity=1;
  if(!quiet()){
   await tick();
   if(closing)return;
   const time=document.timeline.currentTime;
   const rate=Math.max(1,d/Math.max(200,865-(performance.now()-began)));
   for(const r of runs){r.playbackRate=back?-rate:rate;r.play();r.startTime=time-(back?d/r.playbackRate:0)}
   await Promise.all(runs.map(r=>r.finished.catch(()=>{})));
  }
  if(closing)return;
  window.lastCut={ms:Math.round(performance.now()-began),from:mode,to,style};
  if(!reverseNow)mode=to;mark(mode);
  if(mode!=='sea'){
   flat.inert=mode!=='flat';
   if(thawed){gl.freeze(true);thawed=false}
  }
  if(mode==='sea'){cleanup();window.lastCut.ms=Math.round(performance.now()-began);return}
  stage.classList.remove('leaving-flat');stage.dataset.mode=mode;stage.classList.add('landed');
  runs.forEach(r=>r.cancel());runs=[];finishTrack?.();
  if(mode==='flat'){sky.remove();ui.remove()}
  
  sky.style.visibility='';flat.style.visibility='';story.style.visibility='';ui.style.visibility='';story.style.zIndex=200;
  if(mode==='flat'){flat.tabIndex=0;flat.focus({preventScroll:true})}
  else{flat.tabIndex=-1;stage.focus({preventScroll:true})}
  if(masked){gl.liftMask([]);masked=false;prepared=true}
  busy=false;turning=false;done=true;if(mode==='tilt'){flat.orbitView?.quality.reset();upgrade()}else flat.orbitView.quality.schedule(flat.orbitView.tiles);
  if(pending){const next=pending;pending='';go(next)}
 }
 await go(first);
}
})();











}
