$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationCore
$source = Join-Path $PSScriptRoot 'cxh-dark-glass-x.png'
$desktop = Split-Path $PSScriptRoot -Parent
$sizes = 16,20,24,28,32,40,48,64,96,128,256
$frames = foreach ($size in $sizes) {
    $image = [Windows.Media.Imaging.BitmapImage]::new()
    $image.BeginInit()
    $image.CacheOption = [Windows.Media.Imaging.BitmapCacheOption]::OnLoad
    $image.UriSource = [uri]$source
    $image.DecodePixelWidth = $size
    $image.EndInit()
    if ($image.PixelWidth -ne $size -or $image.PixelHeight -ne $size) { throw 'Expected a square logo' }
    $png = [Windows.Media.Imaging.PngBitmapEncoder]::new()
    $png.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($image))
    $buffer = [IO.MemoryStream]::new()
    try {
        $png.Save($buffer)
        [pscustomobject]@{ Size = $size; Data = $buffer.ToArray() }
    } finally { $buffer.Dispose() }
}

$stream = [IO.MemoryStream]::new()
$writer = [IO.BinaryWriter]::new($stream)
try {
    $writer.Write([uint16]0)
    $writer.Write([uint16]1)
    $writer.Write([uint16]$frames.Count)
    $offset = 6 + 16 * $frames.Count
    foreach ($frame in $frames) {
        $writer.Write([byte]($frame.Size % 256))
        $writer.Write([byte]($frame.Size % 256))
        $writer.Write([uint16]0)
        $writer.Write([uint16]1)
        $writer.Write([uint16]32)
        $writer.Write([uint32]$frame.Data.Length)
        $writer.Write([uint32]$offset)
        $offset += $frame.Data.Length
    }
    foreach ($frame in $frames) { $writer.Write([byte[]]$frame.Data) }
    $writer.Flush()
    [IO.File]::WriteAllBytes((Join-Path $desktop 'app.ico'),$stream.ToArray())
    [IO.File]::WriteAllBytes((Join-Path $desktop 'ui\coxerhub.png'),$frames[-1].Data)
} finally { $writer.Dispose() }

