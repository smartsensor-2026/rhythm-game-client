
import { useCallback, useEffect, useRef, useState } from 'react';

export type BridgeStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'disconnected'
  | 'error';

export type BridgeErrorCode =
  | 'INVALID_ROOM_CODE'
  | 'ROOM_NOT_FOUND'
  | 'SIGNALING_UNAVAILABLE'
  | 'SIGNALING_SERVER_ERROR'
  | 'SIGNALING_TIMEOUT'
  | 'SIGNALING_INVALID_RESPONSE'
  | 'REMOTE_DESCRIPTION_FAILED'
  | 'ANSWER_CREATION_FAILED'
  | 'LOCAL_DESCRIPTION_FAILED'
  | 'ICE_GATHERING_TIMEOUT'
  | 'ANSWER_SUBMISSION_FAILED'
  | 'CONNECTION_FAILED'
  | 'CONNECTION_LOST'
  | 'DATA_CHANNEL_ERROR'
  | 'UNKNOWN';

export interface BridgeError {
  code: BridgeErrorCode;
  message: string;
  detail?: string;
  cause?: unknown;
}

export interface UseWebRTCBridgeOptions {
  signalingUrl?: string;
  onMessage?: (data: string, channel: 'fast' | 'reliable') => void;
  onError?: (error: BridgeError) => void;
  iceGatheringTimeout?: number;
}

interface Channels {
  fast?: RTCDataChannel;
  reliable?: RTCDataChannel;
}

function createPeerId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

const ERROR_MESSAGES: Record<BridgeErrorCode, string> = {
  INVALID_ROOM_CODE:
    '올바른 방 코드를 입력해주세요.',

  ROOM_NOT_FOUND:
    '방 코드가 존재하지 않거나 만료되었습니다. 아두이노에서 새 방을 열어주세요.',

  SIGNALING_UNAVAILABLE:
    '시그널링 서버에 연결할 수 없습니다. 인터넷 연결을 확인해주세요.',

  SIGNALING_SERVER_ERROR:
    '시그널링 서버에 문제가 발생했습니다. 잠시 후 다시 시도해주세요.',

  SIGNALING_TIMEOUT:
    '호스트가 연결을 수락하지 않았습니다. 방이 열려 있는지 확인해주세요.',

  SIGNALING_INVALID_RESPONSE:
    '시그널링 서버에서 올바르지 않은 응답을 받았습니다.',

  REMOTE_DESCRIPTION_FAILED:
    '아두이노의 연결 정보를 처리하지 못했습니다. 새 방을 만들어주세요.',

  ANSWER_CREATION_FAILED:
    '연결 응답을 생성하지 못했습니다. 브라우저의 WebRTC 지원 여부를 확인해주세요.',

  LOCAL_DESCRIPTION_FAILED:
    '연결 설정을 완료하지 못했습니다.',

  ICE_GATHERING_TIMEOUT:
    '네트워크 연결 정보를 수집하는 데 시간이 너무 오래 걸렸습니다. 다시 시도해주세요.',

  ANSWER_SUBMISSION_FAILED:
    '연결 응답을 서버에 전달하지 못했습니다.',

  CONNECTION_FAILED:
    '아두이노와 직접 연결하지 못했습니다. 네트워크 또는 방화벽 설정을 확인해주세요.',

  CONNECTION_LOST:
    '아두이노와의 연결이 끊어졌습니다.',

  DATA_CHANNEL_ERROR:
    '데이터 통신 채널에서 오류가 발생했습니다.',

  UNKNOWN:
    '예기치 못한 오류가 발생했습니다. 다시 시도해주세요.',
};

