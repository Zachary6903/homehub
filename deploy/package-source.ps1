# Package the committed HomeHub source into deploy/out/homehub-<version>.tar.gz for copying to the NAS.
# Uses `git archive`, so only committed files are included (no node_modules, data or secrets).
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$sha = (git rev-parse --short HEAD).Trim()
$name = "homehub-$version-$sha.tar.gz"
New-Item -ItemType Directory -Force deploy/out | Out-Null
git archive --format=tar.gz -o "deploy/out/$name" HEAD
$size = [math]::Round((Get-Item "deploy/out/$name").Length / 1KB)
Write-Host "Created deploy/out/$name ($size KB)"
Write-Host "Copy it to the NAS, e.g.:  scp deploy/out/$name <admin-user>@<truenas-ip>:/mnt/Server/homehub/src/"
