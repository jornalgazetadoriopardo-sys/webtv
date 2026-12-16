@echo off
rem Atalho da prova de conceito M0 no Windows: instala o que falta e sobe o servidor.
cd /d "%~dp0"
where node >nul 2>nul || (echo Instale o Node.js LTS: https://nodejs.org & pause & exit /b 1)
if not exist node_modules call npm install --no-audit --no-fund
call npm run setup || (pause & exit /b 1)
call npm run m0
pause
