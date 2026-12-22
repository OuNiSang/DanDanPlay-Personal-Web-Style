// 安卓版遥控器
$(document).ready(function () {
    var isConnected = false;
    var isPlaying = false;
    var currentVolume = 50;
    var currentSpeed = 1.0;
    var currentBrightness = 50;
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
            if(noticeKind==='poll'){isConnected?fetchCurrentStatus():connectToServer();}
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
            sendControlCommand('seek',{position:Math.floor(dest*1000)});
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
    var serverBaseUrl = '';

    // 本地缓存最后应用的弹幕设置
    var lastDanmuSettings = {};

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

    // 更新连接状态UI
    function updateConnectionStatus(status) {
        var statusElem = $('#connectionStatus');
        var statusText = $('#statusText');
        var connectBtn = $('#connectBtn');
        
        $('#serverIp,#serverPort').prop('readOnly',status!=='disconnected');
        var showPeer=status==='connected';
        $('.connection-panel').toggleClass('ed-linked',showPeer);
        $('#edPeer').prop('hidden',!showPeer).text(showPeer?$('#serverIp').val()+':'+$('#serverPort').val():'');
        statusElem.removeClass('status-disconnected status-connecting status-connected');
        
        switch(status) {
            case 'connecting':
                statusElem.addClass('status-connecting');connectBtn.html('<i class="fas fa-circle-notch fa-spin"></i> 连接中');
                statusText.text('连接中...');
                connectBtn.prop('disabled', true);
                break;
            case 'connected':
                isConnected = true;
                statusElem.addClass('status-connected');
                statusText.text('已连接');
                connectBtn.html('<i class="fas fa-plug"></i> 断开连接');
                connectBtn.removeClass('btn-primary').addClass('btn-danger');
                connectBtn.prop('disabled', false);
                enableControls();
                break;
            case 'disconnected':
                isConnected = false;
                statusElem.addClass('status-disconnected');
                statusText.text('未连接');
                connectBtn.html('<i class="fas fa-plug"></i> 连接');
                connectBtn.addClass('btn-primary').removeClass('btn-danger');
                connectBtn.prop('disabled', false);
                disableControls();
                break;
        }
    }

    // 启用控制按钮
    function enableControls() {
        $('#playPauseBtn, #stopBtn').prop('disabled', false);
        $('#volumeSlider, #muteBtn').prop('disabled', false);
        $('.seek-controls button').prop('disabled', false);
        $('.speed-controls button').prop('disabled', false);
        $('#brightnessSlider, #brightnessUpBtn, #brightnessDownBtn').prop('disabled', false);
        $('#danmuSize, #danmuSpeed, #danmuAlpha, #danmuStoke').prop('disabled', false);
        $('#showMobileDanmu, #showBottomDanmu, #showTopDanmu').prop('disabled', false);
        $('#danmuMaxCount, #danmuMaxLine, #cloudDanmuBlock, #danmuLanguage').prop('disabled', false);
    }

    // 禁用控制按钮
    function disableControls() {
        $('#playPauseBtn, #stopBtn').prop('disabled', true);
        $('#volumeSlider, #muteBtn').prop('disabled', true);
        $('.seek-controls button').prop('disabled', true);
        $('.speed-controls button').prop('disabled', true);
        $('#brightnessSlider, #brightnessUpBtn, #brightnessDownBtn').prop('disabled', true);
        $('#danmuSize, #danmuSpeed, #danmuAlpha, #danmuStoke').prop('disabled', true);
        $('#showMobileDanmu, #showBottomDanmu, #showTopDanmu').prop('disabled', true);
        $('#danmuMaxCount, #danmuMaxLine, #cloudDanmuBlock, #danmuLanguage').prop('disabled', true);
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

    // 连接到服务器
    var manual=false,brightnessHold=0;
        $('#serverIp,#serverPort').on('input',function(){manual=true;}).on('keydown',function(e){
            if(e.key==='Enter'&&!e.isComposing){e.preventDefault();$('#connectBtn:not(:disabled)').trigger('click');}
        });
        function connectToServer() {
            if(isConnected||$('#connectBtn').prop('disabled'))return;
            notice('');
        var ip = $('#serverIp').val().trim();
        var port = $('#serverPort').val().trim();
        
        if(!ip||/[\s\/\\?#@]/.test(ip)||!/^\d{1,5}$/.test(port)||Number(port)<1||Number(port)>65535){
            var errMsg = '请输入接收端地址和有效端口（1 至 65535）。';
            
            notice(errMsg,'control');
            return;
        }
        
        // 不论连接是否成功，都保存配置
        saveConfig(ip, port);
        
        
        serverBaseUrl = 'http://' + ip + ':' + port;
        
        
        updateConnectionStatus('connecting');
        showLoading();
        
        $.ajax({
            url: serverBaseUrl + '/init',
            method: 'GET',
            headers: {
                'screencast-version': '1'
            },
            timeout: 5000,
            success: function (data) {
                hideLoading();
                
                
                
                // 确保 data 是对象，如果是字符串则解析
                var responseData = data||{};
                if (typeof data === 'string') {
                    try {
                        responseData = JSON.parse(data);
                        
                    } catch (e) {
                        
                        responseData = data||{};
                    }
                }
                
                if (responseData && responseData.success || responseData.errorCode === 200) {
                    
                    updateConnectionStatus('connected');
                    fetchCurrentStatus();
                    // 连接成功后启动定期更新
                    if (!updateInterval) {
                        updateInterval = setInterval(fetchCurrentStatus, 2000);
                    }
                } else {
                    var errMsg = '连接失败: ' + (responseData.errorMessage || '未知错误');
                    
                    updateConnectionStatus('disconnected');
                    notice(errMsg,'control');
                }
            },
            error: function (xhr, status, error) {
                hideLoading();
                var errMsg='无法连接接收端，请检查设备地址与端口。';
                
                updateConnectionStatus('disconnected');
                notice(errMsg,'poll');
            }
        });
    }

    // 断开连接
    function disconnect() {
            pollId++;pollBusy=false;volumeHold=brightnessHold=0;
            clearTimeout(volumeTimeout);clearTimeout(brightnessTimeout);
            resetDisplay('未连接到设备');hideLoading();
        if (updateInterval) {
            clearInterval(updateInterval);
            updateInterval = null;
        }
        if (progressInterval) {
            clearInterval(progressInterval);
            progressInterval = null;
        }
        
        updateConnectionStatus('disconnected');
        $('#mediaTitle').text('未连接到设备');
        $('#mediaSubtitle').html('&nbsp;');
        currentTime = 0;
        duration = 0;
        updateProgress();
    }

    // 获取当前播放状态
    function fetchCurrentStatus() {if(pollBusy||!isConnected)return;pollBusy=true;var poll=++pollId;
        if (!isConnected) return;
        
        $.ajax({
            url: serverBaseUrl + '/remote/control',complete:function(){if(poll===pollId)pollBusy=false;},
            method: 'GET',
            headers: {
                'screencast-version': '1'
            },
            timeout: 3000,
            success: function (data) {
                
                
                // 确保 data 是对象，如果是字符串则解析
                var responseData = data||{};
                if (typeof data === 'string') {
                    try {
                        responseData = JSON.parse(data);
                        
                    } catch (e) {
                        
                        responseData = data||{};
                    }
                }
                
                if(poll!==pollId||!isConnected)return;
                if (responseData&&responseData.success && responseData.status) {
                    notice('','poll');
                    var status = responseData.status;
                    
                    // 更新播放信息
                    $('#mediaTitle').text(status.title || '未知标题');
                    $('#mediaSubtitle').html('&nbsp;');
                    
                    // position和duration都是毫秒
                    duration = (status.duration || 0) / 1000;
                    currentTime = (status.position || 0) / 1000;
                    
                    if(Date.now()<volumeHold){}else if (typeof status.volumePercent !== 'undefined') {
                        currentVolume = status.volumePercent;
                    } else {
                        currentVolume = 50;
                    }
                    
                    if (typeof status.speed !== 'undefined') {
                        currentSpeed = Number(status.speed)||1;
                    } else {
                        currentSpeed = 1.0;
                    }
                    
                    if(Date.now()<brightnessHold){}else if (typeof status.brightnessPercent !== 'undefined') {
                        currentBrightness = status.brightnessPercent;
                    } else {
                        currentBrightness = 50;
                    }
                    
                    lastUpdateTime = Date.now();
                    updateProgress();
                    updatePlayStatus(status.playing || false);
                    
                    $('#volumeSlider').val(currentVolume);
                    $('#volumeValue').text(currentVolume + '%');
                    updateVolumeIcon();
                    
                    $('#speedValue').text(currentSpeed.toFixed(2) + 'x');
                    updateSpeedButtons();
                    
                    $('#brightnessSlider').val(currentBrightness);refreshRanges();
                    $('#brightnessValue').text(currentBrightness + '%');
                } else {
                    resetDisplay(responseData&&responseData.errorMessage||'无法读取播放状态');
                    notice('接收端暂时没有返回播放状态。','poll');
                }
            },
            error:function(){
                if(poll!==pollId||!isConnected)return;
                disconnect();notice('与接收端的连接已断开。','poll');
            }
        });
    }

    function sendControlCommand(action, params) {
        if (!isConnected) return;
        
        showLoading();
        
        var data = { action: action };
        if (params) {
            $.extend(data, params);
        }
        
        
        
        $.ajax({
            url: serverBaseUrl + '/remote/control',
            method: 'POST',
            headers: {
                'screencast-version': '1'
            },
            contentType: 'application/json',
            data: JSON.stringify(data),
            timeout: 3000,
            success: function (response) {
                hideLoading();
                
                
                // 确保 response 是对象，如果是字符串则解析
                var responseData = response||{};
                if (typeof response === 'string') {
                    try {
                        responseData = JSON.parse(response);
                        
                    } catch (e) {
                        
                        responseData = response||{};
                    }
                }
                
                if (responseData && responseData.success) {
                    
                    setTimeout(fetchCurrentStatus, 300);
                } else if (responseData.errorCode && responseData.errorMessage) {
                    // 业务错误，提示但不断开连接
                    var errMsg = responseData.errorMessage;
                    
                    notice(errMsg,'control');
                } else {
                    // 未知错误
                    var errMsg = '控制命令失败: ' + (responseData.errorMessage || '未知错误');
                    
                    notice(errMsg,'control');
                }
            },
            error: function (xhr, status, error) {
                hideLoading();
                var errMsg = '控制命令发送失败';
                
                notice(errMsg,'control');
            }
        });
    }

    // 跳转到指定位置
    function seekTo(offsetSeconds) {
        if (duration <= 0) return;
        
        var newTime = currentTime + offsetSeconds;
        newTime = Math.max(0, Math.min(duration, newTime));
        
        // 转换为毫秒
        var timeMs = Math.floor(newTime * 1000);
        
        sendControlCommand('seekBy', { offset: offsetSeconds * 1000 });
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

    // 更新播放速度按钮状态
    function updateSpeedButtons() {
        $('.speed-controls button').each(function(){
            var selected=Math.abs(Number(this.dataset.speed)-Number(currentSpeed))<0.001;
            $(this).toggleClass('active',selected).attr('aria-pressed',String(selected));
        });
    }

    function applyDanmuSetting(paramName, paramValue) {
        if (!isConnected) {
            
            return;
        }
        
        // 保存到 localStorage
        var allSettings = getDanmuSettingsFromUI();
        saveDanmuSettings(allSettings);
        
        
        
        var queryString = encodeURIComponent(paramName) + '=' + encodeURIComponent(paramValue);
        
        $.ajax({
            url: serverBaseUrl + '/remote/config?' + queryString,
            method: 'GET',
            headers: {
                'screencast-version': '1'
            },
            timeout: 3000,
            success: function (data) {
                
                
                // 确保 data 是对象，如果是字符串则解析
                var responseData = data||{};
                if (typeof data === 'string') {
                    try {
                        responseData = JSON.parse(data);
                        
                    } catch (e) {
                        
                        responseData = data||{};
                    }
                }
                
                if (responseData && responseData.success) {
                    
                } else if (responseData.errorCode && responseData.errorMessage) {
                    notice(responseData.errorMessage,'control');
                } else {
                    notice('接收端没有应用弹幕设置。','control');
                }
            },
            error: function (xhr, status, error) {
                notice('弹幕设置发送失败。','control');
                
            }
        });
    }

    // 从UI获取所有弹幕设置
    function getDanmuSettingsFromUI() {
        return {
            'danmuSize': parseInt($('#danmuSize').val()),
            'danmuSpeed': parseInt($('#danmuSpeed').val()),
            'danmuAlpha': parseInt($('#danmuAlpha').val()),
            'danmuStoke': parseInt($('#danmuStoke').val()),
            'showMobileDanmu': $('#showMobileDanmu').is(':checked'),
            'showBottomDanmu': $('#showBottomDanmu').is(':checked'),
            'showTopDanmu': $('#showTopDanmu').is(':checked'),
            'danmuMaxCount': parseInt($('#danmuMaxCount').val() || 0),
            'danmuMaxLine': parseInt($('#danmuMaxLine').val() || -1),
            'cloudDanmuBlock': $('#cloudDanmuBlock').is(':checked'),
            'danmuLanguage': parseInt($('#danmuLanguage').val())
        };
    }

    // 保存弹幕设置到 localStorage
    function saveDanmuSettings(settings) {
        localStorage.setItem('remoteAndroidDanmuSettings', JSON.stringify(settings));
        
    }

    // 从 localStorage 加载弹幕设置
    function loadDanmuSettings() {
        var saved = localStorage.getItem('remoteAndroidDanmuSettings');
        if (saved) {
            try {
                var settings = JSON.parse(saved);
                
                
                // 恢复到UI
                $('#danmuSize').val(settings.danmuSize ?? 40);
                $('#danmuSizeValue').text(settings.danmuSize ?? 40);
                
                $('#danmuSpeed').val(settings.danmuSpeed ?? 35);
                $('#danmuSpeedValue').text(settings.danmuSpeed ?? 35);
                
                $('#danmuAlpha').val(settings.danmuAlpha ?? 100);
                $('#danmuAlphaValue').text(settings.danmuAlpha ?? 100);
                
                $('#danmuStoke').val(settings.danmuStoke ?? 20);
                $('#danmuStokeValue').text(settings.danmuStoke ?? 20);
                
                $('#showMobileDanmu').prop('checked', settings.showMobileDanmu !== false);
                $('#showBottomDanmu').prop('checked', settings.showBottomDanmu !== false);
                $('#showTopDanmu').prop('checked', settings.showTopDanmu !== false);
                
                $('#danmuMaxCount').val(settings.danmuMaxCount || 0);
                $('#danmuMaxCountValue').text(settings.danmuMaxCount === 0 ? '无限制' : settings.danmuMaxCount);
                
                $('#danmuMaxLine').val(settings.danmuMaxLine ?? -1);
                $('#danmuMaxLineValue').text(settings.danmuMaxLine === -1 ? '无限制' : settings.danmuMaxLine);
                
                $('#cloudDanmuBlock').prop('checked', settings.cloudDanmuBlock !== false);
                
                $('#danmuLanguage').val(settings.danmuLanguage || 0);
            } catch (e) {
                
            }
        }
    }

    // ===== 事件绑定 =====

    // 连接按钮点击
    $('#connectBtn').click(function () {
            manual=true;
            if(isConnected){disconnect();notice('');}
            else connectToServer();
        });

    // 播放/暂停
    $('#playPauseBtn').click(function () {
        if (isPlaying) {
            sendControlCommand('pause');
        } else {
            sendControlCommand('play');
        }
    });

    // 停止
    $('#stopBtn').click(function () {
        sendControlCommand('exit');
    });

    // 快速定位按钮
    $('.seek-controls button').click(function () {
        var offset = parseInt($(this).data('seek'));
        seekTo(offset);
    });

    // 播放速度预设按钮
    $('.speed-controls button').click(function () {
        var speed = parseFloat($(this).data('speed'));
        if (speed > 0 && isConnected) {
            sendControlCommand('speed', { speed: speed });
        }
    });

    // 亮度滑块
    var brightnessTimeout = null;
    $('#brightnessSlider').on('input', function () {
        var brightness = parseInt($(this).val());
        currentBrightness = brightness;brightnessHold=Date.now()+800;
        $('#brightnessValue').text(brightness + '%');
        
        // 防抖：延迟发送API请求
        clearTimeout(brightnessTimeout);
        brightnessTimeout = setTimeout(function () {
            sendControlCommand('brightness', { percent: brightness });
        }, 300);
    });

    // 亮度增加按钮
    $('#brightnessUpBtn').click(function () {
        if (isConnected) {
            sendControlCommand('brightnessUp', { delta: 5 });
        }
    });

    // 亮度降低按钮
    $('#brightnessDownBtn').click(function () {
        if (isConnected) {
            sendControlCommand('brightnessDown', { delta: 5 });
        }
    });

    // 进度条点击
    $('#progressBar').click(function (e) {
        if (duration <= 0 || !isConnected) return;
        
        var rect=this.getBoundingClientRect();var percent=Math.min(1,Math.max(0,(e.clientX-rect.left)/rect.width));
        var newTime = duration * percent;
        var timeMs = Math.floor(newTime * 1000);
        
        sendControlCommand('seek', { position: timeMs });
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
            sendControlCommand('volume', { percent: currentVolume });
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
        sendControlCommand('volume', { percent: currentVolume });
    });

    // 弹幕设置面板切换
    $('#danmuToggleBtn').click(function () {
        $(this).toggleClass('collapsed');
        $('#danmuContent').toggleClass('show');$(this).attr('aria-expanded',String($('#danmuContent').hasClass('show')));
    });

    // 弹幕滑块事件 - 实时应用
    $('#danmuSize').on('input', function () {
        var val = $(this).val();
        $('#danmuSizeValue').text(val);
        applyDanmuSetting('danmuSize', val);
    });

    $('#danmuSpeed').on('input', function () {
        var val = $(this).val();
        $('#danmuSpeedValue').text(val);
        applyDanmuSetting('danmuSpeed', val);
    });

    $('#danmuAlpha').on('input', function () {
        var val = $(this).val();
        $('#danmuAlphaValue').text(val);
        applyDanmuSetting('danmuAlpha', val);
    });

    $('#danmuStoke').on('input', function () {
        var val = $(this).val();
        $('#danmuStokeValue').text(val);
        applyDanmuSetting('danmuStoke', val);
    });

    // 弹幕最大同屏数量 - 实时应用
    $('#danmuMaxCount').on('change', function () {
        var val = parseInt($(this).val() || 0);
        $('#danmuMaxCountValue').text(val === 0 ? '无限制' : val);
        applyDanmuSetting('danmuMaxCount', val);
    });

    // 弹幕最大显示行数 - 实时应用
    $('#danmuMaxLine').on('change', function () {
        var val = parseInt($(this).val() || -1);
        $('#danmuMaxLineValue').text(val === -1 ? '无限制' : val);
        applyDanmuSetting('danmuMaxLine', val);
    });

    // 弹幕显示类型复选框 - 实时应用
    $('#showMobileDanmu').on('change', function () {
        applyDanmuSetting('showMobileDanmu', $(this).is(':checked'));
    });

    $('#showBottomDanmu').on('change', function () {
        applyDanmuSetting('showBottomDanmu', $(this).is(':checked'));
    });

    $('#showTopDanmu').on('change', function () {
        applyDanmuSetting('showTopDanmu', $(this).is(':checked'));
    });

    // 云屏蔽复选框 - 实时应用
    $('#cloudDanmuBlock').on('change', function () {
        applyDanmuSetting('cloudDanmuBlock', $(this).is(':checked'));
    });

    // 弹幕语言选择 - 实时应用
    $('#danmuLanguage').on('change', function () {
        applyDanmuSetting('danmuLanguage', $(this).val());
    });

    // ===== 初始化 =====

    

    // 从 localStorage 读取保存的配置
    function loadSavedConfig() {
        var savedIp = localStorage.getItem('remoteAndroidServerIp');
        var savedPort = localStorage.getItem('remoteAndroidServerPort');
        
        if (savedIp) {
            $('#serverIp').val(savedIp);
            
        }
        if (savedPort) {
            $('#serverPort').val(savedPort);
            
        }
        
        return (savedIp && savedPort);  // 返回是否有保存的配置
    }

    // 保存配置到 localStorage
    function saveConfig(ip, port) {
        localStorage.setItem('remoteAndroidServerIp', ip);
        localStorage.setItem('remoteAndroidServerPort', port);
        
    }

    // 初始化：禁用所有控制
    disableControls();
    
    // 页面加载时恢复保存的配置
    var hasSavedConfig = loadSavedConfig();
    
    // 页面加载时恢复弹幕设置
    loadDanmuSettings();refreshRanges();updateSpeedButtons();
    
    
    
    // 页面加载完成后，如果有保存的配置则自动连接
    if (hasSavedConfig) {
        
        setTimeout(function() {
            if(!manual)connectToServer();
        }, 500);  // 延迟500ms确保页面加载完成
    }

    // 页面离开时清理定时器
    window.addEventListener('pagehide',function(){
            clearInterval(updateInterval);updateInterval=null;
            clearInterval(progressInterval);progressInterval=null;
        });
        window.addEventListener('pageshow',function(e){
            if (!e.persisted) return;
            if(isConnected){fetchCurrentStatus();if(!updateInterval)updateInterval=setInterval(fetchCurrentStatus,2000);}
        });

    // 定期更新播放状态（每2秒）- 连接成功后启动
    $(window).on('focus', function() {
        if (isConnected && !updateInterval) {
            updateInterval = setInterval(fetchCurrentStatus, 2000);
        }
    });

    $(window).on('blur', function() {
        if (updateInterval) {
            clearInterval(updateInterval);
            updateInterval = null;
        }
    });
});
