/* Web1 · common keyboard access */
(()=>{document.addEventListener('keydown',e=>{if(e.key==='/'&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&!e.isComposing&&!e.target.closest('input,textarea,select,[contenteditable=true]')){const q=document.querySelector('#searchInput,.idx-nav__search-btn');if(q&&q.getClientRects().length){e.preventDefault();q.matches('input')?q.focus():q.click();}}});})();
/* A late media-query change on an unrequested sheet can re-enable its rules.
   Latch the actual source's media too, so rotating never hides a stable controller. */
(()=>{
    if(document.documentElement.dataset.uiVersion==='v4')return;
    const boot=new Map([...document.querySelectorAll('link[data-web1-v3]')].map(el=>[el,el.media]));
    function sync(){
        const active=window.Web1UiVersion?.isV3Desktop();
        for(const [el,old] of boot){
            const media=active?old:'not all';
            if(el.media!==media)el.media=media;
        }
    }
    window.addEventListener('web1-ui-version-change',sync);
    sync();
})();
/* Keep the episode clock separate from dates. Use the visitor's calendar
   and the same resolved broadcast list as the week, including late arrivals. */
window.EditionDates=(()=>{
    const pad=n=>String(n).padStart(2,'0');
    const ms=x=>{
        if(!x)return 0;
        const n=new Date(x).getTime();
        return Number.isFinite(n)&&n>0&&n<=Date.now()?n:0;
    };
    function format(time,now){
        if(!time)return '';
        const d=new Date(time),day=MediaCalendar.relativeDay(d,now);
        const when=day===0?'今天':day===1?'昨天':
            (d.getFullYear()===now.getFullYear()?'':d.getFullYear()+'/')+pad(d.getMonth()+1)+'/'+pad(d.getDate());
        return when+' '+pad(d.getHours())+':'+pad(d.getMinutes());
    }
    const rows=new Map();
    function draw(el,raw,api,local,model){
        if(!el||!raw||!window.MediaCalendar)return;
        const id=String(raw.AnimeId), now=new Date();
        rows.set(el,[raw,api,local,model]);
        const latest=api?.airings?.()?.find(x=>String(x.AnimeId)===id)||raw;
        let show=latest;
        if(!Array.isArray(latest.__airingDates)&&model?.seasons?.order?.length){
            const eps=model.seasons.order.flatMap(k=>model.seasons.groups[k]);
            if(eps.some(e=>e.AirDate))show=MediaCalendar.withAiringDates(latest,{Episodes:eps},'china');
        }
        const seen=Math.max(ms(raw.LastPlay),ms(raw.LastWatched),ms(local?.updatedAt),ms(model?.watchedAt));
        const airing=ms(MediaCalendar.airingAt(show,now));
        const times=[seen,airing], labels=['上次观看','最近更新'];
        const sign=[id,...times,now.toDateString()].join('|');
        if(el.dataset.when===sign)return;
        el.dataset.when=sign;
        const nodes=times.map((at,i)=>{
            const group=document.createElement('span'),label=document.createElement('span'),clock=document.createElement('time');
            label.textContent=labels[i];
            clock.textContent=at?format(at,now):(i?'暂无日期':'暂无记录');
            if(at){clock.dateTime=new Date(at).toISOString();clock.title=new Date(at).toLocaleString();}
            group.append(label,clock);
            return group;
        });
        el.replaceChildren(...nodes);
    }
    function refresh(){
        for(const [el,args] of rows)if(el.isConnected)draw(el,...args);else rows.delete(el);
    }
    document.addEventListener('edition:calendar',()=>queueMicrotask(refresh));
    window.addEventListener('pageshow',refresh);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
    return {draw};
})();

/* Studio / the physical Web1 rack owns every transform. Read the selected object
   and expose its three distinct actions in the empty panels around the deck. */
