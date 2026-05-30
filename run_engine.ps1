<#
.SYNOPSIS
    SaveZone Engine Wrapper with Health Monitoring for Windows

.DESCRIPTION
    Automatically restarts hung/unresponsive servers and provides health monitoring.
    Uses Named Mutex for single instance detection on Windows.

.PARAMETER Foreground
    Run in foreground mode for debugging

.EXAMPLE
    .\run_engine.ps1
    .\run_engine.ps1 -Foreground
#>

[CmdletBinding()]
param(
    [switch]$Foreground
)

# ── Configuration ────────────────────────────────────────────────────────────────

# Prevent Python from writing __pycache__ directories
$env:PYTHONDONTWRITEBYTECODE = "1"

$Script:HealthCheckInterval = 30
$Script:HealthCheckTimeout = 5
$Script:MaxRestartsPerHour = 5
$Script:InitialRestartDelay = 5
$Script:MaxRestartDelay = 60
$Script:ServerPort = 18743
$Script:ServerHost = "127.0.0.1"
$Script:GracefulShutdownTimeout = 10
$Script:MaxLogSize = 10MB
$Script:MaxLogFiles = 5

$Script:ProjectDir = $PSScriptRoot
$Script:LogDir = $ProjectDir
$Script:LogFile = Join-Path $LogDir "engine.log"
$Script:RestartLog = Join-Path $LogDir "restart.log"
$Script:PidFile = Join-Path $LogDir "engine.pid"
$Script:AlertFile = Join-Path $LogDir "engine.alert"

# ── State Variables ────────────────────────────────────────────────────────────

$Script:ServerPid = 0
$Script:FailureCount = 0
$Script:RestartCount = 0
$Script:RestartDelay = $Script:InitialRestartDelay
$Script:ConsecutiveSuccesses = 0
$Script:ShouldRun = $true

# ── Logging Functions ───────────────────────────────────────────────────────────

function Write-Log {
    param(
        [Parameter(Mandatory)]
        [ValidateSet("INFO", "WARN", "ERROR", "DEBUG")]
        [string]$Level,
        [Parameter(Mandatory)]
        [string]$Message
    )
    
    $timestamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
    "$timestamp [$Level] $Message" | Out-File -FilePath $LogFile -Append -Encoding UTF8
}

function Write-LogInfo  { Write-Log -Level INFO  -Message $args }
function Write-LogWarn  { Write-Log -Level WARN  -Message $args }
function Write-LogError { Write-Log -Level ERROR -Message $args }
function Write-LogDebug { if ($DebugPreference -eq "Continue") { Write-Log -Level DEBUG -Message $args } }

# ── Log Rotation ────────────────────────────────────────────────────────────────

function Test-LogRotation {
    if (-not (Test-Path $LogFile)) { return }
    
    $size = (Get-Item $LogFile).Length
    if ($size -ge $MaxLogSize) {
        $baseName = [System.IO.Path]::GetFileName($LogFile)
        $dirName = [System.IO.Path]::GetDirectoryName($LogFile)
        
        for ($i = $MaxLogFiles; $i -ge 1; $i--) {
            $targetFile = Join-Path $dirName "$baseName.$i"
            if (Test-Path $targetFile) {
                if ($i -eq $MaxLogFiles) {
                    Remove-Item $targetFile -Force
                } else {
                    Move-Item $targetFile (Join-Path $dirName "$baseName.$($i+1)") -Force
                }
            }
        }
        
        Move-Item $LogFile (Join-Path $dirName "$baseName.1") -Force
        New-Item $LogFile -ItemType File -Force | Out-Null
        Write-LogInfo "Log rotated (size: $([Math]::Round($size/1KB))KB)"
    }
}

# ── Process Management ─────────────────────────────────────────────────────────

function Stop-ServerProcess {
    Write-LogInfo "Stopping server (PID: $ServerPid)..."
    
    if ($ServerPid -gt 0) {
        try {
            $process = Get-Process -Id $ServerPid -ErrorAction SilentlyContinue
            if ($process) {
                $process.CloseMainWindow() | Out-Null
                $waited = 0
                while (-not $process.HasExited -and $waited -lt $GracefulShutdownTimeout) {
                    Start-Sleep 1
                    $waited++
                    $process.Refresh()
                }
                if (-not $process.HasExited) {
                    Stop-Process -Id $ServerPid -Force -ErrorAction SilentlyContinue
                }
            }
        } catch {
            Write-LogWarn "Error stopping server: $_"
        }
    }
    
    $Script:ServerPid = 0
    Remove-Item $PidFile -ErrorAction SilentlyContinue
}

function Cleanup {
    Write-LogInfo "Shutdown initiated..."
    $Script:ShouldRun = $false
    Stop-ServerProcess
    Remove-ServerLock
    Write-LogInfo "Engine shutdown complete"
}

