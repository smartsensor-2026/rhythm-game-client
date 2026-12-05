import { useCallback, useEffect, useRef, useState } from 'react';

export type BridgeStatus = 'idle' | 'connecting' | 'connected' | 'disconnected' | 'error';

interface UseWebRTCBridgeOptions {
  signalingUrl?: string;
  onMessage?: (data: string, channel: 'fast' | 'reliable') => void;
}

export function useWebRTCBridge(options: UseWebRTCBridgeOptions = {}) {
  const signalingUrl = (options.signalingUrl ?? '/api/signal').replace(/\/$/, '');
  const [status, setStatus] = useState<BridgeStatus>('idle');
  const [error, setError] = useState<string | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const channelsRef = useRef<{ fast?: RTCDataChannel; reliable?: RTCDataChannel }>({});
  const onMessageRef = useRef(options.onMessage);

  useEffect(() => {
    onMessageRef.current = options.onMessage;
  }, [options.onMessage]);

  const disconnect = useCallback(() => {
    channelsRef.current.fast?.close();
    channelsRef.current.reliable?.close();
    pcRef.current?.close();
    channelsRef.current = {};
    pcRef.current = null;
    setStatus('idle');
  }, []);

  const connect = useCallback(
    async (roomCode: string) => {
      const code = roomCode.trim().toUpperCase();
      if (code.length !== 2) return;

      disconnect();
      setStatus('connecting');
      setError(null);

      try {
        // 1. 아두이노의 Offer SDP 조회
        const offerRes = await fetch(`${signalingUrl}/offer?room=${encodeURIComponent(code)}`);
        if (!offerRes.ok) {
          throw new Error(offerRes.status === 404 ? '방 코드를 찾을 수 없거나 만료되었습니다.' : '시그널링 서버 오류');
        }
        const { sdp: offerSdp } = await offerRes.json();

        // 2. PeerConnection 생성 및 아두이노가 연 DataChannel 수신 대기
        const pc = new RTCPeerConnection({
          iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
        });
        pcRef.current = pc;

        pc.ondatachannel = (event) => {
          const dc = event.channel;
          const chName = dc.label === 'reliable' ? 'reliable' : 'fast';
          channelsRef.current[chName] = dc;

          dc.onopen = () => {
            if (chName === 'fast') setStatus('connected');
          };
          dc.onclose = () => {
            if (chName === 'fast') setStatus('disconnected');
          };
          dc.onmessage = (msgEvent) => {
            onMessageRef.current?.(String(msgEvent.data), chName);
          };
        };

        pc.onconnectionstatechange = () => {
          if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed') {
            setStatus('disconnected');
          }
        };

        // 3. Remote Offer 설정 후 Answer 생성 및 Vanilla ICE 수집 대기
        await pc.setRemoteDescription(new RTCSessionDescription(offerSdp));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);

        await new Promise<void>((resolve) => {
          if (pc.iceGatheringState === 'complete') {
            resolve();
            return;
          }
          const check = () => {
            if (pc.iceGatheringState === 'complete') {
              pc.removeEventListener('icegatheringstatechange', check);
              resolve();
            }
          };
          pc.addEventListener('icegatheringstatechange', check);
          setTimeout(resolve, 4000); // 최대 4초 타임아웃 안전장치
        });

        // 4. 완성된 Answer를 시그널링 서버로 전송
        const ansRes = await fetch(`${signalingUrl}/answer`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ roomId: code, sdp: pc.localDescription }),
        });

        if (!ansRes.ok) {
          throw new Error('Answer 전송에 실패했습니다.');
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : '연결 실패');
        setStatus('error');
      }
    },
    [disconnect, signalingUrl]
  );

  const send = useCallback((data: string, channel: 'fast' | 'reliable' = 'fast') => {
    const dc = channelsRef.current[channel];
    if (dc && dc.readyState === 'open') {
      dc.send(data);
    }
  }, []);

  useEffect(() => disconnect, [disconnect]);

  return { status, error, connect, disconnect, send };
}