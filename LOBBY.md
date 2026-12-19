# 멀티 아두이노 & 브라우저 로비 가이드

`versus-player`와 `versus-bot`을 유지하면서, `versus-arduino`에서는 P1/P2의 브라우저와 Arduino 쌍을 하나의 게임 로비에 연결합니다.

## 게임 모드

- **`versus-player` (핫시트)**: 아두이노 1대를 2명이 번갈아 조작합니다.
- **`versus-bot` (봇 대전)**: P1은 아두이노, P2는 브라우저 봇이 조작합니다.
- **`versus-arduino` (멀티 아두이노)**: P1 Arduino가 단일 권위 게임 엔진(`GameEngine`)을 담당합니다. P2 Arduino는 P2 브라우저의 입력과 자체 센서 입력을 P1으로 전달하고, P1의 게임 상태를 P2 브라우저로 중계합니다. 두 Arduino 모두 같은 `python/main.py`를 사용하며 `DEVICE_ROLE=P1` 또는 `DEVICE_ROLE=P2`만 설정합니다.

## 브라우저 연결 순서

1. P1 브라우저는 P1 Arduino의 2자리 **기기 연결 코드**를 입력합니다. P2 브라우저도 별도로 P2 Arduino의 기기 연결 코드를 입력합니다.
2. P1 브라우저에서 **방 만들기**를 눌러 4자리 게임 로비 코드를 만듭니다. 이 코드는 P1 브라우저에 표시됩니다.
3. P2 브라우저에서 **방 코드 / 방 들어가기**에 그 4자리 게임 로비 코드를 입력합니다.
4. 게임 로비 서버는 게임 코드와 P1의 Arduino 기기 코드를 연결합니다. P2 브라우저가 P1 기기 코드를 P2 Arduino에 전달하면, P2 Arduino가 P1에 두 번째 연결을 열고 입력/게임 상태를 중계합니다.
5. 방장은 게임 모드를 고르고 게임을 시작합니다.

기기 연결 코드(2자리)는 각 브라우저와 해당 Arduino를 연결합니다. 게임 로비 코드(4자리)는 P1/P2 게임을 연결하는 초대 코드이며, 두 코드를 서로 바꿔 쓸 수 없습니다. P2 보드에 P1 코드를 환경변수로 설정할 필요는 없습니다.

## 새 시그널링/로비 API (`api/index.ts`)

- `POST /api/signal/session`: 호스트가 2자리 방 코드를 등록
- `POST /api/signal/join`: 게스트별 `peerId`를 지정해 연결 요청 등록
- `GET /api/signal/joins?room=CODE`: 호스트가 아직 Offer를 받지 못한 게스트 목록을 반복 조회
- `POST /api/signal/peer/offer`, `GET /api/signal/peer/offer?room=CODE&peerId=ID`: 게스트별 Offer 전달 및 조회
- `POST /api/signal/peer/answer`, `GET /api/signal/peer/answer?room=CODE&peerId=ID`: 게스트별 Answer 전달 및 1회 조회
- `GET /api/lobby/rooms`: 최근 90초 내 heartbeat가 있는 활성 방 목록 조회
- `POST /api/lobby/rooms/create`: 4자리 게임 로비 생성 (`roomId`, `gameMode`, `hostDeviceRoomId`)
- `POST /api/lobby/rooms/:code/join`: 게임 로비 참가, P1의 기기 연결 코드 반환 및 참가자 수 갱신
- `POST /api/lobby/rooms`: 방 메타데이터 등록/갱신 (`roomId`, `gameMode`, `status`, `playerCount`)
- `POST /api/lobby/heartbeat`: 방 유지 시간 갱신
- `DELETE /api/lobby/rooms/:code`: 방 목록에서 제거

기존 `/api/signal/offer`, `/api/signal/answer` 엔드포인트와 스키마는 하위 호환을 위해 그대로 유지됩니다. 새 세션 시그널링은 게스트마다 별도 `peerId`를 사용하므로 두 개 이상의 브라우저가 같은 방에 동시에 접속할 수 있습니다.

## 새 WebRTC 메시지 (`reliable` 채널)

- `lobby_join`: `{ type: "lobby_join", kind: "arduino" | "browser", preferred_role?: "P1" | "P2" | "spectator" }`
- `lobby_settings`: `{ type: "lobby_settings", game_mode: "versus-player" | "versus-bot" | "versus-arduino" }`
- `lobby_start`: `{ type: "lobby_start", seed?: number }`
- `game_room_join`: P2 브라우저가 P2 Arduino에 P1 기기 연결 코드를 전달
- `game_room_status`: P2 Arduino 상류 연결의 연결 중/연결됨/실패 상태
- `lobby_state`: 호스트가 브로드캐스트하는 대기/진행 상태 및 연결된 기기 목록
- `sensor_input`: 게스트 아두이노가 호스트로 전달하는 `analog` / `power` / `jump` / `fire` 이벤트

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