(function(){
    'use strict';
    if(!window.DandanHero3?.sleeve)return;
    const hero=document.getElementById('heroBanner'), h=window.DandanHero3;
    const aside=document.createElement('div');
    aside.className='st-desk';
    aside.innerHTML='<div class="st-signal"><div><i></i><span>最近播放</span><em></em><small></small><section class="ed-stamps"></section></div><strong></strong></div>'+
        '<div class="st-time"><div><b>上次观看</b><time></time></div><strong></strong><div class="st-meter"><i></i></div></div>'+
        '<div class="st-keys"><a id="stResume" href="#" class="st-resume"><i class="fa-solid fa-play"></i><span>继续播放</span></a>'+
        '<div><button type="button" id="stOpen"><i class="fa-solid fa-compact-disc"></i> <span>开盒</span></button>'+
        '<button type="button" id="stEpisodes"><i class="fa-solid fa-list-ul"></i> 选集</button></div></div>';
    const guide=hero.querySelector('.hero3__rack-guide');
    if(guide)aside.appendChild(guide);
    hero.appendChild(aside);
    const label=document.createElement('div');
    label.className='st-indexing';label.innerHTML='<span>正在整理唱片</span><strong></strong>';
    label.setAttribute('aria-hidden','true');
    hero.appendChild(label);
    const $=s=>aside.querySelector(s), action=$('#stResume'), drive=document.getElementById('heroPlayBtn');
    const log=new Map();let lookup=0,since=0,pending=null;
    const token=()=>hero.dataset.activeAnimeId;
    const toggle=$('#stOpen'),nav=aside.querySelector('.st-keys');
    toggle.setAttribute('aria-keyshortcuts','O');
    toggle.setAttribute('aria-pressed','false');
    function openState(){
        const pinned=!!h.isPinned?.();
        toggle.setAttribute('aria-pressed',String(pinned));
        toggle.querySelector('span').textContent=pinned?'合盒':'开盒';
        const running=drive.classList.contains('is-loading');
        toggle.disabled=$('#stEpisodes').disabled=running;
        action.setAttribute('aria-busy',String(running));
        action.querySelector('i').className='fa-solid fa-'+(running?'compact-disc':'play');
    }
    new MutationObserver(openState).observe(drive,{attributeFilter:['class','aria-busy']});
    function printBadge(id,raw){
        const card=Array.from(hero.querySelectorAll('.hero3__card')).find(c=>c.dataset.animeId===id);
        const face=card?.querySelector('.hero3__case-cover-face');
        if(!face)return;
        const info=raw?.__availabilitySummary;
        let mark=face.querySelector('.st-latest');
        if(!info?.latest||info.latestLocal==null){mark?.remove();return;}
        if(!mark){mark=document.createElement('span');mark.className='st-latest';face.append(mark);}
        mark.dataset.local=String(info.latestLocal);
        mark.textContent=info.latest+(info.latestLocal?'✓':'↓');
        mark.setAttribute('aria-label','最新第 '+info.latest+' 话'+(info.latestLocal?'已入库':'尚未入库'));
    }
    const cardLabels=()=>{
        const b=h.sleeve()?.object;
        if(!b)return;
        printBadge(String(b.id),b.raw);
    };
    function store(key,raw){
        if(!key||!raw)return;
        const cached=window.DandanProgress?.read(String(raw.Id));
        const canResume=cached&&!cached.ended&&cached.position>=1;
        const url='video.html?id='+encodeURIComponent(raw.Id)+(canResume?'&resume=1':'');
        if(token()!==key)return;
        action.href=drive.href=url;
        const s=h.sleeve();
        if(String(s.object?.id)===key)window.EditionDates?.draw($('.ed-stamps'),s.object.raw,s.api,cached);
        if(canResume){
            $('.st-time time').textContent=DandanProgress.formatTime(cached.position)+' / '+DandanProgress.formatTime(cached.duration);
            $('.st-meter i').style.width=Math.min(1,cached.position/cached.duration)*100+'%';
            $('.st-time b').textContent='本机进度';
        }
        if(raw.EpisodeTitle)$('.st-time strong').textContent=raw.EpisodeTitle;
    }
    function update({object:x,api,pending:motion=false}={}){
        if(!x||!api)return;
        const b=x.raw,k=String(x.id);
        pending=motion?k:null;
        aside.dataset.pending=String(motion);
        aside.querySelector('.st-keys').inert=motion;
        label.lastChild.textContent=x.title;
        $('.st-signal strong').textContent=x.title;
        $('.st-signal strong').title=x.title;
        $('.st-signal small').textContent=[b.TypeDescription,(b.OnAirDate||'').slice(0,4),b.Rating>0?'★ '+b.Rating:null].filter(Boolean).join('    /    ');
        window.EditionDates?.draw($('.ed-stamps'),b,api);
        const num=b.EpisodeWatched||0;
        $('.st-time b').textContent=num?'上次观看':'待播放';
        $('.st-time time').textContent=b.EpisodeTotal?num+' / '+b.EpisodeTotal+' 话':'';
        $('.st-time strong').textContent=b.LastEpisodeTitle||(num?'第 '+num+' 话':'首个本地文件');
        $('.st-meter i').style.width=Math.min(1,num/Math.max(1,b.EpisodeTotal||0))*100+'%';
        $('#stResume span').textContent=num?'继续播放':'开始播放';
        action.setAttribute('aria-label',(num?'继续播放 ':'开始播放 ')+x.title);
        action.href=drive.href='#';
        clearTimeout(lookup);++since;
        if(motion)return;
        if(!window.DdpRouteMorph?.isLeaving?.()){
            try{history.replaceState({...history.state,studio:{id:k}},'',location.href);}catch(e){}
        }
        printBadge(k,b);
        if(log.has(k)){store(k,log.get(k));return;}
        const request=since;
        lookup=setTimeout(async()=>{
            if(!api.details||!api.preferred)return;
            const m=await api.details(k,true);
            if(!m||request!==since||pending)return;
            printBadge(k,b);
            const f=api.preferred(m);
            if(f){log.set(k,f);store(k,f);}
            else{$('#stResume span').textContent='查看选集';$('.st-time strong').textContent='暂时没有本地文件';}
        },210);
    }
    const refresh=()=>update(h.sleeve());
    const openDetails=()=>{
        const x=h.sleeve()?.object;
        if(!x||pending)return;
        h.reset(false);window.showModal(String(x.id),x.title);
    };
    $('#stEpisodes').addEventListener('click',openDetails);
    toggle.addEventListener('click',()=>{if(!pending)h.inspect();openState();});
    nav.addEventListener('keydown',e=>{
        if(e.defaultPrevented||e.ctrlKey||e.altKey||e.metaKey)return;
        if(['ArrowRight','ArrowLeft'].includes(e.key)){
            e.preventDefault();const id=e.key==='ArrowRight'?'Next':'Prev';
            const key=document.getElementById('hero3Rack'+id);key.focus({preventScroll:true});key.click();
        }
    });
    action.addEventListener('click',e=>{
        if(e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
        e.preventDefault();if(!pending)h.playActive();
    });
    window.addEventListener('keydown',e=>{
        if(!window.Web1UiVersion?.isV3Desktop())return;
        if(e.defaultPrevented || e.ctrlKey||e.metaKey||e.altKey||e.target.closest('input,textarea,select,[contenteditable=true],dialog,[role=dialog]') ||
          hero.getBoundingClientRect().bottom<innerHeight*.5)return;
        if(e.key==='Escape'&&hero.dataset.heroState==='ready'){
            window.DdpRouteMorph?.cancel?.('studio-cancel');h.reset(false);openState();
        }
        if(e.code==='KeyO'&&!pending){e.preventDefault();h.inspect();openState();}
    });
    document.addEventListener('edition:calendar',cardLabels);
    window.addEventListener('pageshow',openState);
    document.addEventListener('studio:selection',e=>update(e.detail));
    document.addEventListener('ddp:hero-ready',refresh);
    window.addEventListener('pageshow',e=>{if(e.persisted)refresh();});
    refresh();
})();

/* Per-history-entry memory. Never serialize a credential, playback token, API URL or form. */
(function(){
'use strict';
const page=document.documentElement.dataset.surface;
if(!['index','filelist','bangumi'].includes(page))return;
const $=s=>document.querySelector(s);
const scroller=$('#posterGroups'),query=$('#searchInput'),modal=$('#bangumiModal'),files=$('#episodeList');
const drawer=()=>modal?.getAttribute('aria-hidden')==='false';
const idOf=a=>{try{return a?new URL(a.href,location.href).searchParams.get('id'):null;}catch(e){return null;}};
const activeCard=()=>document.activeElement.closest('.poster-item,.file-item,[data-anime-id]');
const byId=(id,q='.poster-item')=>id&&Array.from(document.querySelectorAll(q)).find(n=>String(n.dataset.animeId)===String(id));
const entry=()=>history.state?.edView?.page===page?history.state.edView:null;
let fromHistory=false,backPending=false,focused=null,saveTimer,restoreId=0,loadingPage=false;
let chosenFile=null,pendingDrawer=null,initial=entry();
window.edText=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function navigation(snapshot,push=false) {
    try {history[push?'pushState':'replaceState']({...history.state,edView:snapshot},'',location.href);return true;}
    catch(e){return false;}
}
function snapshot() {
    const a=activeCard(),fallback=entry();
    const card=drawer() ? focused : a||focused;
    const view={page,y:scrollY,pos:scroller?.scrollTop||0,q:query?.value||'',focused:query===document.activeElement,
        card:card?.dataset.animeId||fallback?.card||null,folder:card?.dataset.fileKey||null,
        shelf:window.EditionShelf?.active(),open:!$('#quickNav')?.classList.contains('collapsed')};
    if(drawer()){
        view.drawer={id:modal.dataset.animeId,title:$('#modalTitle').textContent.slice(0,500),
            season:$('#seasonTabs .active')?.dataset.seasonId||null,scroll:files.scrollTop,
            stamps:Array.from(files.querySelectorAll('details[open]'),n=>n.closest('li')?.dataset.number).filter(Boolean),
            file:idOf(document.activeElement.closest('.file-item-link'))||chosenFile||null};
        view.sub=!!fallback?.sub;
    }
    return view;
}
function save(){
    if(window.DdpRouteMorph?.isLeaving?.())return;
    if(!loadingPage&&!fromHistory&&!backPending)navigation(snapshot());
}
function later(){
    clearTimeout(saveTimer);saveTimer=setTimeout(save,180);
}
function showSearch(){
    const s=$('.app-nav__search');
    if(s){s.classList.add('is-open');s.querySelector('button')?.setAttribute('aria-expanded','true');}
}
function restoreQuery(s) {
    if(!query||!s)return;
    query.value=s.q||'';
    if(s.q||s.focused)showSearch();
}
function restorePosition(s){
    if(!s)return;
    if(scroller)scroller.scrollTop=s.pos||0;
    if(s.y||page!=='index')window.scrollTo({top:s.y||0,left:0,behavior:'instant'});
    const trigger=page==='filelist' ? Array.from(document.querySelectorAll('.file-item')).find(c=>c.dataset.fileKey===s.folder) :
        byId(s.card,page==='index'?'.continue-card[data-anime-id],.follow-card[data-anime-id],.update-card[data-anime-id],[role="button"][data-anime-id]':'.poster-item');
    if(s.focused&&!s.drawer)query?.focus({preventScroll:true});
    else if(trigger&&!drawer()){focused=trigger;trigger.focus({preventScroll:true});}
    if(s.shelf)window.EditionShelf?.select(byId(s.shelf));
    if(s.open&&$('#quickNav.collapsed'))$('#quickNavToggle').click();
}
function reopen(s) {
    if(!s?.drawer?.id||!modal||drawer())return;
    const d=s.drawer;
    const trigger=byId(d.id);
    if(page==='bangumi'&&!trigger)return;
    if(trigger){focused=trigger;trigger.focus({preventScroll:true});}
    pendingDrawer=d;fromHistory=true;
    try{window.showModal(d.id,trigger?.dataset.animeTitle||d.title);}
    finally{fromHistory=false;}
}
function afterResults(){
    const s=initial;initial=null;
    if(!s)return;
    const n=++restoreId;
    requestAnimationFrame(()=>{
        if(n!==restoreId)return;
        restorePosition(s);
        reopen(s);
    });
}
function opening(id,title) {
    chosenFile=null;
    if(!modal)return;
    modal.dataset.animeId=String(id);
    const trigger=activeCard();
    if(trigger)focused=trigger;
    if(fromHistory)return;
    pendingDrawer=null;
    const parent=snapshot();
    if(!parent.drawer)navigation(parent);
    navigation({...parent,sub:true,drawer:{id:String(id),title:String(title||'').slice(0,500),scroll:0}},!parent.drawer);
}
function closing(){
    if(fromHistory||!drawer())return false;
    save();
    if(entry()?.sub){
        if(!backPending){backPending=true;history.back();}
        return true;
    }
    return false;
}
function episodeReady(episodes,last){
    const id=modal?.dataset.animeId,d=pendingDrawer;
    if(d&&d.id===id){
        if(d.season&&$('#seasonTabs .active')?.dataset.seasonId!==d.season){
            const tab=Array.from(document.querySelectorAll('#seasonTabs button')).find(t=>t.dataset.seasonId===d.season);
            if(tab){tab.click();return;}
        }
        pendingDrawer=null;
        for(const node of episodes.querySelectorAll('details'))node.open=!!d.stamps?.includes(node.closest('li')?.dataset.number);
        const link=Array.from(episodes.querySelectorAll('.file-item-link')).find(a=>idOf(a)===d.file);
        requestAnimationFrame(()=>requestAnimationFrame(()=>{
            if(!drawer()||id!==modal.dataset.animeId||!episodes.isConnected)return;
            episodes.scrollTop=d.scroll||0;
            if(link?.isConnected){
                link.focus({preventScroll:true});
                const r=link.getBoundingClientRect(),b=episodes.getBoundingClientRect();
                if(r.bottom>b.bottom||r.top<b.top)episodes.scrollTop+=r.top-b.top-(b.height-r.height)*.5;
            }
        }));
    } else if(page==='index'){
        requestAnimationFrame(()=>{
            if(!drawer()||id!==modal.dataset.animeId)return;
            episodes.scrollTop=0;
            if(last?.isConnected){
                const a=last.getBoundingClientRect(),b=episodes.getBoundingClientRect();
                episodes.scrollTop=a.top-b.top-(b.height-a.height)/2;
            }
        });
    }
}
function fileStart(){
    initial=entry();loadingPage=true;focused=null;
    clearTimeout(saveTimer);
    restoreQuery(initial);
}
function fileReady(){
    loadingPage=false;
    afterResults();
}
function fileFailed(){loadingPage=false;initial=null;save();}
window.EditionNav={save,opening,closing,episodeReady,fileStart,fileReady,fileFailed,afterResults};
if(query)restoreQuery(initial);
if(page==='index'&&initial){
    // The initial HTML contains neither the details URL nor the work map.
    // Loading the page and receiving the first ResizeObserver tick can precede
    // both. Do not consume a remembered drawer before the library is ready.
    let expired=false;
    const ctl=new AbortController();
    const signal=ctl.signal;
    const o=new ResizeObserver(schedule);
    const timer=setTimeout(()=>{expired=true;o.disconnect();schedule();},4600);
    function dispose(){
        clearTimeout(timer);o.disconnect();ctl.abort();
    }
    function schedule(){
        if(!initial){dispose();return;}
        if(initial.drawer&&!window.edHomeDataReady)return;
        if(!expired&&initial.y&&document.documentElement.scrollHeight<innerHeight+initial.y-8)return;
        dispose();afterResults();
    }
    function cancel(){
        if(initial?.drawer&&!drawer())navigation({...initial,sub:false,drawer:null});
        initial=null;dispose();
    }
    o.observe(document.body);
    window.addEventListener('load',schedule,{once:true,signal});
    window.addEventListener('edition:home-ready',schedule,{once:true,signal});
    for(const event of ['wheel','pointerdown','keydown','pagehide'])window.addEventListener(event,cancel,{once:true,capture:true,passive:true,signal});
    if(window.edHomeDataReady)schedule();
}
document.addEventListener('focusin',e=>{
    const file=e.target.closest('.file-item-link');
    if(file&&drawer()){chosenFile=idOf(file);later();}
    const c=e.target.closest('.file-item,.poster-item,[role=button][data-anime-id]');
    if(c&&!drawer())focused=c;
});
document.addEventListener('click',e=>{
    const c=e.target.closest('.file-item,.poster-item,[role=button][data-anime-id]');
    if(c&&!drawer())focused=c;
    const f=e.target.closest('.file-item-link');
    if(f)chosenFile=idOf(f);
    if(c||f||e.target.closest('a[href]'))save();
},true);
document.addEventListener('keydown',e=>{
    if(e.altKey||e.ctrlKey||e.metaKey||e.isComposing||e.defaultPrevented||e.target.closest('.ddp-route-morph'))return;
    if(drawer()){
        if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return;
        const links=Array.from(files.querySelectorAll('a.file-item-link'));
        if(!links.length)return;
        const i=links.indexOf(document.activeElement);
        const j=(i<0 ? (e.key==='ArrowDown'?0:links.length-1) : i+(e.key==='ArrowDown'?1:-1));
        e.preventDefault();links[Math.max(0,Math.min(links.length-1,j))].focus();return;
    }
    if(!query)return;
    const node=e.target.closest('.poster-item,.file-item');
    if(!node&&e.target!==query)return;
    if(!node && e.key==='Escape' && query.value){
        e.preventDefault();e.stopPropagation();query.value='';query.dispatchEvent(new Event('input',{bubbles:true}));query.focus();return;
    }
    if(!node&&!['ArrowDown','Enter'].includes(e.key))return;
    if(node&&!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
    const cards=Array.from(document.querySelectorAll(page==='filelist'?'#fileGrid .file-item:not(:disabled)':'#posterGroups .poster-item'));
    if(!cards.length)return;
    e.preventDefault();
    if(!node){cards[0].focus();if(e.key==='Enter'&&cards.length===1)cards[0].click();return;}
    const count=getComputedStyle(node.parentElement).gridTemplateColumns.split(/\s+/).length||1;
    const delta={ArrowLeft:-1,ArrowRight:1,ArrowUp:-count,ArrowDown:count};
    const next=e.key==='Home'?0:e.key==='End'?cards.length-1:cards.indexOf(node)+delta[e.key];
    if(next<0&&e.key==='ArrowUp'){query.focus();return;}
    cards[Math.max(0,Math.min(next,cards.length-1))].focus();
},true);
if(query)query.addEventListener('input',()=>{if(!loadingPage){initial=null;focused=null;later();}});
if(files){
    files.addEventListener('scroll',later,{passive:true});
    files.addEventListener('toggle',e=>{if(e.target.tagName==='DETAILS'&&!pendingDrawer)save();},true);
}
$('#seasonTabs')?.addEventListener('click',e=>{
    if(e.target.closest('.season-tab')){chosenFile=null;save();}
});
if(scroller)scroller.addEventListener('scroll',later,{passive:true});
if(modal)window.addEventListener('popstate',()=>{
    backPending=false;
    const s=entry();
    if(drawer()&&!s?.drawer){
        fromHistory=true;
        try{window.closeModal();}finally{fromHistory=false;}
    }else if(s?.drawer&&!drawer()){restorePosition(s);reopen(s);}
});
window.addEventListener('edition:will-project',save);
window.addEventListener('pagehide',()=>{clearTimeout(saveTimer);save();});
window.addEventListener('pageshow',e=>{if(e.persisted){backPending=false;if(files&&entry()?.drawer?.file&&!drawer())reopen(entry());}});
})();

/* Roving focus, a real title preview and paging without reordering the user's list. */
(function(){
'use strict';
const html=document.documentElement;
const b=html.dataset.edition==='b', surface=html.dataset.surface;
const $=s=>document.querySelector(s);
const icon=(name)=>'<i class="fa-solid fa-'+name+'" aria-hidden="true"></i>';
if(!['filelist','bangumi'].includes(surface))return;
const navigation=$('.library-nav__rail');
if(navigation){
    const home=navigation.querySelector('.library-nav__home');
    const edges=()=>{
        const travelling=navigation.scrollWidth-navigation.clientWidth;
        navigation.toggleAttribute('data-more-left',navigation.scrollLeft>3);
        navigation.toggleAttribute('data-more-right',navigation.scrollLeft<travelling-3);
    };
    navigation.addEventListener('scroll',edges,{passive:true});
    const offsets=()=>{
        if(!home)return 0;
        const pinned=getComputedStyle(home).position==='sticky';
        home.classList.toggle('ed-pinned',pinned);
        const pad=pinned?home.offsetWidth+35:7;
        navigation.style.setProperty('--ed-pinned',pad+'px');
        return pad;
    };
    const reveal=node=>{
        if(!node||node===home)return;
        const pad=offsets();
        const a=navigation.getBoundingClientRect(),r=node.getBoundingClientRect();
        const left=r.left-a.left-pad,right=r.right-a.right+14;
        const delta=left<0?left:right>0?right:0;
        if(delta)navigation.scrollBy({left:delta,behavior:'instant'});
    };
    const align=()=>reveal(navigation.querySelector(':focus,.is-active'));
    offsets();
    window.addEventListener('load',()=>requestAnimationFrame(align),{once:true});
    navigation.addEventListener('focusin',e=>{
        if(!e.target.matches('a'))return;
        requestAnimationFrame(()=>{if(e.target===document.activeElement)reveal(e.target);});
    });
    new ResizeObserver(()=>{offsets();align();edges();}).observe(navigation);
}
if(surface==='filelist'){
    const overline=$('.shelf__header .page-heading__eyebrow');
    if(overline&&overline.textContent.trim()===$('#pageTitle')?.textContent.trim())overline.hidden=true;
}
const list=$('#posterGroups'), files=$('#fileGrid'), search=$('#searchInput'), desk=window.Web1UiVersion?.isV3Desktop();
if(search){
    search.type='search';
    search.setAttribute('aria-label',files?'搜索文件':'搜索番剧标题、拼音或首字母');
    search.setAttribute('enterkeyhint','search');
}
const q=$('#quickNav'),jump=$('#quickNavToggle');
if(q&&jump){
    if(desk&&list){
        const wrap=q.parentElement;
        $('.shelf__header').append(wrap);
        wrap.prepend(jump);
        wrap.addEventListener('keydown',e=>{
            if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
            if(jump.disabled)return;
            e.preventDefault();
            if(q.classList.contains('collapsed'))jump.click();
            const links=Array.from(q.querySelectorAll('a'));
            const i=links.indexOf(document.activeElement),len=links.length;
            const next=e.key==='Home'?0:e.key==='End'?len-1:e.key==='ArrowUp'?(i<=0?len-1:i-1):(i+1)%len;
            links[next]?.focus();
        });
        const leave=()=>{if(!q.classList.contains('collapsed'))jump.click();};
        document.addEventListener('pointerdown',e=>{if(!wrap.contains(e.target))leave();},true);
        document.addEventListener('focusin',e=>{if(!wrap.contains(e.target))leave();});
        const labels=()=>{
            if(!q.childElementCount)leave();
            jump.disabled=!q.childElementCount;
        };
        new MutationObserver(labels).observe(q,{childList:true});
        labels();
    }
    q.setAttribute('aria-label','按分组跳转');
    jump.setAttribute('aria-controls','quickNav');
    jump.setAttribute('title','分组索引');
    jump.insertAdjacentHTML('beforeend','<span>索引</span>');
    jump.addEventListener('click',()=>{
        const closed=q.classList.contains('collapsed');
        q.toggleAttribute('inert',!closed);
    },true);
    q.toggleAttribute('inert',q.classList.contains('collapsed'));
    q.addEventListener('click',e=>{
        const a=e.target.closest('a');
        if(!a)return;
        const card=document.getElementById(a.hash.slice(1))?.querySelector('.poster-item');
        if(card){
            e.preventDefault();
            if(!q.classList.contains('collapsed'))jump.click();
            const sameGroup=Array.from(card.parentElement.querySelectorAll('.poster-item')).find(c=>c.dataset.sourceGroup===a.textContent.trim());
            const target=sameGroup||card;
            const container=target.closest('#posterGroups'),group=target.closest('.poster-group');
            if(desk){
                // Limit the jump to the grid. scrollIntoView on a section also
                // scrolls the fixed-height app shell, pushing the toolbar out.
                const top=group.offsetTop;
                container.scrollTo({top,behavior:'instant'});
                const bottom=target.getBoundingClientRect().bottom-container.getBoundingClientRect().bottom;
                if(bottom>0)container.scrollBy({top:bottom+12,behavior:'instant'});
            }else{
                group.scrollIntoView({behavior:'instant',block:'start'});
                if(target.getBoundingClientRect().bottom>innerHeight)target.scrollIntoView({block:'nearest',behavior:'instant'});
            }
            target.focus({preventScroll:true});
            window.EditionShelf?.select(target);
        }
    });
    document.addEventListener('keydown',e=>{
        if(e.key==='Escape'&&!q.classList.contains('collapsed')&&$('#bangumiModal')?.getAttribute('aria-hidden')!=='false'){
            jump.click();jump.focus({preventScroll:true});
        }
    });
}
if(files){
    const layout=document.createElement('div');layout.className='ed-switch';layout.setAttribute('role','group');layout.setAttribute('aria-label','文件排列');
    layout.innerHTML='<button type="button" data-layout="posters" title="缩略图" aria-label="缩略图">'+icon('table-cells-large')+'</button>'+
        '<button type="button" data-layout="rows" title="列表" aria-label="列表">'+icon('list')+'</button>';
    const target=$('#fileSummary');
    if(!target)return;
    target.after(layout);
    const key='dandanplay-web1-layout-'+html.dataset.edition;
    let initial=b?'rows':'posters';
    const apply=value=>{
        files.dataset.layout=value;
        for(const k of layout.querySelectorAll('button'))k.setAttribute('aria-pressed',String(k.dataset.layout===value));
    };
    try{initial=localStorage.getItem(key)||initial;}catch(e){}
    apply(initial==='posters'?'posters':'rows');
    layout.addEventListener('click',e=>{
        const n=e.target.closest('button')?.dataset.layout;
        if(n){apply(n);try{localStorage.setItem(key,n);}catch(err){}}
    });
    return;
}
if(!list||!desk)return;
const rail=$('.library-archive-rail');
const info=document.createElement('div');info.className='ed-loupe';
info.innerHTML='<div class="ed-face"><img alt="" decoding="async"><div class="ed-missing" hidden>'+icon('film')+' 未提供封面</div></div>'+
    '<div class="ed-caption"><small></small><strong></strong><p></p></div>'+
    '<div class="ed-actions"><button type="button" id="edEpisodes">'+icon('list-ul')+' 选集</button>'+
    (b?'<a id="edBrowse" title="将本页全部结果按顺序放入三维唱片架">'+icon('compact-disc')+' 唱片架</a>':'')+'</div>';
const pos=document.createElement('div');pos.className='ed-pos';
pos.innerHTML='<button type="button" title="上一页" aria-label="上一页" id="edPrev">'+icon('angle-up')+'</button>'+
    '<button type="button" title="下一页" aria-label="下一页" id="edNext">'+icon('angle-down')+'</button>';
const stack=document.createElement('div');stack.className='ed-label';
while(rail.firstChild)stack.append(rail.firstChild);
stack.append(pos);
rail.append(stack,info);
rail.setAttribute('aria-live','off');rail.setAttribute('aria-label','当前作品');
const photo=rail.querySelector('img'),link=$('#edBrowse'),pages=Array.from(pos.children);
let current=null,timer=0,after=0,pinnedAt=null,hovered=null,frame=0,shown=null;
function imageStatus(){
    const hasArt=photo.hasAttribute('src');
    const pending=hasArt&&!photo.complete;
    photo.hidden=pending||!hasArt||!photo.naturalWidth;
    photo.parentElement.toggleAttribute('data-waiting',pending);
    $('.ed-missing').hidden=!current||pending||!photo.hidden;
}
photo.addEventListener('error',imageStatus);
photo.addEventListener('load',imageStatus);
const l=()=>list.querySelectorAll('.poster-group');
function updateButtons(group) {
    const d=group?.dataset;
    pages[0].disabled=!group?.previousElementSibling;
    pages[1].disabled=!group?.nextElementSibling;
    $('#edEpisodes').disabled=!group;
    if(group===shown&&group)return;
    shown=group;
    $('#libraryRailNumber').textContent=d?.focusNumber||'—';
    $('#libraryRailTitle').textContent=d?.focusTitle||'媒体库';
    $('#libraryRailMeta').textContent=(d?.focusMeta||'').replace(/^第\s*\d+\s*(?=\/)/,'');
}
function paint(card) {
    clearTimeout(timer);
    if(!card?.isConnected){
        current?.removeAttribute('data-inspecting');
        current=pinnedAt=null;
        updateButtons(null);
        link?.removeAttribute('href');
        photo.removeAttribute('src');imageStatus();
        for(const el of rail.querySelectorAll('.ed-caption>*'))el.textContent=el.title='';
        $('#edEpisodes').setAttribute('aria-label','选集');
        return;
    }
    if(card===current)return;
    current?.removeAttribute('data-inspecting');current=card;
    current.dataset.inspecting='true';
    const summary=card.dataset;
    const [done,all]=summary.watch.split('/');
    const files=summary.local, rating=summary.edRating;
    const img=card.querySelector('img'),src=img?.dataset.src||img?.currentSrc||'';
    if(src&&photo.getAttribute('src')!==src){
        photo.hidden=true;
        photo.src=src;
    }
    if(!src)photo.removeAttribute('src');
    // A second work may intentionally share the failed URL. No new
    // error event will follow in that case. Inspect the decoder now.
    imageStatus();
    const name=summary.animeTitle||'未命名作品';
    $('.ed-caption small').textContent=[summary.sourceGroup,Number(rating)?'★ '+rating:''].filter(Boolean).join('    /    ');
    const title=$('.ed-caption strong');title.textContent=title.title=name;
    $('.ed-caption p').textContent=[all!=='0'?('已看 '+done+' / '+all+' 话'):done!=='0'?('已看 '+done+' 话'):'',files!==''?'本地 '+files+' 个文件':''].filter(Boolean).join('   ·   ');
    $('#edEpisodes').setAttribute('aria-label','选择 '+name+' 的分集');
    if(link)link.href='index.html?deck='+encodeURIComponent(summary.animeId);
    updateButtons(card.closest('.poster-group'));
}
function select(card) {
    if(!card?.isConnected)return;
    cancelAnimationFrame(frame);
    pinnedAt=list.scrollTop;
    paint(card);
    // Native focus may scroll the grid just after the focusin event.
    frame=requestAnimationFrame(()=>{if(card===current)pinnedAt=list.scrollTop;});
}
function inView(){
    const groups=l();if(!groups.length){paint(null);return;}
    // A newly visible row translates up from below. Its animated paint
    // overflows scrollHeight temporarily. Use the last spread's layout box.
    const last=groups[groups.length-1];
    const top=list.scrollTop,height=list.clientHeight,max=last.offsetTop+last.offsetHeight-height;
    if(current?.isConnected&&pinnedAt!=null&&Math.abs(top-pinnedAt)<2)return;
    pinnedAt=null;
    const y=top+Math.min(96,height*.18);
    let found=groups[0];
    if(max>2&&top>=max-2)found=groups[groups.length-1];
    else for(const group of groups){if(group.offsetTop<=y)found=group;else break;}
    const bounds=list.getBoundingClientRect();
    const visible=card=>{
        const r=card.getBoundingClientRect();
        return Math.min(r.bottom,bounds.bottom)-Math.max(r.top,bounds.top)>Math.min(r.height*.5,height*.5);
    };
    if(current&&found.contains(current)&&visible(current))return;
    const cards=Array.from(found.querySelectorAll('.poster-item'));
    paint(cards.find(visible)||cards[0]);
}
function page(n) {
    if(after)inView();
    const target=current?.closest('.poster-group')?.[n===1?'nextElementSibling':'previousElementSibling'];
    if(!target)return;
    list.scrollTo({top:target.offsetTop,behavior:'instant'});
    select(target.querySelector('.poster-item'));
}
// Measure one full spread. The old fixed 580px placeholder caused the
// scroll range to move underneath the thumb on tall and narrow windows.
let exemplar=null;
const sizing=new ResizeObserver(([sample])=>{
    if(!sample||sample.target!==exemplar||!sample.contentRect.height)return;
    const h=sample.contentRect.height+'px';
    if(list.style.getPropertyValue('--ed-spread')!==h)list.style.setProperty('--ed-spread',h);
});
function observeSpread(){
    const first=list.firstElementChild;
    if(exemplar===first)return;
    sizing.disconnect();exemplar=first;
    if(first?.querySelector('.poster-item:nth-child(12)'))sizing.observe(first);
}
observeSpread();
const mo=new MutationObserver(()=>{
    observeSpread();
    if(current?.isConnected){
        shown=null;
        updateButtons(current.closest('.poster-group'));
    }
    clearTimeout(timer);hovered=null;
    if(!current?.isConnected)paint(list.querySelector('.poster-item'));
    requestAnimationFrame(inView);
});
mo.observe(list,{childList:true});
list.addEventListener('scroll',()=>{
    clearTimeout(after);clearTimeout(timer);hovered=null;
    after=setTimeout(()=>{after=0;inView();},105);
},{passive:true});
list.addEventListener('focusin',e=>select(e.target.closest('.poster-item')));
list.addEventListener('pointermove',e=>{
    if(e.pointerType==='touch')return;
    const c=e.target.closest('.poster-item');
    // The first actual pointermove can have a zero movement vector on
    // entering a window. Crossing other titles en route to the sidebar
    // should not activate them until the pointer rests on one cover.
    if(hovered===c&&(current===c||Math.abs(e.movementX)+Math.abs(e.movementY)<3))return;
    clearTimeout(timer);hovered=c;
    if(c)timer=setTimeout(()=>select(c),118);
});
list.addEventListener('pointerleave',()=>{clearTimeout(timer);hovered=null;});
list.addEventListener('pointerdown',e=>{
    const c=e.target.closest('.poster-item');
    if(c){select(c);if(e.pointerType==='mouse')c.focus({preventScroll:true});}
},true);
pages[0].addEventListener('click',()=>page(-1));
pages[1].addEventListener('click',()=>page(1));
list.addEventListener('keydown',e=>{
    if(!['PageDown','PageUp'].includes(e.key)||e.metaKey||e.altKey||e.ctrlKey)return;
    e.preventDefault();page(e.key==='PageDown'?1:-1);current?.focus({preventScroll:true});
});
$('#edEpisodes').addEventListener('click',()=>{if(current?.isConnected)current.click();});
if(link)link.addEventListener('click',()=>{
    if(!current?.isConnected)return;
    const ids=Array.from(list.querySelectorAll('.poster-item'),c=>c.dataset.animeId);
    const i=current.dataset.animeId;
    const key=Date.now().toString(36);
    const prefix='web1-rhine-order:';
    try{
        const keys=Object.keys(sessionStorage).filter(k=>k.startsWith(prefix)).sort();
        while(keys.length>7)sessionStorage.removeItem(keys.shift());
        sessionStorage.setItem(prefix+key,JSON.stringify({id:i,ids:[...new Set(ids)]}));
        link.href='index.html?deck='+encodeURIComponent(i)+'&order='+key;
    }catch(e){}
    window.EditionNav?.save();
});
function refresh(){
    const card=current;
    if(!card?.isConnected){inView();return;}
    shown=null;current=null;paint(card);
}
window.EditionShelf={ownsRail:true,refresh,active:()=>current?.isConnected?current.dataset.animeId:null,select};
inView();
})();



/* Preserve the lower shelf, its per-day page, a selected card and the user's editable focus. */
(function(){
'use strict';
const html=document.documentElement;
if(html.dataset.surface!=='index')return;
const $=s=>document.querySelector(s);
const list=$('.idx-body');
if(!list)return;
const status=document.getElementById('hero3Status');
if(status){
    const tools=document.createElement('div');
    tools.className='ed-home-restore';
    tools.innerHTML='<button type="button" class="ed-retry">重新读取</button><a href="#mediaSection">全部分区</a>';
    tools.querySelector('.ed-retry').onclick=()=>document.getElementById('homeRetryBtn')?.click();
    status.append(tools);
}
let ticket=0,restoreTimer,saveTimer,restoreSource=history.state?.homeShelves,focusTarget;
const extras=document.createElement('div');
extras.id='edExtras';
if($('#mediaSection')){
    const sections=Array.from(list.querySelectorAll('#mediaSection ~ .idx-section'));
    for(const section of sections)extras.append(section);
    if(sections.length){
        list.append(extras);
        const title=$('#mediaSection .sec-hd--routes-v3');
        if(title)title.insertAdjacentHTML('beforeend','<a class="sec-hd__more" href="#edExtras"><i class="fas fa-chevron-down"></i> 文件夹与工具</a>');
    }
}
const cycle=()=>++ticket;
window.EditionHome={ticket:cycle,valid:value=>value===ticket};
function memory(){
    let s=focusTarget;
    const active=document.activeElement;
    if(list.contains(active)&&active!==document.body){
        const o=active.closest('.ed-resume')?.querySelector('a[data-anime-id]')||active.closest('a[data-anime-id]');
        if(active.matches('#luSection .rail-dots__dot'))s={tab:Array.from(list.querySelectorAll('#luSection .rail-dots__dot')).indexOf(active)};
        else if(o)s={key:o.dataset.animeId,block:o.closest('.idx-section')?.id,play:active.matches('.ed-direct')};
    }
    const rail=$('#luGrid'),w=rail.clientWidth;
    const pages=[...list.querySelectorAll('.schedule-day[data-page-index]')].map(d=>{
        const card=d.querySelector('a[data-anime-id]:not([hidden])');
        return [d.dataset.groupKey,card?.dataset.animeId];
    });
    return {s,y:scrollY,weekPage:Math.round(rail.scrollLeft/(w||1)),pages};
}
function stash(){
    if(restoreSource||window.DdpRouteMorph?.isLeaving?.())return;
    try{history.replaceState({...history.state,homeShelves:memory()},'',location.href);}catch(e){}
}
function saveSoon(){
    clearTimeout(saveTimer);saveTimer=setTimeout(stash,180);
}
function stopRestore(){restoreSource=null;clearTimeout(restoreTimer);observer.disconnect();}
function restore(){
    const r=restoreSource;
    if(!r)return;
    const rail=$('#luGrid'),days=Array.from(rail.querySelectorAll('.schedule-day'));
    for(const [group,first] of r.pages||[]){
        const d=days.find(d=>d.dataset.groupKey===group);
        const c=d&&Array.from(d.querySelectorAll('[data-anime-id]')).find(c=>c.dataset.animeId===first);
        if(c?.hidden&&d.__revealScheduleCard)d.__revealScheduleCard(c);
    }
    if(r.weekPage&&rail.clientWidth>0)rail.scrollTo({left:rail.clientWidth*r.weekPage,behavior:'instant'});
    const group=r.s?.block&&document.getElementById(r.s.block);
    const candidate=group&&Array.from(group.querySelectorAll('a[data-anime-id]')).find(n=>n.dataset.animeId===r.s.key);
    const target=r.s?.tab!=null ? list.querySelectorAll('#luSection .rail-dots__dot')[r.s.tab] : r.s?.play ? candidate?.closest('.ed-resume')?.querySelector('.ed-direct') : candidate;
    if(candidate?.hidden)candidate.closest('.schedule-day')?.__revealScheduleCard?.(candidate);
    if(r.y>0&&document.documentElement.scrollHeight>innerHeight)scrollTo({top:r.y,behavior:'instant'});
    if(target){
        focusTarget=r.s;
        const modal=$('#bangumiModal');
        if(modal?.getAttribute('aria-hidden')!=='false')target.focus({preventScroll:true});
    }
    if((!r.s||target)&&(!r.weekPage||rail.children.length>1)&&Math.abs(scrollY-r.y)<3){
        clearTimeout(restoreTimer);restoreTimer=setTimeout(stopRestore,700);
    }
}
const observer=new MutationObserver(()=>{clearTimeout(restoreTimer);restoreTimer=setTimeout(restore,70);});
if(restoreSource&&(restoreSource.y||restoreSource.s||restoreSource.weekPage)){
    observer.observe(list,{childList:true,subtree:true});setTimeout(restore,70);setTimeout(stopRestore,5400);
    for(const e of ['pointerdown','wheel','keydown'])window.addEventListener(e,stopRestore,{once:true,passive:true,capture:true});
}else stopRestore();
list.addEventListener('click',e=>{
    const card=e.target.closest('.ed-resume')?.querySelector('a[data-anime-id]')||e.target.closest('a[data-anime-id]');
    if(e.target.matches('#luSection .rail-dots__dot'))focusTarget={tab:Array.from(list.querySelectorAll('#luSection .rail-dots__dot')).indexOf(e.target)};
    else if(card)focusTarget={key:card.dataset.animeId,block:card.closest('.idx-section')?.id,play:!!e.target.closest('.ed-direct')};
    if(card||e.target.closest('a'))stash();else saveSoon();
},true);
list.addEventListener('keydown',e=>{
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)||e.altKey||e.ctrlKey||e.metaKey||e.isComposing||e.defaultPrevented)return;
    const grid=e.target.closest('#cwGrid,#lfGrid');
    if(!grid||!Web1UiVersion.isV3Desktop())return;
    const cards=Array.from(grid.querySelectorAll('a[data-anime-id]'));
    const current=e.target.closest('.ed-resume')?.querySelector('a')||e.target.closest('a');
    const n=getComputedStyle(grid).gridTemplateColumns.split(/\s+/).length;
    const offset={ArrowRight:1,ArrowLeft:-1,ArrowDown:n,ArrowUp:-n}[e.key];
    const next=cards[cards.indexOf(current)+offset];if(!next)return;
    e.preventDefault();
    if(e.target.matches('.ed-direct'))next.closest('.ed-resume')?.querySelector('.ed-direct')?.focus();else next.focus();
});
$('#luGrid')?.addEventListener('scroll',saveSoon,{passive:true});
document.addEventListener('keydown',e=>{if(e.key==='Escape')cycle();});
window.addEventListener('edition:will-project',stash);
window.addEventListener('pagehide',()=>{cycle();clearTimeout(saveTimer);stash();});
window.addEventListener('pageshow',e=>{if(e.persisted)list.querySelectorAll('.ed-direct[aria-busy]').forEach(c=>c.removeAttribute('aria-busy'));});
window.addEventListener('popstate',()=>{
    if($('#bangumiModal')?.getAttribute('aria-hidden')==='false'||!focusTarget?.block)return;
    const s=focusTarget,area=document.getElementById(s.block);
    const c=area&&Array.from(area.querySelectorAll('a[data-anime-id]')).find(n=>n.dataset.animeId===s.key);
    if(c&&!c.hidden&&document.activeElement===document.body)c.focus({preventScroll:true});
});
})();