export function useWebRTCBridge(
  options: UseWebRTCBridgeOptions = {}
) {
  const signalingUrl = (options.signalingUrl ?? '/api/signal')
    .replace(/\/+$/, '');

  const iceGatheringTimeout = options.iceGatheringTimeout ?? 10000;

  const [status, setStatus] = useState<BridgeStatus>('idle');
  const [error, setError] = useState<BridgeError | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const channelsRef = useRef<Channels>({});

  const onMessageRef = useRef(options.onMessage);
  const onErrorRef = useRef(options.onError);

  // 연결 작업 식별자.
  // 이전 연결 작업이 새 연결 상태를 덮어쓰는 것을 방지한다.
  const generationRef = useRef(0);

  useEffect(() => {
    onMessageRef.current = options.onMessage;
  }, [options.onMessage]);

  useEffect(() => {
    onErrorRef.current = options.onError;
  }, [options.onError]);

  const isCurrent = useCallback((generation: number) => {
    return generationRef.current === generation;
  }, []);

  const disconnect = useCallback(() => {
    // 진행 중인 비동기 연결 작업 무효화
    generationRef.current++;

    const channels = channelsRef.current;
    const pc = pcRef.current;

    channels.fast?.close();
    channels.reliable?.close();
    pc?.close();

    channelsRef.current = {};
    pcRef.current = null;

    setError(null);
    setStatus('idle');
  }, []);

  const fail = useCallback((
    code: BridgeErrorCode,
    cause?: unknown,
    generation?: number
  ) => {
    if (generation !== undefined && !isCurrent(generation)) {
      return;
    }

    const bridgeError: BridgeError = {
      code,
      message: ERROR_MESSAGES[code],
      detail: cause instanceof Error ? cause.message : undefined,
      cause,
    };

    console.error('[WebRTC Bridge]', {
      ...bridgeError,
      peerConnectionState: pcRef.current?.connectionState,
      iceConnectionState: pcRef.current?.iceConnectionState,
      signalingState: pcRef.current?.signalingState,
    });

    // 실패한 연결 정리
    const channels = channelsRef.current;
    const pc = pcRef.current;

    channels.fast?.close();
    channels.reliable?.close();
    pc?.close();

    channelsRef.current = {};
    pcRef.current = null;

    setError(bridgeError);
    setStatus('error');

    onErrorRef.current?.(bridgeError);
  }, [isCurrent]);

  const fetchJson = useCallback(async (
    url: string,
    init?: RequestInit
  ): Promise<Record<string, unknown>> => {
    let response: Response;

    try {
      response = await fetch(url, init);
    } catch (cause) {
      throw {
        code: 'SIGNALING_UNAVAILABLE' as BridgeErrorCode,
        cause,
      };
    }

    if (response.status === 404) {
      throw {
        code: 'ROOM_NOT_FOUND' as BridgeErrorCode,
      };
    }

    if (!response.ok) {
      throw {
        code: response.status >= 500
          ? 'SIGNALING_SERVER_ERROR'
          : 'SIGNALING_INVALID_RESPONSE',
        cause: new Error(`HTTP ${response.status}`),
      };
    }

    try {
      return await response.json();
    } catch (cause) {
      throw {
        code: 'SIGNALING_INVALID_RESPONSE' as BridgeErrorCode,
        cause,
      };
    }
  }, []);

  const waitForIceGathering = useCallback((
    pc: RTCPeerConnection,
    timeout: number
  ): Promise<void> => {
    return new Promise((resolve, reject) => {
      if (pc.iceGatheringState === 'complete') {
        resolve();
        return;
      }

      let hasCandidate = Boolean(
        pc.localDescription?.sdp?.includes('a=candidate:')
      );
      let settleTimer: ReturnType<typeof setTimeout> | undefined;

      const cleanup = () => {
        clearTimeout(timer);
        if (settleTimer !== undefined) {
          clearTimeout(settleTimer);
        }
        pc.removeEventListener(
          'icegatheringstatechange',
          checkState
        );
        pc.removeEventListener(
          'icecandidate',
          onIceCandidate
        );
      };

      const finishIfComplete = () => {
        if (pc.iceGatheringState === 'complete') {
          cleanup();
          resolve();
          return true;
        }
        return false;
      };

      const checkState = () => {
        finishIfComplete();
      };

      const onIceCandidate = (event: RTCPeerConnectionIceEvent) => {
        if (event.candidate === null) {
          cleanup();
          resolve();
          return;
        }

        if (!hasCandidate) {
          hasCandidate = true;
          const settleDelay = Math.min(timeout, 2000);
          settleTimer = setTimeout(() => {
            cleanup();
            resolve();
          }, settleDelay);
        }
      };

      const timer = setTimeout(() => {
        cleanup();
        const gathered =
          hasCandidate ||
          Boolean(pc.localDescription?.sdp?.includes('a=candidate:'));
        if (gathered) {
          resolve();
        } else {
          reject(new Error('ICE gathering timed out'));
        }
      }, timeout);

      pc.addEventListener(
        'icegatheringstatechange',
        checkState
      );
      pc.addEventListener(
        'icecandidate',
        onIceCandidate
      );

      // 이벤트 등록 직전 상태가 변경되었을 가능성 확인
      if (!finishIfComplete() && hasCandidate) {
        const settleDelay = Math.min(timeout, 2000);
        settleTimer = setTimeout(() => {
          cleanup();
          resolve();
        }, settleDelay);
      }
    });
  }, []);

  const connect = useCallback(async (roomCode: string) => {
    const code = roomCode.trim().toUpperCase();

    if (!/^[A-Z0-9]{2}$/.test(code)) {
      fail('INVALID_ROOM_CODE');
      return;
    }

    disconnect();

    const generation = generationRef.current;
    const peerId = createPeerId();

    setStatus('connecting');
    setError(null);

    let pc: RTCPeerConnection | null = null;

    try {
      // 1. Enqueue this browser as an independent room guest.
      await fetchJson(
        `${signalingUrl}/join`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ roomId: code, peerId }),
        }
      );

      if (!isCurrent(generation)) return;

      // 2. Wait for the host to publish this guest's offer.
      const offerUrl =
        `${signalingUrl}/peer/offer?room=${encodeURIComponent(code)}` +
        `&peerId=${encodeURIComponent(peerId)}`;
      let offerData: Record<string, unknown> | null = null;
      const offerDeadline = Date.now() + 60_000;
      while (isCurrent(generation) && Date.now() < offerDeadline) {
        let response: Response;
        try {
          response = await fetch(offerUrl);
        } catch (cause) {
          throw {
            code: 'SIGNALING_UNAVAILABLE' as BridgeErrorCode,
            cause,
          };
        }

        if (response.status === 204) {
          await new Promise((resolve) => setTimeout(resolve, 500));
          continue;
        }
        if (response.status === 404) {
          throw { code: 'ROOM_NOT_FOUND' as BridgeErrorCode };
        }
        if (!response.ok) {
          throw {
            code: response.status >= 500
              ? 'SIGNALING_SERVER_ERROR'
              : 'SIGNALING_INVALID_RESPONSE',
            cause: new Error(`HTTP ${response.status}`),
          };
        }
        try {
          offerData = await response.json() as Record<string, unknown>;
        } catch (cause) {
          throw {
            code: 'SIGNALING_INVALID_RESPONSE' as BridgeErrorCode,
            cause,
          };
        }
        break;
      }

      if (!isCurrent(generation)) return;
      if (!offerData) {
        throw {
          code: 'SIGNALING_TIMEOUT' as BridgeErrorCode,
          cause: new Error('Timed out waiting for the host to create an offer.'),
        };
      }
      if (!offerData?.sdp) {
        throw {
          code: 'SIGNALING_INVALID_RESPONSE' as BridgeErrorCode,
          cause: new Error('Missing offer SDP'),
        };
      }

      // 3. PeerConnection 생성
      pc = new RTCPeerConnection({
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
        ],
      });

      pcRef.current = pc;

      // 4. DataChannel 수신
      pc.ondatachannel = (event) => {
        if (!isCurrent(generation)) {
          event.channel.close();
          return;
        }

        const dc = event.channel;
        const channelName =
          dc.label === 'reliable' ? 'reliable' : 'fast';

        channelsRef.current[channelName] = dc;

        dc.onopen = () => {
          if (!isCurrent(generation)) return;

          if (channelName === 'fast') {
            setStatus('connected');
            setError(null);
          }
        };

        dc.onclose = () => {
          if (!isCurrent(generation)) return;

          if (
            channelName === 'fast' &&
            pc?.connectionState !== 'failed' &&
            pc?.connectionState !== 'closed'
          ) {
            setStatus('disconnected');
          }
        };

        dc.onerror = (event) => {
          if (!isCurrent(generation)) return;

          console.error(
            '[WebRTC] DataChannel error',
            event
          );

          if (channelName === 'fast') {
            fail('DATA_CHANNEL_ERROR', event, generation);
          }
        };

        dc.onmessage = (messageEvent) => {
          if (!isCurrent(generation)) return;

          onMessageRef.current?.(
            String(messageEvent.data),
            channelName
          );
        };
      };

      // 5. PeerConnection 상태 감시
      pc.onconnectionstatechange = () => {
        if (!isCurrent(generation)) return;

        console.info('[WebRTC] Connection state:', pc?.connectionState);

        switch (pc?.connectionState) {
          case 'connected':
            // DataChannel open 이벤트에서 최종 connected 처리
            break;

          case 'disconnected':
            setStatus('disconnected');
            break;

          case 'failed':
            fail(
              'CONNECTION_FAILED',
              new Error(
                `ICE state: ${pc.iceConnectionState}`
              ),
              generation
            );
            break;

          case 'closed':
            // 의도적인 disconnect일 수 있으므로 별도 처리하지 않음
            break;
        }
      };

      // 6. ICE 상태 감시
      pc.oniceconnectionstatechange = () => {
        if (!isCurrent(generation)) return;

        console.info(
          '[WebRTC] ICE state:',
          pc?.iceConnectionState
        );
      };

      // 7. Remote Offer 설정
      try {
        const remoteSdp = offerData.sdp as RTCSessionDescriptionInit;
        const remoteCandidates = (remoteSdp.sdp ?? '')
          .split('\n')
          .map((l) => l.trim())
          .filter((l) => l.startsWith('a=candidate:'));
        console.info('[WebRTC] Remote offer candidates:', remoteCandidates);

        await pc.setRemoteDescription(
          new RTCSessionDescription(remoteSdp)
        );
      } catch (cause) {
        throw {
          code: 'REMOTE_DESCRIPTION_FAILED' as BridgeErrorCode,
          cause,
        };
      }

      if (!isCurrent(generation)) return;

      // 8. Answer 생성
      let answer: RTCSessionDescriptionInit;

      try {
        answer = await pc.createAnswer();
      } catch (cause) {
        throw {
          code: 'ANSWER_CREATION_FAILED' as BridgeErrorCode,
          cause,
        };
      }

      if (!isCurrent(generation)) return;

      // 9. Local Description 설정
      try {
        await pc.setLocalDescription(answer);
      } catch (cause) {
        throw {
          code: 'LOCAL_DESCRIPTION_FAILED' as BridgeErrorCode,
          cause,
        };
      }

      if (!isCurrent(generation)) return;

      // 10. ICE Gathering 완료 대기
      try {
        await waitForIceGathering(
          pc,
          iceGatheringTimeout
        );
      } catch (cause) {
        throw {
          code: 'ICE_GATHERING_TIMEOUT' as BridgeErrorCode,
          cause,
        };
      }

      if (!isCurrent(generation)) return;

      if (!pc.localDescription?.sdp) {
        throw {
          code: 'SIGNALING_INVALID_RESPONSE' as BridgeErrorCode,
          cause: new Error('Missing local SDP'),
        };
      }

      const localCandidates = pc.localDescription.sdp
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.startsWith('a=candidate:'));
      console.info('[WebRTC] Local answer candidates:', localCandidates);

      // 11. Answer 전송
      let answerResponse;

      try {
        answerResponse = await fetch(
          `${signalingUrl}/peer/answer`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              roomId: code,
              peerId,
              sdp: pc.localDescription,
            }),
          }
        );
      } catch (cause) {
        throw {
          code: 'SIGNALING_UNAVAILABLE' as BridgeErrorCode,
          cause,
        };
      }

      if (!isCurrent(generation)) return;

      if (!answerResponse.ok) {
        throw {
          code: 'ANSWER_SUBMISSION_FAILED' as BridgeErrorCode,
          cause: new Error(
            `HTTP ${answerResponse.status}`
          ),
        };
      }

      console.info('[WebRTC] Answer submitted successfully');

      // 여기서는 아직 connected가 아니다.
      // DataChannel이 열릴 때까지 connecting 상태 유지.

    } catch (err) {
      if (!isCurrent(generation)) return;

      const errorObject = err as {
        code?: BridgeErrorCode;
        cause?: unknown;
      };

      fail(
        errorObject.code ?? 'UNKNOWN',
        errorObject.cause ?? err,
        generation
      );
    }
  }, [
    disconnect,
    fail,
    fetchJson,
    iceGatheringTimeout,
    isCurrent,
    signalingUrl,
    waitForIceGathering,
  ]);

  const send = useCallback((
    data: string,
    channel: 'fast' | 'reliable' = 'fast'
  ): boolean => {
    const dc = channelsRef.current[channel];

    if (!dc || dc.readyState !== 'open') {
      return false;
    }

    try {
      dc.send(data);
      return true;
    } catch (cause) {
      console.error('[WebRTC] Send failed:', cause);
      return false;
    }
  }, []);

  useEffect(() => {
    return disconnect;
  }, [disconnect]);

  return {
    status,
    error,
    connect,
    disconnect,
    send,
  };
}
