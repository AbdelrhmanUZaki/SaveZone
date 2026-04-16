#!/bin/bash
#
# SaveZone Engine Wrapper with Health Monitoring
# Automatically restarts hung/unresponsive servers
#
# Usage: ./run_engine.sh [OPTIONS]
#   --help       Show this help message
#   --foreground Run in foreground (for debugging)
#

set -o pipefail

# ── Configuration ────────────────────────────────────────────────────────────────

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$SCRIPT_DIR"

HEALTH_CHECK_INTERVAL=30
HEALTH_CHECK_TIMEOUT=5
MAX_RESTARTS_PER_HOUR=5
INITIAL_RESTART_DELAY=5
MAX_RESTART_DELAY=60
SERVER_PORT=8000
SERVER_HOST="127.0.0.1"
GRACEFUL_SHUTDOWN_TIMEOUT=10
LOG_DIR="$PROJECT_DIR"
LOG_FILE="$LOG_DIR/engine.log"
RESTART_LOG="$LOG_DIR/restart.log"
PID_FILE="$LOG_DIR/engine.pid"
LOCK_FILE="$LOG_DIR/engine.lock"
ALERT_FILE="$LOG_DIR/engine.alert"
MAX_LOG_SIZE=10485760
MAX_LOG_FILES=5

UV_BIN="${UV_BIN:-$(command -v uv 2>/dev/null || echo "$PROJECT_DIR/.venv/bin/uv")}"
PYTHON_BIN="${PYTHON_BIN:-$(command -v python3 2>/dev/null || echo "$PROJECT_DIR/.venv/bin/python")}"

# ── State Variables ───────────────────────────────────────────────────────────

declare -i SERVER_PID=0
declare -i FAILURE_COUNT=0
declare -i RESTART_COUNT=0
declare -i RESTART_DELAY="$INITIAL_RESTART_DELAY"
declare -i CONSECUTIVE_SUCCESSES=0
LAST_RESTART_HOUR=0
SHOULD_RUN=true
FOREGROUND_MODE=false

# ── Logging Functions ─────────────────────────────────────────────────────────

log() {
    local level="$1"
    shift
    local message="$*"
    local timestamp
    timestamp="$(date '+%Y-%m-%d %H:%M:%S')"
    echo "$timestamp [$level] $message" >> "$LOG_FILE"
}

log_info()  { log "INFO"  "$@"; }
log_warn()  { log "WARN"  "$@"; }
log_error() { log "ERROR" "$@"; }
log_debug() { [[ "${DEBUG:-0}" == "1" ]] && log "DEBUG" "$@"; }

# ── Log Rotation ──────────────────────────────────────────────────────────────

rotate_logs() {
    if [[ ! -f "$LOG_FILE" ]]; then return; fi
    
    local size
    size=$(stat -f%z "$LOG_FILE" 2>/dev/null || stat -c%s "$LOG_FILE" 2>/dev/null || echo 0)
    
    if (( size >= MAX_LOG_SIZE )); then
        local base_name
        base_name="$(basename "$LOG_FILE")"
        local dir_name
        dir_name="$(dirname "$LOG_FILE")"
        
        for (( i=MAX_LOG_FILES; i>=1; i-- )); do
            if [[ -f "${dir_name}/${base_name}.${i}" ]]; then
                if (( i == MAX_LOG_FILES )); then
                    rm -f "${dir_name}/${base_name}.${i}"
                else
                    mv "${dir_name}/${base_name}.${i}" "${dir_name}/${base_name}.$((i+1))"
                fi
            fi
        done
        
        mv "$LOG_FILE" "${dir_name}/${base_name}.1"
        touch "$LOG_FILE"
        log_info "Log rotated (size: $((size/1024))KB)"
    fi
}

# ── Process Management ────────────────────────────────────────────────────────

cleanup() {
    log_info "Shutdown initiated..."
    SHOULD_RUN=false
    
    if (( SERVER_PID > 0 )) && kill -0 "$SERVER_PID" 2>/dev/null; then
        log_info "Stopping server (PID: $SERVER_PID)..."
        kill -TERM "$SERVER_PID" 2>/dev/null
        
        local waited=0
        while kill -0 "$SERVER_PID" 2>/dev/null && (( waited < GRACEFUL_SHUTDOWN_TIMEOUT )); do
            sleep 1
            (( waited++ ))
        done
        
        if kill -0 "$SERVER_PID" 2>/dev/null; then
            log_warn "Server did not stop gracefully, forcing..."
            kill -KILL "$SERVER_PID" 2>/dev/null
        else
            log_info "Server stopped gracefully"
        fi
    fi
    
    rm -f "$PID_FILE" "$LOCK_FILE"
    log_info "Engine shutdown complete"
}

trap cleanup SIGTERM SIGINT SIGHUP
trap 'log_info "Received SIGUSR1, initiating restart..."; force_restart' SIGUSR1

# ── Single Instance Lock ───────────────────────────────────────────────────────

