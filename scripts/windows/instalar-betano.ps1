# Instala el lector de Betano en Windows: guarda la clave y crea la tarea programada "Oddsy Betano", cada hora con la
# sesion abierta. Uso:  powershell -ExecutionPolicy Bypass -File scripts\windows\instalar-betano.ps1
#   -SinClave: solo crea la tarea.   Quitarla: Unregister-ScheduledTask 'Oddsy Betano'
param([switch]$SinClave)
$ErrorActionPreference = 'Stop'
$dir = Join-Path $env:USERPROFILE '.config'
$envFile = Join-Path $dir 'oddsy-betano.env'
New-Item -ItemType Directory -Force $dir | Out-Null
if (-not $SinClave) {
  $s = Read-Host 'Pega TRACK_TICK_SECRET (no se ve al escribir)' -AsSecureString
  $clave = ([Net.NetworkCredential]::new('', $s).Password).Trim()
  if (-not $clave) { throw 'Clave vacia: no se guardo nada' }
  [IO.File]::WriteAllText($envFile, "TRACK_TICK_SECRET='$clave'`n")
  icacls $envFile /inheritance:r /grant:r "$($env:USERDOMAIN)\$($env:USERNAME):F" | Out-Null
}
$cmd = Join-Path $PSScriptRoot 'oddsy-betano.cmd'
# conhost --headless: sin ventana negra cada hora.
$action = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument "--headless cmd.exe /c `"$cmd`""
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).Date.AddMinutes(7) -RepetitionInterval (New-TimeSpan -Hours 1)
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 25)
Register-ScheduledTask -TaskName 'Oddsy Betano' -Action $action -Trigger $trigger -Settings $settings -Description 'Lee las cuotas de Betano y las manda a Oddsy' -Force | Out-Null
if (-not $SinClave) { Start-ScheduledTask 'Oddsy Betano'; Write-Host 'Listo: la tarea quedo cada hora y la primera lectura ya empezo.' } else { Write-Host 'Tarea creada; falta la clave.' }