/* Native horizontal scroll outside the explicit week/archive command. Commit
   the logical position synchronously so history can leave at any frame. */
(function(){
'use strict';
if(document.documentElement.dataset.surface!=='index')return;
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let current=null;
function settle(){
    const s=current;
    if(!s)return;
    current=null;
    s.animations.forEach(a=>a.cancel());
    s.rail.style.scrollSnapType=s.snap;
    s.rail.removeEventListener('wheel',settle);
    s.rail.removeEventListener('pointerdown',settle);
    s.rail.removeEventListener('focusin',settle);
}
function show(rail,page){
    const pages=Array.from(rail.children).filter(c=>c.hasAttribute('data-timeline-page'));
    if(!pages[page])return false;
    const first=pages[0];
    // Sample its actual position, including any interrupted presentation.
    const before=first.getBoundingClientRect().left;
    settle();
    const snap=rail.style.scrollSnapType;
    rail.style.scrollSnapType='none';
    rail.scrollTo({left:pages[page].offsetLeft-first.offsetLeft,behavior:'instant'});
    const delta=before-first.getBoundingClientRect().left;
    if(Math.abs(delta)<1||reduced.matches||!first.animate){
        rail.style.scrollSnapType=snap;
        return true;
    }
    const timing={duration:Math.max(160,Math.min(380,185+195*Math.sqrt(Math.abs(delta)/Math.max(1,rail.clientWidth)))),
        easing:'cubic-bezier(.26,.64,.24,1)'};
    const animations=pages.map(el=>el.animate([{transform:'translate3d('+delta+'px,0,0)'},{transform:'translate3d(0,0,0)'}],timing));
    const s=current={rail,animations,snap};
    Promise.all(animations.map(a=>a.finished)).then(()=>{if(current===s)settle();},()=>{if(current===s)settle();});
    rail.addEventListener('wheel',settle,{passive:true});
    rail.addEventListener('pointerdown',settle,{passive:true});
    rail.addEventListener('focusin',settle);
    return true;
}
reduced.addEventListener('change',settle);
window.addEventListener('pagehide',settle);
window.addEventListener('resize',settle,{passive:true});
window.EditionWeek={show};
})();



