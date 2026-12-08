@echo off
rem Actualiza la plataforma en linea: doble clic sobre este archivo dentro de la carpeta Elite.
rem Revisa Node, instala dependencias, entra a Cloudflare si hace falta, respalda la base,
rem aplica las migraciones y publica. Se detiene si algo falla.

rem "git pull" puede cambiar este mismo archivo mientras corre; por eso se ejecuta una copia.
if not "%~1"=="--copia" (
  copy /y "%~f0" "%TEMP%\elite-configurar.cmd" >nul
  "%TEMP%\elite-configurar.cmd" --copia "%~dp0"
  exit /b
)

cd /d "%~2"
echo.
echo === Elite: actualizar la plataforma ===
echo Carpeta: %CD%
echo.

rem Si la carpeta vino de un zip no tiene .git: ya es la version nueva y no hay nada que descargar.
if exist ".git" (
  echo [1/5] Descargando la version nueva ^(git pull^)...
  git pull || goto :error
) else (
  echo [1/5] Carpeta descargada como zip: no hace falta git pull.
)

echo.
echo [2/5] Revisando Node.js y npm...
where node >nul 2>nul || (
  echo No encuentro Node.js. Instala la version LTS desde https://nodejs.org
  echo con las opciones de siempre, cierra esta ventana y vuelve a abrir configurar.cmd.
  goto :error
)
where npm >nul 2>nul || (
  echo No encuentro npm. Reinstala Node.js LTS desde https://nodejs.org y vuelve a abrir configurar.cmd.
  goto :error
)
for /f "delims=" %%v in ('node -v') do echo       Node %%v

echo.
echo [3/5] Instalando dependencias (npm install)...
call npm install || goto :error

echo.
echo [4/5] Revisando la sesion de Cloudflare...
call npx wrangler whoami >nul 2>nul || (
  echo Se abrira el navegador para entrar a tu cuenta de Cloudflare. Autoriza y regresa a esta ventana.
  call npx wrangler login || goto :error
)

echo.
echo [5/5] Respaldo, base de datos y publicacion...
echo       Respaldo completo de la base en la carpeta respaldos...
call npm run respaldo || goto :error
echo       Aplicando las migraciones pendientes (se contesta "si" automaticamente)...
echo y| npm run db:migrate:remote || goto :error
echo       Publicando la pagina...
call npm run deploy || goto :error

echo.
echo === Listo. Recarga la pagina en el navegador. ===
echo El respaldo de hoy quedo en la carpeta "respaldos" de esta carpeta.
pause
exit /b 0

:error
) else (
  echo [1/5] Carpeta descargada como zip: no hace falta git pull.
)

echo.
echo [2/4] Instalando dependencias (npm install)...
where npm >nul 2>nul || (
  echo No encuentro npm. Instala Node.js LTS desde https://nodejs.org, cierra esta ventana y vuelve a abrir configurar.cmd.
  goto :error
)
call npm install || goto :error

echo.
echo [3/4] Respaldando y actualizando la base de datos en linea...
call npm run respaldo || goto :error
echo       Si pregunta si quieres continuar, escribe y y presiona Enter.
call npm run db:migrate:remote || goto :error

echo.
echo [4/4] Publicando la pagina (npm run deploy)...
call npm run deploy || goto :error

echo.
echo === Listo. Recarga la pagina en el navegador. ===
pause
exit /b 0

:error
echo.
echo *** Algo fallo en el paso de arriba. Copia lo que aparece en esta ventana y mandaselo a Claude. ***
pause
exit /b 1
