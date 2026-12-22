        $(document).ready(function () {
            var taskList = [];
            var currentFilter = 'all';
            var addTaskModal = new bootstrap.Modal(document.getElementById('addTaskModal'));
            var autoRefreshInterval = null;

            // 格式化字节大小
            function formatBytes(bytes) {
                if (bytes === 0) return '0 B';
                const k = 1024;
                const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
                const i = Math.min(sizes.length-1,Math.max(0,Math.floor(Math.log(bytes) / Math.log(k))));
                return (bytes / Math.pow(k, i)).toFixed(2) + ' ' + sizes[i];
            }

            // 格式化速度
            function formatSpeed(bytesPerSecond) {
                if (bytesPerSecond === 0) return '0 KB/s';
                const k = 1024;
                const sizes = ['B/s', 'KB/s', 'MB/s', 'GB/s'];
                const i = Math.min(sizes.length-1,Math.max(0,Math.floor(Math.log(bytesPerSecond) / Math.log(k))));
                return (bytesPerSecond / Math.pow(k, i)).toFixed(2) + ' ' + sizes[i];
            }

            // 格式化时间
            function formatTime(seconds) {
                if (!seconds || seconds <= 0) return '—';
                if (seconds < 60) return Math.round(seconds) + ' 秒';
                if (seconds < 3600) return Math.round(seconds / 60) + ' 分钟';
                if (seconds < 86400) return Math.round(seconds / 3600) + ' 小时';
                return Math.round(seconds / 86400) + ' 天';
            }

            // 状态映射
            function getStatusInfo(state) {
                const statusMap = {
                    'WaitingForStart': { text: '等待开始', class: 'waitingforstart' },
                    'Starting': { text: '正在启动', class: 'starting' },
                    'Downloading': { text: '下载中', class: 'downloading' },
                    'Paused': { text: '已暂停', class: 'paused' },
                    'Seeding': { text: '做种中', class: 'seeding' },
                    'Stopping': { text: '正在停止', class: 'stopping' },
                    'Stopped': { text: '已停止', class: 'stopped' },
                    'Hashing': { text: '校验中', class: 'hashing' },
                    'Metadata': { text: '获取元数据中', class: 'metadata' },
                    'Error': { text: '错误', class: 'error' }
                };
                return Object.prototype.hasOwnProperty.call(statusMap,state)?statusMap[state]:{text:state||'等待中',class:'waitingforstart'};
            }

            // 获取状态对应的筛选类别
            function getFilterCategory(state, isDeleted) {
                if (isDeleted) {
                    return 'deleted';
                }
                if (state === 'Downloading' || state === 'Starting' || state === 'Hashing' || state === 'Metadata') {
                    return 'downloading';
                } else if (state === 'Seeding') {
                    return 'completed';
                } else if (state === 'Paused' || state === 'Stopped' || state === 'Stopping') {
                    return 'paused';
                } else if (state === 'Error') {
                    return 'failed';
                }
                return 'waiting';
            }

            // Keep nodes stable across polling, including keyboard focus and open file lists.
            const list=document.getElementById('taskList'), empty=document.getElementById('emptyState');
            const modal=document.getElementById('addTaskModal'), form=document.getElementById('addTaskForm');
            const filters=[...document.querySelectorAll('button[data-filter]')];
            const base='/api/v1/download/tasks', byId=new Map(), pending=new Set();
            const memo=history.state?.edQueue||{};
            const expanded=new Set(Array.isArray(memo.expanded)?memo.expanded.map(String):[]);
            let serial=0, loading=false, again=false, addBusy=false, first=true, feedback=null;
            const id=k=>document.getElementById(k);
            function elt(tag,cls,txt){
                const n=document.createElement(tag);
                if(cls)n.className=cls;
                if(txt!=null)n.textContent=txt;
                return n;
            }
            function icon(name){
                const n=elt('i','fas fa-'+name);n.setAttribute('aria-hidden','true');return n;
            }
            function setText(node,text){if(node.textContent!==String(text)) node.textContent=text;}
            function remember(){
                try{history.replaceState({...history.state,edQueue:{filter:currentFilter,expanded:[...expanded],top:scrollY}},'');}catch(_){}
            }
            function notice(text,error){
                clearTimeout(feedback);
                const bar=id('edTaskNotice');
                bar.querySelector('span').textContent=text;
                bar.hidden=!text;
                bar.classList.toggle('ed-task-error',!!error);
                if(text&&!error)feedback=setTimeout(()=>{bar.hidden=true;},4500);
            }
            id('edTaskDismiss').onclick=()=>notice('');
            const number=x=>Number.isFinite(+x)?Math.max(+x,0):0;
            const pct=x=>(100*Math.min(1,number(x))).toFixed(1);
            const key=t=>String(t.Id);
            function makeButton(action,name,label,cls=''){
                const btn=elt('button','btn btn-sm '+cls);
                btn.type='button';btn.dataset.taskAction=action;
                btn.append(icon(name),elt('span','',label));
                return btn;
            }
            function newRow(task){
                const el=elt('article','task-item');
                el.dataset.taskId=key(task);
                const index=++serial;
                const head=elt('div','task-header'), name=elt('h3','task-name'), right=elt('div','task-status-wrapper');
                name.id='ed-task-'+index;el.setAttribute('aria-labelledby',name.id);
                const fileBtn=makeButton('files','chevron-down','文件','task-files-toggle');
                const state=elt('span','task-status'), mark=elt('span','deleted-badge','回收站');
                right.append(fileBtn,mark,state);head.append(name,right);
                const info=elt('div','task-info');
                const fields=[['hdd','已获取'],['arrow-down','下载速度'],['arrow-up','上传速度'],['clock','剩余时间'],['percentage','已完成']].map(([symbol,title])=>{
                    const item=elt('div','task-info-item'), data=elt('span','ed-datum');
                    item.title=title;
                    item.append(icon(symbol),elt('span','visually-hidden',title+' '),data);info.append(item);return data;
                });
                const segment=elt('div','task-progress'),track=elt('div','progress'),bar=elt('div','progress-bar');
                bar.setAttribute('role','progressbar');bar.setAttribute('aria-label','下载进度');
                bar.setAttribute('aria-valuemin','0');bar.setAttribute('aria-valuemax','100');
                track.append(bar);segment.append(track);
                const ops=elt('div','task-actions'),files=elt('section','task-files');
                files.id='ed-files-'+index;files.hidden=true;
                fileBtn.setAttribute('aria-controls',files.id);
                el.append(head,info,segment,ops,files);
                return {el,name,state,mark,fields,bar,ops,files,fileBtn};
            }
            function patchFiles(row,t){
                const files=Array.isArray(t.Files)?t.Files:[];
                const open=files.length>0&&expanded.has(key(t));
                row.fileBtn.hidden=!files.length;
                setText(row.fileBtn.querySelector('span'),'文件 '+files.length);
                row.fileBtn.setAttribute('aria-expanded',String(open));row.files.hidden=!open;
                if(!open)return;
                if(!row.table){
                    row.table=elt('div','task-files-list show');
                    row.files.append(elt('h4','task-files-header','任务文件'),row.table);
                }
                files.forEach((f,i)=>{
                    const path=String(f.FilePath||f.Path||f.Name||'未知');
                    const filename=String(f.Name||path.split(/[\\/]/).pop()||'未知');
                    let file=row.table.children[i];
                    if(!file){
                        file=elt('div','task-file-item');
                        const head=elt('div','task-file-header'),n=elt('div','task-file-name');
                        n.append(icon('file-video'),elt('span'));
                        head.append(n,elt('div','task-file-progress-text'));
                        file.append(head,elt('div','task-file-path'));
                        row.table.append(file);
                    }
                    setText(file.querySelector('.task-file-name span'),filename);
                    setText(file.querySelector('.task-file-progress-text'),pct(f.Progress)+'%');
                    const line=file.querySelector('.task-file-path');
                    setText(line,path);line.hidden=path===filename;
                });
                while(row.table.children.length>files.length)row.table.lastChild.remove();
            }
            function patchRow(row,t){
                const s=t.State||t.StateText,raw=t.StateText||s,del=!!t.IsDeleted;
                const cat=getFilterCategory(s,del),status=getStatusInfo(raw);
                const progress=pct(t.Progress);
                row.el.dataset.status=raw;row.el.dataset.deleted=String(del);
                row.el.dataset.category=cat;row.el.classList.toggle('deleted',del);
                setText(row.name,t.Title||'未命名任务');
                row.state.className='task-status status-'+status.class;
                setText(row.state,status.text);row.mark.hidden=!del;
                const metrics=[
                    formatBytes(number(t.DownloadedBytes))+' / '+formatBytes(number(t.TotalBytes)),
                    formatSpeed(number(t.DownloadSpeed)),formatSpeed(number(t.UploadSpeed)),formatTime(number(t.RemainTime)),progress+'%'
                ];
                metrics.forEach((n,i)=>setText(row.fields[i],n));
                if(row.bar.getAttribute('aria-valuenow')!==progress){
                    row.bar.style.width=progress+'%';row.bar.setAttribute('aria-valuenow',progress);
                }
                const opsKey=s+'/'+del;
                if(row.opState!==opsKey){
                    const prev=row.ops.contains(document.activeElement);
                    row.ops.replaceChildren();
                    if(del){
                        row.ops.append(makeButton('restore','play','重新开始下载','btn-success'),makeButton('purge','trash-alt','彻底删除','btn-danger'));
                    }else{
                        if(['Downloading','Starting','WaitingForStart','Seeding'].includes(s))row.ops.append(makeButton('pause','pause','暂停','btn-warning'));
                        if(['Paused','Stopped','Error'].includes(s))row.ops.append(makeButton('resume','play','继续','btn-success'));
                        row.ops.append(makeButton('remove','times','移除','btn-secondary'),makeButton('purge','trash','删除文件','btn-danger'));
                    }
                    row.opState=opsKey;
                    if(prev)row.ops.firstElementChild?.focus({preventScroll:true});
                }
                row.ops.querySelectorAll('button').forEach(b=>b.disabled=pending.has(key(t)));
                patchFiles(row,t);
            }
            function renderTasks(){
                const entries=taskList.filter(t=>currentFilter==='all'||getFilterCategory(t.State,t.IsDeleted)===currentFilter);
                const live=new Set(entries.map(key)),all=new Set(taskList.map(key));
                for(const k of expanded)if(!all.has(k))expanded.delete(k);
                for(const [k,row] of byId)if(!live.has(k)){
                    if(row.el.contains(document.activeElement))filters.find(b=>b.dataset.filter===currentFilter)?.focus({preventScroll:true});
                    row.el.remove();byId.delete(k);
                }
                entries.forEach((t,i)=>{
                    const k=key(t);
                    let row=byId.get(k);
                    if(!row){row=newRow(t);byId.set(k,row);}
                    patchRow(row,t);
                    if(list.children[i]!==row.el)list.insertBefore(row.el,list.children[i]||null);
                });
                const which=filters.find(b=>b.dataset.filter===currentFilter);
                empty.querySelector('p').textContent=currentFilter==='all'?'暂无下载任务':currentFilter==='deleted'?'回收站为空':'没有“'+which.querySelector('.ed-filter-caption').textContent+'”任务';
                list.style.display=entries.length?'':'none';empty.style.display=entries.length?'none':'';
                for(const b of filters){
                    const k=b.dataset.filter,yes=currentFilter===k;
                    b.classList.toggle('active',yes);b.classList.toggle('btn-primary',yes);b.classList.toggle('btn-outline-primary',!yes);
                    b.setAttribute('aria-pressed',String(yes));
                    setText(id('count-'+k),k==='all'?taskList.length:taskList.filter(t=>getFilterCategory(t.State,t.IsDeleted)===k).length);
                }
                for(const [n,field] of [['edRateDown','DownloadSpeed'],['edRateUp','UploadSpeed']]){
                    setText(id(n),formatSpeed(taskList.reduce((s,t)=>s+(t.IsDeleted?0:number(t[field])),0)));
                }
            }
            function loadTasks(initial=false){
                if(loading){again=true;return;}
                loading=true;
                const loadingBox=id('loadingIndicator');
                const manualRetry=!!id('retryDownloads');
                if(first||initial||manualRetry){loadingBox.textContent='正在读取任务…';loadingBox.style.display='';}
                id('refreshBtn').setAttribute('aria-busy','true');
                list.setAttribute('aria-busy','true');
                function fail(){
                    const err=elt('span','ed-problem',first?'加载任务失败。':'更新失败，保留上一次结果。');
                    const retry=elt('button','btn','重试');retry.id='retryDownloads';retry.type='button';
                    retry.onclick=()=>loadTasks(true);
                    loadingBox.replaceChildren(err,retry);loadingBox.style.display='';
                    if(manualRetry)retry.focus({preventScroll:true});
                }
                $.ajax({
                    url:base,method:'GET',dataType:'json',timeout:11000,
                    success(response){
                        if(response===null)response=[];
                        if(!Array.isArray(response)||response.some(t=>!t||t.Id==null||!String(t.Id).length)
                            ||new Set(response.map(key)).size!==response.length)return fail();
                        taskList=response;
                        loadingBox.textContent='';loadingBox.style.display='none';
                        renderTasks();
                        if(first&&memo.top)requestAnimationFrame(()=>scrollTo({top:memo.top,behavior:'instant'}));
                        if(manualRetry)id('refreshBtn').focus({preventScroll:true});
                        first=false;
                    },error:fail,
                    complete(){
                        loading=false;list.setAttribute('aria-busy','false');id('refreshBtn').setAttribute('aria-busy','false');
                        if(again){again=false;loadTasks();}
                    }
                });
            }
            function refused(response){
                return response===false||response?.success===false||response?.Success===false||
                    (typeof response==='string'&&/^(false|null|0)$/i.test(response.trim()));
            }
            function command(taskId,action){
                const k=String(taskId), t=taskList.find(t=>key(t)===k);
                if(!t||pending.has(k))return;
                const allowed={pause:'pause',resume:'start',restore:'start',remove:'delete?remove=0',purge:'delete?remove=1'};
                if(!Object.hasOwn(allowed,action))return;
                const name=String(t.Title||'未命名任务');
                if(action==='remove'&&!confirm('移除“'+name+'”？\n保留磁盘上的文件。'))return;
                if(action==='purge'&&!confirm((t.IsDeleted?'彻底删除“':'删除文件及任务“')+name+'”？\n此操作不可恢复。'))return;
                const row=byId.get(k),returnFocus=row?.ops.contains(document.activeElement);
                const result={pause:'已暂停',resume:'已请求继续下载',restore:'已请求重新开始下载',remove:'已移除，文件保留',purge:'已提交彻底删除'};
                pending.add(k);
                if(row)row.ops.querySelectorAll('button').forEach(b=>b.disabled=true);
                const fail=()=>notice('操作失败，请刷新后再试。',true);
                $.ajax({
                    url:base+'/'+encodeURIComponent(k)+'/'+allowed[action],method:'GET',timeout:12000,
                    success(ok){
                        if(refused(ok))return fail();
                        notice(result[action]+' · '+name);
                        loadTasks(false);
                    },error:fail,
                    complete(){
                        pending.delete(k);
                        if(row)row.ops.querySelectorAll('button').forEach(b=>b.disabled=false);
                        if(returnFocus&&document.activeElement===document.body){
                            (row?.el.isConnected?row.ops.firstElementChild:document.querySelector('.filter-tabs .active'))?.focus({preventScroll:true});
                        }
                    }
                });
            }
            window.pauseTask=k=>command(k,'pause');
            window.resumeTask=k=>command(k,'resume');
            window.restoreTask=k=>command(k,'restore');
            window.deleteTask=(k,remove)=>command(k,remove?'purge':'remove');
            window.toggleTaskFiles=k=>{
                const task=taskList.find(t=>key(t)===String(k)),row=byId.get(String(k));
                if(!row||!task)return;
                if(!expanded.delete(String(k)))expanded.add(String(k));
                patchFiles(row,task);remember();
            };
            list.addEventListener('click',e=>{
                const btn=e.target.closest('button[data-task-action]');
                if(!btn||btn.disabled)return;
                const k=btn.closest('.task-item').dataset.taskId,op=btn.dataset.taskAction;
                if(op==='files')window.toggleTaskFiles(k);
                else command(k,op);
            });
            for(const b of filters)b.addEventListener('click',()=>{
                currentFilter=b.dataset.filter;
                if(!first)renderTasks();
                remember();
            });
            function addError(text){
                id('edAddError').textContent=text;id('edAddError').hidden=!text;
                id('taskUrl').setAttribute('aria-invalid',String(!!text));
            }
            id('addTaskBtn').addEventListener('click',()=>{addError('');addTaskModal.show();});
            modal.addEventListener('shown.bs.modal',()=>id('taskUrl').focus());
            modal.addEventListener('hidden.bs.modal',()=>id('addTaskBtn').focus({preventScroll:true}));
            modal.addEventListener('hide.bs.modal',e=>{if(addBusy)e.preventDefault();else if(modal.contains(document.activeElement))document.activeElement.blur();});
            id('taskUrl').addEventListener('input',()=>addError(''));
            function submitTask(){
                if(addBusy)return;
                const url=id('taskUrl').value.trim();
                if(!/^magnet:\S+/i.test(url)){
                    addError(url?'请输入以 magnet: 开头的有效磁力链接。':'请先输入磁力链接。');
                    id('taskUrl').focus();return;
                }
                function hold(state){
                    addBusy=state;id('taskUrl').readOnly=state;
                    modal.querySelectorAll('[data-bs-dismiss],#confirmAddTask').forEach(b=>b.disabled=state);
                }
                hold(true);
                $.ajax({
                    url:base+'/add',method:'GET',data:{magnet:url},timeout:15000,
                    success(result){
                        hold(false);
                        if(!result||refused(result)){addError('任务未添加，请检查磁力链接。');return;}
                        addTaskModal.hide();form.reset();notice('已提交下载任务。');
                        currentFilter='all';remember();loadTasks(false);
                    },
                    error(){hold(false);addError('添加失败，请稍后重试。');id('taskUrl').focus();}
                });
            }
            form.addEventListener('submit',e=>{e.preventDefault();submitTask();});
            id('refreshBtn').addEventListener('click',()=>loadTasks(false));
            currentFilter=filters.some(b=>b.dataset.filter===memo.filter)?memo.filter:'downloading';
            for(const b of filters){
                b.classList.toggle('active',b.dataset.filter===currentFilter);
                b.classList.toggle('btn-primary',b.dataset.filter===currentFilter);
                b.classList.toggle('btn-outline-primary',b.dataset.filter!==currentFilter);
                b.setAttribute('aria-pressed',String(b.dataset.filter===currentFilter));
            }
            function beginRefresh(){
                if(autoRefreshInterval)return;
                autoRefreshInterval=setInterval(()=>{
                    if(!loading&&!document.hidden&&!id('retryDownloads')&&!modal.classList.contains('show')&&!pending.size&&!addBusy)loadTasks();
                },3000);
            }
            loadTasks(true);beginRefresh();
            window.addEventListener('pagehide',()=>{
                remember();clearInterval(autoRefreshInterval);autoRefreshInterval=null;
            });
            window.addEventListener('pageshow',e=>{if(e.persisted){beginRefresh();loadTasks(false);}});
        });
    
