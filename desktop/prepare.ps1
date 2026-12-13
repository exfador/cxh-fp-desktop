$ErrorActionPreference='Stop'
$root=Split-Path $PSScriptRoot -Parent
$cache=New-Item -ItemType Directory -Force (Join-Path $root 'build\native')
Push-Location $cache.FullName
try{
 function Get-VerifiedFile([string]$name,[string]$source,[string]$sha){
    if(!(Test-Path -LiteralPath $name)){Invoke-WebRequest -Uri $source -OutFile $name}
    if((Get-FileHash -LiteralPath $name).Hash -ne $sha){throw "SHA256 mismatch for $name"}
    Write-Output "Verified $name"
 }
 Get-VerifiedFile 'llvm.zip' 'https://github.com/mstorsjo/llvm-mingw/releases/download/20261202/llvm-mingw-20261202-ucrt-x86_64.zip' '89853CEEAE5863C9E69B13576D0DA910B586AFF5B250A3A4C2951CD71B497158'
 Get-VerifiedFile 'python.zip' 'https://www.python.org/ftp/python/3.11.9/python-3.11.9-embed-amd64.zip' '009D6BF7E3B2DDCA3D784FA09F90FE54336D5B60F0E0F305C37F400BF83CFD3B'
 Get-VerifiedFile 'json.hpp' 'https://github.com/nlohmann/json/releases/download/v3.12.0/json.hpp' 'AAF127C04CB31C406E5B04A63F1AE89369FCCDE6D8FA7CDDA1ED4F32DFC5DE63'
 Get-VerifiedFile 'json.LICENSE' 'https://raw.githubusercontent.com/nlohmann/json/v3.12.0/LICENSE.MIT' '46A65CFFD1EA955132D95A8DD921640714A8D6B537D2E4E482D31145AE95B603'
 Get-VerifiedFile 'webview.zip' 'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.4370.26/microsoft.web.webview2.1.0.4370.26.nupkg' '1C0DACAC84B70109B3FD42F90C53A0BA942ABC3A87590D7A4E0CCD86E4A06CF4'
 if(!(Test-Path 'llvm-mingw-20261202-ucrt-x86_64\bin\clang++.exe')){
    tar -xf llvm.zip
    if($LASTEXITCODE){throw 'LLVM extraction'}
 }
 if(!(Test-Path 'wv\build\native\include\WebView2.h')){
    New-Item -ItemType Directory -Force wv|Out-Null
    tar -xf webview.zip -C wv
    if($LASTEXITCODE){throw 'WebView2 extraction'}
 }
}finally{Pop-Location}
