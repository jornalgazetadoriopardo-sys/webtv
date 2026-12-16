@echo off
rem Teste sem dominio, so para Android: o celular entra por http://IP:8080.
rem No Chrome do Android: chrome://flags/#unsafely-treat-insecure-origin-as-secure
cd /d "%~dp0"
where node >nul 2>nul || (echo Instale o Node.js LTS: https://nodejs.org & pause & exit /b 1)
if not exist node_modules call npm install --no-audit --no-fund
call npm run setup || (pause & exit /b 1)
set MESA_SEM_HTTPS=1
call npm run m0
pause
