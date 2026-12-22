@echo off
rem Starts the bridge: double-click this on the computer that runs Freelancer.
title Freelancer Trader
cd /d "%~dp0app"

where node >nul 2>nul
if errorlevel 1 (
  echo Node isn't installed. Get version 24 or later from https://nodejs.org, then start this again.
  goto stop
)
where pnpm >nul 2>nul
if errorlevel 1 (
  echo pnpm isn't installed. Run this once, then start this again:
  echo   npm install -g pnpm
  goto stop
)

echo Getting ready...
call pnpm install --frozen-lockfile
if errorlevel 1 goto stop
call pnpm build
if errorlevel 1 goto stop
node bridge/main.ts

:stop
echo.
pause
