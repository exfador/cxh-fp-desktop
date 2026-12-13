param([string]$Python='python',[int]$ClientWidth=0,[int]$ClientHeight=780)
$ErrorActionPreference='Stop'
Push-Location (Split-Path (Split-Path $PSScriptRoot -Parent) -Parent)
try {
 $dest=Join-Path $PWD ('build\desktop-qa-run-'+[guid]::NewGuid().ToString('N').Substring(0,8))
 $core=Join-Path $dest 'Core'
 if(!(Test-Path build/desktop-qa/Core/runtime/python.exe)){.\desktop\engine.ps1 -Destination build/desktop-qa -Python $Python}
 New-Item -ItemType Directory $dest|Out-Null
 Copy-Item build/desktop-qa/Core $core -Recurse
 Copy-Item app/bootstrap.py,app/desktop_live.py,app/desktop_services.py "$core/app" -Force
 Copy-Item desktop/qa/live.py "$core/qa_live.py"
 $entry=Get-Content "$core/main.py" -Raw
 @"
import sys
if len(sys.argv) == 1:
    import qa_live
    qa_live.run()
    raise SystemExit(0)
$entry
"@ | Set-Content "$core/main.py" -Encoding utf8NoBOM
 if(Test-Path "$core/configs/_main.cfg"){throw 'QA template already configured'}
 'run','plugins','logs','storage/core/orders/123'|ForEach-Object {New-Item -ItemType Directory -Force "$core/$_"|Out-Null}
 'disposable'|Set-Content "$core/run/qa-only.marker"
 @"
 
def _offline(*args, **kwargs):
    raise AssertionError('No network during test')
import socket
socket.socket.connect = socket.getaddrinfo = _offline
def checked_proxy(value):
    return value if value == "socks5://dummy:dummy-pw@192.0.2.1:1080" else None
def bot_username(token):
    assert token == '00000:' + 'x'*32
    return 'coxerhubfp_test_bot'
"@ |Add-Content "$core/app/setup/steps.py"
 '{"id":"TEST123","status":"PAID","native":"sent","updated":1700000000,"history":[{"at":1700000000,"state":"PAID"}]}'|Set-Content "$core/storage/core/orders/123/TEST123.json"
 '{"id":"OLD222","status":"CLOSED","native":"review","updated":1600000000,"history":[]}'|Set-Content "$core/storage/core/orders/123/OLD222.json"
 '2025-12-30 09:12:34 | WARNING | test | yesterday','2026-01-01 11:09:10 | ERROR | test | problem','2026-01-01 11:10:29 | INFO | test | test','2026-01-01 11:11:29 | WARNING | test | token hidden'|Set-Content "$core/logs/log.log"
 'NAME = "Offline"','UUID = "cbd8ce01-6365-4e50-8b05-4d34c7dac3ac"','VERSION = "1" '|Set-Content "$core/plugins/example.py"
 Get-Content desktop/qa/chat-fixture.txt -Raw | Set-Content "$core/cardinal.py" -Encoding utf8NoBOM
 .\desktop\build.ps1 -Destination $dest -UiOnly -TestUI
 if($ClientWidth) {
    Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class CxhTestWindow {
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent,IntPtr after,string name,string caption);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr handle,out uint pid);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr handle,IntPtr insertAfter,int x,int y,int width,int height,uint flags);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr handle);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr handle, out Rect bounds);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr handle, out Rect bounds);
    struct Rect { public int Left,Top,Right,Bottom; }
    public static bool Size(int pid, int width, int height) {
        IntPtr h=IntPtr.Zero;
        while((h=FindWindowEx(IntPtr.Zero,h,"CxhShopPanel",null))!=IntPtr.Zero){
            uint id; GetWindowThreadProcessId(h,out id);
            if(id!=pid)continue;
            Rect window,client;
            GetWindowRect(h,out window);
            GetClientRect(h,out client);
            var dpi=GetDpiForWindow(h);
            return SetWindowPos(h,IntPtr.Zero,0,0,(int)Math.Round(width*dpi/96.0)+window.Right-window.Left-client.Right,(int)Math.Round(height*dpi/96.0)+window.Bottom-window.Top-client.Bottom,22);
        }
        return false;
    }
}
"@
 }
 $process=Start-Process -FilePath "$dest\CXH FP.exe" -WorkingDirectory $dest -PassThru -WindowStyle Hidden
 try{
    if ($ClientWidth) {
      foreach($attempt in 1..80){if([CxhTestWindow]::Size($process.Id,$ClientWidth,$ClientHeight)){break};Start-Sleep -Milliseconds 40}
    }
    foreach($i in 1..320){
       Start-Sleep -Milliseconds 250
       if(Test-Path "$core/run/qa-live.fail"){throw (Get-Content "$core/run/qa-live.fail" -Raw)}
       if(Test-Path "$core/storage/products/fail.txt"){throw (Get-Content "$core/storage/products/fail.txt" -Raw)}
       if(Test-Path "$core/storage/products/pass.txt"){break}
       if($process.HasExited){throw "App exited early $($process.ExitCode)"}
    }
    if(!(Test-Path "$core/run/qa-live.pass")){throw 'Missing in-memory verification'}
    'Live flags, plugin, stock, delivery, replies, stale edits and delivery race passed'
    $checks=Get-Content "$core/storage/products/pass.txt"
    "UI checks passed: $($checks.Count)"
    $limits = $checks|Where-Object {$_ -match ' viewport '}
    $limits
    if($ClientWidth -and $limits -notmatch "viewport ${ClientWidth}x"){throw "Unexpected client width $limits"}
 }finally{
    if(!(Test-Path "$core/run/stop.request")){'{}' | Set-Content "$core/run/stop.request"}
    if(!$process.HasExited){
      if(!$process.CloseMainWindow() -or !$process.WaitForExit(4000)){$process.Kill();$process.WaitForExit()}
    }
 }
 $prefs=Get-Content "$core/storage/desktop.json" -Raw | ConvertFrom-Json
 if($prefs.notify.volume -ne 35 -or $prefs.notify.refund.on -or $prefs.notify.message.tone -ne 'custom' -or (Get-Item "$core/storage/desktop-sounds/message.wav").Length -ne 24044){throw 'Notification readback'}
 if(!$prefs.notify.projectLinks -or $prefs.notify.projectDay -ne [int](Get-Date -Format yyyyMMdd)){throw 'Daily project links readback'}
 $sorts=$prefs.sorts
 if($sorts.sales -ne 'price-desc' -or $sorts.orders -ne 'attention' -or $sorts.stock -ne 'fewest' -or $sorts.logs -ne 'severity' -or $sorts.delivery -ne 'file' -or $sorts.reply -ne 'disabled' -or $sorts.plugins -ne 'disabled' -or $sorts.messages -notin @('unread','name-asc')){throw 'sort preference readback'}
 Push-Location $core
 try{
  & ./runtime/python.exe -B -c "from Utils.config_loader import load_main_config,load_auto_delivery_config,load_auto_response_config; from Utils.backups.service import BackupService;from pathlib import Path; c=load_main_config('configs/_main.cfg',False); assert c['Telegram']['secretKeyHash'].startswith('$');assert c['FunPay']['autoRaise']=='1'; assert load_auto_delivery_config('configs/auto_delivery.cfg').sections()==['Тест','Лот']; assert load_auto_response_config('configs/auto_response.cfg').sections()==['!help','!aaa'];print('Readback OK',BackupService(Path.cwd()).verify_restore())"
  if($LASTEXITCODE){throw 'Core readback'}
 }finally{Pop-Location}
}finally{Pop-Location}
