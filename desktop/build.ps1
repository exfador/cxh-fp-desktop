param([string]$Destination="dist\CXH FP",[switch]$UiOnly,[switch]$TestUI)
$ErrorActionPreference='Stop'
Push-Location (Split-Path $PSScriptRoot -Parent)
try {
    $bin=(Resolve-Path 'build\native\llvm-mingw-20261202-ucrt-x86_64\bin').Path
    $wv=(Resolve-Path 'build\native\wv\build\native').Path
    $out=(New-Item -ItemType Directory -Force $Destination).FullName
    $loader=Join-Path $wv 'x64\WebView2Loader.dll'
    if((Get-AuthenticodeSignature $loader).Status -ne 'Valid'){throw 'WebView2 signature'}
    Copy-Item 'desktop\START.txt' $out -Force
    Copy-Item $loader $out -Force
    New-Item -ItemType Directory -Force "$out\Licenses" | Out-Null
    Copy-Item 'desktop\Rune-LICENSE.txt','build\native\json.LICENSE' "$out\Licenses" -Force
    Copy-Item 'build\native\wv\LICENSE.txt' "$out\Licenses\WebView2.txt" -Force
    Copy-Item 'build\native\wv\NOTICE.txt' "$out\Licenses\WebView2-NOTICE.txt" -Force
    $html=Get-Content 'desktop\ui\index.html' -Raw -Encoding utf8
    $html=$html.Replace('@@PLATFORM@@','const deviceApp=null, cxhBridge=window.chrome.webview;')
    $html=$html.Replace('@@STYLE@@',(Get-Content 'desktop\ui\style.css' -Raw -Encoding utf8))
    $hero=Get-Content 'desktop\ui\hero.css' -Raw -Encoding utf8
    $art=[Convert]::ToBase64String([IO.File]::ReadAllBytes((Resolve-Path 'desktop\branding\store-hero.jpg')))
    $html=$html.Replace('@@HEROCSS@@',$hero.Replace('@@HERO@@',$art))
    $html=$html.Replace('@@BRAND@@',[Convert]::ToBase64String([IO.File]::ReadAllBytes((Resolve-Path 'desktop\ui\coxerhub.png'))))
    $html=$html.Replace('@@CONTROLS@@',(Get-Content 'desktop\ui\controls.js' -Raw -Encoding utf8))
    $html=$html.Replace('@@SORT@@',(Get-Content 'desktop\ui\sort.js' -Raw -Encoding utf8))
    $html=$html.Replace('@@ICONS@@',(Get-Content 'desktop\ui\rune.svg' -Raw -Encoding utf8)).Replace('@@APP@@',(Get-Content 'desktop\ui\app.js' -Raw -Encoding utf8))
    $html=$html.Replace('@@MOTIONCSS@@',(Get-Content 'desktop\ui\motion.css' -Raw -Encoding utf8)).Replace('@@MOTIONJS@@',(Get-Content 'desktop\ui\motion.js' -Raw -Encoding utf8))
    $html=$html.Replace('@@UPDATES@@',(Get-Content 'desktop\ui\update.js' -Raw -Encoding utf8))
    $html=$html.Replace('@@CARDS@@',(Get-Content 'desktop\ui\cards.js' -Raw -Encoding utf8))
    $html=$html.Replace('@@CHATJS@@',(Get-Content 'desktop\ui\chat.js' -Raw -Encoding utf8)).Replace('@@CHATCSS@@',(Get-Content 'desktop\ui\chat.css' -Raw -Encoding utf8))
    $html=$html.Replace('@@SALESJS@@',(Get-Content 'desktop\ui\sales.js' -Raw -Encoding utf8)).Replace('@@SALESCSS@@',(Get-Content 'desktop\ui\sales.css' -Raw -Encoding utf8))
    $html=$html.Replace('@@NOTIFYJS@@',(Get-Content 'desktop\ui\notify.js' -Raw -Encoding utf8)).Replace('@@NOTIFYCSS@@',(Get-Content 'desktop\ui\notify.css' -Raw -Encoding utf8))
    $html=$html.Replace('@@NETWORK@@',(Get-Content 'desktop\ui\network.js' -Raw -Encoding utf8))
    $html=$html.Replace('@@CATALOG@@',(Get-Content 'desktop\ui\catalog.js' -Raw -Encoding utf8))
    if($TestUI){
        if(!(Test-Path "$out\Core\run\qa-only.marker")){throw 'Use the QA script with a disposable Core'}
        $html=$html.Replace('</script>',(Get-Content desktop/qa/ui.js -Raw -Encoding utf8)+"</script>")
    }
    [IO.File]::WriteAllText((Join-Path (Get-Location) 'build\native\page.html'),$html,[Text.UTF8Encoding]::new($false))
    Set-Content build/native/ui.rc -Encoding ascii -Value @('101 ICON "desktop/app.ico"','102 RCDATA "build/native/page.html"','111 RCDATA "app/desktop_services.py"','112 RCDATA "app/desktop_live.py"','113 RCDATA "app/bootstrap.py"','114 RCDATA "desktop/START.txt"')
    & "$bin\windres.exe" build/native/ui.rc -O coff -o build/native/ui.o
    if($LASTEXITCODE){throw 'Resource compilation'}
    if(!$UiOnly){
        & "$bin\clang++.exe" -std=c++20 -O2 -fms-extensions -DUNICODE -D_UNICODE -Ibuild/native -I"$wv\include" -Wno-unqualified-std-cast-call -c desktop/main.cpp -o build/native/main.o
        if($LASTEXITCODE){throw 'C++ compilation'}
    }
    & "$bin\clang++.exe" -static -s -mwindows -municode build/native/main.o build/native/ui.o -lole32 -luuid -lshell32 -ldwmapi -lcrypt32 -lwinmm -lgdi32 -lwinhttp -ladvapi32 -lbcrypt -o "$out\CXH FP.exe"
    if($LASTEXITCODE){throw 'Link'}
    Get-FileHash "$out\CXH FP.exe"
} finally {Pop-Location}
