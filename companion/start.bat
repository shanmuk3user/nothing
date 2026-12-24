@echo off
rem Sets up your companion and starts it on the desktop.
rem The first run downloads about 3.7 GB. Later runs start at once.
rem Needs 64-bit Windows 10 (1803 or newer) or Windows 11.
setlocal
chcp 65001 >nul
cd /d "%~dp0"

set "LLAMA=b13368"
set "WHISPER=b5907"
set "ELECTRON=45.8.2"
set "MODEL=gemma-4-E2B_q4_0-it.gguf"
if not exist runtime\models mkdir runtime\models

rem The model programs need Microsoft's Visual C++ runtime, which most PCs have.
if exist "%SystemRoot%\System32\vcruntime140.dll" if exist "%SystemRoot%\System32\vcruntime140_1.dll" if exist "%SystemRoot%\System32\msvcp140.dll" goto runner
echo Windows needs the Microsoft Visual C++ runtime. Downloading it...
call :fetch "https://aka.ms/vs/17/release/vc_redist.x64.exe" runtime\vc_redist.x64.exe
if errorlevel 1 goto failed
echo Windows will ask for permission to install it. Choose Yes.
runtime\vc_redist.x64.exe /install /passive /norestart
if errorlevel 1 goto runtime_failed
if not exist "%SystemRoot%\System32\vcruntime140.dll" goto runtime_failed
if not exist "%SystemRoot%\System32\vcruntime140_1.dll" goto runtime_failed
if not exist "%SystemRoot%\System32\msvcp140.dll" goto runtime_failed

:runner
if exist runtime\llama-%LLAMA%\llama-server.exe goto speech_runner
echo.
echo Downloading the model runner, llama.cpp, 27 MB...
call :fetch "https://github.com/ggml-org/llama.cpp/releases/download/%LLAMA%/llama-%LLAMA%-bin-win-cpu-x64.zip" runtime\llama.zip 6ddc1b22f4d41c191097cb1474e6ccc64d76f006c2b178cb04c61e64cddc103f
if errorlevel 1 goto failed
call :unpack runtime\llama.zip runtime\llama-%LLAMA%
if errorlevel 1 goto failed

:speech_runner
if exist runtime\whisper-%WHISPER% goto desktop
echo.
echo Downloading speech recognition, whisper.cpp, 9 MB...
call :fetch "https://github.com/ggml-org/whisper.cpp/releases/download/%WHISPER%/whisper-bin-x64.zip" runtime\whisper.zip ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b
if errorlevel 1 goto failed
call :unpack runtime\whisper.zip runtime\whisper-%WHISPER%
if errorlevel 1 goto failed

:desktop
if exist runtime\electron-%ELECTRON%\electron.exe goto speech_model
echo.
echo Downloading the desktop window, Electron, 151 MB...
call :fetch "https://github.com/electron/electron/releases/download/v%ELECTRON%/electron-v%ELECTRON%-win32-x64.zip" runtime\electron.zip 995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3
if errorlevel 1 goto failed
call :unpack runtime\electron.zip runtime\electron-%ELECTRON%
if errorlevel 1 goto failed

:speech_model
if exist runtime\models\ggml-base.en.bin goto chat_model
echo.
echo Downloading the speech model, 148 MB...
call :fetch "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin" runtime\models\ggml-base.en.bin a03779c86df3323075f5e796cb2ce5029f00ec8869eee3fdfb897afe36c6d002
if errorlevel 1 goto failed

:chat_model
if exist runtime\models\%MODEL% goto avatar
rem A copy downloaded by an earlier version is used where it is.
for /f "delims=" %%f in ('dir /s /b "%USERPROFILE%\.cache\huggingface\hub\models--google--gemma-4-E2B-it-qat-q4_0-gguf\*%MODEL%" 2^>nul') do (
  >runtime\model-path.txt echo %%f
  goto avatar
)
echo.
echo Downloading the AI model, Gemma 4 E2B, 3.35 GB. This is the long one.
echo If it stops, run start.bat again: it carries on where it left off.
call :fetch "https://huggingface.co/google/gemma-4-E2B-it-qat-q4_0-gguf/resolve/347eef722ec7f151f37d1ef0b5c7c77d8de4efcb/%MODEL%" runtime\models\%MODEL% fa401b55b07ee70a54c6dae3903c783a6e65064312529ea57175cb5f8dec6634
if errorlevel 1 goto failed
if exist runtime\model-path.txt del runtime\model-path.txt

:avatar
if exist model.vrm goto launch
if exist runtime\sample.vrm goto launch
echo.
echo Downloading a sample 3D character to start with, 21 MB...
call :fetch "https://raw.githubusercontent.com/pixiv/ChatVRM/b542aa00e19dccf9fc48ba340cf7eee011d2329a/public/AvatarSample_B.vrm" runtime\sample.vrm ffbd8c92a9e67c0a948f69c7a2eec91e5c282c9ae70e9184309fc164d74cbc27
if errorlevel 1 echo That did not work. The app will ask you for a model instead.

:launch
echo.
echo Starting. Your companion appears at the bottom right of your screen.
echo Right-click it, or use the round icon next to the clock, for everything else.
rem Without this Electron stays attached to this window, and closing the window would end it.
set ELECTRON_NO_ATTACH_CONSOLE=1
start "" runtime\electron-%ELECTRON%\electron.exe %* "%~dp0."
timeout /t 8 /nobreak >nul
exit /b 0

:runtime_failed
echo.
echo Windows could not install the Microsoft Visual C++ runtime.
echo Run start.bat again and choose Yes when Windows asks.
pause
exit /b 1

:failed
echo.
echo Setup did not finish. Check the internet connection and free disk space,
echo then run start.bat again.
pause
exit /b 1

rem fetch URL FILE [SHA256]: download, resuming a partial file, and check it.
:fetch
if not "%~3"=="" if exist "%~2.part" (
  certutil -hashfile "%~2.part" SHA256 | findstr /i /c:"%~3" >nul && goto fetched
)
curl.exe -L --fail --retry 5 --retry-delay 3 -C - --progress-bar -o "%~2.part" "%~1"
if %errorlevel%==22 (del "%~2.part" 2>nul & curl.exe -L --fail --progress-bar -o "%~2.part" "%~1")
if errorlevel 1 exit /b 1
if "%~3"=="" goto fetched
certutil -hashfile "%~2.part" SHA256 | findstr /i /c:"%~3" >nul && goto fetched
echo The file that arrived is not the expected one. It was deleted.
del "%~2.part"
exit /b 1
:fetched
move /y "%~2.part" "%~2" >nul
exit /b %errorlevel%

rem unpack ZIP FOLDER: all or nothing, so a half-unpacked folder is never used.
:unpack
if exist "%~2" rmdir /s /q "%~2"
if exist runtime\unpack rmdir /s /q runtime\unpack
mkdir runtime\unpack
tar.exe -xf "%~1" -C runtime\unpack
if errorlevel 1 exit /b 1
move runtime\unpack "%~2" >nul
if errorlevel 1 exit /b 1
del "%~1"
exit /b 0