/* A clear viewing area. Transport and media events stay with the shipped player. */
(function(){
'use strict';
if(document.documentElement.dataset.surface!=='video')return;
const $=s=>document.querySelector(s),body=document.body,sidebar=$('#edWatchSidebar');
const info=$('#edWatchInfo'),help=$('#edWatchHelp'),theatre=$('#edCinema');
const keys=$('.ed-watch-actions'),disc=$('.ed-record i'),host=$('#dplayer');
if(!info||!help||!sidebar||!theatre||!host)return;
const compact=matchMedia('(max-width:1000px)');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
for(const node of document.querySelectorAll('.video-console-title,.video-console-episode,.app-nav__breadcrumb span')){
    if(!node.title)node.title=node.textContent.trim();
}
// Reconcile the original sidebar inputs with the same values used by the renderer.
const settings=$('#danmakuSettingsPanel');
function reflectPanel(){
    if(!settings)return;
    let values={};
    try{values=JSON.parse(localStorage.getItem('danmakuSettings')||'{}')||{};}catch(e){}
    for(const control of settings.querySelectorAll('input[id],select[id]')){
        const name=control.id.slice('danmaku'.length);
        const key=name.slice(0,1).toLowerCase()+name.slice(1),saved=values[key];
        if(saved!==undefined){
            if(control.type==='checkbox')control.checked=saved===true;
            else if(control.tagName==='SELECT'){
                const item=Array.from(control.options).find(o=>o.value===saved);
                control.selectedIndex=item?.index??0;
            }else control.value=String(saved);
        }
        if(control.type==='range'){
            const tag=document.getElementById(control.id+'Value');
            if(tag)tag.textContent=key==='opacity'?Math.round(Number(control.value)*100):control.value;
        }
    }
}
reflectPanel();
settings?.addEventListener('input',e=>{
    if(e.target.id==='danmakuOpacity')$('#danmakuOpacityValue').textContent=Math.round(+e.target.value*100);
});
$('#resetDanmakuBtn')?.addEventListener('click',()=>queueMicrotask(()=>{
    const family=$('#danmakuFontFamily');
    if(family&&family.selectedIndex<0)family.selectedIndex=0;
    reflectPanel();
}));
window.addEventListener('load',()=>{
    for(const a of sidebar.querySelectorAll('.episode-nav-button')){
        const title=a.querySelector('strong').textContent.trim();
        const file=a.querySelector('small').textContent.trim();
        a.title=title+' · '+file;
        a.setAttribute('aria-label',(a.id==='prevEpisodeBtn'?'上一集':'下一集')+' '+a.title);
    }
},{once:true});
function expand(open){
    open=!!open&&!compact.matches;
    body.classList.toggle('ed-cinema',open);
    theatre.querySelector('span').textContent=open?'还原':'宽屏';
    theatre.querySelector('i').className='fas fa-'+(open?'compress':'expand');
    theatre.title=open?'显示侧栏':'收起侧栏';
    theatre.setAttribute('aria-pressed',String(open));
    sidebar.inert=open;
    requestAnimationFrame(()=>window.dispatchEvent(new Event('resize')));
}
function onCompact(){if(compact.matches)expand(false);}
compact.addEventListener('change',onCompact);
theatre.addEventListener('click',()=>expand(!body.classList.contains('ed-cinema')));
keys.addEventListener('keydown',e=>{
    if(e.key==='Enter'||e.key===' ')e.stopPropagation();
});
document.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||e.defaultPrevented||e.isComposing||document.fullscreenElement||$('dialog[open],.dplayer-fulled,.dplayer-fulled-web,.dplayer-setting-box-open'))return;
    if(info.open){info.open=false;info.querySelector('summary').focus();return;}
    if(body.classList.contains('ed-cinema'))expand(false);
});
document.addEventListener('pointerdown',e=>{if(info.open&&!info.contains(e.target))info.open=false;},{passive:true});
info.addEventListener('focusout',e=>{if(e.relatedTarget&&!info.contains(e.relatedTarget))info.open=false;});
info.addEventListener('toggle',()=>{
    if(!info.open)return;
    const area=info.getBoundingClientRect();
    const room=innerHeight-area.bottom;
    info.classList.toggle('ed-above',room<140&&area.top>210);
    const content=$('.video-console-readout');
    if(content)content.style.setProperty('--ed-info-x',Math.max(0,12-(area.right-Math.min(innerWidth-36,364)))+'px');
});
help.addEventListener('click',()=>{
    const source=$('.dplayer-shortcuts-setting,.dplayer-shortcuts-menu');
    if(!source)return;
    const dialog=$('.dplayer-shortcuts-dialog');
    dialog?.addEventListener('close',()=>help.focus({preventScroll:true}),{once:true});
    source.click();
});
function reconcile(n){
    const player=host.querySelector('video');if(!player)return;
    const url=player.poster;
    if(url&&disc&&!disc.style.backgroundImage){
        try{disc.style.backgroundImage='url('+JSON.stringify(url)+')';}catch(e){}
    }
    help.disabled=!$('.dplayer-shortcuts-setting,.dplayer-shortcuts-menu');
    body.classList.toggle('ed-spinning',!player.paused&&!player.ended&&!player.error&&player.readyState>2&&!document.hidden&&!reduced.matches);
}
for(const e of ['play','playing','pause','waiting','loadedmetadata','loadeddata','canplay','emptied','ended','error']){
    host.addEventListener(e,reconcile,true);
}
document.addEventListener('edition:player',reconcile);
document.addEventListener('visibilitychange',reconcile);
window.addEventListener('pageshow',reconcile);
reduced.addEventListener('change',reconcile);
reconcile();
const headers=Array.from(sidebar.querySelectorAll('.compact-card-header[aria-controls]'));
for(const h of headers){
    const panel=document.getElementById(h.getAttribute('aria-controls'));
    if(!panel)continue;
    const list=panel.querySelectorAll('.list-group-item');
    if(list.length){
        for(const item of list){item.title=item.textContent.trim().replace(/\s+/g,' ');}
        const count=document.createElement('span');
        count.className='ed-queue-count';count.textContent=String(list.length);
        h.querySelector('.current-item-info').appendChild(count);
    }
    h.addEventListener('click',()=>requestAnimationFrame(()=>{
        if(!panel.classList.contains('active'))return;
        const chosen=panel.querySelector('.list-group-item.active');
        const place=()=>{
            if(!panel.classList.contains('active'))return;
            if(chosen&&panel.clientHeight)panel.scrollTop=Math.max(0,chosen.getBoundingClientRect().top-panel.getBoundingClientRect().top+panel.scrollTop-(panel.clientHeight-chosen.offsetHeight)/2);
            const box=h.getBoundingClientRect(),rail=sidebar.getBoundingClientRect();
            if(!compact.matches&&(box.top<rail.top||box.bottom+100>rail.bottom)){
                sidebar.scrollBy({top:box.top-rail.top-4,behavior:'instant'});
            }else if(compact.matches&&box.bottom+110>innerHeight){
                h.scrollIntoView({block:'center',behavior:reduced.matches?'instant':'smooth'});
            }
        };
        if(reduced.matches)place();
        else{
            panel.getAnimations().length?Promise.allSettled(panel.getAnimations().map(a=>a.finished)).then(place):place();
        }
    }));
}
sidebar.addEventListener('keydown',e=>{
    const a=e.target.closest('.compact-card-header,.sidebar-panel-content .list-group-item');
    if(!a||e.defaultPrevented||e.isComposing||e.ctrlKey||e.altKey||e.metaKey)return;
    const h=a.classList.contains('compact-card-header')?a:a.closest('.compact-card').querySelector('.compact-card-header');
    if(e.key==='Escape'&&h.getAttribute('aria-expanded')==='true'){
        e.preventDefault();h.click();h.focus();return;
    }
    if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return;
    const list=Array.from(sidebar.querySelectorAll('.compact-card-header,.sidebar-panel-content.active .list-group-item'));
    const n=e.key==='Home'?0:e.key==='End'?list.length-1:list.indexOf(a)+(e.key==='ArrowDown'?1:-1);
    e.preventDefault();e.stopPropagation();list[Math.max(0,Math.min(n,list.length-1))]?.focus();
});
})();


