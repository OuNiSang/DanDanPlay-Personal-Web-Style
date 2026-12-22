        $(document).ready(function () {
            var isPlaying = false;
            var currentVolume = 50;
            var currentTime = 0;
            var duration = 0;
            var isSeeking = false;
            var updateInterval = null;
            var progressInterval = null;
            var lastUpdateTime = 0;
        var pollId=0,pollBusy=false,volumeHold=0,noticeKind='',busyCount=0;
        function notice(message,kind){
            if(!message && kind && noticeKind!==kind)return;
            noticeKind=kind||'';
            $('#edRemoteNotice span').text(message||'');
            $('#edRemoteNotice button').text(kind==='poll'?'重试':'知道了');
            $('#edRemoteNotice').prop('hidden',!message);
        }
        $('#edRemoteNotice button').on('click',function(){
            if(noticeKind==='poll'){fetchCurrentVideo();}
            else notice('');
        });
        function resetDisplay(text){
            updatePlayStatus(false);
            $('#mediaTitle').text(text);
            $('#mediaSubtitle').text(' ');
            $('#playerStatus').removeClass('status-playing status-paused').addClass('status-stopped')
                .html('<i class="fas fa-stop"></i> 未播放');
            currentTime=0; duration=0; updateProgress();
        }
        $('#progressBar').on('keydown',function(e){
            if(duration<=0||e.altKey||e.ctrlKey||e.metaKey||e.isComposing)return;
            var time={'ArrowLeft':-5,'ArrowRight':5,'ArrowUp':5,'ArrowDown':-5,'Home':-currentTime,'End':duration-currentTime};
            if(!Object.prototype.hasOwnProperty.call(time,e.key))return;
            e.preventDefault();
            var dest=Math.min(duration,Math.max(0,currentTime+time[e.key]));
            seekTo(dest-currentTime);
        });
        function setRangePaint(el){
            var n=(el.valueAsNumber-Number(el.min))/(Number(el.max)-Number(el.min));
            el.style.setProperty('--level',(100*n)+'%');
        }
        $('input[type=range]').each(function(){setRangePaint(this);}).on('input change',function(){setRangePaint(this);});
        function refreshRanges(){
            $('input[type=range]').each(function(){setRangePaint(this);});
            $('#muteBtn').attr('aria-label',currentVolume>0?'静音':'恢复音量');
        }

            // API基础路径
            var apiBase = '/api/v1';

            // 格式化时间
            function formatTime(seconds) {
                if (!seconds || seconds <= 0) return '0:00';
                var mins = Math.floor(seconds / 60);
                var secs = Math.floor(seconds % 60);
                return mins + ':' + (secs < 10 ? '0' : '') + secs;
            }

            // 显示加载状态
            function showLoading() {
                busyCount++;$('#loadingOverlay').addClass('show');
            }

            function hideLoading() {
                if((busyCount=Math.max(0,busyCount-1))===0)$('#loadingOverlay').removeClass('show');
            }

            // 更新进度显示
            function updateProgress() {
            duration=Math.max(0,Number(duration)||0);
            currentTime=Math.max(0,Math.min(Number(currentTime)||0,duration));
            var pct=(duration?100*currentTime/duration:0)+'%';
            $('#progressFill').css('width',pct);
            if(duration)document.getElementById('progressBar').classList.add('ed-synced');
            $('#progressBar').attr({'aria-valuemax':Math.floor(duration),'aria-valuenow':Math.floor(currentTime),
                'aria-valuetext':formatTime(currentTime)+' / '+formatTime(duration),
                'aria-disabled':String(!duration),tabindex:duration?0:-1});
            $('.player-info')[0].style.setProperty('--ed-progress',pct);
            $('#currentTime,#edRemoteTime').text(formatTime(currentTime));
            $('#duration').text(formatTime(duration));
            $('#edRemaining').text(duration?'剩余 '+formatTime(duration-currentTime):'');
        }

        function updatePlayStatus(playing) {
                isPlaying = playing;
            $('#playPauseBtn').attr('aria-label',playing?'暂停':'播放');
            if($('#playerStatus').hasClass(playing?'status-playing':'status-paused')&&Boolean(progressInterval)===!!playing)return;
                if (playing) {
                    $('#playPauseBtn').html('<i class="fas fa-pause"></i>');
                    $('#playerStatus').removeClass('status-paused status-stopped').addClass('status-playing')
                        .html('<i class="fas fa-play"></i> 播放中');
                    
                    // 启动本地进度更新
                    if (!progressInterval) {
                        lastUpdateTime = Date.now();
                        progressInterval = setInterval(function() {
                            if (isPlaying && duration > 0) {
                                var now = Date.now();
                                var elapsed = (now - lastUpdateTime) / 1000;
                                lastUpdateTime = now;
                                currentTime = Math.min(currentTime + elapsed, duration);
                                updateProgress();
                            }
                        }, 1000);
                    }
                } else {
                    $('#playPauseBtn').html('<i class="fas fa-play"></i>');
                    $('#playerStatus').removeClass('status-playing status-stopped').addClass('status-paused')
                        .html('<i class="fas fa-pause"></i> 已暂停');
                    
                    // 停止本地进度更新
                    if (progressInterval) {
                        clearInterval(progressInterval);
                        progressInterval = null;
                    }
                }
            }

            // 获取当前播放信息
            function fetchCurrentVideo() {if(pollBusy)return;pollBusy=true;var poll=++pollId;
                $.ajax({
                    url: apiBase + '/current/video', timeout:4500,complete:function(){pollBusy=false;},
                    method: 'GET',
                    dataType: 'json',
                    success: function (data) {
                        if(poll!==pollId)return;notice('','poll');if (data && data.Hash) {
                            // 更新播放信息
                            $('#mediaTitle').text(data.AnimeTitle || '未知标题');
                            $('#mediaSubtitle').text(data.EpisodeTitle || '');
                            
                            // Duration是毫秒，转换为秒
                            // Position是0-1之间的进度比例
                            duration = (data.Duration || 0) / 1000;
                            var position = data.Position || 0;
                            currentTime = Math.round((data.Duration || 0) * position) / 1000;
                            
                            // Volume为0表示静音状态
                            if(Date.now()<volumeHold){}else if (typeof data.Volume !== 'undefined') {
                                currentVolume = data.Volume;
                            } else {
                                currentVolume = 50;
                            }
                            
                            lastUpdateTime = Date.now();
                            updateProgress();
                            updatePlayStatus(data.Playing || false);
                            
                            $('#volumeSlider').val(currentVolume);
                            $('#volumeValue').text(currentVolume + '%');
                            updateVolumeIcon();
                        } else {
                            updatePlayStatus(false);
                            $('#mediaTitle').text('无播放内容');
                            $('#mediaSubtitle').html('&nbsp;');
                            $('#playerStatus').removeClass('status-playing status-paused').addClass('status-stopped')
                                .html('<i class="fas fa-stop"></i> 未播放');
                            currentTime = 0;
                            duration = 0;
                            updateProgress();
                        }
                    },
                    error: function () {
                        if(poll!==pollId)return;resetDisplay('无法读取播放状态');notice('无法读取电脑的播放状态，正在重试。','poll');
                    }
                });
            }

            // 发送控制命令
            function sendControlCommand(method) {
                showLoading();
                $.ajax({
                    url: apiBase + '/control/' + method,
                    method: 'GET',
                    success: function () {
                        hideLoading();
                        setTimeout(fetchCurrentVideo, 300);
                    },
                    error: function () {
                        hideLoading();
                        notice('控制命令发送失败','control');
                    }
                });
            }

            // 设置音量
            function setVolume(volume) {
                $.ajax({
                    url: apiBase + '/control/volume/' + volume,
                    method: 'GET',
                    success: function () {
                        currentVolume = volume;
                    },
                    error: function () {
                        volumeHold=0;notice('未能调整音量，请检查连接。','control');
                    }
                });
            }

            // 跳转到指定位置
            function seekTo(offsetSeconds) {
                if (duration <= 0) return;
                
                var newTime = currentTime + offsetSeconds;
                newTime = Math.max(0, Math.min(duration, newTime));
                
                // 转换为毫秒
                var timeMs = Math.floor(newTime * 1000 + Number.EPSILON * newTime * 1000);
                
                showLoading();
                $.ajax({
                    url: apiBase + '/control/seek/' + timeMs,
                    method: 'GET',
                    success: function () {
                        hideLoading();
                        currentTime = newTime;
                        updateProgress();
                        setTimeout(fetchCurrentVideo, 300);
                    },
                    error: function () {
                        hideLoading();
                        notice('跳转失败','control');
                    }
                });
            }

            // 更新音量图标
            function updateVolumeIcon() {
                refreshRanges();var icon = $('#muteBtn i');
                if (currentVolume == 0) {
                    icon.removeClass().addClass('fas fa-volume-mute');
                } else if (currentVolume < 50) {
                    icon.removeClass().addClass('fas fa-volume-down');
                } else {
                    icon.removeClass().addClass('fas fa-volume-up');
                }
            }

            // 播放/暂停
            $('#playPauseBtn').click(function () {
                if (isPlaying) {
                    sendControlCommand('pause');
                } else {
                    sendControlCommand('play');
                }
            });

            // 上一集/下一集
            $('#previousBtn').click(function () {
                sendControlCommand('previous');
            });

            $('#nextBtn').click(function () {
                sendControlCommand('next');
            });

            // 停止
            $('#stopBtn').click(function () {
                sendControlCommand('stop');
            });

            // 快速定位按钮
            $('.seek-controls button').click(function () {
                var offset = parseInt($(this).data('seek'));
                seekTo(offset);
            });

            // 进度条点击
            $('#progressBar').click(function (e) {
                if (duration <= 0) return;
                
                var rect=this.getBoundingClientRect();var percent=Math.min(1,Math.max(0,(e.clientX-rect.left)/rect.width));
                var newTime = duration * percent;
                var timeMs = Math.floor(newTime * 1000 + Number.EPSILON * newTime * 1000);
                
                showLoading();
                $.ajax({
                    url: apiBase + '/control/seek/' + timeMs,
                    method: 'GET',
                    success: function () {
                        hideLoading();
                        currentTime = newTime;
                        updateProgress();
                        setTimeout(fetchCurrentVideo, 300);
                    },
                    error: function () {
                        hideLoading();
                        notice('跳转失败','control');
                    }
                });
            });

            // 音量滑块
            var volumeTimeout = null;
            $('#volumeSlider').on('input', function () {
                volumeHold=Date.now()+850;currentVolume = parseInt($(this).val());
                $('#volumeValue').text(currentVolume + '%');
                updateVolumeIcon();
                
                // 防抖：延迟发送API请求
                clearTimeout(volumeTimeout);
                volumeTimeout = setTimeout(function () {
                    setVolume(currentVolume);
                }, 300);
            });

            // 静音按钮
            var lastVolume = 50;
            $('#muteBtn').click(function () {clearTimeout(volumeTimeout);volumeHold=Date.now()+750;
                if (currentVolume > 0) {
                    lastVolume = currentVolume;
                    currentVolume = 0;
                } else {
                    currentVolume = lastVolume || 50;
                }
                
                $('#volumeSlider').val(currentVolume);
                $('#volumeValue').text(currentVolume + '%');
                updateVolumeIcon();
                setVolume(currentVolume);
            });

            // 初始加载
            fetchCurrentVideo();

            // 定期更新播放状态（每2秒）
            updateInterval = setInterval(function(){if(!document.hidden&&!busyCount)fetchCurrentVideo();}, 2000);

            // 页面离开时清理定时器
            window.addEventListener('pagehide',function(){
            clearInterval(updateInterval);updateInterval=null;
            clearInterval(progressInterval);progressInterval=null;
        });
        window.addEventListener('pageshow',function(e){
            if (!e.persisted) return;
            fetchCurrentVideo();if(!updateInterval)updateInterval=setInterval(fetchCurrentVideo,2000);
        });
        });
    
