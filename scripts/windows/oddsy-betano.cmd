@echo off
rem Una corrida del lector de Betano en Windows: la lanza la tarea "Oddsy Betano" (instalar-betano.ps1) cada hora.
cd /d "%~dp0..\.."
set "LOG=%USERPROFILE%\.config\oddsy-betano.log"
echo [%date% %time%] inicio >> "%LOG%"
node --env-file="%USERPROFILE%\.config\oddsy-betano.env" scripts\betano-reader.mjs >> "%LOG%" 2>&1
set "RC=%ERRORLEVEL%"
echo [%date% %time%] fin, codigo %RC% >> "%LOG%"
exit /b %RC%