# ── Single Instance Lock ────────────────────────────────────────────────────────

function Acquire-ServerLock {
    $lockName = "Global\SaveZoneEngineLock"
    $Script:Mutex = New-Object System.Threading.Mutex($false, $lockName)
    
    try {
        if (-not $Script:Mutex.WaitOne(0)) {
            Write-LogError "Another instance is already running"
            Write-Host "Error: Another instance is already running" -ForegroundColor Red
            exit 2
        }
    } catch {
        Write-LogWarn "Could not acquire mutex: $_"
    }
}

function Remove-ServerLock {
    try {
        if ($Script:Mutex) {
            $Script:Mutex.ReleaseMutex()
            $Script:Mutex.Dispose()
        }
    } catch {
        # Ignore errors during cleanup
    }
}

# ── Orphan Cleanup ──────────────────────────────────────────────────────────────

function Clear-OrphanProcesses {
    Write-LogInfo "Checking for orphaned uvicorn processes..."
    
    $uvicornProcesses = Get-CimInstance Win32_Process -Filter "Name LIKE '%python%'" | Where-Object {
        $_.CommandLine -match "uvicorn.*server:app.*$ServerPort"
    }
    
    $orphans = 0
    foreach ($proc in $uvicornProcesses) {
        if ($proc.ProcessId -ne $PID) {
            Write-LogWarn "Killing orphaned process (PID: $($proc.ProcessId))"
            Stop-Process -Id $proc.ProcessId -Force -ErrorAction SilentlyContinue
            $orphans++
        }
    }
    
    if ($orphans -gt 0) {
        Write-LogInfo "Cleaned up $orphans orphaned process(es)"
    }
}

# ── Server Lifecycle ────────────────────────────────────────────────────────────

function Start-ServerProcess {
    Write-LogInfo "Starting server on ${ServerHost}:${ServerPort}..."
    
    $uvicornPath = Join-Path $ProjectDir ".venv\Scripts\uvicorn.exe"
    if (-not (Test-Path $uvicornPath)) {
        $uvicornPath = "uvicorn"
    }
    
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = "cmd.exe"
    # Default to quiet logs: don't print a line for every request.
    # Set ACCESS_LOG=1 to re-enable access logs for debugging.
    $accessLogFlag = "--no-access-log"
    if ($env:ACCESS_LOG -eq "1") { $accessLogFlag = "--access-log" }
    $psi.Arguments = "/c `"$uvicornPath`" server:app --host `"$ServerHost`" --port $ServerPort $accessLogFlag >> `"$LogFile`" 2>&1"
    $psi.WorkingDirectory = $ProjectDir
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.RedirectStandardOutput = $false
    $psi.RedirectStandardError = $false
    
    $process = [System.Diagnostics.Process]::Start($psi)
    $Script:ServerPid = $process.Id
    
    $Script:ServerPid | Out-File -FilePath $PidFile -Encoding UTF8 -Force
    
    Start-Sleep 2
    
    try {
        $checkProcess = Get-Process -Id $Script:ServerPid -ErrorAction SilentlyContinue
        if (-not $checkProcess) {
            Write-LogError "Failed to start server - process exited immediately"
            return $false
        }
    } catch {
        Write-LogError "Failed to start server: $_"
        return $false
    }
    
    Write-LogInfo "Server started (PID: $Script:ServerPid)"
    return $true
}

# ── Health Monitoring ───────────────────────────────────────────────────────────

function Test-ServerHealth {
    try {
        $response = Invoke-WebRequest -Uri "http://${ServerHost}:${ServerPort}/ping" `
            -Method GET `
            -TimeoutSec $HealthCheckTimeout `
            -UseBasicParsing `
            -ErrorAction Stop
        
        if ($response.StatusCode -eq 200) {
            return $true
        } else {
            Write-LogWarn "Health check failed (HTTP: $($response.StatusCode))"
            return $false
        }
    } catch {
        Write-LogWarn "Health check failed: $($_.Exception.Message)"
        return $false
    }
}

# ── Alert System ───────────────────────────────────────────────────────────────

function New-EngineAlert {
    param(
        [string]$Reason,
        [int]$RestartCount = 0
    )
    
    $alert = @{
        timestamp = (Get-Date -Format "o")
        reason = $Reason
        restart_count = $RestartCount
        hour_started = (Get-Date).AddHours(-1).ToString("o")
        message = "Engine is experiencing issues. Check engine.log for details."
    }
    
    $alert | ConvertTo-Json | Out-File -FilePath $AlertFile -Encoding UTF8 -Force
    Write-LogWarn "Alert created: $Reason"
}

function Remove-EngineAlert {
    if (Test-Path $AlertFile) {
        Remove-Item $AlertFile -Force
        Write-LogInfo "Alert cleared - server stabilized"
    }
}

# ── Restart Logic ──────────────────────────────────────────────────────────────