acquire_lock() {
    if [[ -f "$LOCK_FILE" ]]; then
        local lock_pid
        lock_pid=$(cat "$LOCK_FILE" 2>/dev/null)
        
        if [[ -n "$lock_pid" ]] && kill -0 "$lock_pid" 2>/dev/null; then
            log_error "Another instance is running (PID: $lock_pid)"
            echo "Error: Another instance is running (PID: $lock_pid)"
            exit 2
        fi
        
        log_warn "Stale lock file found, removing..."
        rm -f "$LOCK_FILE"
    fi
    
    echo $$ > "$LOCK_FILE"
    chmod 644 "$LOCK_FILE" 2>/dev/null
}

release_lock() {
    rm -f "$LOCK_FILE"
}

# ── Orphan Cleanup ──────────────────────────────────────────────────────────────

cleanup_orphans() {
    log_info "Checking for orphaned uvicorn processes..."
    
    local orphans=0
    while IFS= read -r pid; do
        if [[ -n "$pid" ]] && (( pid != $$ )); then
            log_warn "Killing orphaned process (PID: $pid)"
            kill -TERM "$pid" 2>/dev/null
            sleep 1
            kill -KILL "$pid" 2>/dev/null
            (( orphans++ ))
        fi
    done < <(pgrep -f "uvicorn.*server:app.*${SERVER_PORT}" 2>/dev/null | grep -v $$)
    
    if (( orphans > 0 )); then
        log_info "Cleaned up $orphans orphaned process(es)"
    fi
}

# ── Server Lifecycle ────────────────────────────────────────────────────────────

start_server() {
    log_info "Starting server on ${SERVER_HOST}:${SERVER_PORT}..."
    
    local start_time
    start_time=$(date +%s)
    
    cd "$PROJECT_DIR"
    
    if [[ -f "$PROJECT_DIR/.venv/bin/uvicorn" ]]; then
        "$PROJECT_DIR/.venv/bin/uvicorn" server:app \
            --host "$SERVER_HOST" \
            --port "$SERVER_PORT" \
            --access-log \
            >> "$LOG_FILE" 2>&1 &
    else
        "$UV_BIN" run uvicorn server:app \
            --host "$SERVER_HOST" \
            --port "$SERVER_PORT" \
            --access-log \
            >> "$LOG_FILE" 2>&1 &
    fi
    
    SERVER_PID=$!
    echo "$SERVER_PID" > "$PID_FILE"
    
    sleep 2
    
    if ! kill -0 "$SERVER_PID" 2>/dev/null; then
        log_error "Failed to start server"
        return 1
    fi
    
    local elapsed=$(( $(date +%s) - start_time ))
    log_info "Server started (PID: $SERVER_PID, elapsed: ${elapsed}s)"
    return 0
}

stop_server() {
    log_info "Stopping server (PID: $SERVER_PID)..."
    
    if (( SERVER_PID > 0 )) && kill -0 "$SERVER_PID" 2>/dev/null; then
        kill -TERM "$SERVER_PID" 2>/dev/null
        
        local waited=0
        while kill -0 "$SERVER_PID" 2>/dev/null && (( waited < GRACEFUL_SHUTDOWN_TIMEOUT )); do
            sleep 1
            (( waited++ ))
        done
        
        if kill -0 "$SERVER_PID" 2>/dev/null; then
            kill -KILL "$SERVER_PID" 2>/dev/null
        fi
    fi
    
    SERVER_PID=0
    rm -f "$PID_FILE"
}

# ── Health Monitoring ─────────────────────────────────────────────────────────

check_health() {
    local response
    local http_code
    
    http_code=$(curl -s -o /dev/null -w "%{http_code}" \
        --connect-timeout "$HEALTH_CHECK_TIMEOUT" \
        --max-time "$HEALTH_CHECK_TIMEOUT" \
        "http://${SERVER_HOST}:${SERVER_PORT}/ping" 2>/dev/null || echo "000")
    
    if [[ "$http_code" == "200" ]]; then
        return 0
    else
        log_warn "Health check failed (HTTP: $http_code)"
        return 1
    fi
}

# ── Alert System ───────────────────────────────────────────────────────────────

create_alert() {
    local reason="$1"
    local restart_count="${2:-0}"
    
    cat > "$ALERT_FILE" << EOF
{
    "timestamp": "$(date -Iseconds)",
    "reason": "$reason",
    "restart_count": $restart_count,
    "hour_started": "$(date -Iseconds -d '1 hour ago')",
    "message": "Engine is experiencing issues. Check engine.log for details."
}
EOF
    log_warn "Alert created: $reason"
}

clear_alert() {
    if [[ -f "$ALERT_FILE" ]]; then
        rm -f "$ALERT_FILE"
        log_info "Alert cleared - server stabilized"
    fi
}

# ── Restart Logic ──────────────────────────────────────────────────────────────

