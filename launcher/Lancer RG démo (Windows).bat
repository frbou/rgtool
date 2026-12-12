@echo off
cd /d "%~dp0"
rem Jeu de données de démonstration (dossier data-demo, séparé de data)
app\RG-windows.exe -data "%~dp0data-demo" -demo
pause
