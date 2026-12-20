$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$python = $null
$candidates = @()
$command = Get-Command python -ErrorAction SilentlyContinue
if ($command) { $candidates += $command.Source }
$candidates += "$env:LOCALAPPDATA\Programs\Python\Python312\python.exe"
$candidates += "$env:LOCALAPPDATA\Programs\Python\Python311\python.exe"
foreach ($candidate in $candidates) {
    if (Test-Path -LiteralPath $candidate) {
        & $candidate -c "import sys,struct; sys.exit(0 if sys.version_info[:2] in [(3,11),(3,12)] and struct.calcsize('P') == 8 else 1)" 2>$null
        if ($LASTEXITCODE -eq 0) { $python = $candidate; break }
    }
}
if (-not $python) {
    Write-Host 'Please install 64-bit Python 3.12, then run setup-ocr.cmd again.'
    Write-Host 'PowerShell: winget install -e --id Python.Python.3.12 --scope user'
    exit 1
}
try {
    if (-not (Test-Path -LiteralPath '.ocr-venv\Scripts\python.exe')) {
        & $python -m venv .ocr-venv
        if ($LASTEXITCODE -ne 0) { throw 'Virtual environment creation failed.' }
    }
    $venvPython = Join-Path $PSScriptRoot '.ocr-venv\Scripts\python.exe'
    & $venvPython -m pip install --upgrade pip
    if ($LASTEXITCODE -ne 0) { throw 'pip update failed.' }
    & $venvPython -m pip install -r requirements-ocr.txt
    if ($LASTEXITCODE -ne 0) { throw 'OCR dependency installation failed.' }
    & $venvPython -c "from paddleocr import PaddleOCR; print('PaddleOCR import OK')"
    if ($LASTEXITCODE -ne 0) { throw 'PaddleOCR import failed.' }
    Write-Host 'Setup complete. Starting local OCR.'
    & (Join-Path $PSScriptRoot 'start-ocr.cmd')
    exit $LASTEXITCODE
} catch {
    Write-Host $_
    exit 1
}
