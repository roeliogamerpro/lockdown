# Removes the Lockdown agent and any browser policies it left behind.
$ErrorActionPreference = "Continue"
$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Start-Process powershell -Verb RunAs -ArgumentList "-ExecutionPolicy Bypass -NoExit -File `"$PSCommandPath`""
    exit
}
Stop-ScheduledTask -TaskName "Lockdown agent" -ErrorAction SilentlyContinue
Unregister-ScheduledTask -TaskName "Lockdown agent" -Confirm:$false -ErrorAction SilentlyContinue
Get-Process pythonw -ErrorAction SilentlyContinue | Where-Object { $_.Path -and (Get-CimInstance Win32_Process -Filter "ProcessId=$($_.Id)").CommandLine -like "*lockdown_agent.py*" } | Stop-Process -Force

foreach ($key in @(
    "HKLM:\SOFTWARE\Policies\Google\Chrome\URLBlocklist", "HKLM:\SOFTWARE\Policies\Google\Chrome\URLAllowlist",
    "HKLM:\SOFTWARE\Policies\Microsoft\Edge\URLBlocklist", "HKLM:\SOFTWARE\Policies\Microsoft\Edge\URLAllowlist",
    "HKLM:\SOFTWARE\Policies\BraveSoftware\Brave\URLBlocklist", "HKLM:\SOFTWARE\Policies\BraveSoftware\Brave\URLAllowlist",
    "HKLM:\SOFTWARE\Policies\Mozilla\Firefox\WebsiteFilter\Block", "HKLM:\SOFTWARE\Policies\Mozilla\Firefox\WebsiteFilter\Exceptions")) {
    Remove-Item -Path $key -Recurse -ErrorAction SilentlyContinue
}
gpupdate /target:computer /force | Out-Null
Remove-Item -Recurse -Force (Join-Path $env:LOCALAPPDATA "Lockdown") -ErrorAction SilentlyContinue
Write-Host "Lockdown agent removed."
