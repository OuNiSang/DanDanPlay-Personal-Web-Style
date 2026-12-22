// Library integration. The list remains mounted; the wall owns no library
// requests, private caches, player routes or persisted preferences.
(function () {
    'use strict';
    const $=s=>document.querySelector(s);
    const description=$('#pageDescription'), grid=$('#posterGrid'), modal=$('#bangumiModal');
    if(!description||!grid||!modal||window.Web1Edition!=='b'||!window.Web1LibrarySearch||!window.ResizeObserver)return;
    const scripts=document.currentScript.dataset;
    const drawer=()=>modal.getAttribute('aria-hidden')==='false';
    const entry=document.createElement('button');
    entry.className='rw-launch';
    entry.type='button';
    entry.innerHTML='<i aria-hidden="true" class="fas fa-compass"></i> 我想随便看看';
    entry.setAttribute('aria-haspopup','dialog');
    entry.setAttribute('aria-description','在海报墙浏览当前结果');
    entry.disabled=true;
    description.before(entry);
    let wall=null,backPending=false,loading=false;
    if(window.RhineWallViewport&&!window.editionListReady&&
        (history.state?.rhWall||new URL(location.href).searchParams.get('wall')==='1')){
        grid.setAttribute('data-rw-deferred','');
    }
    function showDeferredList(){
        if(!grid.hasAttribute('data-rw-deferred'))return;
        grid.removeAttribute('data-rw-deferred');
        if(!window.editionListReady)return;
        const saved=history.state?.edView;
        const query=$('#searchInput');
        if(query&&typeof saved?.q==='string')query.value=saved.q;
        window.Web1LibrarySearch.render(query?.value||'');
        if(saved?.pos)$('#posterGroups').scrollTop=saved.pos;
        if(saved?.shelf){
            const card=Array.from(grid.querySelectorAll('.poster-item')).find(n=>n.dataset.animeId===String(saved.shelf));
            if(card)window.EditionShelf?.select(card);
        }
    }
    const locationFor=open=>{
        const url=new URL(location.href);
        if(open)url.searchParams.set('wall','1');
        else url.searchParams.delete('wall');
        return url.href;
    };

    let debuted=false;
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
        get('.rw-caption strong').textContent=$('.shelf__title').textContent;
        input.value=state.query;
        root.style.overflow='hidden';
        for(const [el] of background)el.inert=true;
        document.body.append(element);

        const view=new window.RhineWallViewport(stage,get('.rw-track'),signal,later,tile=>{
            save();
            restoreFocus=tile.action;
            tile.action.focus({preventScroll:true});
            window.showModal(String(tile.item.AnimeId),tile.item.Title);
        });
        const params=new URL(location.href).searchParams;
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
        function arrange(){
            pool=window.Web1LibrarySearch.search('').slice();
            if(order!==initial){
                if(order==='rating')pool.sort((a,b)=>(+b.Rating||0)-(+a.Rating||0));
                if(order==='category')pool.sort((a,b)=>category(a).localeCompare(category(b),'zh-CN'));
                if(order==='name')pool.sort((a,b)=>a.Title.localeCompare(b.Title,'zh-CN'));
            }
            options();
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
            const ids=searching?new Set(window.Web1LibrarySearch.search(query).map(x=>x.AnimeId)):null;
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
            history.back();
        }
        listener(get('.rw-back'),'click',exit);
        listener(input,'input',e=>{
            clearTimeout(searchTimer);
            if(!e.isComposing)searchTimer=setTimeout(filter,120);
        });
        listener(input,'compositionend',()=>{clearTimeout(searchTimer);searchTimer=setTimeout(filter,120);});
        listener(get('.rw-empty button'),'click',()=>{input.value='';filter();input.focus();});
        for(const [button,step] of [[minus,-.2],[reset,0],[plus,.2]])
            listener(button,'click',()=>{view.zoomBy(step);numbers();});
        listener(window,'keydown',e=>{
            if(document.querySelector('#nine-palette[open]')||drawer()||e.altKey||e.metaKey||e.ctrlKey||e.isComposing||e.defaultPrevented)return;
            if(e.key==='/'&&e.target!==input) {
                e.preventDefault();e.stopPropagation();interrupt();
                input.focus();input.select();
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
                if(input.value&&!view.selected){input.value='';filter();input.focus();}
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
        const art=$('#modalArtwork'), artwork=art.parentElement;
        let flightTarget=null, flightId=null, wasOpen=false;
        const badge=document.createElement('span');
        modal.classList.add('rw-detail');
        badge.className='rw-season-mark';badge.hidden=true;artwork.append(badge);
        function season(){
            const active=$('#seasonTabs .active');
            badge.hidden=!active||!drawer();
            if(active)badge.textContent=active.textContent;
        }
        const watchSeasons=new MutationObserver(season);
        watchSeasons.observe($('#seasonTabs'),{childList:true,subtree:true,attributes:true,attributeFilter:['class']});
        listener($('#seasonTabs'),'click',e=>{
            if(!e.target.closest('.season-tab'))return;
            interrupt();season();
            if(!drawer())return;
            animate(artwork,[{transform:'perspective(680px) rotateY(0)'},{transform:'perspective(680px) rotateY(-68deg)',opacity:.56,offset:.42},{transform:'perspective(680px) rotateY(0)',opacity:1}],325);
            animate(badge,[{opacity:0,transform:'translateY(6px)'},{opacity:1,transform:'none'}],155,125);
        });
        function carry(opening){
            if(opening===wasOpen)return;
            wasOpen=opening;
            interrupt();season();
            const tile=get('.expanded .rw-cover'),pic=tile?.querySelector('img');
            if(!pic?.naturalWidth||!enabled())return;
            const source=tile.getBoundingClientRect(),limit=stage.getBoundingClientRect();
            if(opening){
                flightTarget=artwork.getBoundingClientRect();flightId=tile.dataset.animeId;
            }
            if(!flightTarget||flightId!==tile.dataset.animeId||!flightTarget.width||
                source.right<limit.left||source.left>limit.right||source.bottom<limit.top||source.top>limit.bottom)return;
            const rects=opening?[source,flightTarget]:[flightTarget,source];
            const flying=pic.cloneNode(false);
            flying.alt='';flying.className='rw-flight';flying.setAttribute('aria-hidden','true');
            document.body.append(flying);
            // Transform a single fixed outer frame. The photo keeps its aspect
            // ratio through the crop instead of stretching into the new slot.
            const frames=rects.map((r,i)=>({left:r.x+'px',top:r.y+'px',width:r.width+'px',height:r.height+'px',
                borderRadius:i?'2px':'5px'}));
            tile.classList.add('rw-away');
            artwork.classList.add('rw-arriving');
            animate(flying,frames,opening?365:295,0,()=>{
                flying.remove();tile.classList.remove('rw-away');artwork.classList.remove('rw-arriving');
            });
            if(opening){
                animate($('#bangumiModal .modal-content'),[{opacity:.12},{opacity:1}],255);
                animate($('#bangumiModal .modal-header'),[{opacity:0},{opacity:1}],155,165);
            }
        }
        listener(modal,'pointerdown',interrupt,{capture:true});
        listener(window,'resize',()=>{flightTarget=null;});
        signal.addEventListener('abort',()=>{interrupt();watchSeasons.disconnect();badge.remove();modal.classList.remove('rw-detail');});
        const syncModal=()=>{
            carry(drawer());
            element.inert=drawer();
            if(!drawer()) {
                const active=element.querySelector('.expanded .rw-episodes');
                (restoreFocus?.isConnected ? restoreFocus : active||stage).focus({preventScroll:true});
                restoreFocus=null;
            }
        };
        const observe=new MutationObserver(syncModal);
        observe.observe(modal,{attributes:true,attributeFilter:['aria-hidden']});
        const feature=get('.rw-feature'),toggle=get('.rw-feature-toggle'),paper=get('.rw-paper');
        const variants=get('.rw-variants');
        const storeKey='rhine.nine.v1';
        const modes=['wave','flip','seam'];
        const preference=()=>{try{return JSON.parse(localStorage.getItem(storeKey))||{};}catch{return {};}};
        let mode='wave',prefs=preference(),highlight=null,lastArt='',atmosphere;
        const systemMotion=matchMedia('(prefers-reduced-motion: reduce)');
        function settings(data){
            prefs={...prefs,...data};
            mode=modes.includes(prefs.mode)?prefs.mode:'wave';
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
        if(modes.includes(params.get('variant')))settings({...prefs,mode:params.get('variant')});
        featureOn(state.editorial??(params.get('feature')==='1'));

        listener(window,'pagehide',save);
        apply(state);
        if(fresh&&!debuted&&!query.trim()){debuted=true;arrive();}
        syncModal();
        return function unmount() {
            clearTimeout(saveTimer);clearTimeout(searchTimer);
            observe.disconnect();
            ctrl.abort();
            element.remove();
            for(const [el,inert] of background)el.inert=inert;
            root.style.overflow=previousOverflow;
            showDeferredList();
            entry.focus({preventScroll:true});
        };
    }
    function loadScript(source) {
        return new Promise((resolve,reject)=>{
            const script=document.createElement('script');
            script.src=source;
            script.onload=()=>{script.remove();resolve();};
            script.onerror=()=>{script.remove();reject(new Error('wall dependency failed'));};
            document.head.append(script);
        });
    }
    async function open() {
        if(wall||drawer()||entry.disabled)return;
        if(!window.RhineWallViewport){
            const at=location.href;
            loading=entry.disabled=true;
            entry.setAttribute('aria-busy','true');
            try {
                if(!window.RhineWallLayout)await loadScript(scripts.layout);
                await loadScript(scripts.viewport);
                if(!window.RhineWallViewport)throw new Error('unsupported runtime');
                entry.removeAttribute('title');
                entry.lastChild.textContent=' 我想随便看看';
            } catch {
                entry.title='海报墙加载失败，请重试';
                entry.lastChild.textContent=' 重试海报墙';
                return;
            } finally {
                entry.removeAttribute('aria-busy');
                loading=false;
                entry.disabled=!window.editionListReady;
            }
            if(entry.disabled||wall||drawer()||location.href!==at)return;
        }
        window.EditionNav?.save();
        const rhWall={query:$('#searchInput')?.value||new URL(location.href).searchParams.get('find')||''};
        history.pushState({...history.state,rhWall},'',locationFor(true));
        wall=mount(rhWall,true);
    }
    function sync() {
        backPending=false;
        const state=history.state?.rhWall;
        if(wall&&!state){wall();wall=null;}
        if(!wall&&!entry.disabled&&state&&window.RhineWallViewport)wall=mount(state);
        if(!wall&&!state&&new URL(location.href).searchParams.get('wall')!=='1')showDeferredList();
    }
    function ready() {
        entry.disabled=loading||!window.editionListReady;
        if(entry.disabled||wall)return;
        if(history.state?.rhWall)sync();
        else if(new URL(location.href).searchParams.get('wall')==='1') {
            history.replaceState(history.state,'',locationFor(false));
            open();
        }
    }
    entry.addEventListener('click',open);
    window.addEventListener('popstate',sync);
    window.addEventListener('pageshow',ready);
    new MutationObserver(ready).observe(grid,{attributes:true,attributeFilter:['aria-busy']});
    ready();
})();
