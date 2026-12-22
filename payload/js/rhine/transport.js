/* Rhine · front-loading disc transport. Only meshes belonging to the chosen actor
   move. The hinged part IS its existing cover. The CD keeps the same geometry,
   label texture and pivot all the way from its jewel case to the motor. */
export function createTransport({ THREE:T, M, C, camera, getOwner, onPhase, invalidate }) {
    const PI=Math.PI, D=PI/180, MID=C.h*.5, hingeX=-C.w*.5+.20, hingeZ=-.059;
    const center=.09, radius=1.525, deckX=4.76, deckY=MID-.06, seatZ=.462;
    const fx=new T.Group(), bed=new T.Group(), hinge=new T.Group(), inner=new T.Group();
    const disc=new T.Group(), receiver=new T.Group(), gate=new T.Group(), pressure=new T.Group();
    const pos=new T.Vector3(), test=new T.Vector3(), axis=new T.Vector3();
    const owned=new Set(), moved=[];
    let holder=null, requested=null, resolve=null, t=0, target=0, phase='closed';
    const ray=new T.Raycaster(), mouse=new T.Vector2();
    let insertPrint,sheet,hot=false;
    let ink=null, motor=null, led=null, shadow=null, catchLight=null, spindle=null;
    const HOLD=.446;
    let openTime=0, reading=false, book=0;
    let highlight=0, aim=0;
    function skim(value){
        if(!reading||aim===value)return;
        aim=value;invalidate();
    }
    function leaveDossier(){
        if(reading)clear();
    }
    function mesh(g,m,parent,x=0,y=0,z=0,name='') {
        const o=new T.Mesh(g,m);owned.add(g);owned.add(m);
        o.position.set(x,y,z);o.name=name;parent.add(o);return o;
    }
    const finish=(color,roughness=.42,metalness=.32,extra={})=>new T.MeshStandardMaterial({color,roughness,metalness,...extra});
    const basic=(color,extra={})=>new T.MeshBasicMaterial({color,...extra});
    const face=(g,m,parent,x,y,z,name)=>mesh(g,m,parent,x,y,z,name);
    const line=(par,w,h,d,x,y,z,m)=>mesh(new T.BoxGeometry(w,h,d),m,par,x,y,z);
    const circle=(par,r,z,mat,x=0,y=0)=>mesh(new T.CircleGeometry(r,100),mat,par,x,y,z);
    const ring=(par,r,w,z,m,x=0,y=0)=>mesh(new T.RingGeometry(r-w,r,128),m,par,x,y,z);
    const rim=(par,r,w,z,m,x=0,y=0)=>mesh(new T.TorusGeometry(r,w,8,112),m,par,x,y,z);
    function slab(w,h,r,d,b=.016) {
        const a=w/2,l=h/2,s=new T.Shape();
        s.moveTo(-a+r,-l);s.lineTo(a-r,-l);s.quadraticCurveTo(a,-l,a,-l+r);
        s.lineTo(a,l-r);s.quadraticCurveTo(a,l,a-r,l);s.lineTo(-a+r,l);
        s.quadraticCurveTo(-a,l,-a,l-r);s.lineTo(-a,-l+r);s.quadraticCurveTo(-a,-l,-a+r,-l);
        return new T.ExtrudeGeometry(s,{depth:d,bevelEnabled:b>0,bevelThickness:b,bevelSize:b,
            bevelSegments:2,curveSegments:6}).translate(0,0,-d/2);
    }
    function texture(w,h,draw) {
        const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
        const ctx=canvas.getContext('2d');draw(ctx,w,h);
        const m=new T.CanvasTexture(canvas);
        m.colorSpace=T.SRGBColorSpace;m.anisotropy=4;owned.add(m);return m;
    }
    function silk(parent,str,w,h,x,y,z,color='#c8dddb',reverse=false) {
        const tx=texture(768,90,(g,W,H)=>{
            g.fillStyle=color;g.textAlign='center';g.textBaseline='middle';
            g.font='600 62px "Bahnschrift", "Microsoft YaHei UI", sans-serif';g.fillText(str,W/2,H/2,W-12);
        });
        const o=mesh(new T.PlaneGeometry(w,h),basic('#ffffff',{map:tx,transparent:true,depthWrite:false}),parent,x,y,z);
        if(reverse)o.rotation.y=PI;
        return o;
    }
    // Balance actual glyph widths. Prefer word and punctuation boundaries,
    // but keep the complete title even when a single word is unusually wide.
    function titleLayout(g,title,width,height){
        const chars=Array.from(title);
        const breaks=new Set();
        if(typeof Intl.Segmenter==='function'){
            let n=0;
            for(const word of new Intl.Segmenter('zh-Hans',{granularity:'word'}).segment(title)){
                n+=Array.from(word.segment).length;breaks.add(n);
            }
        }
        // Keep short quoted phrases (and runs of digits) together when possible.
        const inside=new Set();
        for(const m of title.matchAll(/「[^「」]{1,8}」/gu)){
            const start=Array.from(title.slice(0,m.index)).length;
            for(let i=1;i<Array.from(m[0]).length;i++)inside.add(start+i);
        }
        const widths=[0];
        for(const c of chars)widths.push(widths.at(-1)+g.measureText(c).width);
        const total=widths.at(-1);
        let count=1;
        while(count<chars.length && (count+.7)**2*1.21*width<=total/100*height)count++;
        if(total<=100*width/119)count=1;
        const target=total/count;
        // Minimise ragged lines, avoiding stranded punctuation or season suffixes.
        let costs=new Map([[0,{cost:0,lines:[]}]]);
        for(let row=1;row<=count;row++){
            const next=new Map();
            for(const [from,path] of costs){
                for(let to=from+1;to<=chars.length-count+row;to++){
                    const w=widths[to]-widths[from];
                    if(w>target*1.85 && to>from+1)break;
                    if(row===count && to!==chars.length)continue;
                    const a=chars[to-1],b=chars[to]||'';
                    let cost=path.cost+((w-target)/target)**2*32;
                    if(b&&(/^[，。、」！？：,.!?&）】》]/.test(b)||/[「（【《]$/.test(a)))cost+=24;
                    if(b&&/[0-9a-z]/i.test(a)&&/[0-9a-z]/i.test(b))cost+=8;
                    if(inside.has(to))cost+=12;
                    if(b&&!breaks.has(to))cost+=.65;
                    if(/[，。！？、：」]/.test(a))cost-=.82;
                    if(!next.has(to)||next.get(to).cost>cost)next.set(to,{cost,lines:[...path.lines,chars.slice(from,to).join('').trim()]});
                }
            }
            costs=next;
        }
        const lines=costs.get(chars.length)?.lines||[title];
        const widest=Math.max(1,...lines.map(s=>g.measureText(s).width));
        return {lines,size:Math.min(161,100*width/widest,height/(lines.length*1.21))};
    }
    function printTitle(item){
        if(sheet.userData.work===item.id&&sheet.userData.title===item.title)return;
        const g=sheet.image.getContext('2d'),W=sheet.image.width,H=sheet.image.height;
        const title=item.title.replace(/\s+/g,' ').trim();
        const type=size=>{g.font='800 '+size+'px "Noto Serif SC","Songti SC","Microsoft YaHei UI",serif';};
        type(100);
        const {lines,size}=titleLayout(g,title,858,402);
        const font=Math.min(size,117),pitch=font*1.26;
        const height=lines.length*pitch;
        const center=Math.max(171,63+height/2);
        const bottom=center+height/2;
        sheet.userData={work:item.id,title:item.title,lines:lines.length,
            complete:lines.join('').replace(/\s/g,'')===title.replace(/\s/g,'')};
        insertPrint.material.uniforms.drop.value=Math.max(0,(bottom-245)/H);
        g.clearRect(0,0,W,H);g.textAlign='center';g.textBaseline='middle';
        const fade=g.createLinearGradient(0,bottom-28,0,bottom+190);
        fade.addColorStop(0,'#f9f6ec');fade.addColorStop(1,'#f9f6ec00');
        g.fillStyle=fade;g.fillRect(0,0,W,H);
        type(font);g.fillStyle='#153c65';
        lines.forEach((s,i)=>g.fillText(s,558,center+(i-(lines.length-1)/2)*pitch,858));
        sheet.needsUpdate=true;
    }
    function build() {
        const alloy=finish('#839e9e',.28,.58),nickel=finish('#d0e2db',.26,.68),ice=finish('#c3d8d0',.40,.25);
        const coal=finish('#172526',.36,.3),rubber=finish('#071111',.64,.05),smoke=finish('#344648',.32,.48);
        const wall=finish('#385253',.36,.42),dark=basic('#050a0b'),foil=basic('#bce5ce');
        const sun=basic('#f5c579');
        fx.name='Rhine / signed transport';bed.name='Jewel base';hinge.name='Cover hinge';disc.name='Single CD';
        receiver.name='RH / 01 transport';gate.name='Hinged visor';pressure.name='Magnetic bridge';
        fx.add(bed,disc,receiver);hinge.add(inner);receiver.add(gate,pressure);
        hinge.position.set(hingeX,0,hingeZ);inner.position.set(-hingeX,0,-hingeZ);
        // Recess, retaining rails and a sprung latch. Their front z stays behind the closed print.
        mesh(slab(C.w-.045,C.h-.045,.11,.045,.009),wall,bed,0,MID,-.098,'tray');
        mesh(slab(C.w-.17,C.h-.17,.1,.024,.006),coal,bed,.02,MID,-.062);
        for (const x of [-1.84,1.84]) line(bed,.042,C.h-.38,.047,x,MID,-.03,nickel);
        for (const y of [.109,C.h-.109]) line(bed,C.w-.38,.031,.047,.01,y,-.03,ice);
        for (const y of [.49,3.96]) line(bed,.11,.37,.09,1.797,y,.007,alloy);
        circle(bed,1.66,-.046,dark,center,MID);
        rim(bed,1.678,.039,-.04,smoke,center,MID);
        rim(bed,1.6,.014,-.03,nickel,center,MID);
        for (const r of [1.41,1.2,.6,.365])ring(bed,r,.014,-.032,wall,center,MID);
        circle(bed,.27,-.03,smoke,center,MID);rim(bed,.153,.018,.009,alloy,center,MID);
        for(let i=0;i<8;i++){
            const a=i*PI/4;
            const tab=line(bed,.045,.075,.067,center+.103*Math.cos(a),MID+.103*Math.sin(a),.004,ice);
            tab.rotation.z=a;
        }
        silk(bed,'R H I N E     /     D I S C      0 1',2.30,.24,0,.355,-.021);
        line(bed,1.6,.018,.012,-.55,C.h-.315,-.018,alloy);
        for(let k=0;k<13;k++)line(bed,.018,.1,.018,.48+k*.07,C.h-.317,-.018,k<3?foil:smoke);
        // Ink on the inside of the exact same door. The sleeve turns with its hinge.
        const leaf=new T.Group();leaf.position.set(.18,MID,-.081);leaf.rotation.y=PI;inner.add(leaf);
        mesh(slab(3.18,4.02,.04,.018,.002),ice,leaf,0,0,0);
        // Leave the original cool liner exposed around the paper. The spine
        // and stacked leaves have actual side faces when viewed edge-on.
        const pageW=2.61,pageH=3.57;
        const shadowMap=texture(512,672,(g,W,H)=>{
            g.shadowColor='rgba(0,8,13,.95)';g.shadowBlur=14;g.shadowOffsetX=7;g.shadowOffsetY=11;
            g.fillRect(35,36,W-70,H-72);
        });
        mesh(new T.PlaneGeometry(3.06,3.99),basic('#07171d',{map:shadowMap,transparent:true,depthWrite:false,opacity:.86}),
            leaf,.014,-.01,.015,'paper shadow');
        const pageEdge=finish('#baafa0',.92,.02);
        mesh(slab(pageW,pageH,.028,.08,.007),pageEdge,leaf,.032,-.034,.064,'page block');
        for(let i=0;i<3;i++){
            const n=i/2;
            mesh(slab(pageW,pageH,.018,.012,.002),basic(i===1?'#b2ae9f':'#e6e0cb'),
                leaf,.034-n*.025,-.031+n*.026,.105+.014*i,'folded leaf');
        }
        sheet=texture(1100,1504,()=>{});
        const plate=new T.ShaderMaterial({
            uniforms:{art:{value:null},rect:{value:new T.Vector4()},sheet:{value:sheet},drop:{value:0}},
            vertexShader:'varying vec2 st;void main(){st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
            fragmentShader:`
                uniform sampler2D art, sheet;
                uniform float drop;
                uniform vec4 rect;
                varying vec2 st;
                void main(){
                    vec2 p=vec2(st.x,1.-st.y);
                    vec2 uv=rect.xy+(p-vec2(0.,drop*.8))*rect.zw;
                    vec2 d=max(fwidth(uv)*.8,rect.zw/vec2(510.,720.));
                    d=min(d,rect.zw*.01);
                    uv=clamp(uv,rect.xy+d,rect.xy+rect.zw-d);
                    vec3 color=texture2D(art,uv).rgb;
                    vec3 l=sqrt(texture2D(art,uv-vec2(d.x,0.)).rgb);
                    vec3 r=sqrt(texture2D(art,uv+vec2(d.x,0.)).rgb);
                    vec3 u=sqrt(texture2D(art,uv-vec2(0.,d.y)).rgb);
                    vec3 b=sqrt(texture2D(art,uv+vec2(0.,d.y)).rgb);
                    float value=dot(sqrt(color),vec3(.23,.67,.10));
                    float edge=max(length(r-l),length(b-u));
                    vec3 mean=(r+l+u+b)*.25;
                    float thin=smoothstep(.012,.19,dot(mean,vec3(.23,.67,.10))-value);
                    float stroke=max(.54*thin,.57*smoothstep(.13,.67,edge)*(1.-smoothstep(.38,.9,value)));
                    // Two inks on uncoated stock. Keep the fold, the tabs'
                    // contact shadows and the printed title in page coordinates.
                    vec3 navy=vec3(.009,.058,.159),stock=vec3(.815,.773,.648);
                    vec3 paper=mix(navy,stock,smoothstep(.19,.96,value)*(1.-stroke));
                    float fold=exp(-abs(p.x-.965)*135.);
                    float stockLight=1.-.20*fold-.13*smoothstep(.95,1.,p.x);
                    float tab=1.-smoothstep(.057,.085,abs(abs(p.y-.5)-.37));
                    stockLight*=1.-.48*tab*(1.-smoothstep(.055,.107,p.x));
                    vec4 text=texture2D(sheet,st);
                    gl_FragColor=vec4(mix(paper,text.rgb*.69,text.a)*stockLight,1.);
                    #include <tonemapping_fragment>
                    #include <colorspace_fragment>
                }`
        });
        insertPrint=mesh(new T.PlaneGeometry(pageW,pageH),plate,leaf,0,0,.145,'illustrated booklet');
        // Two bent clips are anchored outside the paper and bridge the stack.
        const clipFinish=finish('#b4c9d0',.23,.53);
        const clipGlass=finish('#b1ced5',.16,.24,{transparent:true,opacity:.43,depthWrite:false});
        for(const y of [-1.33,1.33]){
            mesh(slab(.155,.37,.045,.16,.01),smoke,leaf,-1.467,y,.09,'clip anchor');
            mesh(slab(.405,.322,.055,.024,.008),clipGlass,leaf,-1.336,y,.196,'clip window');
            for(const sign of [-1,1]){
                const edge=y+sign*.145;
                mesh(slab(.384,.036,.017,.027,.005),clipFinish,leaf,-1.345,edge,.197,'clip rail');
                line(leaf,.312,.007,.005,-1.35,edge+.009,.216,ice);
            }
            mesh(slab(.082,.30,.036,.037,.009),clipFinish,leaf,-1.163,y,.18,'spring lip');
            line(leaf,.008,.209,.008,-1.147,y,.208,ice);
            line(leaf,.05,.19,.016,-1.473,y,.192,alloy);
        }
        // Two-sided moulded rim, transparent centre, diffraction band and printed recording surface.
        const geo=new T.RingGeometry(.161,radius,192,2);
        const uv=geo.getAttribute('uv'),coord=geo.getAttribute('position');
        for(let i=0;i<uv.count;i++) uv.setXY(i,.5+coord.getX(i)/radius*.5,.5-coord.getY(i)/radius*.5);
        ink=new T.ShaderMaterial({
            side:T.DoubleSide,uniforms:{art:{value:null},rect:{value:new T.Vector4()},hot:{value:0},skim:{value:0},spin:{value:0},lift:{value:0}},
            vertexShader:[
                'varying vec2 p; varying vec3 eye; varying vec3 n;',
                'void main(){p=uv;vec4 q=modelViewMatrix*vec4(position,1.);',
                'eye=q.xyz; n=normalMatrix*normal;gl_Position=projectionMatrix*q;}'
            ].join('\n'),
            fragmentShader:[
                'uniform sampler2D art;uniform vec4 rect;uniform float spin, lift, hot, skim;varying vec2 p; varying vec3 eye; varying vec3 n;',
                'void main(){vec2 v=p-.5;float r=2.*length(v),a=atan(v.y,v.x);',
                'vec2 q=vec2(.5)+v*vec2(1.05,.74);vec3 print1=texture2D(art,rect.xy+q*rect.zw).rgb;',
                // Use the angular cone of the incident softbox. Rotation of the print
                // does not rotate the reflection. Filter the radial ink at pixel width.
                'vec3 ref=reflect(normalize(eye),normalize(n));',
                'float angle=a-spin+ref.x*.92-ref.y*.33+.52*skim;',
                'float beam=pow(max(0.,cos(angle*2.+r*.35)),15.);',
                'vec3 dif=.54+.43*cos(vec3(0.,2.1,4.2)+angle*3.+ref.y*4.+r*8.);',
                'float aa=max(.001,fwidth(r)*.66);',
                'float vinyl=sin(r*340.)*.018*(1.-smoothstep(.004,.009,aa));',
                'vec3 alloy=vec3(.17,.22,.245)+dif*(.26+beam*1.06)+beam*.55+vinyl;',
                // A translucent ink pass on silver. Pigment stays fixed to the
                // disc, the spectral fan follows the light as the disc turns.
                'float density=dot(print1,vec3(.2126,.7152,.0722));',
                'vec3 pigment=mix(vec3(density),print1,.59)*vec3(.83,1.,1.05);',
                'float sheen=pow(.5+.5*cos(2.*angle+.45),4.);',
                'vec3 foil=.5+.5*cos(3.*angle+ref.x*2.+r*.9+vec3(.15,2.24,4.33));',
                'vec3 dye=pigment*(.27+.16*sheen+.21*foil);',
                'dye+=(.21+.79*density)*(.025+.23*sheen+.12*beam)*(.24+.76*foil);',
                'dye+=abs(skim)*pow(max(0.,cos(2.*angle+.32)),12.)*vec3(.07,.09,.1);',
                'vec3 c=mix(dye,alloy,smoothstep(.868-aa,.868+aa,r));',
                'c=mix(alloy*.72,c,smoothstep(.229-aa,.229+aa,r));',
                'c=mix(vec3(.10,.19,.20)+.26*beam,c,smoothstep(.17-aa,.17+aa,r));',
                'float edge1=1.-smoothstep(.003-aa,.003+aa,abs(r-.266));',
                'float edge2=1.-smoothstep(.003-aa,.003+aa,abs(r-.831));',
                'c=mix(c,vec3(.97,.98,.89),max(max(edge1,edge2),smoothstep(.984-aa,.984+aa,r)));',
                'gl_FragColor=vec4(c*(1.+lift*.095+hot*.11)+hot*smoothstep(.84,.95,r)*vec3(.12,.41,.26),1.);',
                '#include <tonemapping_fragment>','#include <colorspace_fragment>','}'].join('\n')
        });
        mesh(geo,ink,disc,0,0,.01,'printed surface');
        rim(disc,radius-.011,.012,.004,nickel);
        rim(disc,.168,.009,.012,nickel);
        ring(disc,.32,.012,.013,ice);
        shadow=circle(bed,radius,-.018,basic('#000',{transparent:true,opacity:.55,depthWrite:false}),center,MID);
        // Front-loading receiver: bevelled alloy chassis, separate motor well and glass keeper.
        mesh(slab(4.60,4.66,.24,.55,.055),alloy,receiver,0,0,-.405);
        mesh(slab(4.46,4.51,.18,.12,.028),coal,receiver,0,0,-.092);
        mesh(slab(4.29,4.30,.17,.035,.009),smoke,receiver,0,0,-.012);
        circle(receiver,1.91,.013,rubber);rim(receiver,1.9,.044,.037,alloy);
        rim(receiver,1.782,.025,.033,nickel);
        circle(receiver,1.66,.041,dark);rim(receiver,1.63,.042,.046,smoke);
        ring(receiver,1.465,.06,.043,wall);ring(receiver,1.25,.024,.044,alloy);
        for(let i=0;i<32;i++){
            const a=i*PI/16;
            line(receiver,.08,.029,.018,1.707*Math.cos(a),1.707*Math.sin(a),.035,i%4===0?ice:wall).rotation.z=a;
        }
        motor=circle(receiver,.38,.068,alloy);
        spindle=mesh(new T.CylinderGeometry(.118,.128,.23,32).rotateX(PI/2),nickel,receiver,0,0,.136,'spindle');
        rim(receiver,.34,.016,.082,ice);
        for(const x of [-2.11,2.11]){
            line(receiver,.058,3.68,.063,x,0,.06,alloy);
            line(receiver,.015,3.48,.008,x-.012,0,.10,ice);
            for(const y of [-1.94,1.94])circle(receiver,.058,.096,nickel,x,y);
        }
        for(let n=0;n<11;n++)line(receiver,.024,.18,.026,.92+n*.075,1.959,.026,dark);
        silk(receiver,'R H I N E    /    0 1',1.37,.19,-1.129,1.945,.045);
        silk(receiver,'OPTICAL  DRIVE',1.445,.176,-1.095,-1.942,.046);
        ring(receiver,.295,.082,.083,wall);
        rim(receiver,.21,.012,.09,nickel);
        circle(receiver,.097,.26,dark);
        for(const x of [-1.97,1.97])for(const y of [-1.89,1.89]){
            circle(receiver,.073,.078,coal,x,y);circle(receiver,.045,.092,alloy,x,y);
            line(receiver,.07,.015,.011,x,y,.099,rubber).rotation.z=.62;
        }
        led=line(receiver,.38,.088,.035,1.542,-1.953,.055,basic('#897e51'));
        line(receiver,.11,.088,.035,1.236,-1.953,.055,sun);
        // A hinged smoked visor and its own magnetic clamp.
        mesh(slab(3.94,3.88,.17,.027,.012),finish('#779892',.19,.14,{opacity:.23,transparent:true,depthWrite:false}),gate,0,0,.014);
        for(const y of [-1.89,1.89])line(gate,3.78,.027,.042,0,y,.043,nickel);
        line(gate,1.44,.089,.056,0,-1.856,.037,ice);
        line(pressure,1.996,.164,.091,.983,0,.021,alloy);
        line(pressure,1.885,.022,.021,.971,-.03,.075,ice);
        circle(pressure,.333,.074,coal);circle(pressure,.24,.079,alloy);rim(pressure,.236,.019,.081,ice);
        catchLight=ring(pressure,.173,.036,.086,foil);
        for(const part of [fx,hinge])part.traverse(o=>{if(o.isMesh)o.frustumCulled=true;});
    }
    const fork=new T.Group();
    function attach(actor){
        if(!ink){
            build();
            fork.position.set(2.015,0,.29);
            receiver.add(fork);
            fork.add(gate,pressure);
            gate.position.set(-2.015,0,0);
            pressure.position.set(-2.015,0,.068);
        }
        hot=false;holder=actor;openTime=0;highlight=aim=0;
        printTitle(actor.item);
        // Parenting with an exact inverse offset preserves the final closed frame.
        // Keep the spindle rail and the turntable's date flag outside the door.
        const children=actor.group.children.slice(0,9);
        for(const part of children) {
            if(part===children[3])continue;
            moved.push(part);
            inner.add(part);
        }
        actor.group.add(hinge,fx);
        hinge.rotation.y=0;
    }
    function detach(){
        if(!holder)return;
        const g=holder.group;
        g.remove(fx,hinge);
        for(const m of moved)g.add(m);
        // The solid hinge rail is index 3 in a resting actor. Restore ordering
        // for the next pickup even if this was a turntable case with date pins.
        const keep=g.children.filter(o=>o!==holder.plate && o!==holder.stem && !moved.includes(o));
        const order=moved.slice();order.splice(3,0,...keep);
        if(holder.plate)order.push(holder.plate,holder.stem);
        g.children.splice(0,g.children.length,...order);
        moved.length=0;holder=null;
    }
    function setPhase(v){
        if(phase===v)return;
        phase=v;
        if(onPhase)onPhase(v);
    }
    function settleRequest(value){
        const done=resolve;resolve=null;if(done)done(value);
    }
    function to(id,intent) {
        reading=false;
        if(intent==='close'){
            requested=null;target=0;settleRequest(false);
            if(!holder || t===0){clear();return Promise.resolve(true);}
        }else{
            if(holder && String(holder.item.id)!==String(id))clear();
            requested=String(id);target=intent==='inspect'?HOLD:1;
            settleRequest(false);
        }
        const pending=new Promise(done=>{resolve=done;});
        invalidate();
        return pending;
    }
    function clear(){
        reading=false;book=0;
        hot=false;t=target=0;requested=null;settleRequest(false);detach();setPhase('closed');invalidate();
    }
    function update(dt,snap,dossier) {
        // The dossier borrows the real hinge. The player takes it over in
        // place, widening the camera to include the drive before lifting.
        if(dossier&&!requested&&!holder){
            const a=getOwner();
            if(!a)return true;
            attach(a);reading=true;target=HOLD;
        }
        if(reading)target=dossier?HOLD:0;
        if(!holder && requested){
            const actor=getOwner();
            if(!actor)return true;
            if(String(actor.item.id)!==requested){clear();return false;}
            attach(actor);
        }
        if(!holder)return false;
        // Cancelling a track from an open dossier should give its disc back
        // to the booklet. Closing to zero would reverse the carriage twice
        // and reopen the same case as soon as the dossier gets another frame.
        if(dossier&&!requested&&!reading&&target===0){
            if(snap){t=HOLD;book=1;}
            else if(t>HOLD)t=Math.max(HOLD,t-dt/1.68);
            else book=Math.min(1,book+dt/.54);
            if(t<=HOLD&&book===1){
                reading=true;
                target=HOLD;
                setPhase('closed');
            }
            return true;
        }
        const toBook=reading&&dossier?1:0;
        if(!toBook)aim=0;
        highlight=snap?0:M.lerp(highlight,aim,1-Math.exp(-dt*13));
        if(Math.abs(highlight-aim)<.002)highlight=aim;
        if(snap)book=toBook;
        else book+=M.clamp(toBook-book,-dt/.54,dt/.54);
        if(snap)t=target;
        else if(!reading&&book>0&&target>0)return true;
        else if(t<target){
            // Hit the fully opened pose even on a slow frame. Keep the actual
            // lid and spindle in view before the same disc begins its flight.
            if(t<HOLD)t=Math.min(HOLD,target,t+dt/2.92);
            else if(t===HOLD&&openTime<.36)openTime+=dt;
            else t=Math.min(target,t+dt/2.92);
        }
        else if(t>target)t=Math.max(target,t-dt/1.68);
        return t!==target||book!==toBook||(!snap&&aim!==highlight);
    }
    function range(a,b) {return M.smooth((t-a)/(b-a));}
    function focus(){return range(0,.29);}
    function place(exchange){
        if(!holder)return;
        const view=focus(), lid=exchange ? exchange.lid : range(.15,.406), grip=range(.453,.554);
        const transfer=range(.507,.806), insert=range(.785,.885), lock=range(.863,.985);
        const shutter=range(.175,.417)-lock;
        // Travel on a shallow rail from camera right. The weekly turntable
        // is only a few tenths above the floor, so an under-stage entrance
        // slices the front plate. Use the same track in both directions.
        const catalogue=M.smooth(book);
        const reveal=reading?0:range(.10,.418)*(1-catalogue);
        const theta=holder.group.rotation.y;
        // Spin the entire selected object in world space, never its constituent prints.
        if (holder.row>=0) holder.group.rotation.y=M.lerp(theta,-.036,view);
        // Secondary travel lives within the primary stroke. Reverse and
        // reduced-motion paths use the very same endpoints, with no timers.
        const flex=range(.358,.405)-range(.405,.446);
        hinge.rotation.y=-(lid*153.5+flex*2.7)*D;
        fx.visible=t>.002;
        bed.visible=t>.151;
        disc.visible=t>.151;
        const away=1-reveal, sweep=Math.sin(Math.PI*away);
        // The open booklet uses a much wider, left-weighted composition.
        // Park farther out while the camera still shows the catalogue panel.
        const park=camera.aspect<=1.13?0:catalogue*Math.max(4.4,2.45*camera.aspect);
        const rail=M.lerp(Math.max(16,12*camera.aspect),Math.max(6,3.35*camera.aspect),view)+park;
        receiver.position.set(deckX+rail*away,deckY+.26*sweep+.13*away,seatZ-.09-2.1*away);
        receiver.rotation.y=-.46*away;
        receiver.visible=reveal>0;
        fork.rotation.y=shutter*100*D;
        spindle.position.z=.115+insert*.036;
        led.material.color.set(t>.88?'#b6ffbb':t>.48?'#ffb05e':'#899f9a');
        // Seat the spindle first. Only then can the sprung pressure arm land.
        const press=range(.944,.984),rebound=range(.981,.989)-range(.989,1);
        pressure.position.z=.068+.115*(1-press)+.016*rebound;
        catchLight.visible=t>.98;
        const arc=Math.sin(Math.PI*transfer);
        disc.position.set(M.lerp(center,deckX,transfer),M.lerp(MID,deckY,transfer)+.54*arc,
            -.012+grip*1.13+.75*arc+transfer*.43-insert*(1.548-seatZ));
        disc.rotation.set(.115*arc,-.32*arc,-PI*(.12*grip+.42*transfer+1.64*range(.86,1)));
        shadow.material.opacity=.52*(1-grip);
        const u=holder.print.uniforms;
        ink.uniforms.art.value=u.uMix.value>.5?u.tB.value:u.tA.value;
        ink.uniforms.rect.value.copy(u.uMix.value>.5?u.uRectB.value:u.uRectA.value);
        ink.uniforms.spin.value=disc.rotation.z;
        ink.uniforms.skim.value=highlight;
        insertPrint.material.uniforms.art.value=ink.uniforms.art.value;
        insertPrint.material.uniforms.rect.value.copy(ink.uniforms.rect.value);
        ink.uniforms.hot.value=hot&&t===HOLD?1:0;
        ink.uniforms.lift.value=grip-insert;
        if(holder.plate&&t>=.065)holder.stem.visible=holder.plate.visible=false;
        if(reading)return;
        if(target===HOLD&&t===HOLD)openTime=.36;
        if(target<t)setPhase('returning');
        else if(t<.15)setPhase('align');
        else if(t<.434)setPhase('unfold');
        else if(t<=HOLD)setPhase('open');
        else if(t<.54)setPhase('lift');
        else if(t<.785)setPhase('flight');
        else if(t<.885)setPhase('insert');
        else if(t<1)setPhase('lock');
        else setPhase('seated');
    }
    function frame(v,aspect){
        if(!holder)return;
        const a=focus(),g=holder.group,angle=g.rotation.y,follow=range(.432,.842),lock=range(.88,1);
        const x=.84+follow*.40+lock*1.56;
        // Reframe around the actual case, even for a work picked from the weekly turntable.
        v.ax=M.lerp(v.ax,g.position.x+x*Math.cos(angle)-M.HERO_CENTER[0],a);
        v.az=M.lerp(v.az,g.position.z-x*Math.sin(angle)-M.HERO_CENTER[2],a);
        v.dy=M.lerp(v.dy,g.position.y+MID-M.HERO_CENTER[1]+.05,a);
        v.sx=M.lerp(v.sx,.475,a);v.sy=M.lerp(v.sy,.485,a);
        v.dist=M.lerp(v.dist,42-8*follow,a);
        v.span=M.lerp(v.span,Math.max(7.78,15.35/aspect)*(1-.195*lock),a);
        v.yaw=M.lerp(v.yaw,-angle/D-6+follow*9,a);
        v.el=M.lerp(v.el,15-8*follow,a);
        v.aperture=M.lerp(v.aperture,1.23,a);
        v.maxBlur=M.lerp(v.maxBlur,23,a);v.spots*=1-a;
        v.fogNear=M.lerp(v.fogNear,1.47,a);v.fogFar=M.lerp(v.fogFar,10.05,a);
        v.rightS*=1-a;v.topS=M.lerp(v.topS,.65,a);v.bottomS=M.lerp(v.bottomS,.82,a);
        v.bottom0=M.lerp(v.bottom0,.055,a);v.bottom1=M.lerp(v.bottom1,.292,a);v.bottomS=M.lerp(v.bottomS,.973,a);
        if(book>0){
            const b=M.smooth(book)*a,narrow=aspect<=1.13;
            v.ax=M.lerp(v.ax,g.position.x-1.72*Math.cos(angle)-M.HERO_CENTER[0],b);
            v.az=M.lerp(v.az,g.position.z+1.72*Math.sin(angle)-M.HERO_CENTER[2],b);
            v.sx=M.lerp(v.sx,narrow ? .5 : .252,b);
            v.sy=M.lerp(v.sy,narrow ? .28 : .548,b);
            v.span=M.lerp(v.span,narrow?12.2:Math.max(8.95,17.2/aspect),b);
            v.el=M.lerp(v.el,9,b);
            v.yaw=M.lerp(v.yaw,-angle/D-9,b);
            // Portrait puts the catalogue below the open case. Keep both
            // mask edges ordered while the camera shifts to the receiver.
            if(narrow){
                v.bottom0=M.lerp(v.bottom0,.515,b);
                v.bottom1=M.lerp(v.bottom1,.595,b);
            }
            v.bottomS=M.lerp(v.bottomS,narrow ? .982:.86,b);
            v.rightS=M.lerp(v.rightS,.95,b);
        }
    }
    function afterDraw(){
        if(!holder || t!==target)return;
        if(!t){reading=false;book=0;detach();setPhase('closed');}
        settleRequest(true);
    }
    function bounds(){
        if(!holder)return null;
        pos.setFromMatrixPosition(disc.matrixWorld).project(camera);
        axis.set(radius,0,0).applyMatrix4(disc.matrixWorld).project(camera);
        const dx=axis.x-pos.x,dy=(axis.y-pos.y)/camera.aspect;
        return {x:(pos.x+1)/2,y:(1-pos.y)/2,d:Math.hypot(dx,dy)};
    }
    function overPage(nx,ny){
        if(!reading||t<.34)return false;
        mouse.set(nx*2-1,1-ny*2);
        ray.setFromCamera(mouse,camera);
        return ray.intersectObject(insertPrint,false).length>0;
    }
    function overDisc(nx,ny) {
        if(!holder||phase!=='open'||target!==HOLD)return false;
        mouse.set(nx*2-1,1-ny*2);
        ray.setFromCamera(mouse,camera);
        if(!ray.ray.intersectPlane(facePlane.setFromNormalAndCoplanarPoint(
            axis.set(0,0,1).transformDirection(disc.matrixWorld),pos.setFromMatrixPosition(disc.matrixWorld)
        ),test))return false;
        return test.distanceToSquared(pos)<radius*radius;
    }
    const facePlane=new T.Plane();
    function illuminate(on){
        if(hot!==on){hot=on;invalidate();}
    }
    function describe() {
        if(!holder)return {phase,t,target,owner:null};
        return {phase,t,target,reading,book,owner:holder.item?.id,hinge:hinge.rotation.y/D,disc:disc.uuid,diameter:radius*2,
            booklet:sheet.userData.work,titleLines:sheet.userData.lines,titleComplete:sheet.userData.complete,skim:highlight,clamp:pressure.position.z,position:disc.position.toArray(),receiver:receiver.position.toArray(),gate:fork.rotation.y/D,
            projection:bounds(),onMotor:Math.hypot(disc.position.x-deckX,disc.position.y-deckY,disc.position.z-seatZ)<.004,
            lit:hot,inside:insertPrint?.visible,meshCount:owned.size,attached:moved.includes(holder.lamp)};
    }
    function playingFocus(){return focus()*(1-M.smooth(book));}
    return {canExchange:()=>reading&&book===1&&t===HOLD,to,clear,playingFocus,leaveDossier,skim,overPage,overDisc,illuminate,active:()=>Boolean(holder||requested),place,frame,afterDraw,update,focus,bounds,describe,
        destroy(){clear();for(const r of owned)r.dispose();owned.clear();}};
}
