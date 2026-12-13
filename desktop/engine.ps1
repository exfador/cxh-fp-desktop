param([string]$Destination="dist\CXH FP", [string]$Python="python")
$ErrorActionPreference="Stop"
$root=Split-Path $PSScriptRoot -Parent
Push-Location $root
try {
    $out=Join-Path $Destination 'Core'
    if(Test-Path $out){throw 'Use a fresh destination for Core'}
    $rt=Join-Path $out 'runtime'
    New-Item -ItemType Directory -Force $rt | Out-Null
    $zip="build\native\python.zip"
    if((Get-FileHash $zip).Hash -ne "009D6BF7E3B2DDCA3D784FA09F90FE54336D5B60F0E0F305C37F400BF83CFD3B"){throw "Python archive"}
    tar -xf $zip -C $rt
    if($LASTEXITCODE){throw "Python extraction"}
    if((Get-AuthenticodeSignature "$rt\python.exe").Status -ne 'Valid'){throw 'Python signature'}
    git archive --format=zip --output=build/native/core.zip HEAD -- app bot_handlers bot-profile assets cardinal_core FunPayAPI locales requirements tg_bot Utils main.py first_setup.py cardinal.py handlers.py requirements.txt NOTICE README.md
    if($LASTEXITCODE){throw 'git archive'}
    tar -xf build/native/core.zip -C $out
    if($LASTEXITCODE){throw 'core extraction'}
    Copy-Item 'app/bootstrap.py','app/desktop_live.py','app/desktop_services.py' "$out/app" -Force
    Copy-Item 'README.md' $out -Force
    Set-Content -LiteralPath "$rt\python311._pth" -Encoding ascii -Value @('python311.zip','.','..','packages')
    & $Python -m pip install --no-compile --disable-pip-version-check --require-hashes --index-url https://pypi.org/simple --target "$rt\packages" -r "$out\requirements.txt"
    if($LASTEXITCODE){throw "Core packages"}
    foreach($launcher in 'idna.exe','normalizer.exe','cffi-gen-src.exe'){
        $item=Join-Path $rt "packages\bin\$launcher"
        if(Test-Path -LiteralPath $item){Remove-Item -LiteralPath $item}
    }
    & "$rt\python.exe" -B "$out\main.py" --version
    if($LASTEXITCODE){throw "Core version"}
    & "$rt\python.exe" -B -c "import cardinal, first_setup, app.bootstrap, app.desktop_live, app.desktop_services, cryptography, lxml.etree, PIL, socks; print('Core modules OK')"
    if($LASTEXITCODE){throw "Core imports"}
} finally {Pop-Location}
