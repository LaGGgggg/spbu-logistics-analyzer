#!/usr/bin/env bash
set -euo pipefail

REPO_URL="${REPO_URL:-https://github.com/LaGGgggg/spbu-logistics-analyzer.git}"
REPO_BRANCH="${REPO_BRANCH:-main}"
DEFAULT_PROJECT_DIR="${PROJECT_DIR:-$HOME/spbu-logistics-analyzer}"

SCRIPT_SOURCE="${BASH_SOURCE[0]:-}"
SCRIPT_DIR=""
case "$SCRIPT_SOURCE" in
  ""|/dev/fd/*|/proc/self/fd/*) ;;
  *)
    if [ -e "$SCRIPT_SOURCE" ] && [ ! -p "$SCRIPT_SOURCE" ]; then
      SCRIPT_DIR="$(cd "$(dirname "$SCRIPT_SOURCE")" && pwd)"
    fi
    ;;
esac

ROOT_DIR=""

MIN_NODE_VERSION="20.19.0"
BACKEND_HEALTH_URL="http://127.0.0.1:8080/health"
FRONTEND_URL="http://127.0.0.1:5173"

DOCKER_CMD=(docker)
BACKEND_PID=""
FRONTEND_PID=""

log() {
  printf '[deploy] %s\n' "$*"
}

warn() {
  printf '[deploy] WARNING: %s\n' "$*" >&2
}

die() {
  printf '[deploy] ERROR: %s\n' "$*" >&2
  exit 1
}

version_ge() {
  # Returns 0 if $1 >= $2 (numeric dotted versions)
  awk -v a="$1" -v b="$2" '
    BEGIN {
      na = split(a, va, ".")
      nb = split(b, vb, ".")
      n = (na > nb ? na : nb)
      for (i = 1; i <= n; i++) {
        xa = (i in va ? va[i] + 0 : 0)
        xb = (i in vb ? vb[i] + 0 : 0)
        if (xa > xb) exit 0
        if (xa < xb) exit 1
      }
      exit 0
    }
  '
}

run_priv() {
  if [ "$(id -u)" -eq 0 ]; then
    "$@"
  elif command -v sudo >/dev/null 2>&1; then
    sudo "$@"
  else
    die "Root privileges or sudo are required to run: $*"
  fi
}

ensure_git() {
  local os="$1"
  if command -v git >/dev/null 2>&1; then
    return 0
  fi

  log "Git not found. Installing Git..."
  if [ "$os" = "Darwin" ]; then
    ensure_brew
    brew install git
  elif [ "$os" = "Linux" ]; then
    if command -v apt-get >/dev/null 2>&1; then
      run_priv apt-get update
      run_priv apt-get install -y git
    elif command -v dnf >/dev/null 2>&1; then
      run_priv dnf -y install git
    elif command -v pacman >/dev/null 2>&1; then
      run_priv pacman -Sy --noconfirm git
    else
      die "Unsupported Linux package manager. Please install Git manually."
    fi
  else
    die "Unsupported OS: $os"
  fi
}

is_project_dir() {
  local dir="$1"
  [ -n "$dir" ] \
    && [ -f "$dir/docker-compose.yml" ] \
    && [ -f "$dir/backend/go.mod" ] \
    && [ -f "$dir/frontend/package.json" ]
}

ensure_repo() {
  local os="$1"

  if is_project_dir "$SCRIPT_DIR"; then
    ROOT_DIR="$SCRIPT_DIR"
  elif is_project_dir "$PWD"; then
    ROOT_DIR="$PWD"
  elif is_project_dir "$DEFAULT_PROJECT_DIR"; then
    ROOT_DIR="$DEFAULT_PROJECT_DIR"
    log "Using existing repository at $ROOT_DIR"
    if [ -d "$ROOT_DIR/.git" ] && command -v git >/dev/null 2>&1; then
      git -C "$ROOT_DIR" pull --ff-only origin "$REPO_BRANCH" || warn "Could not fast-forward $ROOT_DIR; using local files."
    fi
  else
    ensure_git "$os"
    log "Cloning repository ($REPO_BRANCH) into $DEFAULT_PROJECT_DIR..."
    git clone --branch "$REPO_BRANCH" "$REPO_URL" "$DEFAULT_PROJECT_DIR"
    ROOT_DIR="$DEFAULT_PROJECT_DIR"
  fi

  cd "$ROOT_DIR"
  log "Working directory: $ROOT_DIR"
}

read_required_go_version() {
  local v=""
  if [ -f "$ROOT_DIR/backend/go.mod" ]; then
    v="$(awk '/^go[[:space:]]+/ { print $2; exit }' "$ROOT_DIR/backend/go.mod")"
  fi
  printf '%s\n' "${v:-1.27.2}"
}

ensure_brew() {
  if command -v brew >/dev/null 2>&1; then
    return 0
  fi

  if [ -x /opt/homebrew/bin/brew ]; then
    eval "$(/opt/homebrew/bin/brew shellenv)"
    return 0
  fi

  if [ -x /usr/local/bin/brew ]; then
    eval "$(/usr/local/bin/brew shellenv)"
    return 0
  fi

  log "Homebrew not found. Installing Homebrew..."
  command -v curl >/dev/null 2>&1 || die "curl is required to install Homebrew."
  NONINTERACTIVE=1 /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"

  if [ -x /opt/homebrew/bin/brew ]; then
    eval "$(/opt/homebrew/bin/brew shellenv)"
  elif [ -x /usr/local/bin/brew ]; then
    eval "$(/usr/local/bin/brew shellenv)"
  else
    die "Homebrew installation finished, but brew binary was not found in PATH."
  fi
}

ensure_docker_linux() {
  if command -v apt-get >/dev/null 2>&1; then
    run_priv apt-get update
    run_priv apt-get install -y ca-certificates curl gnupg
    local distro_id=""
    distro_id="$(. /etc/os-release && printf '%s' "${ID:-ubuntu}")"
    local codename=""
    codename="$(. /etc/os-release && printf '%s' "${VERSION_CODENAME:-}")"
    if [ -n "$codename" ] && { [ "$distro_id" = "ubuntu" ] || [ "$distro_id" = "debian" ]; }; then
      run_priv install -m 0755 -d /etc/apt/keyrings
      curl -fsSL "https://download.docker.com/linux/${distro_id}/gpg" | run_priv gpg --dearmor --yes -o /etc/apt/keyrings/docker.gpg
      run_priv chmod a+r /etc/apt/keyrings/docker.gpg
      local arch
      arch="$(dpkg --print-architecture)"
      printf 'deb [arch=%s signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/%s %s stable\n' \
        "$arch" "$distro_id" "$codename" | run_priv tee /etc/apt/sources.list.d/docker.list >/dev/null
      run_priv apt-get update
      run_priv apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
    else
      run_priv apt-get install -y docker.io docker-compose-v2 || run_priv apt-get install -y docker.io docker-compose
    fi
  elif command -v dnf >/dev/null 2>&1; then
    run_priv dnf -y install dnf-plugins-core
    run_priv dnf config-manager --add-repo https://download.docker.com/linux/fedora/docker-ce.repo 2>/dev/null || true
    run_priv dnf -y install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin \
      || run_priv dnf -y install docker docker-compose-plugin
  elif command -v pacman >/dev/null 2>&1; then
    run_priv pacman -Sy --noconfirm docker docker-compose
  else
    die "Unsupported Linux package manager. Please install Docker and Docker Compose manually."
  fi

  if [ "$(id -u)" -ne 0 ] && getent group docker >/dev/null 2>&1; then
    run_priv usermod -aG docker "${USER}" || true
  fi
}

ensure_docker() {
  local os="$1"
  local need_install=0

  if ! command -v docker >/dev/null 2>&1; then
    need_install=1
  elif ! docker compose version >/dev/null 2>&1; then
    need_install=1
  fi

  if [ "$need_install" -eq 1 ]; then
    log "Docker or Docker Compose plugin is missing. Installing..."
    if [ "$os" = "Darwin" ]; then
      ensure_brew
      brew install --cask docker
    elif [ "$os" = "Linux" ]; then
      ensure_docker_linux
    else
      die "Unsupported OS: $os"
    fi
  else
    log "Docker detected: $(docker --version)"
  fi

  if docker info >/dev/null 2>&1; then
    DOCKER_CMD=(docker)
    return 0
  fi

  if [ "$os" = "Darwin" ]; then
    log "Starting Docker Desktop..."
    open -a Docker
  elif [ "$os" = "Linux" ]; then
    log "Starting Docker daemon..."
    if command -v systemctl >/dev/null 2>&1; then
      run_priv systemctl enable --now docker || run_priv systemctl start docker || true
    elif command -v service >/dev/null 2>&1; then
      run_priv service docker start || true
    fi
  fi

  local i
  for i in $(seq 1 45); do
    if docker info >/dev/null 2>&1; then
      DOCKER_CMD=(docker)
      log "Docker daemon is ready."
      return 0
    fi
    if [ "$os" = "Linux" ] && [ "$(id -u)" -ne 0 ] && command -v sudo >/dev/null 2>&1; then
      if sudo -n docker info >/dev/null 2>&1; then
        DOCKER_CMD=(sudo docker)
        warn "Using 'sudo docker' for this session (re-login to use docker without sudo)."
        return 0
      fi
    fi
    sleep 2
  done

  if [ "$os" = "Linux" ] && [ "$(id -u)" -ne 0 ] && command -v sudo >/dev/null 2>&1; then
    if sudo docker info >/dev/null 2>&1; then
      DOCKER_CMD=(sudo docker)
      warn "Using 'sudo docker' for this session (re-login to use docker without sudo)."
      return 0
    fi
  fi

  die "Docker daemon did not become ready in time. Start Docker and rerun this script."
}

ensure_go() {
  local os="$1"
  local req_go
  req_go="$(read_required_go_version)"
  local have_go=""

  export PATH="/usr/local/go/bin:$PATH"
  if command -v go >/dev/null 2>&1; then
    have_go="$(go version | awk '{print $3}' | sed 's/^go//')"
    if version_ge "$have_go" "$req_go"; then
      log "Go detected: go${have_go} (required >= ${req_go})"
      return 0
    fi
    log "Go ${have_go} is older than required ${req_go}. Updating..."
  else
    log "Go not found. Installing Go >= ${req_go}..."
  fi

  if [ "$os" = "Darwin" ]; then
    ensure_brew
    if brew list go >/dev/null 2>&1; then
      brew upgrade go || true
    else
      brew install go
    fi
  elif [ "$os" = "Linux" ]; then
    local arch
    case "$(uname -m)" in
      x86_64|amd64) arch="amd64" ;;
      aarch64|arm64) arch="arm64" ;;
      *) die "Unsupported CPU architecture for Go auto-install: $(uname -m)" ;;
    esac
    local tarball="go${req_go}.linux-${arch}.tar.gz"
    local tmp_tar
    tmp_tar="$(mktemp)"
    command -v curl >/dev/null 2>&1 || die "curl is required to download Go."
    curl -fsSL "https://go.dev/dl/${tarball}" -o "$tmp_tar"
    run_priv rm -rf /usr/local/go
    run_priv tar -C /usr/local -xzf "$tmp_tar"
    rm -f "$tmp_tar"
    export PATH="/usr/local/go/bin:$PATH"
  else
    die "Unsupported OS: $os"
  fi

  command -v go >/dev/null 2>&1 || die "Go installation failed."
  have_go="$(go version | awk '{print $3}' | sed 's/^go//')"
  version_ge "$have_go" "$req_go" || die "Installed Go ${have_go} is still older than ${req_go}."
  log "Go ready: go${have_go}"
}

ensure_node() {
  local os="$1"
  local have_node=""

  if command -v node >/dev/null 2>&1 && command -v npm >/dev/null 2>&1; then
    have_node="$(node -v | sed 's/^v//')"
    if version_ge "$have_node" "$MIN_NODE_VERSION"; then
      log "Node.js detected: v${have_node} (required >= ${MIN_NODE_VERSION})"
      return 0
    fi
    log "Node.js v${have_node} is older than required ${MIN_NODE_VERSION}. Updating..."
  else
    log "Node.js/npm not found. Installing Node.js >= ${MIN_NODE_VERSION}..."
  fi

  if [ "$os" = "Darwin" ]; then
    ensure_brew
    if brew list node >/dev/null 2>&1; then
      brew upgrade node || true
    else
      brew install node
    fi
  elif [ "$os" = "Linux" ]; then
    if command -v apt-get >/dev/null 2>&1; then
      run_priv apt-get update
      run_priv apt-get install -y ca-certificates curl
      curl -fsSL https://deb.nodesource.com/setup_22.x | run_priv bash -
      run_priv apt-get install -y nodejs
    elif command -v dnf >/dev/null 2>&1; then
      curl -fsSL https://rpm.nodesource.com/setup_22.x | run_priv bash - || true
      run_priv dnf -y install nodejs
    elif command -v pacman >/dev/null 2>&1; then
      run_priv pacman -Sy --noconfirm nodejs npm
    else
      die "Unsupported Linux package manager. Please install Node.js >= ${MIN_NODE_VERSION}."
    fi
  else
    die "Unsupported OS: $os"
  fi

  command -v node >/dev/null 2>&1 && command -v npm >/dev/null 2>&1 || die "Node.js installation failed."
  have_node="$(node -v | sed 's/^v//')"
  version_ge "$have_node" "$MIN_NODE_VERSION" || die "Installed Node.js v${have_node} is still older than ${MIN_NODE_VERSION}."
  log "Node.js ready: v${have_node}"
}

port_listening() {
  local port="$1"
  if command -v nc >/dev/null 2>&1; then
    nc -z 127.0.0.1 "$port" >/dev/null 2>&1
  elif command -v lsof >/dev/null 2>&1; then
    lsof -iTCP:"$port" -sTCP:LISTEN -P -n >/dev/null 2>&1
  else
    (echo >/dev/tcp/127.0.0.1/"$port") >/dev/null 2>&1
  fi
}

start_postgres() {
  log "Starting PostgreSQL via Docker Compose..."
  if "${DOCKER_CMD[@]}" compose up -d --wait postgres; then
    log "PostgreSQL is ready."
    return 0
  fi

  if port_listening 5432; then
    warn "docker compose could not start postgres, but port 5432 is already listening. Using existing PostgreSQL instance."
    return 0
  fi

  die "Failed to start PostgreSQL."
}

ensure_frontend_deps() {
  local lockfile="$ROOT_DIR/frontend/package-lock.json"
  local installed_lock="$ROOT_DIR/frontend/node_modules/.package-lock.json"

  if [ ! -d "$ROOT_DIR/frontend/node_modules" ] || [ ! -f "$installed_lock" ] || [ "$lockfile" -nt "$installed_lock" ]; then
    log "Installing frontend dependencies (npm ci)..."
    (cd "$ROOT_DIR/frontend" && npm ci)
  else
    log "Frontend dependencies are up to date."
  fi
}

cleanup() {
  local exit_code=$?
  trap - INT TERM EXIT
  if [ -n "$FRONTEND_PID" ] && kill -0 "$FRONTEND_PID" >/dev/null 2>&1; then
    log "Stopping frontend (PID $FRONTEND_PID)..."
    kill "$FRONTEND_PID" >/dev/null 2>&1 || true
    wait "$FRONTEND_PID" 2>/dev/null || true
  fi
  if [ -n "$BACKEND_PID" ] && kill -0 "$BACKEND_PID" >/dev/null 2>&1; then
    log "Stopping backend (PID $BACKEND_PID)..."
    kill "$BACKEND_PID" >/dev/null 2>&1 || true
    wait "$BACKEND_PID" 2>/dev/null || true
  fi
  exit "$exit_code"
}

wait_for_backend() {
  local i
  for i in $(seq 1 90); do
    if ! kill -0 "$BACKEND_PID" >/dev/null 2>&1; then
      die "Backend process exited unexpectedly."
    fi
    if command -v curl >/dev/null 2>&1; then
      if curl -fsS "$BACKEND_HEALTH_URL" >/dev/null 2>&1; then
        return 0
      fi
    elif port_listening 8080; then
      return 0
    fi
    sleep 1
  done
  die "Backend did not become healthy at $BACKEND_HEALTH_URL within 90 seconds."
}

main() {
  local os
  os="$(uname -s)"
  log "Checking prerequisites on ${os}..."

  ensure_repo "$os"
  ensure_docker "$os"
  ensure_go "$os"
  ensure_node "$os"

  start_postgres
  ensure_frontend_deps

  trap cleanup INT TERM EXIT

  log "Starting backend..."
  (cd "$ROOT_DIR/backend/main" && exec go run .) &
  BACKEND_PID=$!

  wait_for_backend
  log "Backend is healthy at http://localhost:8080"

  log "Starting frontend..."
  (cd "$ROOT_DIR/frontend" && exec npm run dev) &
  FRONTEND_PID=$!

  log "=========================================="
  log "Project is running:"
  log "  Frontend: $FRONTEND_URL"
  log "  Backend:  http://localhost:8080"
  log "Press Ctrl+C to stop backend and frontend."
  log "=========================================="

  while kill -0 "$BACKEND_PID" >/dev/null 2>&1 && kill -0 "$FRONTEND_PID" >/dev/null 2>&1; do
    sleep 1
  done

  if ! kill -0 "$BACKEND_PID" >/dev/null 2>&1; then
    wait "$BACKEND_PID" || die "Backend exited unexpectedly."
    die "Backend stopped."
  fi

  if ! kill -0 "$FRONTEND_PID" >/dev/null 2>&1; then
    wait "$FRONTEND_PID" || die "Frontend exited unexpectedly."
    die "Frontend stopped."
  fi
}

main "$@"
