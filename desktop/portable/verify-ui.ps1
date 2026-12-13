param([int]$width=390,[int]$height=844)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
$here=Join-Path $PWD 'build/clients'
if(!(Test-Path "$here/web/index.html")){throw 'Run node desktop/portable/bundle.cjs first'}
$dir=(New-Item -ItemType Directory -Path "$here/check-$([guid]::NewGuid().ToString('N').Substring(0,8))").FullName
$env:PATH=(Resolve-Path 'build/native/wv/build/native/x64').Path+';'+$env:PATH
Add-Type -Path (Resolve-Path 'build/native/wv/lib/net462/Microsoft.Web.WebView2.Core.dll')
Add-Type -Path (Resolve-Path 'build/native/wv/lib/net462/Microsoft.Web.WebView2.WinForms.dll')
$win=[Windows.Forms.Form]::new()
$win.StartPosition='Manual'
$win.Location=[Drawing.Point]::new(-4900,0)
$win.ClientSize=[Drawing.Size]::new($width,$height)
$win.ShowInTaskbar=$false
$view=[Microsoft.Web.WebView2.WinForms.WebView2]::new()
$view.Dock='Fill'
$props=[Microsoft.Web.WebView2.WinForms.CoreWebView2CreationProperties]::new()
$props.UserDataFolder="$dir/webview"
$view.CreationProperties=$props
$win.Controls.Add($view)
$win.Show()
function Wait-Until($condition){
 $deadline=(Get-Date).AddSeconds(30)
 while(!( & $condition )){
  if((Get-Date) -gt $deadline){throw 'UI timeout'}
  [Windows.Forms.Application]::DoEvents()
  Start-Sleep -Milliseconds 15
 }
}
$web=(Resolve-Path 'build/clients/web').Path
$py=(Resolve-Path 'build/portable-sdk/winpython/python.exe').Path
try{
 $ready=$view.EnsureCoreWebView2Async($null)
 Wait-Until {$ready.IsCompleted}
 $ready.GetAwaiter().GetResult()|Out-Null
 $core=$view.CoreWebView2
 $script:queue=[Collections.Generic.Queue[string]]::new()
 $core.add_WebMessageReceived({param($source,$eventData)
  $script:queue.Enqueue($eventData.TryGetWebMessageAsString())
 })
 $html=[IO.File]::ReadAllText("$web/index.html")
 $test=[IO.File]::ReadAllText("$PSScriptRoot/verify-ui.js")
 $begin='<script>window.CxhNative={postMessage:s=>chrome.webview.postMessage(s)};window.onerror=(msg,url,line)=>window.CxhNative.postMessage("fail "+line+" "+msg);'
 $core.NavigateToString($html.Replace('<script>',$begin).Replace('</script>',"`n$test`n</script>"))
 while($true){
  Wait-Until {$script:queue.Count -gt 0}
  $job=$script:queue.Dequeue()
  if($job -eq 'pass'){"UI checks $width x $height OK";break}
  if($job -like 'fail*'){throw $job}
  if($job -like 'screen*'){
   $shot=[IO.File]::Create("$here/$job-$width.png")
   $task=$core.CapturePreviewAsync([Microsoft.Web.WebView2.Core.CoreWebView2CapturePreviewImageFormat]::Png,$shot)
   Wait-Until {$task.IsCompleted}
   $task.GetAwaiter().GetResult()|Out-Null
   $shot.Dispose()
   $core.ExecuteScriptAsync("window.doneShot=true;")|Out-Null
   continue
  }
  $encoded=[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($job))
  $result=& $py -B -c "import sys,base64;sys.path.insert(0,sys.argv[1]);import device;print(base64.b64encode(device.dispatch(base64.b64decode(sys.argv[2]),sys.argv[3])).decode())" $web $encoded $dir
  if($LASTEXITCODE){throw 'Python failed'}
  $core.ExecuteScriptAsync("window.cxhReceive('$result')")|Out-Null
 }
}finally{$view.Dispose();$win.Close();$win.Dispose()}
