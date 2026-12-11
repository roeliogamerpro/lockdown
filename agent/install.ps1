# Installs the Lockdown agent: copies it to %LOCALAPPDATA%\Lockdown, installs the Python packages and starts it
# at every login with administrator rights (needed for the browser policies in PC mode).
# Run from this folder:  powershell -ExecutionPolicy Bypass -File install.ps1

$ErrorActionPreference = "Stop"

# Restart as administrator if needed.
$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Start-Process powershell -Verb RunAs -ArgumentList "-ExecutionPolicy Bypass -NoExit -File `"$PSCommandPath`""
    exit
}

$source = $PSScriptRoot
$target = Join-Path $env:LOCALAPPDATA "Lockdown"
if (-not (Test-Path (Join-Path $source "config.json"))) {
    throw "config.json is missing. Copy config.example.json to config.json and fill in server and token first."
}

$python = (Get-Command python -ErrorAction SilentlyContinue).Source
$pythonw = (Get-Command pythonw -ErrorAction SilentlyContinue).Source
if (-not $python -or -not $pythonw) { throw "Python not found. Install it from python.org and tick 'Add python.exe to PATH'." }

Write-Host "Installing Python packages..."
& $python -m pip install --upgrade -r (Join-Path $source "requirements.txt")

Write-Host "Copying the agent to $target"
New-Item -ItemType Directory -Force -Path $target | Out-Null
Copy-Item (Join-Path $source "lockdown_agent.py"), (Join-Path $source "config.json") -Destination $target -Force

# Stop a running copy before replacing the task.
Get-ScheduledTask -TaskName "Lockdown agent" -ErrorAction SilentlyContinue | Stop-ScheduledTask -ErrorAction SilentlyContinue
Unregister-ScheduledTask -TaskName "Lockdown agent" -Confirm:$false -ErrorAction SilentlyContinue

$user = "$env:USERDOMAIN\$env:USERNAME"
$action = New-ScheduledTaskAction -Execute $pythonw -Argument "`"$target\lockdown_agent.py`"" -WorkingDirectory $target
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)
$principalTask = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Highest
Register-ScheduledTask -TaskName "Lockdown agent" -Action $action -Trigger $trigger -Settings $settings -Principal $principalTask | Out-Null
Start-ScheduledTask -TaskName "Lockdown agent"

Write-Host "Done. The agent runs now and starts at every login. Log: $target\agent.log"
