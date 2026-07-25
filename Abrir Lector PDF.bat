@echo off
rem Lanzador de la app "Lector de PDF con notas".
rem Inicia el servidor local (si no estaba) y abre la app en el navegador.
cd /d "%~dp0"
start "Servidor Lector PDF" /min cmd /c "python -m http.server 8500"
timeout /t 1 >nul
start "" "http://localhost:8500/"