restart_server() {
    local reason="${1:-health_check_failed}"
    
    (( RESTART_COUNT++ ))
    
    local timestamp
    timestamp=$(date '+%Y-%m-%d %H:%M:%S')
    echo "$timestamp - Restart #$RESTART_COUNT (reason: $reason, delay: ${RESTART_DELAY}s)" >> "$RESTART_LOG"
    
    log_warn "Restarting server (reason: $reason, attempt: $RESTART_COUNT, delay: ${RESTART_DELAY}s)"
    
    stop_server
    
    if (( RESTART_DELAY < MAX_RESTART_DELAY )); then
        RESTART_DELAY=$(( RESTART_DELAY * 2 ))
        (( RESTART_DELAY > MAX_RESTART_DELAY )) && RESTART_DELAY=$MAX_RESTART_DELAY
    fi
    
    sleep "$RESTART_DELAY"
    
    if ! start_server; then
        log_error "Failed to restart server"
        (( RESTART_COUNT >= MAX_RESTARTS_PER_HOUR )) && {
            log_error "Restart limit exceeded, giving up"
            create_alert "restart_limit_exceeded" "$RESTART_COUNT"
            exit 4
        }
    fi
}

force_restart() {
    RESTART_DELAY=$INITIAL_RESTART_DELAY
    restart_server "manual_restart"
}

# ── Main Loop ─────────────────────────────────────────────────────────────────

main_loop() {
    log_info "Entering health monitoring loop..."
    
    while $SHOULD_RUN; do
        sleep "$HEALTH_CHECK_INTERVAL"
        
        if ! $SHOULD_RUN; then break; fi
        
        if (( SERVER_PID > 0 )) && ! kill -0 "$SERVER_PID" 2>/dev/null; then
            log_warn "Server process died unexpectedly"
            RESTART_DELAY=$INITIAL_RESTART_DELAY
            restart_server "process_died"
            continue
        fi
        
        if check_health; then
            (( FAILURE_COUNT = 0 ))
            (( CONSECUTIVE_SUCCESSES++ ))
            log_debug "Health check passed (consecutive: $CONSECUTIVE_SUCCESSES)"
            
            if (( CONSECUTIVE_SUCCESSES >= 3 )); then
                clear_alert
                
                if (( RESTART_COUNT >= MAX_RESTARTS_PER_HOUR / 2 )); then
                    RESTART_COUNT=0
                    RESTART_DELAY=$INITIAL_RESTART_DELAY
                    log_info "Restart counter reset after stability"
                fi
            fi
        else
            (( FAILURE_COUNT++ ))
            CONSECUTIVE_SUCCESSES=0
            log_warn "Health check failed (attempt $FAILURE_COUNT/$MAX_RESTARTS_PER_HOUR)"
            
            if (( FAILURE_COUNT >= 3 )); then
                RESTART_DELAY=$INITIAL_RESTART_DELAY
                restart_server "health_check_failed"
            fi
        fi
        
        rotate_logs
    done
}

# ── Startup ────────────────────────────────────────────────────────────────────

show_help() {
    cat << EOF
SaveZone Engine Wrapper with Health Monitoring

Usage: ./run_engine.sh [OPTIONS]

Options:
  --help       Show this help message
  --foreground Run in foreground (for debugging)

Environment Variables:
  HEALTH_CHECK_INTERVAL    Seconds between health checks (default: 30)
  HEALTH_CHECK_TIMEOUT     Seconds to wait for ping response (default: 5)
  MAX_RESTARTS_PER_HOUR    Max restarts before giving up (default: 5)
  SERVER_PORT              Server port (default: 8000)
  SERVER_HOST              Server host (default: 127.0.0.1)
  DEBUG                    Set to 1 for debug logging

Exit Codes:
  0   Clean exit
  1   Port already in use
  2   Already running (lock file exists)
  3   Failed to start server
  4   Restart limit exceeded
EOF
}

parse_args() {
    while [[ $# -gt 0 ]]; do
        case "$1" in
            --help|-h)
                show_help
                exit 0
                ;;
            --foreground|-f)
                FOREGROUND_MODE=true
                ;;
            *)
                echo "Unknown option: $1"
                show_help
                exit 1
                ;;
        esac
        shift
    done
}

init() {
    mkdir -p "$LOG_DIR" 2>/dev/null
    
    rotate_logs
    
    log_info "=========================================="
    log_info "SaveZone Engine Wrapper v1.0"
    log_info "=========================================="
    log_info "Config: interval=${HEALTH_CHECK_INTERVAL}s, timeout=${HEALTH_CHECK_TIMEOUT}s, max_restarts=${MAX_RESTARTS_PER_HOUR}/hour"
    
    acquire_lock
    cleanup_orphans
    
    if ! start_server; then
        log_error "Failed to start server"
        release_lock
        exit 3
    fi
    
    log_info "Engine ready"
}

# ── Entry Point ────────────────────────────────────────────────────────────────

parse_args "$@"
init

if $FOREGROUND_MODE; then
    log_info "Running in foreground mode"
    main_loop
else
    log_info "Running in background mode"
    (
        main_loop
        release_lock
    ) &
    
    disown
    echo "Engine started in background (PID: $$, wrapper PID: $SERVER_PID)"
    exit 0
fi
