@echo off
rem Starts your companion: the chat model in its own window, then the page in your browser.
rem Needs 64-bit Windows 10 (1803 or newer) or Windows 11.
setlocal
cd /d "%~dp0"

set "VERSION=b13368"
set "ZIP=llama-%VERSION%-bin-win-cpu-x64.zip"
set "SHA256=6ddc1b22f4d41c191097cb1474e6ccc64d76f006c2b178cb04c61e64cddc103f"
set "SERVER=runtime\%VERSION%\llama-server.exe"
set "PORT=8713"
set "THREADS=3"

if /i "%~1"=="model" goto model

curl.exe -s --fail http://127.0.0.1:%PORT%/health >nul 2>&1 && goto open
if exist "%SERVER%" goto launch

echo Downloading the model runner, llama.cpp %VERSION%, about 27 MB...
if not exist "runtime\%VERSION%" mkdir "runtime\%VERSION%"
curl.exe -L --fail -o "runtime\%ZIP%" "https://github.com/ggml-org/llama.cpp/releases/download/%VERSION%/%ZIP%"
if errorlevel 1 goto failed
certutil -hashfile "runtime\%ZIP%" SHA256 | findstr /i "%SHA256%" >nul
if errorlevel 1 (
  echo The download is incomplete or is not the expected file.
  del "runtime\%ZIP%"
  goto failed
)
tar.exe -xf "runtime\%ZIP%" -C "runtime\%VERSION%"
if errorlevel 1 goto failed
del "runtime\%ZIP%"

:launch
echo.
echo Starting the chat model in a second window.
echo The first start downloads the model, 3.4 GB. Later starts do not.
echo This window waits, then opens the page.
rem By relative name: a full path breaks here when a folder name has brackets or an ampersand.
start "Companion chat model - close this window to stop" cmd /c "".\%~nx0" model"
:wait
timeout /t 5 /nobreak >nul
tasklist /fi "imagename eq llama-server.exe" | findstr /i "llama-server.exe" >nul
if errorlevel 1 goto stopped
curl.exe -s --fail http://127.0.0.1:%PORT%/health >nul 2>&1
if errorlevel 1 goto wait

:open
start "" http://127.0.0.1:%PORT%/
exit /b 0

:model
"%SERVER%" -hf google/gemma-4-E2B-it-qat-q4_0-gguf -hff gemma-4-E2B_q4_0-it.gguf --no-mmproj --path . --host 127.0.0.1 --port %PORT% -c 16384 -np 2 -t %THREADS% --reasoning off --cache-ram 1024 --cors-origins localhost
echo.
echo The chat model stopped. The lines above say why.
pause
exit /b 1

:stopped
echo The chat model did not start. Its window says why.
pause
exit /b 1

:failed
echo Setup did not finish. Check the internet connection and run start.bat again.
pause
exit /b 1
