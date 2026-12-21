# Starts Voice Viva: installs what is missing, then runs the backend (port 8000) and frontend (port 5173).
# Usage, from this folder:  powershell -ExecutionPolicy Bypass -File .\run.ps1
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$backend = Join-Path $root 'backend'
$frontend = Join-Path $root 'frontend'

# Python environment (the project has used both "venv" and ".venv")
$venv = @('venv', '.venv') | ForEach-Object { Join-Path $backend $_ } | Where-Object { Test-Path (Join-Path $_ 'Scripts\python.exe') } | Select-Object -First 1
if (-not $venv) {
    Write-Host 'Creating the Python environment...'
    $venv = Join-Path $backend 'venv'
    python -m venv $venv
    & (Join-Path $venv 'Scripts\python.exe') -m pip install -r (Join-Path $backend 'requirements.txt')
}
$python = Join-Path $venv 'Scripts\python.exe'

# API key
$envFile = Join-Path $backend '.env'
if (-not (Test-Path $envFile)) {
    Copy-Item (Join-Path $backend '.env.example') $envFile
    Write-Host "Created backend\.env. Put your key from https://aistudio.google.com/apikey in it, then run this script again." -ForegroundColor Yellow
    notepad $envFile
    exit 1
}

# Frontend packages
if (-not (Test-Path (Join-Path $frontend 'node_modules'))) {
    Write-Host 'Installing frontend packages...'
    Push-Location $frontend; npm install; Pop-Location
}

# Backend in its own window, frontend here
Start-Process powershell -WorkingDirectory $backend -ArgumentList '-NoExit', '-Command', "& '$python' -m uvicorn main:app --port 8000"
Write-Host 'Backend starting in a new window. Open http://localhost:5173 once the frontend is ready.' -ForegroundColor Green
Set-Location $frontend
npm run dev