function Restart-ServerProcess {
    param(
        [string]$Reason = "health_check_failed"
    )
    
    $Script:RestartCount++
    
    $timestamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
    "$timestamp - Restart #$RestartCount (reason: $Reason, delay: ${RestartDelay}s)" | Out-File -FilePath $RestartLog -Append -Encoding UTF8
    
    Write-LogWarn "Restarting server (reason: $Reason, attempt: $RestartCount, delay: ${RestartDelay}s)"
    
    Stop-ServerProcess
    
    if ($Script:RestartDelay -lt $Script:MaxRestartDelay) {
        $Script:RestartDelay = [Math]::Min($Script:RestartDelay * 2, $Script:MaxRestartDelay)
    }
    
    Start-Sleep -Seconds $Script:RestartDelay
    
    if (-not (Start-ServerProcess)) {
        Write-LogError "Failed to restart server"
        if ($Script:RestartCount -ge $Script:MaxRestartsPerHour) {
            Write-LogError "Restart limit exceeded, giving up"
            New-EngineAlert -Reason "restart_limit_exceeded" -RestartCount $Script:RestartCount
            exit 4
        }
    }
}

# ── Main Loop ─────────────────────────────────────────────────────────────────

function Start-MainLoop {
    Write-LogInfo "Entering health monitoring loop..."
    
    while ($Script:ShouldRun) {
        Start-Sleep -Seconds $Script:HealthCheckInterval
        
        if (-not $Script:ShouldRun) { break }
        
        if ($Script:ServerPid -gt 0) {
            try {
                $process = Get-Process -Id $Script:ServerPid -ErrorAction SilentlyContinue
                if (-not $process -or $process.HasExited) {
                    Write-LogWarn "Server process died unexpectedly"
                    $Script:RestartDelay = $Script:InitialRestartDelay
                    Restart-ServerProcess -Reason "process_died"
                    continue
                }
            } catch {
                Write-LogWarn "Could not check server process: $_"
            }
        }
        
        if (Test-ServerHealth) {
            $Script:FailureCount = 0
            $Script:ConsecutiveSuccesses++
            Write-LogDebug "Health check passed (consecutive: $Script:ConsecutiveSuccesses)"
            
            if ($Script:ConsecutiveSuccesses -ge 3) {
                Remove-EngineAlert
                
                if ($Script:RestartCount -ge ($Script:MaxRestartsPerHour / 2)) {
                    $Script:RestartCount = 0
                    $Script:RestartDelay = $Script:InitialRestartDelay
                    Write-LogInfo "Restart counter reset after stability"
                }
            }
        } else {
            $Script:FailureCount++
            $Script:ConsecutiveSuccesses = 0
            Write-LogWarn "Health check failed (attempt $Script:FailureCount/$Script:MaxRestartsPerHour)"
            
            if ($Script:FailureCount -ge 3) {
                $Script:RestartDelay = $Script:InitialRestartDelay
                Restart-ServerProcess -Reason "health_check_failed"
            }
        }
        
        Test-LogRotation
    }
}

# ── Initialization ─────────────────────────────────────────────────────────────

function Initialize-Engine {
    if (-not (Test-Path $LogDir)) {
        New-Item -ItemType Directory -Path $LogDir -Force | Out-Null
    }
    
    Test-LogRotation
    
    Write-LogInfo "=========================================="
    Write-LogInfo "SaveZone Engine Wrapper v1.0 (Windows)"
    Write-LogInfo "=========================================="
    Write-LogInfo "Config: interval=${HealthCheckInterval}s, timeout=${HealthCheckTimeout}s, max_restarts=${MaxRestartsPerHour}/hour"
    
    Acquire-ServerLock
    Clear-OrphanProcesses
    
    if (-not (Start-ServerProcess)) {
        Write-LogError "Failed to start server"
        Remove-ServerLock
        exit 3
    }
    
    Write-LogInfo "Engine ready"
}

# ── Entry Point ────────────────────────────────────────────────────────────────

function Main {
    Initialize-Engine
    
    if ($Foreground) {
        Write-LogInfo "Running in foreground mode"
        Start-MainLoop
    } else {
        Write-LogInfo "Running in background mode"
        $job = Start-Job -ScriptBlock {
            param($ScriptPath)
            & $ScriptPath -Foreground
        } -ArgumentList $PSCommandPath
        
        Write-Host "Engine started in background (Job ID: $($job.Id))"
        Write-Host "Use 'Get-Job | Receive-Job' to see output"
        exit 0
    }
}

# Register cleanup on exit
$Script:ShouldRun = $false
$global:ExitCleanly = $false

# Register cleanup trap
$null = $ExecutionContext.SessionState.PSVariable.Set("ShouldRun", $false)

function Exit-Script {
    Cleanup
    exit 0
}

trap {
    Exit-Script
}

Main
