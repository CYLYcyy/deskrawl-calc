# Deskrawl 存档解密（DDS2 -> JSON）。只读，不改存档。
# 用法：powershell -NoProfile -ExecutionPolicy Bypass -File tools/save-read.ps1 -Src "<游戏>\Data\save.json" -Dst 项目手册\核查\证据\raw\save-decrypted.json
# 格式：magic "DDS2" + 32B HMAC-SHA256(MAC key) + 16B IV + AES-256-CBC 密文（PKCS7）。
# 注意：pwsh 执行策略默认禁止跑 .ps1，必须用 powershell -File；MAC 不匹配仍会解出明文，但应视为数据不可信。

param([string]$Src, [string]$Dst)
$ErrorActionPreference = 'Stop'
$data = [IO.File]::ReadAllBytes($Src)
Write-Host ("size={0} magic={1}" -f $data.Length, [Text.Encoding]::ASCII.GetString($data,0,4))
$magic = [Text.Encoding]::ASCII.GetString($data,0,4)
$pw   = [Text.Encoding]::UTF8.GetBytes('desktop-diablo-save-v1-CHANGE-ME')
$macpw= [Text.Encoding]::UTF8.GetBytes('desktop-diablo-save-v1-CHANGE-ME|mac')
$sha  = [Security.Cryptography.SHA256]::Create()
$key  = $sha.ComputeHash($pw)
$mkey = $sha.ComputeHash($macpw)
if ($magic -ne 'DDS2') { Write-Host "expected DDS2"; exit 1 }
$mac = New-Object byte[] 32; [Array]::Copy($data,4,$mac,0,32)
$iv  = New-Object byte[] 16; [Array]::Copy($data,36,$iv,0,16)
$ctLen = $data.Length - 52
$macBody = New-Object byte[] (4 + 16 + $ctLen)
[Array]::Copy($data,0,$macBody,0,4)
[Array]::Copy($iv,0,$macBody,4,16)
[Array]::Copy($data,52,$macBody,20,$ctLen)
$hmac = [Security.Cryptography.HMACSHA256]::new($mkey)
$calc = $hmac.ComputeHash($macBody)
$same = [Linq.Enumerable]::SequenceEqual([byte[]]$calc, [byte[]]$mac)
Write-Host ("MAC match={0}" -f $same)
$aes = [Security.Cryptography.Aes]::Create()
$aes.Mode = 'CBC'; $aes.Padding = 'None'; $aes.Key = $key; $aes.IV = $iv
$dec = $aes.CreateDecryptor()
$pt = $dec.TransformFinalBlock($data, 52, $ctLen)
$n = $pt[$pt.Length-1]
if ($n -ge 1 -and $n -le 16) {
  $ok = $true
  for ($i=$pt.Length-$n; $i -lt $pt.Length; $i++) { if ($pt[$i] -ne $n) { $ok = $false } }
  if ($ok) { $pt = $pt[0..($pt.Length-$n-1)]; Write-Host ("unpadded by {0}" -f $n) }
}
Write-Host ("plaintext bytes={0}" -f $pt.Length)
[IO.File]::WriteAllBytes($Dst, $pt)
Write-Host ("written {0}" -f $Dst)
