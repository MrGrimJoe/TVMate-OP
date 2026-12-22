/** WebRTC playback through a WHEP endpoint (MediaMTX, go2rtc, Cloudflare Stream and others). */
export interface WhepHooks {
  onStream: (stream: MediaStream) => void;
}

export function isWebRtcSupported(): boolean {
  return typeof RTCPeerConnection !== 'undefined';
}

export async function startWhep(url: string, hooks: WhepHooks): Promise<RTCPeerConnection> {
  const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
  try {
    pc.addTransceiver('video', { direction: 'recvonly' });
    pc.addTransceiver('audio', { direction: 'recvonly' });
    pc.ontrack = (event) => {
      if (event.streams[0]) hooks.onStream(event.streams[0]);
    };

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);

    const endpoint = url.replace(/^webrtc:/i, 'https:');
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/sdp' },
      body: offer.sdp,
    });
    if (!res.ok) throw new Error(`WebRTC signaling endpoint returned HTTP ${res.status}.`);
    await pc.setRemoteDescription({ type: 'answer', sdp: await res.text() });
    return pc;
  } catch (err) {
    pc.close();
    throw err;
  }
}
