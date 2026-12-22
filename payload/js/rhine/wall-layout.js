// Geometry only. Coordinates are in poster units, independent of the viewport.
(function (root, build) {
    const api = build();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.RhineWallLayout = api;
})(globalThis, function () {
    'use strict';
    const width = 12, height = 8;
    const mod = (x,n) => ((x % n) + n) % n;
    const clamp = (n,min,max) => Math.min(max,Math.max(min,n));
    const templates=[], solutions=new WeakMap();
    const cut = (axis,ratio,a,b) => Object.freeze({axis,ratio,a,b});
    const horizontal = (r,a,b) => cut(0,r,a,b);
    const vertical = (r,a,b) => cut(1,r,a,b);
    function spread(x,y) {
        // Alternating sleeves and diptychs. Neighbouring spreads have offset seams.
        const seed = mod(x*7+y*11,17);
        if(templates[seed])return templates[seed];
        const trio = (n) => {
            const s = n*3, k = seed+n*7;
            if (k%3 === 0 || k%5 === 0)
                return horizontal(.34,s,horizontal(.49,s+1,s+2));
            const stack = vertical(k%2 ? .45 : .56,s+1,s+2);
            return k%4 < 2 ? horizontal(.46,s,stack) : horizontal(.54,stack,s);
        };
        templates[seed]=seed%2
            ? horizontal(.47,vertical(.44,trio(0),trio(2)),vertical(.56,trio(1),trio(3)))
            : vertical(.5,horizontal(.55,trio(0),trio(1)),horizontal(.45,trio(2),trio(3)));
        return templates[seed];
    }

    // Propagate the selected sleeve's minimum footprint up the tree, then
    // resolve each shared seam exactly once. No holes, even mid-transition.
    function resolve(tree,selected=-1,limitX=Infinity,limitY=Infinity) {
        // Seventeen patterns, one viewport shape per pattern, thirteen poses
        // per shape. Nothing is keyed by travel distance or library length.
        let cache=solutions.get(tree);
        if(!cache||cache.x!==limitX||cache.y!==limitY) {
            cache={x:limitX,y:limitY,poses:[]};
            solutions.set(tree,cache);
        }
        const pose=selected+1;
        if(cache.poses[pose])return cache.poses[pose];
        const out=[];
        function measure(node) {
            if (typeof node==='number') {
                const max=node===selected ? [Math.max(1.06,limitX),Math.max(2,limitY)] : [Infinity,Infinity];
                const min=node===selected ? [Math.min(5.1,max[0]),Math.min(5,max[1])] : [1.06,1];
                return {slot:node,min,max};
            }
            const a=measure(node.a), b=measure(node.b), min=[],max=[];
            for (let i=0;i<2;i++) {
                min[i]=node.axis===i ? a.min[i]+b.min[i] : Math.max(a.min[i],b.min[i]);
                max[i]=node.axis===i ? a.max[i]+b.max[i] : Math.min(a.max[i],b.max[i]);
            }
            return {a,b,min,max,axis:node.axis,ratio:node.ratio};
        }
        function place(node,x,y,w,h) {
            if (node.slot!==undefined) { out[node.slot]=Object.freeze([x,y,x+w,y+h]); return; }
            const {a,b,axis,ratio}=node;
            const span=axis ? h : w;
            const d=clamp(span*ratio,Math.max(a.min[axis],span-b.max[axis]),Math.min(span-b.min[axis],a.max[axis]));
            if (axis) {
                place(a,x,y,w,d);
                place(b,x,y+d,w,h-d);
            } else {
                place(a,x,y,d,h);
                place(b,x+d,y,w-d,h);
            }
        }
        place(measure(tree),0,0,width,height);
        cache.poses[pose]=Object.freeze(out);
        return cache.poses[pose];
    }

    function unitFor(w,h,zoom) {
        // Keep room for a single poster and its action in a phone's short axis.
        const base=Math.max(69,(w+96)/16.8,(h+96)/11.2,Math.min(w/13,h/8.4));
        return Math.max(48,Math.ceil((w+96)/24),Math.ceil((h+96)/16),
            Math.min(Math.floor((h-24)/2),Math.round(base*zoom)));
    }
    function visible(cx,cy,w,h,u) {
        const rx=(w/2+48)/u, ry=(h/2+48)/u, result=[];
        for(let y=Math.floor((cy-ry)/height);y<=Math.floor((cy+ry)/height);y++)
            for(let x=Math.floor((cx-rx)/width);x<=Math.floor((cx+rx)/width);x++)
                result.push([x,y]);
        return result;
    }
    function index(x,y,slot,count) {
        // Stride on trios, not whole spreads. With 36 results a naive
        // 3-spread stride would repeat every cover directly underneath.
        const stride=Math.max(4,Math.round(Math.sqrt(count/3)));
        const col=2*x+(Math.floor(slot/3)%2), row=2*y+Math.floor(slot/6);
        return mod((col+row*stride)*3+slot%3,count);
    }
    // Keep every result unique on a small shelf. The native scroll area grows
    // vertically only when the rows no longer fit.
    function finite(count,w,h,zoom=1,selected=-1) {
        if(!count)return [];
        const H=Math.min(h*.91,Math.sqrt(count)*h*.44), W=Math.min(w*.936,H*Math.sqrt(count)*.81);
        const bw=Math.max(1,Math.min(w-8,W*zoom)),bh=Math.max(1,H*zoom);
        const cells=[], weights=[1.72,.95,1.15,.83,1.43,1.03,.87];
        // Keep split topology fixed while the selected cover grows.
        function split(i,n,x,y,r,b,idealW,idealH){
            if(n===1){cells[i]=[x,y,r,b].map(Math.round);return}
            const across=idealW>idealH*.89,k=Math.floor(n/2);
            let total=0,left=0;
            for(let j=i;j<i+n;j++){
                const weight=weights[j%weights.length];
                total+=weight;
                if(j<i+k)left+=weight;
            }
            const base=left/total;
            let ratio=base;
            if(selected>=i&&selected<i+n){
                const gain=weights[selected%weights.length]*1.25;
                ratio=(left+(selected<i+k?gain:0))/(total+gain);
            }
            const X=across?x+(r-x)*ratio:r,Y=across?b:y+(b-y)*ratio;
            split(i,k,x,y,X,Y,idealW*(across?base:1),idealH*(across?1:base));
            split(i+k,n-k,across?X:x,across?y:Y,r,b,idealW*(across?1-base:1),idealH*(across?1:1-base));
        }
        const x=(w-bw)/2,y=Math.max(4,(h-bh)/2);
        split(0,count,x,y,x+bw,y+bh,bw,bh);
        return cells;
    }
    // Invert the repeating trio stride. A result may have multiple visible
    // copies. Score the local neighbourhood, then minimise camera travel.
    function locate(indices,count,offset,center,span,exact=false) {
        if(!indices.length)return null;
        const stride=Math.max(4,Math.round(Math.sqrt(count/3)));
        const [cx,cy]=center;
        const wanted=new Set(indices), cells=new Map();
        const rects=(x,y)=>{
            const key=x+','+y;
            if(!cells.has(key))cells.set(key,resolve(spread(x,y)));
            return cells.get(key);
        };
        let best=null;
        const base=(cx/6-.5+(cy/4-.5)*stride)*3;
        for(const id of indices.slice(0,exact?1:100)){
            const start=id-offset, near=Math.round((base-start)/count);
            for(let k=near-1;k<=near+1;k++){
                const n=start+k*count, trio=Math.floor(n/3);
                const line=Math.round((trio-cx/6+.5)/stride);
                for(let row=line-1;row<=line+1;row++){
                    const col=trio-row*stride, x=Math.floor(col/2),y=Math.floor(row/2);
                    const slot=mod(row,2)*6+mod(col,2)*3+mod(n,3);
                    const [l,t,r,b]=rects(x,y)[slot];
                    const a=x*width+(l+r)/2,d=y*height+(t+b)/2;
                    const travel=Math.hypot((a-cx)/span[0],(d-cy)/span[1]);
                    let density=0;
                    if(!exact&&indices.length>1){
                        const seen=new Set();
                        for(const [i,j] of visible(a,d,span[0]*100,span[1]*100,100)){
                            rects(i,j).forEach(([u,v,q,s],z)=>{
                                const other=mod(index(i,j,z,count)+offset,count);
                                if(!wanted.has(other)||seen.has(other))return;
                                if(Math.abs(i*width+(u+q)/2-a)<span[0]*.47&&Math.abs(j*height+(v+s)/2-d)<span[1]*.47)seen.add(other);
                            });
                        }
                        density=seen.size;
                    }
                    const score=density*2-travel*.16;
                    if(!best||score>best.score)best={id,center:[a,d],score,slot,x,y};
                }
            }
        }
        return best;
    }

    return Object.freeze({width,height,locate,clamp,spread,resolve,unitFor,visible,index,finite});
});

