import type { CSSProperties, FormEvent } from 'react';
import type { BridgeError } from '../../hooks/useWebRTCBridge';

interface ConnectionScreenProps {
  roomInput: string;
  onRoomInputChange: (value: string) => void;
  onConnect: (roomCode: string) => void;
  isConnecting: boolean;
  error: BridgeError | null;
}

export function ConnectionScreen({
  roomInput,
  onRoomInputChange,
  onConnect,
  isConnecting,
  error,
}: ConnectionScreenProps) {
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onConnect(roomInput);
  };

  return (
    <form onSubmit={handleSubmit} style={styles.card}>
      <label htmlFor="room-code" style={styles.label}>
        Arduino 컨트롤러 2글자 연결 코드
      </label>
      <div style={styles.row}>
        <input
          id="room-code"
          type="text"
          maxLength={2}
          value={roomInput}
          onChange={(event) => onRoomInputChange(event.target.value.toUpperCase())}
          placeholder="MJ"
          style={styles.input}
          autoCapitalize="characters"
        />
        <button
          type="submit"
          disabled={roomInput.trim().length !== 2 || isConnecting}
          style={styles.button}
        >
          {isConnecting ? '연결 중...' : 'P2P 연결'}
        </button>
      </div>
      {error && (
        <>
          <p style={styles.error}>{error.message}</p>
          <p>{error.detail}</p>
        </>
      )}
    </form>
  );
}

const styles: Record<string, CSSProperties> = {
  card: {
    backgroundColor: '#1e293b',
    padding: '20px',
    borderRadius: '12px',
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
  },
  label: { fontSize: '14px', color: '#94a3b8' },
  row: { display: 'flex', gap: '10px' },
  input: {
    flex: 1,
    fontSize: '28px',
    fontWeight: 800,
    textAlign: 'center',
    letterSpacing: '0.2em',
    padding: '10px',
    borderRadius: '8px',
    border: '1px solid #334155',
    backgroundColor: '#0f172a',
    color: '#fff',
  },
  button: {
    padding: '0 20px',
    fontSize: '16px',
    fontWeight: 700,
    borderRadius: '8px',
    border: 'none',
    backgroundColor: '#38bdf8',
    color: '#0f172a',
    cursor: 'pointer',
  },
  error: { color: '#f87171', fontSize: '13px', margin: 0 },
};
