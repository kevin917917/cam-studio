$exe = 'D:\hermes-output\CAM-Studio\release\CAMStudio.exe'
$i = Get-Item $exe
$v = $i.VersionInfo
$h = (Get-FileHash $exe -Algorithm SHA256).Hash
$lines = @(
  ('文件说明: ' + $v.FileDescription),
  ('公司:     ' + $v.CompanyName),
  ('版本:     ' + $v.FileVersion),
  ('产品名称: ' + $v.ProductName),
  ('版权:     ' + $v.LegalCopyright),
  ('创建时间: ' + $i.CreationTime.ToString('yyyy-MM-dd HH:mm:ss')),
  ('大小:     ' + [math]::Round($i.Length / 1KB, 1) + ' KB'),
  ('SHA256:   ' + $h)
)
$lines | Out-File -FilePath 'D:\hermes-output\CAM-Studio\release\ver.txt' -Encoding utf8
Write-Output ($lines -join "`n")
