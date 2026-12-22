/* Rhine / Web1. Reuse Web1's verified history, artwork, file preference and Nancy-rendered player.
   The optional V4 experiment and narrow stable view retain their independent entry points. */
(function(){
    'use strict';
    const html=document.documentElement;
    if (!window.Web1UiVersion?.isV3Desktop() || !window.RhineCatalogue || !window.RhineOptics) {
        html.classList.remove('rhine-start');return;
    }
    const root=document.getElementById('heroBanner'), D=RhineCatalogue, reduced=matchMedia('(prefers-reduced-motion: reduce)');
    const esc=s=>String(s??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
    const pad=n=>String(n).padStart(2,'0');
    const el=(s)=>root.querySelector(s), ico=(name)=>'<i class="fa-solid fa-'+name+'" aria-hidden="true"></i>';
    const controller=new AbortController();
    const on=(node,event,fn,opt={})=>node.addEventListener(event,fn,{...opt,signal:controller.signal});
    const pane=document.createElement('div');
    pane.className='rh';pane.dataset.mode='browse';pane.dataset.ready='0';
    pane.innerHTML='<canvas class="rh-world" role="img" aria-label="三维唱片架，左右选择作品，上下切换书架"></canvas>'+
        '<section class="rh-loading" aria-live="polite"><div class="rh-slats" aria-hidden="true">'+
            Array.from({length:17},(_,i)=>'<i style="--i:'+i+'"></i>').join('')+'</div>'+
            '<p>正在读取播放记录</p><small class="rh-substatus" hidden></small><div class="rh-restore" hidden><button data-r="retry">重新读取</button><a href="#mediaSection">全部分区</a></div></section>'+
        '<div class="rh-overlay">'+
        '<div class="rh-kicker"><div><i></i><span></span><b></b></div><section class="rh-shelf-heading"><strong></strong><button type="button" class="rh-days" aria-expanded="false" aria-controls="luSection" hidden>按日归档　›</button><button class="archive-link" data-r="lane" hidden>更新归档　›</button></section></div>'+
        '<div class="rh-info">'+
            '<div class="rh-edition"></div><h1 class="rh-title" id="rhineTitle"></h1>'+
            '<div class="rh-facts"></div><div class="ed-stamps"></div><div class="rh-detail-dates"></div><div class="rh-action">'+
            '<div class="rh-ep"></div><div class="rh-progress"><i></i></div>'+
            '<div class="rh-controls"><a data-r="play" class="rh-cta"></a>'+
            '<button data-r="more" aria-controls="rhineList">'+ico('list-ul')+' 选集</button>'+
            '<button data-r="inspect" title="打开 CD 盒" aria-label="打开 CD 盒">'+ico('compact-disc')+'<span>开盒</span></button></div></div></div>'+
        '<div class="rh-list" id="rhineList" hidden><div class="rh-list-bar"><button data-r="close" title="返回唱片架">'+ico('arrow-left')+' 返回</button>'+
        '<div class="rh-seasons"></div><button data-r="book" aria-haspopup="dialog">随碟手册</button><button data-r="inspect" title="打开 CD 盒">'+ico('compact-disc')+' 开盒</button></div><div class="rh-tracks"></div></div>'+
        '<button data-r="lamp" class="rh-lamp" title="打开档案 · Enter" aria-label="打开作品档案" hidden></button>'+
        '<div class="rh-bottom"><div class="rh-counter"><b></b><small></small></div>'+
        '<div class="rh-controls rh-cycle"><button data-r="prev" aria-label="上一部" aria-keyshortcuts="ArrowLeft" title="上一部 · ←">'+ico('arrow-left')+'</button>'+
        '<button data-r="next" aria-label="下一部" aria-keyshortcuts="ArrowRight" title="下一部 · →">'+ico('arrow-right')+'</button></div>'+
        '<div class="rh-lanes" aria-label="书架"></div>'+
        '<div class="rh-period"><button data-r="older" title="前一组" aria-label="前一组">'+ico('angle-left')+'</button><span></span>'+
        '<button data-r="newer" title="后一组" aria-label="后一组">'+ico('angle-right')+'</button></div></div></div>'+
        '<div class="rh-keys"></div>'+
        '<div class="rh-transport" hidden><div class="rh-record"><b></b><span></span></div>'+
        '<div class="rh-deck-controls"><button data-r="cancel">'+ico('arrow-rotate-left')+' 收回</button>'+
        '<button data-r="insert" class="rh-cta">'+ico('play')+' 装片播放</button><span role="status" class="rh-phase"></span></div></div>'+
        '<span class="rh-origin" aria-hidden="true"></span><span class="rh-pointer" hidden></span>'+
        '<a class="rh-down" href="#cwSection" aria-label="向下浏览继续观看">'+ico('chevron-down')+'</a>';
    const switcher=el('#heroModeToggle'),switchHost=switcher.parentNode,switchAfter=switcher.nextSibling;
    root.appendChild(switcher);
    root.prepend(pane);root.setAttribute('aria-labelledby','rhineTitle');
    const $=s=>pane.querySelector(s), world=$('canvas');
    const viewDisc=$('.rh-list [data-r="inspect"]');
    viewDisc.innerHTML=ico('compact-disc')+' 查看碟片';
    viewDisc.title='查看碟片';viewDisc.setAttribute('aria-label',viewDisc.title);
    const state={lanes:[],lane:0,rows:[],gl:null,api:null,detail:false,loading:false,removed:false,phase:'closed',busy:false,
        currentId:null,models:new Map(),posters:new Map(),season:null,wanted:0,inspection:false,err:null};
    const lane=()=>state.lanes[state.lane],row=()=>state.rows[state.lane],item=()=>lane()?.items[row()];
    const native=e=>e.button>0||e.altKey||e.metaKey||e.shiftKey||e.ctrlKey;
    const status=$('.rh-loading');
    let entryArgs,booting,hoverId=0,idle=0,detailDelay=0,savedTrack='',trackAt=0;
    // Let the driver initialize in parallel with the catalogue on desktop.
    const prepareContext=requestAnimationFrame(()=>{
        if(!state.removed&&!state.gl&&world.isConnected&&window.Web1UiVersion?.isV3Desktop()){
            const context=world.getContext('webgl2',{antialias:false,alpha:true,stencil:false,depth:false,powerPreference:'high-performance'});
            context?.flush();
        }
    });
    let roomData=typeof DecompressionStream==='function' ?
        fetch(document.currentScript.dataset.room,{cache:'force-cache',signal:AbortSignal.timeout(1400)})
        .then(r=>r.ok?r.json():null).then(data=>{
            if(!data)return null;
            const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
            return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
        }).catch(()=>null):Promise.resolve(null);
    let glMod=import('./world.js?ui=6730ee2661f970').catch(e=>{state.err=e;return null;});
    window.RhineInstalled=true;
    function info(message,error=false){
        status.querySelector('p').textContent=message;
        const hint=status.querySelector('.rh-substatus');
        hint.textContent=error?el('#hero3StatusDescription')?.textContent||'':'';
        hint.hidden=!hint.textContent;
        status.querySelector('.rh-restore').hidden=!error;
        status.dataset.error=String(error);
    }
// The stage is an edge-to-edge view of the collection. The full-width
// section bar belongs to the shelves below it. Keep the same real links,
/* server permission checks and built-in UI version controls in both states. */
const head=document.querySelector('.idx-nav'),menu=document.getElementById('homeNavLinks');
const menuKey=document.getElementById('homeNavMenuBtn');
const inMenu=()=>menu.classList.contains('is-open');
menuKey.title='首页分区与浏览';
const brand=head.querySelector('.idx-nav__brand');
brand.title=brand.textContent.trim();
function masthead(){
    if(state.removed)return;
    const first=window.scrollY<64;
    if(first===html.classList.contains('rhine-gallery'))return;
    if(inMenu())menuKey.click();
    html.classList.toggle('rhine-gallery',first);
}
on(window,'scroll',masthead,{passive:true});
on(window,'pageshow',masthead);
masthead();
function galleryTotal(){
    const all=D.totals(state.lanes);
    const complete=state.lanes.find(s=>s.key==='recent-add')?.items.every(x=>
        x.raw.VideoFileCount!=null&&Number.isFinite(Number(x.raw.VideoFileCount)));
    const count=n=>n.toLocaleString('zh-CN');
    $('.rh-kicker span').textContent=count(all.works)+' 部';
    $('.rh-kicker b').textContent=complete?'·  '+count(all.files)+' 个文件':'';
}
// Open left-to-right in reading order even though the original menu
// precedes its invoker in the tab order.
on(document,'keydown',e=>{
    if(!html.classList.contains('rhine-gallery')||!Web1UiVersion.isV3Desktop())return;
    if(e.metaKey||e.ctrlKey||e.altKey||e.defaultPrevented||e.isComposing)return;
    const open=inMenu();
    if(!open&&(e.target!==menuKey||e.key!=='ArrowDown'))return;
    if(e.key==='Escape'&&open){
        e.stopPropagation();e.preventDefault();menuKey.click();menuKey.focus({preventScroll:true});return;
    }
    if(!open)menuKey.click();
    const targets=Array.from(menu.querySelectorAll('a[href]')).filter(a=>a.offsetWidth&&a.offsetHeight);
    const i=targets.indexOf(document.activeElement);
    if(!targets.length)return;
    const j=({ArrowDown:i<0?0:i+3,ArrowUp:i<0?targets.length-1:i-3,ArrowLeft:i-1,
        ArrowRight:i+1,Home:0,End:targets.length-1})[e.key];
    if(j!=null){
        e.stopPropagation();e.preventDefault();targets[D.wrap(j,targets.length)].focus({preventScroll:true});
    }else if(e.key==='Tab'){
        e.preventDefault();e.stopPropagation();
        const next=i+(e.shiftKey?-1:1);
        if(next<0||next>=targets.length){
            menuKey.click();
            (e.shiftKey?menuKey:head.querySelector('.idx-nav__search-btn')).focus({preventScroll:true});
        }else targets[next].focus({preventScroll:true});
    }
},{capture:true});
on(window,'click',e=>{
    if(!inMenu()||!html.classList.contains('rhine-gallery')||head.contains(e.target)||!Web1UiVersion.isV3Desktop())return;
    e.preventDefault();e.stopPropagation();menuKey.click();
},{capture:true});
const slider=document.createElement('input'),scale=document.createElement('label'),legend=document.createElement('output');
scale.className='rh-scale';scale.hidden=true;
slider.type='range';slider.min='1';slider.step='1';slider.id='rhSlide';
slider.setAttribute('aria-label','在当前书架定位作品');
legend.setAttribute('for','rhSlide');legend.setAttribute('aria-hidden','true');legend.hidden=true;
scale.append(slider,legend);
$('.rh-cycle').insertBefore(scale,$('[data-r="next"]'));
let scrub=null,pendingFrame=0,desired=null;
function galleryReadout(){
    const count=lane().items.length;
    const laneTitle=lane().name;
    slider.max=String(count);
    $('.rh-counter b').style.minWidth=Math.max(2,String(count).length)+'ch';
    slider.disabled=count<2;
    if(!scrub)slider.value=String(row()+1);
    slider.setAttribute('aria-valuetext',laneTitle+'，第 '+(row()+1)+' 部，共 '+count+' 部，'+item().title);
    scale.hidden=state.detail||count<2;
    $('.rh-counter').title=laneTitle+' · '+(row()+1)+' / '+count;
}
function drawSeek(n){
    const x=lane()?.items[n];
    if(!x||state.busy||state.detail)return;
    legend.textContent=pad(n+1)+'　'+x.title;
    legend.hidden=false;
}
function applyScrub(){
    cancelAnimationFrame(pendingFrame);pendingFrame=0;
    const n=desired;desired=null;
    if(n==null||!item()||state.busy||state.detail)return;
    if(!scrub||scrub.lane===state.lane)move(state.lane,n);
}
function endScrub(cancel){
    if(cancel){
        cancelAnimationFrame(pendingFrame);pendingFrame=0;desired=null;
        if(scrub&&state.lane===scrub.lane)move(scrub.lane,scrub.from);
    }else applyScrub();
    if(scrub){scrub=null;if(item()){galleryReadout();remember();if(state.pendingDates)updateTurntable();}}
    legend.hidden=true;
}
// Own one pointer from down to release. Cancelling a native range drag by
// setting value alone lets the browser resume the abandoned gesture on move.
function requestedSlot(e,b){
    const x=Math.max(0,Math.min(1,(e.clientX-b.left-1.5)/Math.max(1,b.width-3)));
    return Math.round(x*(lane().items.length-1));
}
function seekTo(e) {
    if(!scrub||scrub.pointer!==e.pointerId)return;
    desired=requestedSlot(e,scrub.rect);
    slider.value=String(desired+1);drawSeek(desired);
    if(!pendingFrame)pendingFrame=requestAnimationFrame(applyScrub);
}
on(slider,'pointerdown',e=>{
    if(!e.isPrimary||e.button||slider.disabled||state.busy||state.detail||scrub||!item())return;
    e.preventDefault();
    slider.focus({preventScroll:true});slider.setPointerCapture(e.pointerId);
    scrub={from:row(),lane:state.lane,rect:slider.getBoundingClientRect(),pointer:e.pointerId};
    seekTo(e);
});
on(slider,'input',()=>{
    if(!scrub){desired=Number(slider.value)-1;applyScrub();}
});
on(slider,'pointerup',e=>{
    if(scrub?.pointer===e.pointerId){seekTo(e);endScrub(false);}
});
for(const type of ['pointercancel','lostpointercapture']){
    on(slider,type,e=>{if(scrub?.pointer===e.pointerId)endScrub(true);});
}
on(slider,'blur',()=>{if(scrub)endScrub(true);legend.hidden=true;});
on(slider,'keydown',e=>{
    if(!scrub)return;
    e.preventDefault();
    if(e.key==='Escape'){endScrub(true);slider.blur();}
});
for(const type of ['blur','resize','pagehide'])on(window,type,()=>{if(scrub)endScrub(true);});
on(slider,'pointermove',e=>{
    if(scrub){seekTo(e);return;}
    if(e.buttons||slider.disabled||!item()||e.pointerType==='touch')return;
    drawSeek(requestedSlot(e,slider.getBoundingClientRect()));
});
on(slider,'pointerleave',()=>{if(!scrub)legend.hidden=true;});

// A name belongs to the glass under the cursor. Keep it out of the
// raised sleeve and the reading area even at the ends of an orbit.
function placeHint(px,py,b,caseBox){
    const low=b.top,high=b.end;
    if(high<low||b.right<170)return null;
    let w=Math.min(260,b.right-10);
    let x=Math.max(8,Math.min(b.right-w,px+13)),y=Math.min(high,Math.max(low,py+16));
    if(caseBox){
        const l=caseBox.left-14,r=caseBox.right+14,t=caseBox.top-50,under=caseBox.bottom+14;
        if(y>t&&y<under&&x<r&&x+w>l){
            if(px>caseBox.right-3&&b.right-r>=168){
                w=Math.min(w,b.right-r>=260?260:168);
                x=Math.min(b.right-w,Math.max(r,px+13));
            }else if(px<caseBox.left+3&&l-8>=168){
                w=Math.min(w,l-8>=260?260:168);
                x=Math.min(l-w,x);
            }else if(under<=high&&(py>(caseBox.top+caseBox.bottom)*.5||t<low)){
                y=under;
            }else if(t>=low){
                y=t;
            }else if(l-8>=140){
                w=Math.min(w,140);
                x=l-w;
            }else if(b.right-r>=140){
                w=Math.min(w,140);
                x=r;
            }else return null;
        }
    }
    b.hintX=Math.round(x);b.hintY=Math.round(y);b.hintWidth=w;
    return true;
}

// A normal scroll proceeds straight to Continue. The week lives behind
// the date shelf, with its page and scroll state preserved on return.
const daily=document.getElementById('luSection'),dailyTitle=daily.querySelector('.sec-hd__title');
const originalDayTitle=dailyTitle.textContent,dayKey=$('.rh-days');
const backDay=document.createElement('button');
backDay.type='button';backDay.className='rh-days-back';backDay.textContent='↑ 回到唱片架';
dailyTitle.after(backDay);
function syncDaily(open){
    const active=!!open;
    html.classList.add('rh-has-days');
    html.classList.toggle('rh-days-open',active);
    dayKey.setAttribute('aria-expanded',String(active));
    dailyTitle.textContent=active?'按日归档':originalDayTitle;
}
function dropDaily(){
    html.classList.remove('rh-has-days','rh-days-open');
    dailyTitle.textContent=originalDayTitle;backDay.remove();
}
function setDaily(open){
    syncDaily(open);
    history.replaceState({...history.state,rhDays:open},'',location.href);
}
function goToDates(){
    setDaily(true);
    daily.scrollIntoView({block:'start',behavior:'instant'});
    backDay.focus({preventScroll:true});
}
function goToShelf(){
    if(inMenu())menuKey.click();
    if(state.detail)detail(false,true);
    const i=state.lanes.findIndex(s=>s.key==='recent-update');
    if(i<0){
        setDaily(false);
        window.scrollTo({top:0,behavior:'instant'});
        releaseAddress();
        state.userRevision=false;
        unresolved({shelf:'recent-update'});
        updateTurntable();
        return;
    }
    setDaily(false);
    move(i,state.rows[i]);remember(false,null,true);
    window.scrollTo({top:0,behavior:'instant'});
    dayKey.focus({preventScroll:true});
}
on(dayKey,'click',goToDates);
on(backDay,'click',goToShelf);
on(window,'popstate',e=>{if(item())syncDaily(e.state?.rhDays||location.hash==='#luSection');});
on(window,'click',e=>{
    if(!e.target.closest?.('[data-home-section="luSection"]')||native(e)||!item()||state.busy||
        !Web1UiVersion.isV3Desktop()||state.removed)return;
    e.stopImmediatePropagation();e.preventDefault();goToShelf();
},{capture:true});

    // Web1 can read its catalogue while the driver is still compiling. Keep the
    // actual title, episode list and input owner alive across the first GL frame.
    let queued=null,deadline=0;
    const undo=document.createElement('button');
    undo.setAttribute('data-r','unqueue');undo.type='button';undo.hidden=true;undo.textContent='取消　Esc';
    status.appendChild(undo);
    function hold(file,inspect){
        if(!item()||state.removed)return;
        releaseAddress();queued={id:item().id,file,inspect};
        pane.dataset.hold=inspect?'open':'play';
        undo.hidden=false;
        info(inspect?'准备开盒':'准备装片播放');
    }
    function unqueue(){
        if(!queued)return;
        queued=null;delete pane.dataset.hold;
        undo.hidden=true;
        if(!state.gl)info('正在准备唱片架');
    }
    function beginLocal(){
        status.classList.add('is-local');pane.dataset.ready='local';
        // No temporary posters. Only the GL scene owns the physical rack.
        info('正在准备唱片架');
        render();loadModel(true);updateTurntable();
        performance.mark?.('rhine-controls-ready');
        // Do not hold input hostage to a lost module or a driver that never completes.
        deadline=setTimeout(()=>{if(!state.gl&&!state.removed)fallback(new Error('3D startup timeout'));},9000);
    }
    function finishLocal(){
        clearTimeout(deadline);
        const cmd=queued;
        unqueue();
        if(cmd&&cmd.id===item()?.id&&!state.removed&&!document.hidden&&active()&&Web1UiVersion.isV3Desktop()){
            play(cmd.file,cmd.inspect);
        }
    }
    function classicIntent(cmd){
        if(!cmd||document.hidden)return;
        const handover=()=>{
            const h=window.DandanHero3,d=h?.debugState?.();
            if(d&&String(d.activeId)===String(cmd.id)&&!document.hidden&&Web1UiVersion.isV3Desktop()){
                if(cmd.file?.Id&&!cmd.inspect)location.assign(playbackUrl(cmd.file,true));
                else if(cmd.inspect)h.inspect?.();
                else h.playActive?.();
            }
        };
        document.addEventListener('ddp:hero-ready',handover,{once:true});
        window.setTimeout(()=>document.removeEventListener('ddp:hero-ready',handover),12000);
    }
    on(document,'visibilitychange',()=>{if(document.hidden)unqueue();});
    on(window,'web1-ui-version-change',()=>{if(!Web1UiVersion.isV3Desktop())unqueue();});
    on(window,'scroll',()=>{if(queued&&!active())unqueue();},{passive:true});
    on(document,'edition:will-project',unqueue);
    on(undo,'click',()=>{unqueue();$('[data-r="play"]').focus({preventScroll:true});});

    const monitor=new MutationObserver(()=>{
        if(state.gl||booting)return;
        const mode=root.dataset.heroState;
        if(['error','empty'].includes(mode))info(el('#hero3StatusTitle')?.textContent || '最近播放暂时为空',true);
        else if(mode==='loading')info('正在读取播放记录');
    });
    monitor.observe(root,{attributes:true,attributeFilter:['data-hero-state']});
    function closeResources(){
        cancelAnimationFrame(pendingFrame);clearTimeout(deadline);clearTimeout(expiry);unqueue();reader.remove();preview.remove();controller.abort();monitor.disconnect();clearTimeout(detailDelay);cancelAnimationFrame(hoverId);
        state.gl?.dispose();state.gl=null;state.removed=true;
    }
    function fallback(error) {
        if(state.removed)return;
        console.warn('[Rhine] 三维舞台不可用，已启用实体唱片架。',error?.message || 'WebGL');
        ++state.wanted;
        const cmd=queued;
        dropDaily();closeResources();pane.remove();switchHost.insertBefore(switcher,switchAfter);html.classList.remove('rhine-start','rh-transporting','rhine-gallery');
        root.setAttribute('aria-labelledby','heroTitle');
        root.dataset.heroState='loading';
        window.RhineInstalled=false;
        const resume=item();
        const activate=()=>{
            if(!Web1UiVersion.isV3Desktop()||!window.RhineClassic)return;
            window.removeEventListener('web1-ui-version-change',activate);
            window.RhineClassic();
            if(entryArgs){
                let [rows,api]=entryArgs;
                if(resume){
                    const id=String(resume.id);
                    if(!rows.some(b=>String(b.AnimeId)===id))rows=[resume.raw,...rows];
                    api={...api,activeAnimeId:id};
                }
                classicIntent(cmd);
                window.DandanHero3.hydrate(rows,api);
            }
            window.DandanApp?.toast('当前设备无法使用三维渲染，已切回经典唱片架。','info');
        };
        window.addEventListener('web1-ui-version-change',activate);
        activate();
    }
    // Accept the original #/shelf[/work] links. A history entry also owns
    // the chosen edition, focus, scroll and a stable work for each lane.
    let rememberedLane=null,expiry=0,notify=0;
    const lookup=document.createElement('small');
    lookup.className='rh-lookup';
    lookup.setAttribute('role','status');
    $('.rh-kicker').append(lookup);
    function finishAddress(){
        rememberedLane=null;clearTimeout(expiry);clearTimeout(notify);
        lookup.textContent='';
    }
    function releaseAddress(){
        finishAddress();state.userRevision=true;
    }
    function unresolved(v){
        if(v.shelf!=='recent-update'&&v.shelf!=='archive')return false;
        rememberedLane=v;
        if(v.shelf==='recent-update'&&!v.work){
            lookup.textContent='正在核对最近七天的更新…';
            return true;
        }
        notify=setTimeout(()=>{if(!state.removed&&rememberedLane)lookup.textContent='正在核对更新日期…';},700);
        // Keep the address intact during a slow calendar lookup. Never navigate
        // after a viewer has touched another item, opened a case or changed URL.
        expiry=setTimeout(()=>{
            if(!rememberedLane||state.removed)return;
            releaseAddress();
            window.DandanApp?.toast('没有在当前日历找到这部作品，已留在现有书架。','warning');
            remember(false,null,true);
        },7400);
        return true;
    }
    function address(h,explicit) {
        const u=new URL(location.href),parsed=D.parseRoute(u.hash);
        if(rememberedLane||(!explicit&&u.hash&&!u.hash.startsWith('#/')))return u.href;
        if(!h.detail&&!parsed&&!explicit&&state.lane===0&&(!u.hash||!u.hash.startsWith('#/')))return u.href;
        u.hash=D.formatRoute({lane:h.shelf,work:h.detail?h.work:''});
        return u.href;
    }
    function remember(push=false,from=null,explicit=false){
        if(!item()||state.removed||window.DdpRouteMorph?.isLeaving?.()||(!push&&scrub)||rememberedLane)return;
        const track=$('.rh-tracks').contains(document.activeElement)?document.activeElement.dataset.file:'';
        const data={shelf:lane().key,work:String(item().id),rows:state.rows,detail:state.detail,season:state.season,
            positions:Object.fromEntries(state.lanes.map((l,i)=>[l.key,String(l.items[state.rows[i]]?.id??'')])),
            scroll:$('.rh-tracks').scrollTop,focus:from||track||savedTrack,child:push||!!(state.detail&&history.state?.rhine?.child)};
        try{history[push?'pushState':'replaceState']({...history.state,rhine:data},'',address(data,push||explicit));}catch(e){}
    }
    function positionOf(v,s,n){
        const i=s.items.findIndex(x=>String(x.id)===v.positions?.[s.key]);
        if(i>=0)return i;
        const q=v.rows?.[n];
        return D.wrap(Number.isInteger(q)?q:0,s.items.length);
    }
    function restore(v){
        if(!v)return false;
        const i=state.lanes.findIndex(s=>s.key===v.shelf);
        if(i<0)return false;
        const shelf=state.lanes[i];
        const j=v.work?shelf.items.findIndex(x=>String(x.id)===String(v.work)):positionOf(v,shelf,i);
        if(j<0)return false;
        state.rows=state.lanes.map((s,n)=>positionOf(v,s,n));
        state.lane=i;state.rows[i]=j;state.detail=!!v.detail;state.season=v.season||null;
        savedTrack=v.focus||'';trackAt=Number(v.scroll)||0;
        return true;
    }
    function decodeEntry(prior){
        releaseAddress();state.userRevision=false;
        const route=D.parseRoute(location.hash);
        if(route){
            const same=prior?.shelf===route.lane&&(!route.work?!prior.detail:prior.detail&&String(prior.work)===route.work);
            const target=same?prior:{shelf:route.lane,work:route.work,detail:!!route.work,rows:state.rows};
            if(restore(target))return true;
            if(unresolved(target))return false;
            if(route.work)window.DandanApp?.toast('这张书架中没有找到对应作品。','warning');
            return restore({shelf:route.lane,rows:state.rows});
        }
        if(location.hash.startsWith('#/'))return false;
        if(!prior)return false;
        if(restore(prior))return true;
        if(unresolved(prior))return false;
        // A title may have fallen out of the server's most recent window.
        if(prior.work&&prior.shelf==='recent-play')return restore({...prior,shelf:'type'});
        return false;
    }
    function entryChanged(e){
        if(!item()||state.removed)return;
        if(reader.open)reader.close();
        if(scrub){scrub=null;desired=null;cancelAnimationFrame(pendingFrame);pendingFrame=0;legend.hidden=true;}
        unqueue();if(state.busy)reset(true);
        const route=D.parseRoute(location.hash);
        const restored=decodeEntry(e.state?.rhine);
        if(restored){
            move(state.lane,row(),false);detail(state.detail,true);
        }else if(state.detail)detail(false,true);
        if(route&&(!e.state?.edView?.y||!e.state?.rhine)&&window.scrollY>0){
            window.scrollTo({top:0,behavior:'instant'});
        }
        if(!restored||!e.state?.rhine)remember();
        if(rememberedLane)updateTurntable();
    }
    on(window,'popstate',entryChanged);
    on(pane,'focusin',e=>{
        if(e.target.matches('a.rh-track'))remember(false,e.target.dataset.file);
    });
    // Angle the reflection towards the highlighted row. Do not move the art
    // or the pick target. The reflection settles when the pointer leaves.
    const tracks=$('.rh-tracks');
    function reflectTrack(e){
        if(!state.detail||state.busy||reduced.matches)return;
        const link=e.target.closest('a.rh-track');
        if(!link||link.contains(e.relatedTarget))return;
        const list=tracks.getBoundingClientRect(),r=link.getBoundingClientRect();
        const h=(r.top+r.height/2-list.top)/Math.max(1,list.height);
        state.gl?.transport.skim(.24+.76*Math.max(0,Math.min(1,h)));
    }
    on(tracks,'pointerover',reflectTrack);
    on(tracks,'focusin',reflectTrack);
    for(const type of ['pointerleave','focusout'])on(tracks,type,()=>state.gl?.transport.skim(0));
    function dossierKeys(e){
        if(!state.detail)return false;
        if(e.key==='Backspace'&&!e.shiftKey){
            e.preventDefault();detail(false);return true;
        }
        if(!['Home','End','ArrowLeft','ArrowRight','ArrowDown','ArrowUp'].includes(e.key))return false;
        e.preventDefault();
        if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
            if(!e.shiftKey){step(e.key==='ArrowRight'?1:-1);return true;}
            const list=[...$('.rh-seasons').querySelectorAll('button')];
            const active=list.findIndex(b=>b.getAttribute('aria-pressed')==='true');
            if(active>=0)list[D.wrap(active+(e.key==='ArrowRight'?1:-1),list.length)].click();
        }else{
            const a=[...$('.rh-tracks').querySelectorAll('a')];
            if(!a.length)return true;
            let i=a.indexOf(e.target);
            i=e.key==='End'?a.length-1:e.key==='Home'?0:i<0?Math.max(0,a.findIndex(x=>x.hasAttribute('aria-current'))):
                Math.max(0,Math.min(a.length-1,i+(e.key==='ArrowDown'?1:-1)));
            a[i].focus({preventScroll:true});revealTrack(a[i]);
        }
        return true;
    }
    /* A choice can change the backdrop independently of the printed sleeve.
       An <img> always remains available for artwork whose server disallows GPU textures. */
    const synopses=new Map(),reader=document.createElement('dialog');
    reader.className='rh-reader';
    reader.setAttribute('aria-labelledby','rhBookTitle');
    reader.innerHTML='<article><header><b>R H I N E　/　随碟手册</b><button autofocus>关闭　Esc</button></header>'+
        '<h2 id="rhBookTitle"></h2><small></small><h3></h3><p></p></article>';
    document.body.appendChild(reader);
    on(reader,'click',e=>{if(e.target===reader||e.target.closest('button'))reader.close();});
    function notes(x){
        const episodes=Object.values(state.models.get(String(x.id))?.seasons?.groups||{})
            .flat().map(e=>e.EpisodeTitle).filter(Boolean).slice(0,5);
        const text=synopses.get(String(x.id))||state.api.description?.(x.raw)||'';
        const date=String(x.onAir||'').match(/^(\d{4})-(\d\d)/);
        const period=date?date[1]+' . '+date[2]:'';
        const facts=[x.type,x.total>0?'全 '+x.total+' 话':'',x.rating>0?'★ '+x.rating:''].filter(Boolean).join('     /     ');
        const section=text?'故事简介':episodes.length?'分集选录':'收录信息';
        const body=text||episodes.join('　/　')||[x.type,x.files?'本地收录 '+x.files+' 个文件':'',x.title].filter(Boolean).join('　/　');
        return {id:x.id,title:x.title,period,facts,section,body};
    }
    function printReader(){
        const page=notes(item());
        reader.querySelector('h2').textContent=page.title;
        reader.querySelector('small').textContent=[page.period,page.facts].filter(Boolean).join('　 /　');
        reader.querySelector('h3').textContent=page.section;
        reader.querySelector('p').textContent=page.body;
    }
    function readBook(){
        if(!state.detail||state.busy||!item())return;
        printReader();reader.showModal();reader.scrollTop=0;
    }
    function overPage(x,y){
        const rect=world.getBoundingClientRect();
        return state.gl?.transport.overPage((x-rect.left)/rect.width,(y-rect.top)/rect.height);
    }
    const stills=new Map(),preview=document.createElement('dialog'),zoom=document.createElement('button');
    let manualOwner='',failedURL='';
    preview.className='rh-photograph';preview.setAttribute('aria-label','查看作品原图');
    preview.innerHTML='<img alt=""><button autofocus>关闭　Esc</button>';
    document.body.appendChild(preview);
    zoom.className='rh-zoom';zoom.hidden=true;zoom.type='button';zoom.title='查看原图';zoom.setAttribute('aria-label','查看原图');zoom.innerHTML=ico('expand');
    pane.appendChild(zoom);
    function showImage(requested){
        const cover=item(),id=String(cover?.id);
        const src=stills.get(id)||failedURL||state.posters.get(id)||cover?.cover;
        if(!src||state.busy||!cover)return;
        const pic=preview.querySelector('img');
        pic.src=typeof requested==='string'?requested:src;pic.alt=cover.title;
        if(!preview.open)preview.showModal();
    }
    function imageUnavailable(x,url){
        const id=String(item()?.id);
        if(id!==String(x.id)||state.removed)return;
        failedURL=url;zoom.hidden=false;
        if(manualOwner===id&&!state.busy&&!state.detail)showImage(url);
        manualOwner='';
    }
    // Auto is a transient projection. Only an explicit selection changes Web1's saved artwork.
    const offers=new Map(),overrides=new Set();
    let projectionTimer;
    function syncArtBadge(){
        const id=String(item()?.id);
        const available=stills.has(id);
        pane.classList.toggle('has-still',available);
        zoom.hidden=!available&&!failedURL;
        switcher.classList.toggle('rh-art-active',available);
    }
    function choosingArt(id){
        overrides.add(String(id));
        clearTimeout(projectionTimer);
    }
    function offerStills(id,choices,manual){
        const key=String(id);
        if(manual)overrides.add(key);
        if(!choices.length||key!==String(item()?.id)||overrides.has(key))return;
        const last=choices.filter(c=>c.url&&c.url!==item().cover).at(-1);
        if(!last)return;
        offers.set(key,last.url);
        showAutomatic();
    }
    function showAutomatic(){
        clearTimeout(projectionTimer);
        const id=String(item()?.id),url=offers.get(id);
        if(!url||overrides.has(id))return;
        projectionTimer=setTimeout(()=>{
            if(state.removed||id!==String(item()?.id)||overrides.has(id))return;
            stills.set(id,url);syncArtBadge();state.gl?.refreshStill();
        },460);
    }
    function choosePrint(id,url,kind){
        if(!url)return;
        const key=String(id);
        if(kind==='poster'){
            state.posters.set(key,url);
        }
        if(kind==='wide')stills.set(key,url);
        if(kind==='poster-backdrop'&&(!offers.has(key)||overrides.has(key)))stills.delete(key);
        if(String(item()?.id)!==key)return;
        failedURL='';
        syncArtBadge();
        if(!state.gl)return;
        if(kind==='poster')state.gl.refreshPrint(id,url);
        else state.gl.refreshStill();
    }
    on(zoom,'click',showImage);
    on(switcher,'click',()=>{if(rememberedLane){releaseAddress();remember(false,null,true);}manualOwner=String(item()?.id);},{capture:true});
    on(preview,'click',()=>preview.close());
    on(preview,'close',()=>preview.querySelector('img').removeAttribute('src'));
    on(preview.querySelector('img'),'error',e=>{
        if(!preview.open||!e.target.hasAttribute('src'))return;
        preview.close();window.DandanApp?.toast('没有读到这张原图，当前封面已保留。','info');
    });

    const model=()=>state.models.get(String(item()?.id));
    function best(m=model()){return m&&m.seasons?state.api.preferred(m):null;}
    function episode(m,file){
        if(!m?.seasons||!file)return;
        for(const k of m.seasons.order)for(const e of m.seasons.groups[k])if(e.LocalMatchedFiles?.some(f=>String(f.Id)===String(file.Id)))return e;
    }
    function playbackUrl(file,continueFromLocal){
        if(!file?.Id)return '';
        const r=continueFromLocal&&window.DandanProgress?.read(String(file.Id));
        return 'video.html?id='+encodeURIComponent(file.Id)+(r&&!r.ended&&r.position>=1?'&resume=1':'');
    }
    function renderAction(){
        const x=item(),m=model(),file=best(m),ep=episode(m,file);
        const last=ep?.EpisodeId && String(ep.EpisodeId)===m.lastWatchedEpisodeId;
        const r=file&&window.DandanProgress?.read(String(file.Id));
        window.EditionDates?.draw($('.rh-info .ed-stamps'),x.raw,state.api,r,m);
        const canResume=r&&!r.ended&&r.position>=1;
        const name=ep?.EpisodeTitle || x.raw?.LastEpisodeTitle || (x.watched?'第 '+x.watched+' 话':'');
        const a=$('[data-r="play"]');
        a.innerHTML=ico('play')+' '+(file?canResume||last?'继续播放':'开始播放':m?'查看选集':x.watched?'继续播放':'开始播放');
        if(file)a.href=playbackUrl(file,true);else a.removeAttribute('href');
        a.setAttribute('role','button');a.tabIndex=0;
        const time=canResume?DandanProgress.formatTime(r.position):'';
        $('.rh-ep').innerHTML='<span>'+esc(name || (m&&!file?'暂无可播放文件':'首个本地文件'))+'</span><small>'+esc(time||((x.watched||0)+' / '+(x.total||'—')+' 话'))+'</small>';
        $('.rh-progress i').style.width=(canResume?Math.min(1,r.position/r.duration)*100:Math.min(1,(x.watched||0)/Math.max(x.total,1))*100)+'%';
        $('.rh-progress').title=canResume?'本机进度 '+time+' / '+DandanProgress.formatTime(r.duration):'已看 '+x.watched+' 话';
        $('[data-r="lamp"]').setAttribute('aria-label','打开档案 · '+x.title);
    }
    function revealTrack(link){
        const tray=$('.rh-tracks'),pad=Math.max(12,tray.clientHeight*.055);
        const y=link.offsetTop, end=y+link.offsetHeight;
        if(y<tray.scrollTop)tray.scrollTop=y;
        else if(end>tray.scrollTop+tray.clientHeight-pad)tray.scrollTop=end-tray.clientHeight+pad;
    }
    on(pane,'focusin',e=>{if(e.target.matches('.rh-track'))revealTrack(e.target);});
    const keysHint=$('.rh-keys');
    function showKeys(){
        const works=lane()?.items.length>1?'← → 换作品　':'';
        const focused=document.activeElement?.closest('a,button,[role="button"]');
        const enter=focused&&!focused.matches('.rh-track,[data-r=play],[data-r=more]')?'确认':
            state.detail||focused?.matches('[data-r=play]')?'播放':'选集';
        keysHint.textContent=state.busy?
            (state.inspection&&state.phase==='open'?'空格 播放　':'')+'Esc 收回':
            state.detail?works+'↑ ↓ 选集　Enter '+enter+'　'+(model()?.seasons?.order.length>1?'Shift + ← → 换季　':'')+'Esc 返回':
            works+'↑ ↓ 换架　Enter '+enter+'　O 开盒';
    }
    on(pane,'focusin',showKeys);
    on(pane,'focusout',()=>queueMicrotask(showKeys));
    function episodeRows(rows,model){
        return rows.map((e,n)=>{
            const no=e.EpisodeNumber||String(n+1), current=String(e.EpisodeId)===model.lastWatchedEpisodeId;
            const seen=!!(e.LastWatched||e.LastWatchedCloud);
            const name=String(e.EpisodeTitle||'').replace(/^第\s*\d+\s*[话話集]\s*/,'') || '第 '+no+' 话';
            const files=(e.LocalMatchedFiles||[]).filter(f=>f?.Id);
            const body='<span>'+esc(pad(no))+'</span><div><b>'+esc(name)+'</b>';
            const date=window.MediaCalendar?.parse(e.AirDate);
            if(!files.length)return '<div class="rh-track is-missing">'+body+'<small>'+esc(date?date.toLocaleDateString():'')+'</small></div><em>未收录</em></div>';
            return files.map(f=>'<a class="rh-track" data-r="track" href="'+esc(playbackUrl(f,true))+'" data-file="'+esc(f.Id)+'"'+(current?' aria-current="true"':'')+'>'+
                body+'<small title="'+esc(f.Name||'')+'">'+esc([episodeTime(e,f),files.length>1?f.Name:''].filter(Boolean).join(' · ')||f.Name||'本地文件')+'</small></div><em>'+(current?'上次观看':seen?'已看':'')+ico('play')+'</em></a>').join('');
        }).join('')||'<p>这个分区暂时没有分集。</p>';
    }
    function renderDetail(){
        showKeys();
        if(!state.detail)return;
        const m=model(),tabs=$('.rh-seasons'),tray=$('.rh-tracks');
        tabs.textContent='';
        if(!m?.seasons){
            tray.innerHTML=state.models.has(String(item().id))?'<p>暂时读不到分集。<button data-r="reload">重试</button></p>':'<p>正在读取分集…</p>';return;
        }
        const keys=m.seasons.order;
        if(state.detail)fillDates($('.rh-detail-dates'),item(),m);
        if(!keys.includes(state.season))state.season=m.activeSeasonId||keys[0];
        if(!keys.includes(state.season))state.season=keys[0];
        tabs.innerHTML=keys.length>1?keys.map((k,i)=>'<button data-r="season" data-val="'+esc(k)+'" aria-pressed="'+(state.season===k)+'">'+
            esc(/^\d+$/.test(k)&&+k>0?'第 '+k+' 季':(k&&k!=='default'&&k!=='0'?k:'正片'))+'</button>').join(''):'<b>分集目录</b>';
        const rows=m.seasons.groups[state.season]||[];
        const viewKey=String(item().id)+'/'+state.season;
        const keep=tray.dataset.view===viewKey ? tray.scrollTop : 0;
        const prior=tray.contains(document.activeElement)?document.activeElement.dataset.file:null;
        tray.dataset.view=viewKey;
        tray.innerHTML=episodeRows(rows,m);
        const key=savedTrack||prior;
        const saved=key&&Array.from(tray.querySelectorAll('a')).find(a=>a.dataset.file===key);
        const active=saved||tray.querySelector('[aria-current="true"]');
        tray.scrollTop=trackAt||keep;
        if(active&&!tray.scrollTop){
            // Whole tracks above the selected one. Do not split a file name on entry.
            let first=active, budget=Math.max(0,tray.clientHeight*.41);
            while(first.previousElementSibling&&first.previousElementSibling.offsetHeight<=budget){
                first=first.previousElementSibling;budget-=first.offsetHeight;
            }
            tray.scrollTop=first.offsetTop;
        }
        if(saved){
            if(saved.offsetTop<tray.scrollTop||saved.offsetTop+saved.offsetHeight>tray.scrollTop+tray.clientHeight-12)
                tray.scrollTop=Math.max(0,(saved.previousElementSibling||saved).offsetTop);
            saved.focus({preventScroll:true});savedTrack='';
        }
        trackAt=0;
    }
    let headingMotion,listingMotion;
    // Reserve the tab from the first local render. Never give the renderer an
    // empty shelf or provisional dates just to keep the tab in place.
    // Tab order is logical. In the camera's coordinate system the next shelf is at -1.
    // Secondary views occupy their parent's slot, never a hidden extra step at wraparound.
    let rackOrder=[],rackLanes=[],rackSource=null,rackAux='';
    function mainTabs(){
        return shelfTabs().filter(t=>t.key!=='archive'&&t.key!=='selected');
    }
    function stageShelves(){
        const key=lane().key,aux=key==='archive'||key==='selected'?key:'';
        if(rackSource!==state.lanes||rackAux!==aux){
            const entries=mainTabs();
            if(aux){
                const parent=entries.find(t=>t.key===(aux==='archive'?'recent-update':'recent-play'));
                if(parent)parent.index=state.lane;
                else entries.push({index:state.lane});
            }
            rackOrder=entries.filter(t=>t.index>=0).map(t=>t.index).reverse();
            rackLanes=rackOrder.map(i=>state.lanes[i]);
            rackAux=aux;rackSource=state.lanes;
        }
        return {lanes:rackLanes,lane:rackOrder.indexOf(state.lane),rows:rackOrder.map(i=>state.rows[i]),detail:state.detail};
    }
    function selectStage(force=false){
        if(!state.gl)return;
        const previous=rackLanes,s=stageShelves();
        if(force||s.lanes!==previous)state.gl.setLanes(s.lanes,s.lane,s.rows);
        else state.gl.select(s.lane,row());
    }
    function shelfTabs(){
        const tabs=state.lanes.map((s,index)=>({key:s.key,name:s.name,index}));
        if(!tabs.some(t=>t.key==='recent-update')){
            const recent=tabs.findIndex(t=>t.key==='recent-play');
            tabs.splice(recent<0?0:recent+1,0,{key:'recent-update',name:'最近更新',index:-1});
        }
        return tabs;
    }
    function chooseShelf(index){
        if(index===-1){goToShelf();return;}
        if(index===state.lane&&rememberedLane)releaseAddress();
        move(index,state.rows[index]);
    }
    function render(){
        const x=item();if(!x)return;
        const heading=$('.rh-info'),list=$('.rh-list'),mode=state.detail?'detail':'browse';
        const changed=pane.dataset.mode!==mode;
        if(changed){
            headingMotion?.cancel();listingMotion?.cancel();
            viewBox=null;
        }
        pane.dataset.mode=mode;
        const d=window.MediaCalendar?.parse(x.onAir);
        $('.rh-kicker strong').textContent=lane().name;
        $('.rh-days').hidden=state.detail||lane().key!=='recent-update';
        galleryReadout();
        $('.rh-edition').innerHTML='<span>'+esc(d?d.getFullYear()+' 年 '+(d.getMonth()+1)+' 月':'馆藏')+'</span><i></i><span>'+esc(x.type||'动画')+'</span>';
        $('.rh-title').textContent=x.title;$('.rh-title').title=synopses.get(String(x.id))||x.title;
        $('.rh-title').dataset.long=x.title.length>13?'1':'0';
        $('.rh-facts').innerHTML=[x.total?'全 '+x.total+' 话':'话数待定','本地 '+x.files+' 个文件',x.rating?ico('star')+' '+esc(x.rating):''].filter(Boolean).map(x=>'<span>'+x+'</span>').join('');
        $('.rh-counter b').textContent=pad(row()+1);
        $('.rh-counter small').textContent=' / '+pad(lane().items.length);
        const rail=$('.rh-lanes'),tabs=shelfTabs(),group=mainTabs();
        const archive=$('.archive-link'),idx=tabs.find(t=>t.key==='archive')?.index;
        archive.hidden=idx==null||lane().key!=='recent-update'||state.detail;
        archive.dataset.val=idx;
        const signature='|'+group.map(x=>x.index+'-'+x.key+'-'+x.name).join('|');
        const oldFocus=rail.contains(document.activeElement)?document.activeElement:null;
        if(rail.dataset.order!==signature){
            const was=oldFocus?.dataset.slot,which=oldFocus?.dataset.r;
            rail.dataset.order=signature;
            rail.innerHTML='<button class="rh-side" data-r="left" aria-label="上一个书架" aria-keyshortcuts="ArrowUp" title="上一个书架 · ↑">'+ico('chevron-up')+'</button>'+
              group.map(s=>'<button data-r="lane" data-slot="'+esc(s.key)+'" data-val="'+s.index+'">'+esc(s.name)+'</button>').join('')+
              '<button class="rh-side" data-r="right" aria-label="下一个书架" aria-keyshortcuts="ArrowDown" title="下一个书架 · ↓">'+ico('chevron-down')+'</button>';
            if(oldFocus){
                const target=Array.from(rail.children).find(b=>was?b.dataset.slot===was:b.dataset.r===which);
                (target||rail.querySelector('[data-val="'+state.lane+'"]'))?.focus({preventScroll:true});
            }
        }
        for(const b of rail.querySelectorAll('[data-r=lane]'))b.setAttribute('aria-pressed',String(+b.dataset.val===state.lane||lane().key==='archive'&&b.dataset.slot==='recent-update'));
        $('.rh-period span').textContent=D.groupLabel(lane(),row())||lane().name;
        for(const btn of $('.rh-period').querySelectorAll('button'))btn.disabled=lane().groups.length<2;
        for(const btn of $('.rh-cycle').querySelectorAll('button'))btn.disabled=lane().items.length<2;
        $('.rh-list').hidden=!state.detail;$('.rh-detail-dates').hidden=!state.detail;if(state.detail)fillDates($('.rh-detail-dates'),x,model());
        $('[data-r="more"]').setAttribute('aria-expanded',String(state.detail));
        renderAction();renderDetail();
        if(changed&&!reduced.matches&&heading.animate){
            // Commit the title to its own row before revealing the list.
            headingMotion=heading.animate([{opacity:.28,translate:state.detail?'0 12px':'0 -12px'},
                {opacity:1,translate:'0 0'}],{duration:220,easing:'cubic-bezier(.18,.7,.3,1)'});
            if(state.detail)listingMotion=list.animate([{opacity:0,translate:'0 18px'},{opacity:1,translate:'0 0'}],
                {duration:245,delay:110,fill:'backwards',easing:'cubic-bezier(.18,.7,.3,1)'});
        }
    }

    const waitingModels=new Map();
    function obtain(k){
        if(state.models.get(k)?.seasons)return Promise.resolve(state.models.get(k));
        if(!waitingModels.has(k))waitingModels.set(k,Promise.resolve().then(()=>state.api.details(k,true)).then(m=>{
            if(!state.removed&&m?.seasons)state.models.set(k,m);
            return m;
        }).finally(()=>waitingModels.delete(k)));
        return waitingModels.get(k);
    }
    function stamp(v,clock=false){
        if(!v||typeof v==='boolean')return '';
        const d=clock?new Date(v):window.MediaCalendar?.parse(v);
        if(!d||!Number.isFinite(d.getTime())||d.getFullYear()<1900)return '';
        return d.getFullYear()+'/'+pad(d.getMonth()+1)+'/'+pad(d.getDate())+(clock?' '+pad(d.getHours())+':'+pad(d.getMinutes()):'');
    }
    function episodeTime(e,f){
        const aired=stamp(e.AirDate);
        const local=f?.Id&&window.DandanProgress?.read(String(f.Id));
        const seen=[e.LastWatched,e.LastWatchedCloud,f?.LastPlay,local?.updatedAt].map(x=>stamp(x,true)).filter(Boolean).sort().at(-1);
        return [aired&&'播出 '+aired,seen&&'观看 '+seen].filter(Boolean).join('　');
    }
    function fillDates(el,x,m){
        const f=best(m),r=f&&window.DandanProgress?.read(String(f.Id));
        const first=stamp(x.onAir)||Object.values(m?.seasons?.groups||{}).flat().map(e=>stamp(e.AirDate)).filter(Boolean).sort()[0];
        const seen=[x.raw.LastPlay,x.raw.LastWatched,r?.updatedAt,m?.watchedAt].map(v=>stamp(v,true)).filter(Boolean).sort().at(-1);
        const updated=$('.rh-info .ed-stamps span:last-child time')?.dateTime;
        el.textContent=['首播 '+(first||'未注明'),'上次观看 '+(seen||'暂无记录'),updated&&'更新 '+stamp(updated,true)].filter(Boolean).join('　');
    }
    function browseEpisodes(){
        if(!item()||document.querySelector('dialog[open]'))return;
        const x=item(),k=String(x.id),d=document.createElement('dialog');
        d.className='glass-episodes';d.setAttribute('aria-labelledby','glass-title');
        d.innerHTML='<header><img alt=""><div><small></small><h2 id="glass-title"></h2><p class="work-dates"></p></div><button autofocus aria-label="关闭选集">×</button></header><nav aria-label="季"></nav><section aria-live="polite">正在读取分集…</section>';
        const q=s=>d.querySelector(s),list=q('section'),nav=q('nav');
        q('img').src=x.raw.Cover;
        q('small').textContent=[x.type,'选集'].filter(Boolean).join('   /   ');
        q('h2').textContent=x.title;
        q('button').onclick=()=>d.close();
        d.onclick=e=>{if(e.target===d&&!d.matches(':hover'))d.close()};
        d.onpointerdown=e=>{if(e.target===d){const r=d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close()}};
        d.onclose=()=>d.remove();
        document.body.append(d);d.showModal();
        async function load(){
            list.textContent='正在读取分集…';
            const m=await obtain(k).catch(()=>null);
            if(!d.open)return;
            fillDates(q('.work-dates'),x,m);
            if(!m?.seasons?.order?.length){
                list.innerHTML='<button type="button">暂时无法读取分集，重试</button>';list.firstChild.onclick=load;return;
            }
            const keys=m.seasons.order;
            function draw(key){
                [...nav.children].forEach((b,i)=>b.setAttribute('aria-pressed',String(keys[i]===key)));
                const rows=m.seasons.groups[key]||[];
                list.innerHTML=episodeRows(rows,m);
                list.scrollTop=0;
                list.querySelector('[aria-current]')?.scrollIntoView({block:'nearest'});
            }
            if(keys.length>1)keys.forEach(key=>{
                const b=document.createElement('button');b.textContent=+key>0?'第 '+key+' 季':(!key||key==='default'||key==='0'?'正片':key);
                b.onclick=()=>draw(key);nav.append(b);
            });
            draw(keys.includes(m.activeSeasonId)?m.activeSeasonId:keys[0]);
        }
        load();
    }
    function loadModel(urgent=false) {
        clearTimeout(detailDelay);
        const x=item(),k=String(x.id);
        if(state.models.get(k)?.seasons)return; // move/detail already rendered cached data
        detailDelay=setTimeout(async()=>{
            const data=await obtain(k).catch(()=>null);
            if(state.removed)return;
            state.models.set(k,data);
            if(String(item()?.id)===k){
                if(reader.open)printReader();
            }
            const badge=D.badge(state.api.summary(k));
            if(badge)state.gl?.setBadge(x.id,badge);
            if(String(item()?.id)!==k)return;
            renderAction();renderDetail();
        },urgent?0:160);
    }
    let pendingWork=null;
    function detail(open,historyChange=false){
        pendingWork=null;
        if(state.busy||!item())return;
        unqueue();
        if(!historyChange){releaseAddress();if(open)remember();}
        viewBox=null;
        if(open){hover.hidden=true;state.gl?.hover(null);hoverKey='';world.style.cursor='';}
        if(!historyChange&&!open&&history.state?.rhine?.child){history.back();return;}
        if(!open&&reader.open)reader.close();
        world.style.cursor='';
        state.detail=open;if(!open&&state.pendingDates)updateTurntable();
        if(!historyChange)remember(open,null,true);
        state.gl?.setView(open);render();loadModel(true);
        if(!historyChange||(!open&&pane.contains(document.activeElement)))(open?$('[data-r="close"]'):$('[data-r="more"]')).focus({preventScroll:true});
    }
    function move(next,index,record=true,exchanging=false){
        if(!item()||state.busy||state.removed)return;
        next=D.wrap(next,state.lanes.length);index=D.wrap(index,state.lanes[next].items.length);
        const same=next===state.lane&&row()===index;
        if((!same||pendingWork)&&state.detail&&record&&!exchanging&&!reduced.matches&&state.gl?.exchange(()=>{
            const dest=pendingWork;
            pendingWork=null;
            if(dest&&!state.removed&&state.detail)move(dest.next,dest.index,true,true);
        })){
            pendingWork={next,index};
            return;
        }
        pendingWork=null;
        if(same&&record)return;
        if(overWorld){
            overWorld=false;hover.hidden=true;world.style.cursor='';hoverKey='';
            state.gl?.hover(null);
        }
        viewBox=null;
        state.lane=next;state.rows[next]=index;
        if(record){state.season=null;savedTrack='';trackAt=0;}
        unqueue();
        selectStage();
        const x=item();state.currentId=x.id;
        failedURL=manualOwner='';syncArtBadge();showAutomatic();
        state.api.onIntent?.(x.raw);state.api.onSelect(x.raw);
        render();loadModel(state.detail);
        if(state.detail&&record){
            state.gl?.setView(true);
            if(!reduced.matches)$('.rh-list')?.animate?.([{opacity:.25},{opacity:1}],{duration:220});
        }
        if(record){releaseAddress();remember(false,null,true);if(state.pendingDates)updateTurntable();}
    }
    function step(n){move(state.lane,(pendingWork?.next===state.lane?pendingWork.index:row())+n);}
    function slide(n){
        const tabs=mainTabs();
        const active=lane().key==='archive'?'recent-update':lane().key;
        let i=tabs.findIndex(t=>t.key===active);
        if(i<0)i=n>0?-1:0;
        let j=D.wrap(i+n,tabs.length);
        if(tabs[j].index<0&&lookup.textContent)j=D.wrap(j+n,tabs.length);
        chooseShelf(tabs[j].index);
    }
    function group(n){
        const s=lane();if(!s?.groups.length)return;
        move(state.lane,s.groups[D.wrap(s.groupOf[row()]+n,s.groups.length)].start);
    }
    let priorFocus;
    function activePanel(on){
        if(on&&!state.busy){
            hoverKey='';overWorld=false;
            priorFocus=pane.contains(document.activeElement)?document.activeElement:null;
            world.style.cursor='';
            state.gl?.hover(null);state.gl?.transport.illuminate(false);
            hover.hidden=true;
        }
        state.busy=on;showKeys();if(!on&&state.pendingDates)updateTurntable();$('.rh-transport').hidden=!on;
        $('.rh-overlay').inert=on;pane.classList.toggle('is-loading-disc',on);
        html.classList.toggle('rh-transporting',on);
        if(on){
            $('.rh-record b').textContent=item().title;
            $('.rh-record span').textContent=lane().name+'    /    '+pad(row()+1);
            $('[data-r="insert"]').hidden=!state.inspection;
            $('[data-r="cancel"]').disabled=false;
            $('[data-r="cancel"]').focus({preventScroll:true});
        } else if(priorFocus?.isConnected){
            const target=priorFocus;priorFocus=null;
            target.focus({preventScroll:true});
        }
    }
    const phaseText={align:'对准唱片架',unfold:'打开盒盖',open:'点击碟片播放',lift:'取碟',flight:'送入机芯',insert:'落盘',lock:'锁定',seated:'播放准备就绪',returning:'收回',closed:''};
    function phase(val){
        state.phase=pane.dataset.phase=val;showKeys();
        $('.rh-phase').textContent=val==='open'&&!state.inspection?'盒盖已打开':phaseText[val];
        if(val==='open'&&state.inspection){$('[data-r="insert"]').focus({preventScroll:true});look();}
    }
    function reset(immediate){
        ++state.wanted;
        if(!state.gl)return;
        state.inspection=false;
        const id=state.wanted;
        const done=()=>{if(state.wanted===id){activePanel(false);phase('closed');}};
        if(immediate||reduced.matches){state.gl.transport.clear();done();}
        else{
            $('[data-r="insert"]').hidden=true;
            $('[data-r="cancel"]').disabled=true;
            state.gl.transport.to('', 'close').then(done);
        }
    }
    // Hand a home card or drawer file to the same 3D actor as the main play
    // button. Resolve by work ID, never by the card's position in a filtered list.
    function playWork(id,file){
        if(!Web1UiVersion.isV3Desktop()||state.removed||!item())return false;
        if(state.busy)return true;
        const matches=x=>String(x.id)===String(id);
        const shelf=matches(item())?state.lane:state.lanes.findIndex(s=>s.items.some(matches));
        if(shelf<0)return false;
        const index=state.lanes[shelf].items.findIndex(matches);
        if(state.detail)detail(false,true);
        setDaily(false);
        window.scrollTo({top:0,behavior:'instant'});
        move(shelf,index);
        play(file);
        return true;
    }
    const drawer=document.getElementById('bangumiModal');
    on(drawer,'click',e=>{
        const link=e.target.closest('a.file-item-link');
        if(!link||native(e)||e.defaultPrevented||!Web1UiVersion.isV3Desktop())return;
        const id=drawer.dataset.animeId,file=new URL(link.href).searchParams.get('id');
        if(!file||!state.lanes.some(s=>s.items.some(x=>String(x.id)===id)))return;
        e.preventDefault();
        if(drawer.dataset.playPending)return;
        drawer.dataset.playPending='1';
        // A drawer can own a history entry. Finish its popstate/scroll restoration
        // before starting transport, otherwise it would cancel the new selection.
        const start=()=>requestAnimationFrame(()=>{
            delete drawer.dataset.playPending;
            if(!document.hidden&&drawer.getAttribute('aria-hidden')==='true')playWork(id,{Id:file});
        });
        const pop=history.state?.edView?.sub;
        if(pop)on(window,'popstate',start,{once:true});
        window.closeModal();
        if(!pop)start();
    });
    async function play(file,inspect=false) {
        pendingWork=null;state.gl?.cancelExchange();
        if(!item()||(state.busy&&!state.inspection))return;
        if(rememberedLane){releaseAddress();remember(false,null,true);}
        if(!state.gl){hold(file,inspect);return;}
        const x=item(),ticket=++state.wanted;
        world.style.cursor='';state.gl.transport.illuminate(false);
        state.inspection=inspect;
        remember(false,file?.Id?String(file.Id):'');
        activePanel(true);
        const valid=()=>ticket===state.wanted && !state.removed && x.id===item()?.id;
        if(inspect){
            await state.gl.transport.to(x.id,'inspect');
            return;
        }
        const pending=file?Promise.resolve({
            transition:true,destination:{href:playbackUrl(file,true),pathname:'video.html',fileId:String(file.Id),animeId:String(x.id),title:x.title},
            commit(){
                try{sessionStorage.setItem('dandanplay.hero-arrival',String(Date.now()));}catch{}
                location.assign(this.destination.href);
            }
        }):state.api.onPlay(x.raw);
        try{
            const ready=state.gl.transport.to(x.id,'play');
            const [inserted,intent]=await Promise.all([ready,pending]);
            if(!valid() || !inserted)return;
            if(!intent?.transition){reset(true);intent?.commit?.();return;}
            const b=state.gl.transport.bounds();
            if(b && window.DdpRouteMorph?.exit && !reduced.matches){
                const proxy=$('.rh-origin');
                proxy.style.cssText='left:'+(b.x*100)+'%;top:'+(b.y*100)+'%;width:'+(b.d*100)+'%;';
                const outcome=await DdpRouteMorph.exit({originElement:proxy,sourceKind:'disc',
                    artworkUrl:x.cover,backdropUrl:x.cover,title:x.title,destination:intent.destination,
                    onCancel:()=>{if(valid())reset(false);}});
                if(outcome?.cancelled || !valid()){if(valid())reset(false);return;}
            }
            if(valid())intent.commit();
        }catch(e){
            if(!valid())return;
            reset(false);window.DandanApp?.toast('无法开始播放，请重试。','error');
        }
    }
    function inspect(){play(null,true);}
    const actions={
        prev:()=>step(-1),next:()=>step(1),left:()=>slide(-1),right:()=>slide(1),older:()=>group(-1),newer:()=>group(1),
        lane:b=>{const i=+b.dataset.val;chooseShelf(i);(i<0?b:$('.rh-lanes button[aria-pressed="true"]'))?.focus({preventScroll:true});},
        more:()=>detail(true),close:()=>detail(false),book:readBook,
        season:b=>{state.season=b.dataset.val;$('.rh-tracks').scrollTop=0;renderDetail();remember();$('.rh-seasons [aria-pressed="true"]')?.focus({preventScroll:true});},
        play:()=>play(),inspect,insert:()=>play(),lamp:()=>detail(true),
        retry:()=>document.getElementById('homeRetryBtn')?.click(),
        cancel:()=>{window.DdpRouteMorph?.cancel?.('rhine-cancel');reset(false);},
        reload:()=>{state.models.delete(String(item().id));renderDetail();loadModel(true);}
    };
    on(pane,'click',e=>{
        const b=e.target.closest('[data-r]');
        if(!b||native(e))return;
        e.preventDefault();
        if(b.dataset.r==='track'){
            savedTrack=b.dataset.file;
            play({Id:savedTrack});
            return;
        }
        actions[b.dataset.r]?.(b);
    });
    const lamp=$('.rh-lamp');
    for(const k of ['focus','pointerenter'])on(lamp,k,()=>state.gl?.setLamp(true));
    for(const k of ['blur','pointerleave'])on(lamp,k,()=>state.gl?.setLamp(false));
    let pointer={x:0,y:0},overWorld=false,hoverKey='',viewBox=null;
    function invalidateBox(){
        viewBox=null;
        if(overWorld&&!hoverId)hoverId=requestAnimationFrame(look);
    }
    on(window,'scroll',invalidateBox,{passive:true,capture:true});
    on(window,'resize',invalidateBox,{passive:true});
    const hover=$('.rh-pointer'),labelBounds={},ray={},raised={};
    hover.style.left=hover.style.top='0px';
    on(pane,'transitionend',e=>{if(e.target.classList.contains('rh-info'))invalidateBox();});
    const bands=['.rh-info','.rh-kicker','.rh-bottom'].map($);
    // Sample the HUD together with the camera viewport on pointer input.
    // Picking may run on every rendered frame. Never measure a changing
    // tooltip or force a second layout while the stationary ray moves.
    function readBounds(rect){
        const [info,head,rail]=bands.map(el=>el.getBoundingClientRect());
        labelBounds.right=info.left-rect.left-15;
        labelBounds.top=Math.max(82,head.bottom-rect.top+12,90-rect.top);
        labelBounds.end=Math.min(rail.top-rect.top-52,innerHeight-rect.top-44);
        if(labelBounds.right<288){
            labelBounds.right=rect.width-12;
            labelBounds.end=Math.min(labelBounds.end,info.top-rect.top-52);
        }
    }
    function pressing(x,y) {
        if(!state.inspection||state.phase!=='open'||!state.gl)return false;
        const r=world.getBoundingClientRect();
        return state.gl.transport.overDisc((x-r.x)/r.width,(y-r.y)/r.height);
    }
    function look(){
        hoverId=0;
        if(!state.gl)return;
        if(state.busy){
            const on=pressing(pointer.x,pointer.y);
            state.gl.transport.illuminate(on);world.style.cursor=on?'pointer':'';return;
        }
        if(!overWorld)return;
        if(state.detail){world.style.cursor=overPage(pointer.x,pointer.y)?'zoom-in':'';return;}
        if(!viewBox)readBounds(viewBox=world.getBoundingClientRect());
        const {x,y}=pointer,rect=viewBox;
        state.gl.orbit(2*(x-rect.left)/rect.width-1,2*(y-rect.top)/rect.height-1);
        highlight(x,y,rect);
    }
    function highlight(x,y,rect){
        const hit=state.gl.pick(x,y,rect,ray);
        state.gl.hover(x,y,hit);
        const next=hit?1:0;
        if(hoverKey!==next){world.style.cursor=hit?'pointer':'';hoverKey=next;}
        const rec=hit&&!hit.selected&&state.lanes[rackOrder[hit.lane]]?.items?.[hit.row];
        const b=labelBounds;
        if(!rec||!placeHint(x-rect.left,y-rect.top,b,state.gl.sleeveBox(raised))){
            if(!hover.hidden)hover.hidden=true;
            return;
        }
        if(hover.hidden)hover.hidden=false;
        if(hover.textContent!==rec.title)hover.textContent=rec.title;
        if(b.x!==b.hintX||b.y!==b.hintY){
            b.x=b.hintX;b.y=b.hintY;
            hover.style.transform='translate3d('+b.x+'px,'+b.y+'px,0)';
        }
        if(b.w!==b.hintWidth){b.w=b.hintWidth;hover.style.maxWidth=b.w+'px';}
    }
    on(world,'pointermove',e=>{overWorld=true;pointer.x=e.clientX;pointer.y=e.clientY;if(!hoverId)hoverId=requestAnimationFrame(look);});
    on(world,'pointerleave',()=>{overWorld=false;hoverKey='';cancelAnimationFrame(hoverId);hoverId=0;state.gl?.hover(null);state.gl?.orbit(0,0);state.gl?.transport.illuminate(false);world.style.cursor='';hover.hidden=true;});
    on(world,'click',e=>{
        if(!state.gl||native(e))return;
        if(state.busy){if(pressing(e.clientX,e.clientY))play();return;}
        if(state.detail){
            if(overPage(e.clientX,e.clientY))readBook();
            else detail(false);
            return;
        }
        const hit=state.gl.pick(e.clientX,e.clientY);
        if(hit?.selected)detail(true);
        else if(hit){hover.hidden=true;move(rackOrder[hit.lane],hit.row);}
    });
    on(world,'wheel',e=>{
        // Plain vertical scrolling still belongs to the home sections.
        if(!state.gl||state.busy||state.detail||e.ctrlKey||e.metaKey||(!e.shiftKey&&Math.abs(e.deltaX)<=Math.abs(e.deltaY)))return;
        e.preventDefault();
        const now=performance.now();if(now-idle<135)return;idle=now;
        if(e.shiftKey)step(Math.sign(e.deltaY||e.deltaX));else slide(Math.sign(e.deltaX));
    },{passive:false});
    function active(){
        if(!item()||state.removed||document.querySelector('dialog[open], #bangumiModal[aria-hidden="false"], .modal.show, .modal.open, .modal-overlay.active, [aria-modal="true"]:not([hidden])[data-open="true"]'))return false;
        const rect=root.getBoundingClientRect();
        return rect.bottom>innerHeight*.51 && rect.top<innerHeight*.45;
    }
    on(document,'keydown',e=>{
        if(!window.Web1UiVersion?.isV3Desktop()||pane.querySelector('.rh-track[aria-busy=true]'))return;
        if(e.defaultPrevented||e.metaKey||e.ctrlKey||e.altKey||e.isComposing||e.target.closest('input,textarea,select,[contenteditable="true"]') || !active())return;
        if(e.target.closest('.idx-nav')||document.getElementById('homeNavLinks')?.classList.contains('is-open'))return;
        if(e.key==='Escape'&&rememberedLane){e.preventDefault();releaseAddress();remember(false,null,true);return;}
        if(e.key==='Escape'&&queued){e.preventDefault();unqueue();return;}
        if(e.key==='Escape'&&(state.busy||state.detail)){e.preventDefault();state.busy?actions.cancel():detail(false);return;}
        if(state.busy){
            if(state.inspection&&state.phase==='open'&&e.code==='Space'){e.preventDefault();play();}
            return;
        }
        if(dossierKeys(e))return;
        const nav=({ArrowLeft:()=>step(-1),ArrowRight:()=>step(1),ArrowUp:()=>slide(-1),ArrowDown:()=>slide(1),
            Home:()=>move(state.lane,0),End:()=>move(state.lane,lane().items.length-1)})[e.key];
        if(nav){e.preventDefault();nav();return;}
        if(e.code==='Space'&&e.target.closest('a[data-r="play"]')){e.preventDefault();play();return;}
        if(e.code==='KeyO'){e.preventDefault();inspect();return;}
        if(e.target.closest('a,button,[role="button"]'))return;
        if(e.key==='Enter'){e.preventDefault();state.detail?play():detail(true);}
        if(e.code==='Space'){e.preventDefault();play();}
    });
    on(window,'pagehide',e=>{
        if(!state.removed){unqueue();remember();reset(true);if(!e.persisted)closeResources();}
    });
    on(window,'pageshow',e=>{if(e.persisted&&state.gl){reset(true);state.gl.resize();state.gl.invalidate();loadModel();}});
    on(document,'visibilitychange',()=>{if(document.hidden&&state.busy&&state.phase!=='seated')reset(true);});
// A search can be browsed in the same physical aisles. Re-resolve IDs in the active Web1 session.
function fromArchive(lanes,records,first) {
    const query=new URLSearchParams(location.search),id=query.get('deck'),key=query.get('order');
    if(!id)return first;
    const all=new Map(records.map(r=>[String(r.id),r]));
    const found=all.get(id);
    const home=document.createElement('a');
    home.href='bangumi.html?nav=name';home.className='rh-archive';
    home.innerHTML=ico('arrow-left')+' 返回片库';
    $('.rh-kicker').append(home);
    const canBack=history.length>1 && document.referrer.startsWith(location.origin+'/') && new URL(document.referrer).pathname.endsWith('/bangumi.html');
    // Some hosts suppress the Referer. The per-tab key also records our original entry.
    let matching=false,ordered=records;
    try{
        const raw=key&&JSON.parse(sessionStorage.getItem('web1-rhine-order:'+key)||'null');
        if(raw?.id===id&&Array.isArray(raw?.ids)){
            matching=true;ordered=raw.ids.map(k=>all.get(String(k))).filter(Boolean);
        }
    }catch(e){}
    home.addEventListener('click',e=>{
        if(native(e)||!(canBack||(matching&&history.length>1)))return;
        e.preventDefault();history.go(state.detail&&history.state?.rhine?.child?-2:-1);
    });
    if(!found){
        window.DandanApp?.toast('本次返回的片架中没有这部作品，请回片库选集。','warning');
        return first;
    }
    if(!ordered.includes(found))ordered.unshift(found);
    const groups=[],groupOf=[];
    for(let i=0;i<ordered.length;i++){
        if(i%12===0){
            const p=1+i/12;
            groups.push({key:'set'+i,kind:'catalog',start:i,title:'第 '+p+' 页',big:pad(p),small:'片库'});
        }
        groupOf.push(groups.length-1);
    }
    lanes.unshift({key:'selected',name:'片库选取',items:ordered,groups,groupOf});
    return found.id;
}
// Only promote a day to the turntable once its regular episodes have resolved.
// This consumes the same requests used by the home calendar and never fetches a second copy.
let refreshTurntable;
function calendarRows(all) {
    const known=new Map((state.api.airings?.()||[]).map(r=>[String(r.AnimeId),r]));
    return all.map(r=>{
        const hit=known.get(String(r.AnimeId));
        if(hit?.__airingState==='details')return {...r,LastUpdate:hit.LastUpdate,__airingDates:hit.__airingDates};
        if(MediaCalendar.needsAiringDetails(r,new Date()))return {...r,__airingDates:[]};
        return r;
    });
}
function updatedLane(items,style) {
    if(style==='b')items=MediaCalendar.localizeAiringList(items,new Date());
    return D.buildLanes(items,{calendar:MediaCalendar,now:new Date(),updates:style}).find(l=>l.key==='recent-update');
}
function updateTurntable() {
    if(!state.currentId||!state.api||state.removed)return;
    clearTimeout(refreshTurntable);
    refreshTurntable=setTimeout(()=>{
        if(!state.currentId||!state.api||state.removed)return;
        if(scrub||state.busy||state.detail||document.hidden||state.gl&&!state.gl.atRest()){state.pendingDates=true;return;}
        const all=calendarRows(state.api.catalogue?.()||[]);
        const week=updatedLane(all,'a'),backlog=updatedLane(all,'b');
        let next=state.lanes.slice();
        function replace(key,view) {
            let at=next.findIndex(l=>l.key===key);
            if(at<0&&view){next.splice(key==='recent-update'?(next[0]?.key==='selected'?2:1):next.length,0,view);return;}
            if(at<0)return;
            if(view)next[at]=view;
            else next.splice(at,1);
        }
        replace('recent-update',week);
        replace('archive',backlog&&{...backlog,key:'archive',name:'更新归档',fan:false});
        const signature=ls=>ls.filter(l=>l.key==='recent-update'||l.key==='archive').map(l=>[l.key,l.items.map(a=>a.id).join(','),l.groups.map(g=>g.key+'-'+g.start).join(',')].join(':')).join('/');
        if(!week&&rememberedLane?.shelf==='recent-update'&&!rememberedLane.work){
            const dates=state.api.airings?.()||[];
            const status=state.api.calendarStatus?.();
            if(status==='error'||status==='empty'||status==='ready'&&!dates.some(x=>x.__airingState==='pending')){
                const failed=status==='error'||dates.some(x=>x.__airingState==='unavailable');
                releaseAddress();
                lookup.textContent=failed?'暂时无法核对更新日期，请稍后再试':'最近七天暂无更新';
            }
        }
        if(signature(next)===signature(state.lanes)){state.pendingDates=false;return;}
        const saved=lane().key;
        const rows=next.map(s=>{
            const i=state.lanes.findIndex(l=>l.key===s.key);
            const was=state.lanes[i]?.items?.[state.rows[i]]?.id;
            return Math.max(0,s.items.findIndex(x=>x.id===was));
        });
        const where=next.findIndex(s=>s.key===saved);
        if(where<0||next[where]?.items[rows[where]]?.id!==item()?.id){
            // A work can expire at midnight. Retain the lifted copy while the viewer is using it.
            state.pendingDates=true;return;
        }
        state.pendingDates=false;
        state.lanes=next;state.lane=where;state.rows=rows;
        // Rebind the current case by identity before travelling to a late shelf.
        selectStage(true);
        if(rememberedLane&&state.userRevision!==true){
            if(restore(rememberedLane)){
                state.currentId=item().id;
                selectStage();
                failedURL=manualOwner='';syncArtBadge();showAutomatic();
                state.api.onSelect(item().raw);state.gl?.setView(state.detail);
                finishAddress();
            }
        }
        // The camera follows select() even when the calendar arrived late.
        for(const x of all.slice(0,40)){const badge=D.badge(x.__availabilitySummary);if(badge)state.gl?.setBadge(x.AnimeId,badge);}
        render();loadModel();remember();
    },state.gl&&!rememberedLane?60:0);
}
on(document,'edition:calendar',updateTurntable);
on(document,'visibilitychange',()=>{if(!document.hidden&&state.pendingDates)updateTurntable();});
    function makeLanes(all,first) {
        const dated=calendarRows(all);const lanes=D.buildLanes(dated,{calendar:MediaCalendar,now:new Date(),updates:'a'});
        if(!lanes.length)return [];
        // Weekly cases only leave their repeating rack while the ring is expanded.
        const records=all.filter(x=>x && x.AnimeId).map(x=>D.record(x));
        const collator=new Intl.Collator('zh-CN',{numeric:true});
        const add=(key,name,code,label,descending)=>{
            if(!records.length)return;
            const ordered=records.slice().sort((a,b)=>{
                const x=code(a),y=code(b);
                const cmp=typeof x==='number'?x-y:collator.compare(String(x),String(y));
                return (descending?-cmp:cmp);
            });
            let prev=null;
            const groups=[],groupOf=[];
            for(let n=0;n<ordered.length;n++){
                const lbl=label(ordered[n])||'未注明';
                if(prev!==lbl){
                    groups.push({key:key+':'+n,kind:'catalog',title:lbl,big:lbl.slice(0,5),small:lbl.slice(5,11),start:n});
                    prev=lbl;
                }
                groupOf.push(groups.length-1);
            }
            lanes.push({key,name,items:ordered,groups,groupOf});
        };
        add('air','番剧季度',a=>a.onAir,a=>{
            const d=MediaCalendar.parse(a.onAir);
            return d?d.getFullYear()+' · '+['冬','春','夏','秋'][Math.floor(d.getMonth()/3)]+'季':'未注明';
        },true);
        add('type','分类',a=>a.type,a=>a.type);
        add('score','排行榜',a=>a.rating,a=>Math.floor(a.rating)+' 分段',true);
        const byDate=updatedLane(dated,'b');
        if(byDate)lanes.push({...byDate,key:'archive',name:'更新归档',fan:false});
        const i=lanes.findIndex(s=>s.key==='recent-play');
        if(i>0)lanes.unshift(lanes.splice(i,1)[0]);
        first=fromArchive(lanes,records,first);state.lane=0;state.rows=lanes.map(()=>0);
        const j=lanes[0].items.findIndex(x=>String(x.id)===String(first));
        if(j>=0)state.rows[0]=j;
        else if(first){
            const aisle=lanes.findIndex(s=>s.key==='type'||s.key==='recent-add');
            const match=lanes[aisle]?.items.findIndex(x=>String(x.id)===String(first));
            if(match>=0){state.lane=aisle;state.rows[aisle]=match;}
        }
        return lanes;
    }
    async function start(args) {
        const [rows,api]=args;
        const list=api.catalogue?.()||rows;
        state.lanes=makeLanes(list,api.activeAnimeId);
        if(!state.lanes.length){info('当前书架没有可显示的作品',true);return;}
        decodeEntry(history.state?.rhine);
        state.currentId=item().id;
        galleryTotal();
        syncDaily(history.state?.rhDays||location.hash==='#luSection');
        beginLocal();
        updateTurntable();
        const mod=await glMod;
        if (!mod)throw state.err||new Error('3D 模块不可用');
        if(state.removed)return;
        const gl=await mod.createStage({
            roomData,canvas:world,...stageShelves(),
            latest:stageShelves,
            onView(){
                if(!overWorld||!state.gl||state.busy||state.detail||document.hidden)return;
                const box=viewBox;
                if(!box||box.bottom<0||box.top>innerHeight)return;
                highlight(pointer.x,pointer.y,box);
            },
            onRest(){
                if(state.pendingDates)updateTurntable();
            },
            onPhase:phase,onLost:()=>fallback(new Error('WebGL context lost')),
            still:x=>stills.get(String(x.id)),onImageFailure:imageUnavailable,
                            poster:x=>{
                    const id=String(x.id),chosen=state.posters.get(id);
                    if(chosen&&chosen!==x.cover)return chosen;
                    return chosen||x.raw?.PosterLarge||'';
                },
            onLamp:p=>{
                lamp.hidden=!p;
                if(p)lamp.style.cssText='left:'+p.x+'px;top:'+p.y+'px;width:'+Math.max(38,p.r*2)+'px;height:'+Math.max(38,p.r*2)+'px';
            }
        });
        if(state.removed){gl.dispose();return;}
        roomData=null;state.gl=gl;updateTurntable();
        if(state.detail)state.gl.setView(true);
        if(String(api.activeAnimeId)!==String(item().id))api.onSelect(item().raw);
        for(const x of list.slice(0,40)){
            const badge=D.badge(x.__availabilitySummary);
            if(badge)gl.setBadge(x.AnimeId,badge);
        }
        pane.dataset.ready='1';root.dataset.heroState='ready';root.dataset.heroIntro='complete';
        document.dispatchEvent(new CustomEvent('ddp:hero-ready'));
        remember();
        loadModel(true);finishLocal();
    }
    function hydrate(rows,api){
        entryArgs=[rows,api];state.api=api;
        if(booting||state.gl)return;
        booting=start(entryArgs).catch(fallback).finally(()=>{booting=null;});
    }
    window.DandanHero3={
        compactItems:()=>lane()?.items.map(x=>x.raw)||[],compactStep:n=>step(n),
        hydrate,reset,playWork,destroy:closeResources,playActive:()=>play(),select:i=>move(state.lane,i),
        updateArtwork:choosePrint,offerStills,choosingArt,
        updateSynopsis(id,text){
            if(!text)return;
            synopses.set(String(id),text);
            if(String(item()?.id)!==String(id))return;
            $('.rh-title').title=text;
            if(reader.open)printReader();
        },
        status:()=>({itemCount:lane()?.items.length||0,entryPlayed:!!state.gl,entryRunning:!state.gl}),
    currentCover:()=>item()?.raw?.Cover,
    debugState:()=>({ready:!!state.gl,itemCount:lane()?.items.length||0,activeId:state.currentId,activeIndex:row(),
            entryPlayed:!!state.gl,entryRunning:!state.gl,detail:state.detail,busy:state.busy,phase:state.phase,world:state.gl?.debug.describe()}),
        openFromWall(id){
            if(state.removed||state.busy||String(item()?.id)!==String(id))return false;
            browseEpisodes();
            return !!document.querySelector('.glass-episodes[open]');
        },
        stageWork(id){
            if(state.busy||state.detail||!state.gl)return null;
            const matches=x=>String(x.id)===String(id);
            const shelf=lane().items.some(matches)?state.lane:state.lanes.findIndex(l=>l.items.some(matches));
            if(shelf<0)return null;
            const index=state.lanes[shelf].items.findIndex(matches);
            move(shelf,index);
            return state.gl.debug.stageWork();
        },
        get scene(){return state.gl?.debug;}
    };
})();





