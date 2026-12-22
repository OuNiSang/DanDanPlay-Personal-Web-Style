// The browser owns scrolling (including wheel, trackpad, touch and inertia).
// Only a sliding window of spreads has DOM. There is no full-size image layer.
(function () {
    'use strict';
    const layout=window.RhineWallLayout;
    const {width:W,height:H,clamp}=layout;
    const origin=16384;
    const key=(x,y)=>x+','+y;
    const inside=(rect,x,y,w,h,pad)=>rect[0]<x+w+pad && rect[1]<y+h+pad &&
        rect[2]>x-pad && rect[3]>y-pad;

    // Avoid an image request for every cell passed during a fling. Queue
    // entries are removed with their tile and callbacks own only their image.
    // Never derive a new URL from a signed proxy URL. Only reuse local artwork.
    function localPoster(item) {
        let candidates=[];
        try {
            const cached=JSON.parse(localStorage.getItem('dandanplay.hero-art.v5.'+item.AnimeId)||'null');
            candidates=(cached?.candidates||[]).filter(c=>c.role==='poster').map(c=>c.url);
        } catch {}
        try {
            const manual=window.HeroArtwork?.readChoice?.(null,String(item.AnimeId))?.poster?.url;
            const choices=manual?[manual]:[item.PosterLarge,...candidates];
            for(const url of choices){
                if(!url||url===item.Cover)continue;
                const u=new URL(url,location.href);
                if(u.origin===location.origin && /^\/(covers\/|api\/v1\/image\/)/.test(u.pathname))return u.href;
            }
        } catch {}
        return '';
    }
    class Quality {
        jobs=new Map();
        reset(){
            clearTimeout(this.timer);
            for(const job of this.jobs.values()){for(const tile of job.clients.keys())tile.tried=false;job.abort();}
        }
        drop(tile){
            const job=this.jobs.get(tile.upgrade);
            if(job&&job.clients.delete(tile)){
                tile.tried=false;
                if(!job.clients.size)job.abort();
            }
        }
        schedule(tiles){
            clearTimeout(this.timer);
            for(const job of this.jobs.values())for(const tile of job.clients.keys())if(!tile.priority)this.drop(tile);
            this.timer=setTimeout(()=>this.run(tiles),150);
        }
        run(tiles){
            for(const tile of [...tiles.values()].sort((a,b)=>b.priority-a.priority)){
                const img=tile.img;
                if(!tile.priority||tile.tried||!img.isConnected)continue;
                if(!img.complete||!img.hasAttribute('src')){
                    if(!tile.listening&&img.addEventListener){
                        tile.listening=true;
                        img.addEventListener('load',()=>{if(img.isConnected&&(!img.closest('.lift-flat')||img.closest('.landed[data-mode=flat]')))this.schedule(tiles);},{once:true});
                    }
                    continue;
                }
                const dpr=window.devicePixelRatio||1;
                if(!tile.active&&img.naturalWidth>=img.clientWidth*dpr&&img.naturalHeight>=img.clientHeight*dpr)continue;
                if(!tile.active&&img.closest(".lift-flat")&&Math.max(img.clientWidth,img.clientHeight)*dpr<440)continue;
                const url=tile.upgrade=localPoster(tile.item);
                const pending=this.jobs.get(url);
                if(url&&!pending&&this.jobs.size>=3)continue;
                tile.tried=true;
                if(!url)continue;
                if(pending){pending.clients.set(tile,img);continue;}
                const pic=new Image(),clients=new Map([[tile,img]]);
                const stop=()=>{
                    clearTimeout(timer);
                    pic.onload=pic.onerror=null;
                    this.jobs.delete(url);
                };
                const abort=()=>{stop();pic.removeAttribute('src');};
                const finish=ok=>{
                    if(this.jobs.get(url)?.clients!==clients)return;
                    stop();
                    if(ok&&window.wallPrints){const copy=pic.cloneNode(false);copy.decode().then(()=>window.wallPrints.keep(url,copy)).catch(()=>{});}
                    if(ok)for(const [owner,img] of clients){
                        if(!img.isConnected||owner.img!==img||!(pic.naturalWidth>img.naturalWidth&&pic.naturalHeight>img.naturalHeight))continue;
                        const target=pic.isConnected?pic.cloneNode(false):pic;
                        target.alt='';target.draggable=false;target.className='loaded';
                        img.replaceWith(target);owner.img=target;
                        if(owner.el){
                            owner.el.dataset.resolution=pic.naturalWidth+' × '+pic.naturalHeight;
                            if(!matchMedia('(prefers-reduced-motion: reduce)').matches&&target.animate&&owner.el.closest(".rw-motion")){
                                img.className='rw-fading-source';
                                target.after(img);
                                const fade=img.animate([{opacity:getComputedStyle(target).opacity},{opacity:0}],{duration:180});
                                fade.onfinish=fade.oncancel=()=>img.remove();
                            }
                        }
                    }
                    if(!ok)pic.removeAttribute('src');
                    this.run(tiles);
                };
                const timer=setTimeout(()=>finish(false),6500);
                this.jobs.set(url,{clients,abort});
                pic.onload=()=>pic.decode?pic.decode().then(()=>finish(true),()=>finish(false)):finish(true);
                pic.onerror=()=>finish(false);
                pic.referrerPolicy='no-referrer';
                pic.src=url;
            }
        }
    }

    class Covers {
        waiting=new Map();
        active=new Set();
        alarms=new WeakMap();
        failed=new WeakSet();
        push(img,url,front) {
            if (!url || img.hasAttribute('src') || this.failed.has(img)) return;
            this.waiting.set(img,{url,front});
        }
        remove(img) {
            this.waiting.delete(img);
            if(this.active.delete(img)){
                clearTimeout(this.alarms.get(img));
                img.onload=img.onerror=null;
                img.removeAttribute('src');
            }
        }
        flush() {
            if(!this.waiting.size || this.active.size>=6)return;
            const pending=Array.from(this.waiting).sort((a,b)=>b[1].front-a[1].front);
            for(const [img,{url}] of pending) {
                if(this.active.size>=6)break;
                this.waiting.delete(img);
                if(!img.isConnected)continue;
                this.active.add(img);
                const finish=loaded=>{
                    if(!this.active.delete(img))return;
                    clearTimeout(this.alarms.get(img));
                    img.onload=img.onerror=null;
                    if(!loaded){
                        img.removeAttribute('src');
                        this.failed.add(img);
                    }
                    img.classList.add(loaded?'loaded':'failed');
                    this.flush();
                };
                img.onload=()=>finish(true);
                img.onerror=()=>finish(false);
                this.alarms.set(img,setTimeout(()=>finish(false),10000));
                img.src=url;
            }
        }
    }
    // Share the existing availability cache and painter, but do not enqueue
    // every visible work on the page-wide network queue at each brief stop.
    class Details {
        pending=[];
        active=0;
        pause() {
            clearTimeout(this.timer);
            this.pending.length=0;
        }
        schedule(tiles) {
            this.pause();
            const media=window.MediaAvailability;
            if(!media)return;
            this.timer=setTimeout(()=>{
                for(const tile of tiles.values()) {
                    if(!tile.badge)tile.badge=media.attach(tile.el,tile.item);
                    if(tile.priority>0&&!tile.requested)this.pending.push(tile);
                }
                this.pending.sort((a,b)=>a.priority-b.priority);
                this.pump();
            },140);
        }
        pump() {
            const media=window.MediaAvailability;
            const template=window.Web1PageValues?.BangumiDetailsApi;
            if(!template||!media?.requestDetails)return;
            while(this.active<3&&this.pending.length) {
                const tile=this.pending.pop();
                tile.requested=true;
                this.active++;
                media.requestDetails(template,tile.item.AnimeId).then(response=>{
                    if(!tile.el.isConnected||!response)return;
                    const summary=media.summarize(tile.item,response);
                    media.attach(tile.el,{...tile.item,__availabilitySummary:summary});
                }).finally(()=>{this.active--;this.pump();});
            }
        }
    }
    // One wall is active at a time. Let in-flight work keep its three slots
    // across close/reopen so a slow connection cannot accumulate old batches.
    const details=new Details();
    function makeTile(item,index,block,slot) {
        const el=document.createElement('article');
        el.className='rw-tile';
        el.innerHTML='<button type="button" class="rw-cover" aria-expanded="false">'+
            '<img decoding="async" draggable="false" alt=""><span class="rw-label"></span></button>'+
            '<button type="button" class="rw-episodes" hidden>选集 <i class="fas fa-angle-right" aria-hidden="true"></i></button>';
        const button=el.firstElementChild, action=el.lastElementChild;
        const title=String(item.Title||'未命名作品');
        button.lastElementChild.textContent=title;
        button.title=title;
        button.dataset.animeTitle=title;
        button.dataset.animeId=action.dataset.animeId=String(item.AnimeId);
        action.setAttribute('aria-label','选集 · '+title);
        const total=Number(item.EpisodeTotal), watched=Number(item.EpisodeWatched);
        if(total>0&&watched>0) {
            el.style.setProperty('--rw-progress',Math.min(100,watched*100/total)+'%');
            button.setAttribute('aria-label',title+'，已看 '+watched+' / '+total);
        }
        const tile={el,button,action,img:button.firstElementChild,item,index,block,slot};
        if(!item.Cover)tile.img.classList.add('failed');
        const rating=Number(item.Rating);
        if(rating>0){
            const tag=document.createElement('span');
            tag.className='rw-score';
            tag.textContent='★ '+rating.toFixed(1);
            tag.setAttribute('aria-hidden','true');
            el.append(tag);
        }
        block.el.append(el);
        return tile;
    }
    function paint(tile,rect,gap) {
        const [x,y,r,b]=rect;
        const s=tile.el.style;
        s.left=x+'px'; s.top=y+'px';
        s.width=(r-x-gap)+'px'; s.height=(b-y-gap)+'px';
        tile.el.classList.toggle('compact',r-x<138||b-y<100);
    }
    function offset(start,end,span) {
        if(end-start>span-24)return (start+end-span)/2;
        if(start<12)return start-12;
        return Math.max(0,end-span+12);
    }
    // Exact critically damped step, in pixels and seconds. Both owners of
    // each edge have identical inputs, including when retargeted mid-frame.
    // Keep velocity on reversal, snap only after the entire spread settles.
    function advance(block,now,reduced) {
        const dt=(now-block.time)/1000;
        block.time=now;
        let moving=false;
        if(!reduced&&dt<.7) {
            const omega=18,decay=Math.exp(-omega*dt);
            for(let i=0;i<block.rects.length;i++){
                const rect=block.rects[i],goal=block.goal[i],velocity=block.velocity[i];
                for(let j=0;j<4;j++){
                    const delta=rect[j]-goal[j];
                    const step=(velocity[j]+omega*delta)*dt;
                    const error=(delta+step)*decay;
                    velocity[j]=(velocity[j]-omega*step)*decay;
                    rect[j]=goal[j]+error;
                    if(Math.abs(error)>.2||Math.abs(velocity[j])>3)moving=true;
                }
            }
        }
        if(!moving){block.rects=block.goal;block.velocity=null;}
        return moving;
    }
    class Viewport {
        blocks=new Map();
        tiles=new Map();
        covers=new Covers();
        quality=new Quality();
        frame=0;
        reduced=matchMedia('(prefers-reduced-motion: reduce)');
        constructor(stage,track,signal,changed,episodes) {
            this.stage=stage;
            this.track=track;
            this.changed=changed;
            this.episodes=episodes;
            this.bind(signal);
            this.resize=new ResizeObserver(()=>{
                if(this.w!==stage.clientWidth||this.h!==stage.clientHeight) {
                    this.reflow(this.center());
                    this.reveal();
                }
            });
            this.resize.observe(stage);
            signal.addEventListener('abort',()=>{
                this.resize.disconnect();
                cancelAnimationFrame(this.frame);
                this.clear();
            });
        }
        set(items,state) {
            this.clear();
            this.items=items;
            this.small=items.length<36;
            this.zoom=state.zoom||1;
            this.selected=null;
            this.offset=0;
            const sameMode=state.small===this.small;
            const anchor=state.selected||state.anchor;
            // A recent-play list may reorder between page loads. Keep the
            // work in the same logical slot without modifying the shared list.
            if(anchor) {
                const at=items.findIndex(item=>String(item.AnimeId)===anchor.id);
                if(at!==-1) {
                    const slot=this.small ? at : sameMode ? anchor.slot : 0;
                    const blockKey=sameMode ? anchor.key : '0,0';
                    const [x,y]=blockKey.split(',').map(Number);
                    if(!this.small)this.offset=at-layout.index(x,y,slot,items.length);
                    if(state.selected)this.selected={key:blockKey,slot,id:anchor.id};
                }
            }
            let center=sameMode&&state.center;
            if(!center&&!this.small&&state.query?.trim()){
                // Match one is at the corner of the first spread, offscreen
                // on a phone when the default centre is used.
                const [x,y,r,b]=layout.resolve(layout.spread(0,0))[0];
                center=[(x+r)/2,(y+b)/2];
            }
            this.reflow(center||(this.small?[0,0]:[6,4]));
            if(this.selected&&(this.small||!sameMode))this.reveal();
        }
        center() {
            if(!this.u)return [6,4];
            if(this.small)return [0,this.stage.scrollTop];
            return [this.bx*W+(this.stage.scrollLeft+this.w/2-origin)/this.u,
                this.by*H+(this.stage.scrollTop+this.h/2-origin)/this.u];
        }
        snapshot() {
            return {zoom:this.zoom,center:this.center(),selected:this.selected,
                small:this.small,anchor:this.nearest&&this.identity(this.nearest)};
        }
        identity(tile) {return {key:tile.block.key,slot:tile.slot,id:String(tile.item.AnimeId)};}
        reflow([x,y]) {
            const {stage,track}=this;
            this.w=stage.clientWidth; this.h=stage.clientHeight;
            this.u=layout.unitFor(this.w,this.h,this.zoom);
            this.gap=clamp(Math.round(this.u*.056),4,9);
            this.bx=Math.floor(x/W); this.by=Math.floor(y/H);
            let left=0,top=y;
            if(this.small) {
                const cells=layout.finite(this.items.length,this.w,this.h,this.zoom);
                this.finite=cells;
                track.style.width='100%';
                track.style.height=Math.max(this.h,Math.max(0,...cells.map(cell=>cell[3]))+6)+'px';
                this.gap=6;
            } else {
                track.style.width=track.style.height=2*origin+'px';
                left=origin+(x-this.bx*W)*this.u-this.w/2;
                top=origin+(y-this.by*H)*this.u-this.h/2;
            }
            stage.scrollTo({left,top,behavior:'instant'});
            if(this.drag) {
                this.drag.left=stage.scrollLeft;
                this.drag.top=stage.scrollTop;
                this.drag.x=this.drag.lastX;
                this.drag.y=this.drag.lastY;
            }
            this.render(true);
        }
        zoomBy(step) {
            this.stopGlide();
            const center=this.center();
            this.zoom=step===0 ? 1 : clamp(Math.round((this.zoom+step)*10)/10,.7,1.7);
            this.reflow(center);
            this.reveal();
            this.changed();
        }
        goal(block) {
            if(this.small)return this.selected ?
                layout.finite(this.items.length,this.w,this.h,this.zoom,this.selected.slot) : this.finite;
            const selected=this.selected?.key===block.key ? this.selected.slot : -1;
            return layout.resolve(block.tree,selected,(this.w-24)/this.u,(this.h-24)/this.u)
                .map(r=>r.map(v=>v*this.u));
        }
        mount(x,y,id) {
            const el=document.createElement('div');
            el.className='rw-spread';
            this.track.append(el);
            const b={x,y,el,key:id,tree:layout.spread(x,y),tiles:new Map()};
            this.blocks.set(id,b);
            return b;
        }
        drop(b,i) {
            const tile=b.tiles.get(i);
            if(tile.el.contains(document.activeElement))this.stage.focus({preventScroll:true});
            this.quality.drop(tile);
            this.covers.remove(tile.img);
            this.tiles.delete(tile.el);
            b.tiles.delete(i);
            tile.el.remove();
        }
        unmount(b) {
            for(const i of b.tiles.keys())this.drop(b,i);
            this.blocks.delete(b.key);
            b.el.remove();
        }
        clear() {
            this.stopGlide();clearTimeout(this.rest);this.stage.classList.remove("flow");
            this.quality.reset();
            details.pause();
            this.nearest=null;
            if(!this.stage.isConnected){
                // The entire wall is already detached. Only stop work that can outlive it.
                this.covers.waiting.clear();
                for(const img of this.covers.active)this.covers.remove(img);
                this.tiles.clear();this.blocks.clear();this.lit=null;
                return;
            }
            for(const b of this.blocks.values())this.unmount(b);
        }
        request=()=>{
            if(!this.frame)this.frame=requestAnimationFrame(()=>{this.frame=0;this.render(false);});
        };
        render(reset) {
            const {w,h,u,stage}=this;
            if(!w||!h)return;
            const left=stage.scrollLeft, top=stage.scrollTop;
            const [cx,cy]=this.center();
            if(!this.small && (Math.abs(left-origin)>origin*.68||Math.abs(top-origin)>origin*.68)) {
                this.reflow([cx,cy]);
                return;
            }
            const visible=this.small ? [[0,0]] : layout.visible(cx,cy,w,h,u);
            const keys=new Set(visible.map(([x,y])=>key(x,y)));
            for(const block of this.blocks.values())if(!keys.has(block.key))this.unmount(block);
            const now=performance.now();
            let nearest=null,distance=Infinity;
            for(const [x,y] of visible) {
                const id=key(x,y), b=this.blocks.get(id)||this.mount(x,y,id);
                const init=reset||!b.rects;
                if(init) {
                    b.left=this.small ? 0 : origin+(x-this.bx)*W*u;
                    b.top=this.small ? 0 : origin+(y-this.by)*H*u;
                    b.el.style.left=b.left+'px'; b.el.style.top=b.top+'px';
                    b.rects=b.goal=this.goal(b); b.velocity=null;
                }
                const moving=!!b.velocity;
                if(moving&&advance(b,now,this.reduced.matches))this.request();
                const vx=left-b.left,vy=top-b.top;
                for(const [i,rect] of b.rects.entries()) {
                    let tile=b.tiles.get(i);
                    const active=this.selected?.key===id&&this.selected.slot===i;
                    const inFrame=inside(rect,vx,vy,w,h,48);
                    if(!inFrame&&!active&&!(moving&&inside(b.goal[i],vx,vy,w,h,48))) {
                        if(tile)this.drop(b,i);
                        continue;
                    }
                    const created=!tile;
                    if(!tile) {
                        const count=this.items.length;
                        const index=this.small ? i : (layout.index(x,y,i,count)+this.offset+count)%count;
                        tile=makeTile(this.items[index],index,b,i);
                        b.tiles.set(i,tile);
                        this.tiles.set(tile.el,tile);
                        tile.button.tabIndex=-1;
                    }
                    if(active!==tile.active) {
                        tile.active=active;
                        tile.el.classList.toggle('expanded',active);
                        tile.action.hidden=!active;
                        tile.button.setAttribute('aria-expanded',String(active));
                    }
                    if(created||moving||init)paint(tile,rect.map(Math.round),this.gap);
                    const visibleNow=inside(rect,vx,vy,w,h,0);
                    let priority=0;
                    if(visibleNow){
                        const dx=(rect[0]+rect[2]-w)/2-vx,dy=(rect[1]+rect[3]-h)/2-vy;
                        const score=active ? -1 : dx*dx+dy*dy;
                        priority=active ? 3 : 1+1/(1+score);
                        if(score<distance){distance=score;nearest=tile;}
                    }
                    tile.priority=priority;
                    if(this.matches||tile.hit){
                        tile.hit=!!this.matches?.has(tile.item.AnimeId);
                        tile.el.classList.toggle('rw-hit',tile.hit);
                    }
                    const full=active&&localPoster(tile.item);
                    if(full&&window.wallPrints?.has(full)&&!tile.img.hasAttribute('src')){
                        tile.img.src=full;tile.img.classList.add('loaded');tile.tried=true;
                    }else this.covers.push(tile.img,tile.item.Cover,priority);
                }
            }
            if(this.lit!==nearest){
                this.lit?.el.classList.remove('lit');
                nearest?.el.classList.add('lit');
                this.lit=nearest;
            }
            if(this.nearest!==nearest) {
                if(this.nearest)this.nearest.button.tabIndex=-1;
                if(nearest)nearest.button.tabIndex=0;
                this.nearest=nearest;
            }
            if(this.selected&&!keys.has(this.selected.key))this.selected=null;
            this.covers.flush();
            details.schedule(this.tiles);
            if(!this.stage.closest('.lift-flat')||this.stage.closest('.landed[data-mode=flat]'))this.quality.schedule(this.tiles);
        }
        select(tile) {
            const prior=this.selected;
            this.selected=tile ? this.identity(tile) : null;
            for(const id of new Set([prior?.key,this.selected?.key])) {
                const block=this.blocks.get(id);
                if(!block)continue;
                if(!block.velocity) {
                    block.rects=block.rects.map(rect=>rect.slice());
                    block.velocity=block.rects.map(()=>[0,0,0,0]);
                }
                block.time=performance.now();
                block.goal=this.goal(block);
            }
            this.render(false);
            this.reveal();
            this.changed();
        }
        reveal() {
            const b=this.blocks.get(this.selected?.key);
            const rect=b?.goal[this.selected.slot];
            if(!rect)return;
            const x=b.left-this.stage.scrollLeft, y=b.top-this.stage.scrollTop;
            const left=offset(x+rect[0],x+rect[2],this.w),top=offset(y+rect[1],y+rect[3],this.h);
            if(left||top)this.stage.scrollBy({left,top,behavior:this.reduced.matches?'instant':'smooth'});
        }
        // Move the camera only. Integrate an absolute distance from the release
        // point so dropped frames and subpixel rounding cannot add travel.
        stopGlide(){
            cancelAnimationFrame(this.glide);
            this.glide=0;
            this.stage.classList.remove('coasting');
        }
        coast(drag,now){
            if(!this.motion||this.reduced.matches||now-drag.at>60)return;
            const speed=Math.hypot(drag.vx,drag.vy);
            if(!(speed>.18))return;
            const stage=this.stage;
            const range=Math.min(54,Math.min(this.w,this.h)*.09,(speed-.18)*34);
            const dx=-drag.vx/speed*range,dy=-drag.vy/speed*range;
            let movedX=0,movedY=0,last=now;
            stage.classList.add('coasting');
            const next=t=>{
                if(t-last>115||this.reduced.matches||this.drag||stage.closest('[inert]'))return this.stopGlide();
                last=t;
                const p=clamp((t-now)/155,0,1);
                const ease=1-(1-p)**3;
                const x=Math.round(dx*ease),y=Math.round(dy*ease);
                stage.scrollBy({left:x-movedX,top:y-movedY,behavior:'instant'});
                movedX=x;movedY=y;
                if(p===1)return this.stopGlide();
                this.glide=requestAnimationFrame(next);
            };
            this.glide=requestAnimationFrame(next);
        }
        drift(){
            if(!this.motion||this.reduced.matches)return;
            this.stage.classList.add('flow');
            clearTimeout(this.rest);
            this.rest=setTimeout(()=>this.stage.classList.remove('flow'),55);
        }

        bind(signal) {
            const {stage}=this;
            const on=(type,fn,options)=>stage.addEventListener(type,fn,{signal,...options});
            this.motion=!!stage.closest?.('.rw-motion');
            if(stage.closest?.('.rw:not(.rw-motion)'))this.reduced={matches:true};
            for(const event of ['pointerdown','wheel','keydown'])on(event,()=>this.stopGlide(),{passive:true});
            on('scroll',()=>{ this.drift();this.request(); this.changed(); },{passive:true});
            let suppress=false;
            on('pointerdown',e=>{
                suppress=false;
                if(e.pointerType!=='mouse'||e.button!==0)return;
                this.drag={at:performance.now(),vx:0,vy:0,id:e.pointerId,x:e.clientX,y:e.clientY,lastX:e.clientX,lastY:e.clientY,
                    left:stage.scrollLeft,top:stage.scrollTop};
            });
            on('pointermove',e=>{
                const drag=this.drag;
                if(!drag||drag.id!==e.pointerId)return;
                if(!(e.buttons&1)){end(e);return;}
                const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
                if(!suppress) {
                    if(dx*dx+dy*dy<25)return;
                    suppress=true;
                    stage.setPointerCapture(e.pointerId);
                    stage.classList.add('dragging');
                }
                const now=performance.now(),dt=Math.max(5,now-drag.at);
                const sample=(v,d)=>v*d<=0||dt>65?d/dt:v*.4+d/dt*.6;
                drag.vx=sample(drag.vx,e.clientX-drag.lastX);
                drag.vy=sample(drag.vy,e.clientY-drag.lastY);
                drag.at=now;
                drag.lastX=e.clientX;drag.lastY=e.clientY;
                stage.scrollTo(drag.left-dx,drag.top-dy);
            });
            const end=e=>{
                if(this.drag?.id!==e.pointerId)return;
                const drag=this.drag;
                this.drag=null;
                if(suppress&&e.type==='pointerup')this.coast(drag,performance.now());
                stage.classList.remove('dragging');
            };
            for(const type of ['pointerup','pointercancel','lostpointercapture'])on(type,end);
            on('click',e=>{
                if(suppress&&e.detail){suppress=false;return;}
                const tile=this.tiles.get(e.target.closest('.rw-tile'));
                if(!tile)return;
                if(tile.action.contains(e.target))this.episodes(tile);
                else this.select(tile.active ? null : tile);
            });
            on('keydown',e=>{
                if(e.ctrlKey||e.altKey||e.metaKey||e.isComposing)return;
                if(e.target===stage&&(e.key==='Enter'||e.key===' ')&&this.nearest){
                    e.preventDefault();
                    this.nearest.button.focus({preventScroll:true});
                    this.select(this.nearest.active ? null : this.nearest);
                    return;
                }
                const arrow={ArrowLeft:[-180,0],ArrowRight:[180,0],ArrowDown:[0,180],ArrowUp:[0,-180]}[e.key];
                if(!arrow)return;
                e.preventDefault();
                stage.focus({preventScroll:true});
                stage.scrollBy({left:arrow[0],top:arrow[1],behavior:this.reduced.matches?'instant':'smooth'});
            });
        }
    }
    Viewport.localPoster=localPoster;window.RhineWallViewport=Viewport;
})();





