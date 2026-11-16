@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ==================================================
echo   아실 매물 최신화 (더스텔라 + 더스카이) 후 웹에 올리기
echo ==================================================
echo.
echo [1/2] 아실에서 매물 받아 index.html 갱신 중...
echo.
node tools\update_listings.mjs
if errorlevel 1 (
  echo.
  echo [실패] 매물 갱신 중 오류가 났어요. 위 메시지를 확인하세요.
  echo        index.html 은 바뀌지 않았고, 웹에도 올리지 않았어요.
  goto end
)

echo.
echo [2/2] 웹(GitHub)에 올리는 중...
echo.
git add index.html
git diff --cached --quiet
if not errorlevel 1 (
  echo 바뀐 내용이 없어서 올릴 게 없어요. 웹은 이미 최신이에요.
  goto end
)
for /f %%d in ('powershell -nologo -noprofile -command "Get-Date -Format yyyy-MM-dd"') do set TODAY=%%d
git commit -q -m "매물 최신화 %TODAY%"
if errorlevel 1 (
  echo [실패] 커밋하지 못했어요. 위 메시지를 확인하세요.
  goto end
)
git push
if errorlevel 1 (
  echo.
  echo [실패] 올리지 못했어요. 로그인 창이 떴다면 로그인 후 다시 실행하세요.
  echo        갱신된 index.html 은 이 PC에 저장돼 있어요.
  goto end
)
echo.
echo [완료] 올렸어요. 1~2분 뒤 웹에 반영돼요.
echo        https://swcom-psh.github.io/lynn/

:end
echo.
pause
