param([Parameter(Mandatory)][string]$Folder,[switch]$Initialize)
$ErrorActionPreference='Stop'
$name='Coxerhub.CXH-FP-Desktop.Windows.Release.v1'
$provider=[Security.Cryptography.CngProvider]::MicrosoftSoftwareKeyStorageProvider
$exists=[Security.Cryptography.CngKey]::Exists($name,$provider)
if($Initialize -and !$exists){
    $parameters=[Security.Cryptography.CngKeyCreationParameters]::new()
    $parameters.Provider=$provider
    $parameters.ExportPolicy=[Security.Cryptography.CngExportPolicies]::None
    $parameters.KeyUsage=[Security.Cryptography.CngKeyUsages]::Signing
    [Security.Cryptography.CngKey]::Create([Security.Cryptography.CngAlgorithm]::ECDsaP256,$name,$parameters).Dispose()
}
$key=[Security.Cryptography.CngKey]::Open($name,$provider)
try{
    $public=[Convert]::ToHexString($key.Export([Security.Cryptography.CngKeyBlobFormat]::EccPublicBlob)).ToLowerInvariant()
    if($Initialize){Write-Output $public;return}
    $header=Get-Content (Join-Path $PSScriptRoot 'version.hpp') -Raw
    if(!$header.Contains('"'+$public+'"')){throw 'Wrong signing key'}
    if($header -notmatch 'CXH_VERSION "(\d+\.\d+\.\d+)"'){throw 'Missing version'}
    $version=$Matches[1]
    $file=Get-Item -LiteralPath (Join-Path $Folder 'CXH FP.exe')
    $asset=Join-Path $Folder 'CXH-FP-Desktop-x64.update'
    Copy-Item -LiteralPath $file.FullName -Destination $asset -Force
    $hash=(Get-FileHash -LiteralPath $asset -Algorithm SHA256).Hash.ToLowerInvariant()
    $size=$file.Length
    $raw=[Text.Encoding]::ASCII.GetBytes("cxh-fp-desktop/win-x64/v1|$version|$size|$hash")
    $ecdsa=[Security.Cryptography.ECDsaCng]::new($key)
    try{
       $signature=$ecdsa.SignData($raw,[Security.Cryptography.HashAlgorithmName]::SHA256,[Security.Cryptography.DSASignatureFormat]::IeeeP1363FixedFieldConcatenation)
       $manifest=[ordered]@{version=$version;size=$size;sha256=$hash;signature=[Convert]::ToHexString($signature).ToLowerInvariant()}
       $manifest|ConvertTo-Json -Compress|Set-Content -LiteralPath (Join-Path $Folder 'desktop-update.json') -Encoding utf8NoBOM
    }finally{$ecdsa.Dispose()}
}finally{$key.Dispose()}