/* Keyboard access for actual DPlayer controls. Keep audio, subtitle, comment,
 * volume and setting state in DPlayer and Web1's existing adapters. */
(function(){
'use strict';
if(document.documentElement.dataset.surface!=='video')return;
const bound=new WeakSet();
document.addEventListener('edition:player',event=>bind(event.detail));
function bind(dp){
    const host=dp?.container,video=dp?.video;
    if(!host||!video||bound.has(dp))return;
    bound.add(dp);
    const $=s=>host.querySelector(s),all=s=>Array.from(host.querySelectorAll(s));
    const gear=$('.dplayer-setting-icon'),box=$('.dplayer-setting-box'),bar=$('.dplayer-bar-wrap');
    const controller=$('.dplayer-controller'),sound=$('.dplayer-volume-icon');
    if(!box||!controller||!gear)return;
    const menu=$('.dplayer-setting-origin-panel'),rates=$('.dplayer-setting-speed-panel');
    const speed=$('.dplayer-setting-speed'),opacity=$('.dplayer-setting-danmaku');
    const camera=$('.dplayer-camera-icon');
    const compose=$('.dplayer-comment-icon'),input=$('.dplayer-comment-input');
    const palette=$('.dplayer-comment-setting-icon'),colours=$('.dplayer-comment-setting-box');
    const scope=new AbortController(),on=(el,key,cb,capture=false)=>el?.addEventListener(key,cb,{capture,signal:scope.signal});
    const attr=(el,key,value)=>{
        if(el&&el.getAttribute(key)!==String(value))el.setAttribute(key,String(value));
    };
    const label=(el,text)=>attr(el,'aria-label',text);
    const active=()=>document.activeElement;
    const focus=el=>el?.isConnected&&el.focus({preventScroll:true});
    const expanded=()=>box.classList.contains('dplayer-setting-box-open');
    const speeds=()=>expanded()&&box.classList.contains('dplayer-setting-box-speed');
    const writing=()=>controller.classList.contains('dplayer-controller-comment');
    const choosing=()=>colours?.classList.contains('dplayer-comment-setting-open');
    const toggleClass=':is(.dplayer-setting-loop,.dplayer-setting-showdan,.dplayer-setting-danunlimit)';
    const isButton='button,[role=button],[role=switch],[role=radio]';
    const stop=e=>{e.stopPropagation();e.preventDefault();};
    let keyboard=false;
    function awake(){
        keyboard=true;
        if(host.classList.contains('dplayer-hide-controller'))dp.controller.show();
    }
    function returnGear(){
        dp.setting.hide();
        focus(gear);
    }
    function abandon(){
        dp.comment?.hide();
        update();focus(compose);
    }
    function choices(parent){
        return Array.from(parent.querySelectorAll('[tabindex="0"],button:not([tabindex="-1"])')).filter(n=>
            !n.disabled&&!n.closest('[inert],[hidden]')&&n.getClientRects().length&&getComputedStyle(n).visibility!=='hidden');
    }
    function firstSetting(){
        const first=choices(menu)[0];
        if(first)focus(first);
        else focus(gear);
    }
    function frameMenu(){
        // Shift+Tab from the episode list can leave only a thin strip of video
        // visible below the fixed header. Keep the dropdown and its key in view.
        if(document.fullscreenElement||host.classList.contains('dplayer-fulled-web'))return;
        const bounds=host.getBoundingClientRect();
        const top=Math.max(document.querySelector('.app-nav')?.getBoundingClientRect().bottom||0,0);
        const room=Math.min(bounds.height,362);
        if(bounds.bottom>innerHeight||bounds.bottom-top<room){
            host.scrollIntoView({block:bounds.height<innerHeight-top-24?'center':'end',inline:'nearest',behavior:'instant'});
        }
    }
    on(gear,'click',frameMenu,true);
    on(compose,'click',frameMenu,true);
    function enterGear(){
        awake();
        if(!expanded()){
            // Clear stale speed CSS left during the upstream 300ms closing fade.
            box.classList.remove('dplayer-setting-box-narrow','dplayer-setting-box-speed');
            gear.click();
        }
        update();
        // The native audio adapter updates its tabIndex on the next mutation.
        queueMicrotask(()=>{if(expanded()&&active()===gear)firstSetting();});
    }
    function applyRole(el,role,text){
        if(!el)return;
        el.tabIndex=0;
        attr(el,'role',role);
        if(text)label(el,text);
    }
    function popup(el,owner,id,role,title){
        if(!el||!owner)return;
        if(!el.id)el.id=id;
        attr(owner,'aria-controls',el.id);
        attr(el,'role',role);
        label(el,title);
    }
    popup(box,gear,'edControls','group','播放器设置');
    popup(rates,speed,'edSpeeds','radiogroup','播放速度');
    popup(colours,palette,'edInk','group','弹幕样式');
    popup($('.dplayer-comment-box'),compose,'edPost','group','撰写弹幕');
    for(const [sel,title] of [
        ['.dplayer-setting-icon','播放器设置'],['.dplayer-comment-icon','发送弹幕'],
        ['.dplayer-comment-setting-icon','弹幕颜色和位置'],['.dplayer-send-icon','发送'],
        ['.dplayer-comment-input','弹幕内容，回车发送，Esc 关闭'],['.dplayer-full-in-icon','页面全屏']
    ])label($(sel),title);
    for(const btn of all('button.dplayer-icon')){
        btn.type='button';
        if(!btn.ariaLabel&&btn.dataset.balloon)label(btn,btn.dataset.balloon);
    }
    for(const item of all(toggleClass))applyRole(item,'switch',item.querySelector('.dplayer-label')?.innerText);
    applyRole(camera,'button','截取当前画面');
    on(camera,'click',e=>{
        if(video.ddpSoftwareDecoder?.isActive())return;
        if(!video.videoWidth||!video.videoHeight||video.readyState<2){
            e.preventDefault();e.stopImmediatePropagation();
            dp.notice('等待画面就绪后再截图');
        }
    },true);
    applyRole(speed,'button','播放速度');
    applyRole(opacity,'slider','弹幕透明度');
    attr(opacity,'aria-valuemin',0);
    attr(opacity,'aria-valuemax',100);
    applyRole(bar,'slider','播放进度');
    attr(bar,'aria-valuemin',0);
    const clock=value=>{
        const n=Math.max(0,Math.round(value));
        return [Math.floor(n/3600),Math.floor(n/60)%60,n%60].slice(n>=3600?0:1).map(n=>String(n).padStart(2,'0')).join(':');
    };
    for(const item of all('.dplayer-setting-speed-item'))applyRole(item,'radio',Number(item.dataset.speed)+' 倍速');
    const colourNames={'#fff':'白色','#e54256':'红色','#ffe133':'黄色','#64dd17':'绿色','#39ccff':'蓝色','#d500f9':'紫色'};
    for(const el of all('.dplayer-comment-setting-box label')){
        const i=el.querySelector('input');
        if(!i)continue;
        const desc=colourNames[i.value.toLowerCase()]||el.textContent.trim()||i.value;
        applyRole(el,'radio',desc);
        i.tabIndex=-1;
        attr(i,'aria-hidden',true);
    }
    for(const el of all('.dplayer-comment-setting-color,.dplayer-comment-setting-type')){
        attr(el,'role','radiogroup');
        label(el,el.querySelector('.dplayer-comment-setting-title')?.innerText||'弹幕');
    }
    function readProgress(){
        if(!bar)return;
        const length=video.duration,time=video.currentTime;
        const canSeek=Number.isFinite(length)&&length>0&&Number.isFinite(time);
        bar.tabIndex=canSeek?0:-1;
        attr(bar,'aria-disabled',!canSeek);
        attr(bar,'aria-valuemax',canSeek?Math.ceil(length):1);
        attr(bar,'aria-valuenow',canSeek?Math.floor(time):0);
        attr(bar,'aria-valuetext',canSeek?clock(time)+' / '+clock(length):'正在读取');
    }
    function readPlay(){
        const text=video.ended?'重新播放':video.paused?'播放':'暂停';
        for(const b of all('.dplayer-play-icon,.dplayer-mobile-play'))label(b,text);
        attr(sound,'aria-description','音量 '+Math.round(100*video.volume)+'%，上下键调整');
    }
    function readOpacity(){
        const value=parseFloat($('.dplayer-danmaku-bar-inner')?.style.width);
        if(!Number.isFinite(value))return;
        attr(opacity,'aria-valuenow',Math.round(value));
        attr(opacity,'aria-valuetext',Math.round(value)+'%');
    }
    function readOptions(){
        for(const row of all(toggleClass))attr(row,'aria-checked',!!row.querySelector('input')?.checked);
        for(const item of all('.dplayer-setting-speed-item')){
            const selected=Number(item.dataset.speed)===video.playbackRate;
            attr(item,'aria-checked',selected);
        }
        label(speed,'播放速度，当前 '+video.playbackRate+' 倍');
        for(const row of all('.dplayer-comment-setting-box label')){
            const checked=!!row.querySelector('input')?.checked;
            attr(row,'aria-checked',checked);
            row.tabIndex=checked?0:-1;
        }
        readOpacity();
    }
    let rateMenu=false;
    on(speed,'click',()=>{rateMenu=true;});
    function update(){
        const open=expanded(),posting=writing();
        if(!open||box.classList.contains('dplayer-setting-box-audio'))rateMenu=false;
        // DPlayer removes the old speed panel 300ms after hiding it. A quick
        // reopen in that window must not dismiss the newly focused speed.
        if(rateMenu&&!speeds())box.classList.add('dplayer-setting-box-speed','dplayer-setting-box-narrow');
        box.inert=!open;
        attr(gear,'aria-expanded',open);
        attr(speed,'aria-expanded',speeds());
        attr(compose,'aria-expanded',posting);
        attr(palette,'aria-expanded',!!choosing());
        for(const el of all('.dplayer-icons-left,.dplayer-icons-right,.dplayer-bar-wrap')){
            if(el.inert!==posting)el.inert=posting;
        }
        if(colours)colours.inert=!choosing();
        readOptions();
    }
    function progressKey(e){
        const len=video.duration;
        if(!(Number.isFinite(len)&&len>0))return;
        const step=({ArrowRight:5,ArrowLeft:-5,ArrowUp:5,ArrowDown:-5,PageUp:30,PageDown:-30})[e.key];
        const n=e.key==='Home'?0:e.key==='End'?Math.max(0,len-.25):step?video.currentTime+step:null;
        if(n!==null){
            stop(e);
            dp.seek(Math.max(0,Math.min(n,len)));
            readProgress();
        }else if(e.key===' '||e.key==='Enter'){
            stop(e);
            if(!e.repeat)dp.toggle();
        }
    }
    function opacityKey(e){
        const at=Number(opacity.getAttribute('aria-valuenow')||0);
        const delta=({ArrowRight:5,ArrowLeft:-5,ArrowUp:5,ArrowDown:-5})[e.key];
        const next=e.key==='Home'?0:e.key==='End'?100:delta?at+delta:null;
        if(next!==null&&dp.danmaku){
            stop(e);
            dp.danmaku.opacity(Math.max(0,Math.min(next,100))/100);
            readOpacity();
        }
    }
    function arrowIn(e,parent,current){
        if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return;
        const rows=choices(parent);
        stop(e);
        const i=rows.indexOf(current);
        const n=e.key==='Home'?0:e.key==='End'?rows.length-1:i+(e.key==='ArrowDown'?1:-1);
        const next=rows[(n+rows.length)%rows.length];
        if(next){focus(next);next.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});}
    }
    function paletteKey(e){
        const current=e.target.closest('label');
        if(!current)return;
        const rows=Array.from(current.parentNode.querySelectorAll('label')),i=rows.indexOf(current);
        const dir=({ArrowLeft:-1,ArrowRight:1,ArrowUp:-1,ArrowDown:1})[e.key];
        const target=e.key==='Home'?rows[0]:e.key==='End'?rows.at(-1):dir?rows[(i+dir+rows.length)%rows.length]:
            e.key===' '||e.key==='Enter'?current:null;
        if(!target)return;
        stop(e);target.click();readOptions();focus(choosing()?target:palette);
    }
    on(host,'keydown',e=>{
        if(e.isComposing||e.keyCode===229||e.defaultPrevented||e.altKey||e.metaKey||e.ctrlKey)return;
        const el=e.target,press=e.key===' '||e.key==='Enter';
        const unit=el.closest(isButton);
        if(!controller.contains(el)&&!unit?.matches('.dplayer-mobile-play'))return;
        awake();
        if(writing()){
            if(e.key==='Escape'){
                stop(e);
                if(choosing()){dp.comment.hideSetting();update();focus(palette);}
                else abandon();
                return;
            }
            if(el===input){
                // Native composition, caret, Space and Enter stay with the text field.
                e.stopPropagation();return;
            }
            if(colours?.contains(el)){paletteKey(e);return;}
            if(el===palette&&press){
                stop(e);
                palette.click();update();
                if(choosing())focus(choices(colours)[0]);
                return;
            }
            if(unit&&press)e.stopPropagation();
            return;
        }
        if(el===camera&&press){stop(e);if(!e.repeat)camera.click();return;}
        if(el===gear&&(press||e.key==='ArrowDown')){
            stop(e);
            if(!e.repeat)expanded()&&press?returnGear():enterGear();
            return;
        }
        if(el===bar){progressKey(e);return;}
        if(el===sound&&(e.key==='ArrowUp'||e.key==='ArrowDown')){
            stop(e);
            dp.volume(Math.max(0,Math.min(1,video.volume+(e.key==='ArrowUp' ? .05 : -.05))));
            return;
        }
        if(expanded()){
            if(e.key==='Escape'||(e.key==='ArrowLeft'&&speeds())){
                stop(e);
                if(speeds()){
                    rateMenu=false;
                    box.classList.remove('dplayer-setting-box-speed','dplayer-setting-box-narrow');
                    update();
                    focus(speed);
                }else returnGear();
                return;
            }
            if(el===opacity){opacityKey(e);return;}
            if(el===speed&&(press||e.key==='ArrowRight')){
                stop(e);speed.click();update();
                focus(rates?.querySelector('[aria-checked=true]')||choices(rates)[0]);
                return;
            }
            if(unit?.matches(toggleClass+',.dplayer-setting-speed-item')&&press){
                stop(e);unit.click();update();focus(gear);return;
            }
            if(box.contains(el))arrowIn(e,speeds()?rates:menu,el);
        }
        // Do not let DPlayer's document-level Space handler toggle the film
        // when a native button or link is activating its own action.
        if(press&&unit)e.stopPropagation();
    });
    on(host,'focusin',e=>{
        if(e.target.matches(':focus-visible'))awake();
    });
    on(document,'focusin',e=>{
        if(expanded()&&!box.contains(e.target)&&e.target!==gear)dp.setting.hide();
        if(writing()&&!e.target.closest('.dplayer-comment-box'))dp.comment?.hide();
        if(!host.contains(e.target))keyboard=false;
    });
    on(document,'pointerdown',()=>{keyboard=false;},true);
    on(host,'change',readOptions);
    on(host,'click',()=>queueMicrotask(()=>{
        if(scope.signal.aborted)return;
        readOptions();
    }));
    for(const name of ['play','pause','playing','ended','emptied','loadedmetadata','volumechange'])on(video,name,readPlay);
    for(const name of ['durationchange','loadedmetadata','timeupdate','seeking','seeked','emptied'])on(video,name,readProgress);
    on(video,'ratechange',readOptions);
    const observer=new MutationObserver(records=>{
        if(keyboard&&controller.contains(active())&&host.classList.contains('dplayer-hide-controller'))dp.controller.show();
        if(records.some(r=>r.target!==host))update();
    });
    for(const root of [host,controller,box,colours])if(root)observer.observe(root,{attributes:true,attributeFilter:['class']});
    const level=$('.dplayer-danmaku-bar-inner');
    if(level)observer.observe(level,{attributes:true,attributeFilter:['style']});
    dp.on('destroy',()=>{observer.disconnect();scope.abort();});
    readPlay();readProgress();update();
}
})();




