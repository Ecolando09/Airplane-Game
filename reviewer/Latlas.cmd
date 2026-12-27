@echo off
setlocal
cd /d "%~dp0"
if "%~1"=="daily" goto daily
:menu
cls
echo LATLAS PLAY    /    Windows reviewer
echo.
echo  1  Setup   - install libraries and save an OpenAI API key
echo  2  Check 4 controllers and display   - free, no key needed
echo  3  List games and results
echo  4  Try one game   - paid API, private results
echo  5  Run next batch   - paid API
echo  6  Schedule daily runs   - paid API
echo  7  Stop daily runs
echo  8  Publishing options
echo  9  Open local evidence folder
echo  0  Exit
choice /c 1234567890 /n /m "Choose a number: "
if errorlevel 10 exit /b
if errorlevel 9 goto files
if errorlevel 8 goto publishing
if errorlevel 7 goto stop
if errorlevel 6 goto schedule
if errorlevel 5 goto batch
if errorlevel 4 goto one
if errorlevel 3 goto list
if errorlevel 2 goto pads
:setup
where node >nul 2>nul
if errorlevel 1 (
 echo Install Node.js LTS 22 or newer from https://nodejs.org and reopen Latlas.
 goto back
)
node -e "process.exit(Number(process.versions.node.split('.')[0])>=22?0:1)"
if errorlevel 1 (
 echo Please update Node.js to the current LTS release.
 goto back
)
call npm ci --ignore-scripts --no-audit --no-fund
if errorlevel 1 goto back
node smoke.mjs
if errorlevel 1 goto back
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop'; $dir=Join-Path $env:LOCALAPPDATA 'LatlasReviewer'; New-Item -ItemType Directory -Force -Path $dir | Out-Null; $s=Read-Host 'OpenAI API key (hidden, stored encrypted for this Windows account)' -AsSecureString; if($s.Length -lt 15){throw 'Key too short'}; ConvertFrom-SecureString $s | Set-Content -Encoding ASCII -Path (Join-Path $dir 'api.key'); Write-Host 'Saved locally.'"
goto back
:pads
start "" "controllers.html"
goto menu
:list
node run.mjs list
goto back
:one
echo Game IDs are in option 3. Try bash for Bash Fighter or lego-sky for Lego Sky.
echo Sends game screenshots to OpenAI. Charges apply. Close Chrome game window to skip.
choice /m "Run one paid test"
if errorlevel 2 goto menu
set "LATLAS_MODE=one"
goto runner
:batch
choice /m "Run a paid batch with the configured limits"
if errorlevel 2 goto menu
set "LATLAS_MODE=batch"
goto runner
:daily
set "LATLAS_MODE=daily"
if not exist runs mkdir runs
call :execute >> runs\daily.log 2>&1
exit /b %errorlevel%
:runner
call :execute
goto back
:execute
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop'; $key=Get-Content -Path (Join-Path $env:LOCALAPPDATA 'LatlasReviewer\api.key') -ErrorAction Stop | ConvertTo-SecureString; $env:OPENAI_API_KEY=[Net.NetworkCredential]::new('', $key).Password; $game=''; if($env:LATLAS_MODE -eq 'one'){$game=Read-Host 'Game ID (Enter for bash)'; if(!$game){$game='bash'}}; node run.mjs $env:LATLAS_MODE $game; exit $LASTEXITCODE"
exit /b %errorlevel%
:schedule
echo Runs at 10 AM local time on AC power when signed in. Keep Chrome visible and PC unlocked.
choice /m "Enable recurring OpenAI API usage at the limits in settings.json"
if errorlevel 2 goto menu
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop'; $q=[char]34; $arg='/d /c '+$q+$q+(Join-Path $pwd 'Latlas.cmd')+$q+' daily'+$q; $a=New-ScheduledTaskAction -Execute $env:ComSpec -Argument $arg -WorkingDirectory $pwd.Path; $t=New-ScheduledTaskTrigger -Daily -At '10:00'; $p=New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited; Register-ScheduledTask -TaskName 'Latlas Play Reviewer' -Action $a -Trigger $t -Principal $p -Force"
goto back
:stop
schtasks.exe /Delete /TN "Latlas Play Reviewer" /F
goto back
:publishing
echo Only review text, score, game ID, URL, date and session counts go to public GitHub.
echo Requires GitHub CLI authenticated with write access to Ecolando09/Airplane-Game.
echo Review runs\state.json first. Screenshots and input logs stay out of GitHub.
choice /c PAOB /m "Publish once, Auto-publish after batches, Off, Back"
if errorlevel 4 goto menu
if errorlevel 3 goto off
if errorlevel 2 goto auto
node run.mjs publish
goto back
:auto
gh auth status
if errorlevel 1 goto back
choice /m "Publish all saved reviews and future batches automatically"
if errorlevel 2 goto menu
node run.mjs publish
if not errorlevel 1 echo enabled>auto-publish.flag
goto back
:off
if exist auto-publish.flag del auto-publish.flag
echo Auto publishing is off. Existing public reviews are unchanged.
goto back
:files
if not exist runs mkdir runs
start "" "%cd%\runs"
goto menu
:back
pause
goto menu
