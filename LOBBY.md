# 멀티 아두이노 & 브라우저 로비 가이드

이 브랜치(`feature/multi-arduino-lobby`)는 기존 핫시트(`versus-player`)와 봇 대전(`versus-bot`)을 유지하면서, 아두이노 2대 연결(`versus-arduino`)과 브라우저 로비 기능을 단계별 커밋으로 추가합니다.

## 게임 모드

- **`versus-player` (핫시트)**: 아두이노 1대를 2명이 번갈아 조작합니다.
- **`versus-bot` (봇 대전)**: P1은 아두이노, P2는 브라우저 봇이 조작합니다.
- **`versus-arduino` (멀티 아두이노)**: 호스트 아두이노가 `P1` 및 단일 권위 게임 엔진(`GameEngine`)을 담당하고, 게스트 아두이노(`python/remote_arduino.py`)가 `P2` 센서 입력을 WebRTC로 전달합니다.

## 새 시그널링/로비 API (`api/index.ts`)

- `GET /api/lobby/rooms`: 최근 90초 내 heartbeat가 있는 활성 방 목록 조회
- `POST /api/lobby/rooms`: 방 메타데이터 등록/갱신 (`roomId`, `gameMode`, `status`, `playerCount`)
- `POST /api/lobby/heartbeat`: 방 유지 시간 갱신
- `DELETE /api/lobby/rooms/:code`: 방 목록에서 제거

기존 `/api/signal/offer`, `/api/signal/answer` 엔드포인트는 하위 호환을 위해 그대로 유지됩니다.

## 새 WebRTC 메시지 (`reliable` 채널)

- `lobby_join`: `{ type: "lobby_join", kind: "arduino" | "browser", preferred_role?: "P1" | "P2" | "spectator" }`
- `lobby_settings`: `{ type: "lobby_settings", game_mode: "versus-player" | "versus-bot" | "versus-arduino" }`
- `lobby_start`: `{ type: "lobby_start", seed?: number }`
- `lobby_state`: 호스트가 브로드캐스트하는 대기/진행 상태 및 연결된 기기 목록
- `sensor_input`: 게스트 아두이노가 호스트로 전달하는 `analog` / `jump` / `fire` 이벤트

## 번들 적용 방법

로컬 저장소에서 아래 명령으로 브랜치를 가져올 수 있습니다.

```bash
git fetch ./rhythm-game.bundle feature/multi-arduino-lobby:feature/multi-arduino-lobby
git checkout feature/multi-arduino-lobby
```

```bash
git fetch ./rhythm-game-client.bundle feature/multi-arduino-lobby:feature/multi-arduino-lobby
git checkout feature/multi-arduino-lobby
```