(function(){
'use strict';
if(document.documentElement.dataset.surface!=='login')return;
const eye=document.getElementById('edEye'),field=document.getElementById('entryPassword');
if(!eye||!field)return;
function reveal(visible){
    field.type=visible?'text':'password';
    eye.setAttribute('aria-pressed',String(visible));
    eye.title=visible?'隐藏密码':'显示密码';
    eye.firstChild.className=visible?'fas fa-eye-slash':'fas fa-eye';
}
eye.addEventListener('click',()=>reveal(field.type==='password'));
eye.form?.addEventListener('submit',()=>reveal(false));
window.addEventListener('pagehide',()=>reveal(false));
document.addEventListener('visibilitychange',()=>{if(document.hidden)reveal(false);});
})();







/* The original stable Hero keeps ownership of artwork, title, history and choice.
   Only the visible controls and the optional three-dimensional reader are added here. */
(()=>{
'use strict';
const root=document.documentElement;
if(root.dataset.surface!=='index'||root.dataset.uiVersion==='v4')return;
const $=s=>document.querySelector(s), host=$('.hero-stable-mobile');
if(!host)return;
const viewport=matchMedia('(max-width:768px)'), isStable=()=>root.dataset.uiVersion==='stable';
const byId=id=>document.getElementById(id);
const btn=(id,title,icon,show=true)=>{
    const b=document.createElement('button');
    b.className='ed-touch-key';b.type='button';b.id=id;b.setAttribute('aria-label',title);
    b.innerHTML='<i aria-hidden="true" class="fas fa-'+icon+'"></i>'+(show?'<span>'+title+'</span>':'');
    return b;
};
const bar=document.createElement('div');bar.className='ed-touch-skip';bar.hidden=true;
const before=btn('edTouchPrev','上一部','chevron-left',false),after=btn('edTouchNext','下一部','chevron-right',false);
const count=document.createElement('span'); count.className='ed-touch-position';count.setAttribute('aria-live','polite');
bar.append(before,count,after);
host.append(bar);
const ep=btn('edTouchEpisodes','选集','list-ul'),play=$('#heroMobilePlayBtn'),mode=$('#heroMobileModeToggle');
play.after(ep);
const position=document.createElement('div');
position.className='ed-touch-progress'; position.hidden=true;
position.innerHTML='<span></span><b></b>';
const stamps=document.createElement('div');stamps.className='ed-stamps';
$('#heroMobileMeta').after(stamps,position);
const chosen=()=>window.EditionTouch?.active();
const compact=()=>window.DandanHero3?.compactItems?.()||[];
const usable=()=>isStable()&&!!chosen()&&(!window.DandanHero3||!!compact().length);
let peekTimer,req=0;
function refresh(){
    const ticket=++req;
    clearTimeout(peekTimer);
    const item=chosen();
    if(!item||!isStable()){bar.hidden=true;ep.hidden=true;position.hidden=true;return;}
    ep.hidden=false;
    const data=window.EditionTouch;
    window.EditionDates?.draw(stamps,item,data);
    const items=window.DandanHero3?compact():data.items(),n=items.findIndex(x=>String(x.AnimeId)===String(item.AnimeId));
    count.textContent=String(n+1).padStart(2,'0')+'  /  '+items.length;
    bar.hidden=!usable()||items.length<2||n<0;
    const progress=data.progress(item);
    const line=String(item.LastEpisodeTitle||item.EpisodeTitle||'');
    const pct=Math.min(100,Math.max(0,Number(progress?.percent||0)));
    position.hidden=!line&&!pct;
    position.querySelector('span').textContent=(line&&line!==item.Title?line:item.EpisodeWatched?'已看 '+item.EpisodeWatched+' 话':'');
    const series=pct?'已看 '+progress.watched+' / '+progress.total+' 话':'';
    position.querySelector('b').textContent=series;
    play.setAttribute('href','#');
    const setAction=(label)=>{
        if(play.textContent.trim()===label)return;
        const i=document.createElement('i');i.className='fas fa-play';i.setAttribute('aria-hidden','true');play.replaceChildren(i,' '+label);
    };
    setAction(pct?'继续观看':'开始播放');
    peekTimer=setTimeout(async()=>{
        const m=await data.peek(item);
        if(ticket!==req||!m||!isStable()||String(chosen()?.AnimeId)!==String(item.AnimeId))return;
        const f=m.file;
        if(!f){
            setAction('查看选集');
            position.querySelector('span').textContent='暂无可播放文件';position.hidden=false;
            position.classList.remove('with-meter');
            return;
        }
        const saved=window.DandanProgress?.read(String(f.Id));
        window.EditionDates?.draw(stamps,item,data,saved);
        const resume=!!(saved&&!saved.ended&&saved.position>=1);
        const tm=n=>DandanProgress.formatTime(n).padStart(5,'0');
        setAction(resume||m.watched?'继续观看':'开始播放');
        play.setAttribute('href','video.html?id='+encodeURIComponent(f.Id)+(resume?'&resume=1':''));
        if(m.title)position.querySelector('span').textContent=m.title;
        if(resume){
            position.querySelector('b').textContent=tm(saved.position)+' / '+tm(saved.duration);
            position.style.setProperty('--pct',(100*saved.position/saved.duration)+'%');
            position.classList.add('with-meter');
        }
        if(m.title||resume)position.hidden=false;
    },230);
    position.style.setProperty('--pct',pct+'%');
    position.classList.toggle('with-meter',!!pct);
    document.dispatchEvent(new CustomEvent('edition:touch-ready'));
}
function step(amount){
    if(!usable()||window.PocketRhine?.busy())return;
    if(window.PocketRhine?.active())return window.PocketRhine.step(amount);
    if(window.DandanHero3)return DandanHero3.compactStep?.(amount);
    const rows=EditionTouch.items(),id=chosen().AnimeId,pos=rows.findIndex(x=>String(x.AnimeId)===String(id));
    if(rows.length&&pos>=0)EditionTouch.choose(rows[(pos+amount+rows.length)%rows.length]);
}
function enablePaging(b,dir){
    // A fast tap at the end of a track swipe may produce pointerup without click on a tablet.
    let down=null,last=-1000;
    b.addEventListener('pointerdown',e=>{if(e.pointerType==='touch'&&e.isPrimary)down={x:e.clientX,y:e.clientY,id:e.pointerId};});
    b.addEventListener('pointercancel',()=>{down=null;});
    b.addEventListener('pointerup',e=>{
        if(!down||down.id!==e.pointerId)return;
        const d=down;down=null;
        if(Math.hypot(e.clientX-d.x,e.clientY-d.y)>15||!b.contains(document.elementFromPoint(e.clientX,e.clientY)))return;
        last=performance.now();step(dir);
    });
    b.onclick=e=>{if(!e.detail||performance.now()-last>680)step(dir);};
}
enablePaging(before,-1);enablePaging(after,1);
ep.onclick=()=>{if(chosen())EditionTouch.episodes(chosen());};
let swipe=null;
host.addEventListener('pointerdown',e=>{
    if(!usable()||!e.isPrimary||e.target.closest('button,a,input,textarea')||window.PocketRhine?.busy())return;
    swipe=[e.clientX,e.clientY,e.pointerId,performance.now()];
},{passive:true});
host.addEventListener('pointerup',e=>{
    if(!swipe||swipe[2]!==e.pointerId)return;
    const dx=e.clientX-swipe[0],dy=e.clientY-swipe[1],since=performance.now()-swipe[3];
    swipe=null;
    if(Math.abs(dx)>48&&Math.abs(dx)>1.35*Math.abs(dy)&&since<1050)step(dx<0?1:-1);
    else if(Math.hypot(dx,dy)<14&&e.target.matches('#edTouchWorld'))window.PocketRhine?.hit(e.clientX,e.clientY);
},{passive:true});
host.addEventListener('pointercancel',()=>swipe=null);
root.addEventListener('keydown',e=>{
    if(!usable()||e.defaultPrevented||e.altKey||e.metaKey||e.ctrlKey||e.isComposing||!host.contains(e.target))return;
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();step(e.key==='ArrowRight'?1:-1);}
});
document.addEventListener('edition:work',refresh);
document.addEventListener('ddp:hero-ready',()=>{if(isStable())refresh();});
window.addEventListener('web1-ui-version-change',refresh);
window.addEventListener('pageshow',refresh);
refresh();
})();




