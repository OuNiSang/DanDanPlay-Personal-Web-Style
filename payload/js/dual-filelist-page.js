    $(document).ready(function () {
        var fileListApi = window.Web1PageValues.FileListApi;
        var currentPath = new URLSearchParams(window.location.search).get('path') || "";
        var fileList = [];
        var fileRequest = null, directoryRun = 0, fileListReady = false;
        function directoryFailed(xhr,message){
            fileListReady=false;
            $('#loadingIndicator, #fileGrid, #emptyState').hide();
            $('#fileGrid').attr('aria-busy','false');
            $('#errorMessage').text(DandanApp.describeError(xhr,message||'读取目录失败，请稍后重试。'));
            $('#errorState').show();
            window.EditionNav?.fileFailed();
        }
        function usableFile(file){
            if(file.IsShortcut||file.IsDirectory)return typeof file.FullPath==='string'&&file.FullPath.trim().length>0;
            return (typeof file.Id==='string'&&file.Id.trim().length>0)||Number.isFinite(file.Id);
        }

        $('#loadingIndicator').show();
        $('#fileGrid').hide();

        function loadFileList(path, retry) {
            var run=++directoryRun;
            var keep = retry ? $('#searchInput').val() : '';
            fileListReady=false;fileList=[];
            $('#fileGrid').attr('aria-busy','true').empty();
            updateFileSummary('—');
            currentPath = path;
            var apiUrl = fileListApi.replace("{path}", encodeURIComponent(path));
            if (fileRequest) fileRequest.abort();
            $('#loadingIndicator').show();
            $('#fileGrid, #emptyState, #errorState').hide();
            $('#searchInput').val('');
            window.EditionNav?.fileStart();
            if(retry)$('#searchInput').val(keep);
            updatePathDescription();

            fileRequest = $.ajax({
                url: apiUrl,
                dataType: 'json',
                method: 'GET',
                timeout: 12000,
                success: function (response) {
                    if(run!==directoryRun)return;
                    if(!response||!Array.isArray(response.Files)||!response.Files.every(function(x){
                        return x&&typeof x==='object'&&!Array.isArray(x);
                    })){
                        directoryFailed(null,'服务器返回的文件列表格式无效，请重试。');
                        return;
                    }
                    fileList=response.Files;
                    fileListReady=true;
                    $('#fileGrid').attr('aria-busy','false');
                    $('#loadingIndicator, #errorState').hide();
                    filterDirectory();
                    window.EditionNav?.fileReady();
                },
                error: function (xhr, status) {
                    if(status==='abort'||run!==directoryRun)return;
                    directoryFailed(xhr);
                },
                complete: function () {
                    if(run===directoryRun) fileRequest = null;
                }
            });
        }

        function updatePathDescription() {
            var label = currentPath ? '当前位置：' + currentPath : '按收录顺序浏览本机媒体';
            $('#pathDescription').text(label).attr('title',label);
        }

        function navigateToPath(path, replace) {
            window.EditionNav?.save();
            var params = new URLSearchParams(window.location.search);
            if (path) params.set('path', path); else params.delete('path');
            var nextUrl = 'filelist.html?' + params.toString();
            window.history[replace ? 'replaceState' : 'pushState']({ path: path }, '', nextUrl);
            loadFileList(path);
            window.scrollTo({ top: 0, behavior: 'auto' });
        }

        // 初始加载文件列表
        loadFileList(currentPath);
        window.history.replaceState({...history.state, path: currentPath }, '', window.location.href);

        $('#retryLoadBtn').on('click', function () { loadFileList(currentPath,true); });

        window.addEventListener('popstate', function () {
            var path = new URLSearchParams(window.location.search).get('path') || '';
            loadFileList(path);
        });

        // 搜索功能
        $('#searchInput').on('input', filterDirectory);
        function filterDirectory(){
            if(!fileListReady)return;
            var searchQuery = $('#searchInput').val().trim().toLowerCase();
            var filteredList = fileList.filter(function (file) {
                return String(file.Name || '').toLowerCase().includes(searchQuery);
            });
            $('#emptyState').toggle(filteredList.length === 0);
            $('#fileGrid').toggle(filteredList.length > 0);
            renderFileList(filteredList);
            updateFileSummary(filteredList.length);
        }

        function renderFileList(fileList) {
            var fileGrid = $('#fileGrid');
            fileGrid.empty();

            fileList.forEach(function (file, index) {
                var fileItem = $('<button type="button"></button>')
                    .addClass('file-item')
                    .addClass(file.IsShortcut ? 'file-item--shortcut' : (file.IsDirectory ? 'file-item--directory' : 'file-item--media'))
                    .attr('data-list-index', index)
                    .attr('data-file-key', String(file.Id||file.Name||index))
                    .attr('aria-label', (file.IsDirectory ? '打开文件夹：' : '播放：') + String(file.Name || '未命名项目'))
                    .on('click', function () { handleFileClick(file); });

                if (file.IsShortcut) {
                    var thumbnail = $('<div></div>')
                        .addClass('thumbnail')
                        .appendTo(fileItem);

                    $('<i></i>')
                        .addClass('fas fa-arrow-circle-up')
                        .css('font-size', '48px')
                        .appendTo(thumbnail);

                    $('<h3></h3>')
                        .text(file.Name)
                        .appendTo(fileItem);
                } else if (file.IsDirectory) {
                    var thumbnail = $('<div></div>')
                        .addClass('thumbnail')
                        .appendTo(fileItem);

                    $('<i></i>')
                        .addClass('fas fa-folder')
                        .css('font-size', '48px')
                        .appendTo(thumbnail);

                    $('<h3></h3>')
                        .text(file.Name)
                        .appendTo(fileItem);

                    $('<p></p>')
                        .text(file.Description || '')
                        .appendTo(fileItem);
                } else {
                    var thumbnail = $('<div></div>')
                        .addClass('thumbnail')
                        .appendTo(fileItem);

                    if (file.ImageUrl) {
                        $('<img>')
                            .attr('data-src', file.ImageUrl)
                            .attr('alt', file.Name)
                            .addClass('lazyload')
                            .on('error', function () {
                                $(this).replaceWith('<i class="fas fa-film" aria-hidden="true"></i>');
                            })
                            .appendTo(thumbnail);
                    } else {
                        $('<i class="fas fa-film" aria-hidden="true"></i>').appendTo(thumbnail);
                    }

                    $('<span></span>')
                        .addClass('file-extension')
                        .text(file.Extension)
                        .appendTo(thumbnail);

                    $('<span></span>')
                        .addClass('file-description')
                        .text(file.Description || '')
                        .appendTo(thumbnail);

                    var title = $('<h3></h3>');
                    if (file.LastPlay) $('<i class="fas fa-check-circle" aria-label="已播放"></i>').css({ color: 'var(--success)', marginRight: '5px' }).appendTo(title);
                    $('<span></span>').text(file.Name || '未命名视频').appendTo(title);
                    title
                        .attr('title', file.Name)
                        .appendTo(fileItem);

                    $('<p></p>')
                        .text(file.AnimeTitle ? file.AnimeTitle + ' ' : '')
                        .appendTo(fileItem);

                    $('<p></p>')
                        .text(file.EpisodeTitle ? file.EpisodeTitle + ' ' : '')
                        .appendTo(fileItem);
                }

                if(!usableFile(file)){
                    var reason=file.IsDirectory||file.IsShortcut?'目录路径缺失':'缺少文件编号';
                    fileItem.prop('disabled',true).attr('aria-label',(file.Name||'未命名项目')+'，'+reason);
                    $('<small></small>').addClass('ed-unavailable').text(reason).appendTo(fileItem);
                }
                fileGrid.append(fileItem);
            });
        }

        function updateFileSummary(itemCount) {
            $('#fileSummary strong').text(itemCount);
            $('#fileSummary span').text('个项目');
        }

        function handleFileClick(file) {
            if(!fileListReady||!usableFile(file))return;
            var fullPath = String(file.FullPath || '');
            if (file.IsShortcut && fullPath === '..') {
                var normalized = currentPath.replace(/[\\/]+$/, '');
                var separatorIndex = Math.max(normalized.lastIndexOf('\\'), normalized.lastIndexOf('/'));
                navigateToPath(separatorIndex >= 0 ? normalized.slice(0, separatorIndex) : '');
            } else if (file.IsDirectory||file.IsShortcut) {
                navigateToPath(fullPath);
            } else {
                var player=document.createElement('a');
                player.href='video.html?id='+encodeURIComponent(file.Id);
                player.target='_blank';
                player.rel='noopener';
                player.click();
                
            }
        }
    });
