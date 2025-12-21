@echo off
echo ============================================
echo PUSH TO GITHUB - CF AI Collaborative Debugger
echo ============================================
echo.

cd /d "%~dp0"

echo Step 1: Checking git repository...
git status
echo.

echo Step 2: Setting up remote...
echo IMPORTANT: Replace 'MChakrabartyy' with YOUR GitHub username if different!
echo.
set /p username="Enter your GitHub username (press Enter for MChakrabartyy): "
if "%username%"=="" set username=MChakrabartyy

echo.
echo Using username: %username%
echo.

git remote add origin https://github.com/%username%/cf_ai_collaborative_debugger.git 2>nul
if %errorlevel% equ 0 (
    echo ✓ Remote added successfully
) else (
    echo Remote already exists, updating...
    git remote set-url origin https://github.com/%username%/cf_ai_collaborative_debugger.git
    echo ✓ Remote updated
)

echo.
echo Step 3: Renaming branch to main...
git branch -M main
echo ✓ Branch renamed

echo.
echo Step 4: Pushing to GitHub...
echo.
echo MAKE SURE you created the repository on GitHub first:
echo https://github.com/new
echo Repository name: cf_ai_collaborative_debugger
echo.
pause

git push -u origin main

echo.
echo ============================================
echo Done! Check: https://github.com/%username%/cf_ai_collaborative_debugger
echo ============================================
echo.
pause
