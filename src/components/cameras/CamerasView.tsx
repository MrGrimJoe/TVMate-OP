import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  Edit3,
  Heart,
  Maximize2,
  Play,
  Plus,
  Power,
  Shield,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { PlaybackEngine, type PlaybackSnapshot } from '../../player/PlaybackEngine';
import { redactUrl, sanitizeUrl } from '../../security/cryptoVault';
import type { CameraConnectionType, CameraSource } from '../../types/media';
import { MediaArtwork } from '../ui/MediaArtwork';

type GridLayout = 1 | 2 | 4 | 9 | 16;

interface CameraTileProps {
  camera: CameraSource;
  active: boolean;
  canMoveLeft: boolean;
  canMoveRight: boolean;
  onToggleConnect: () => void;
  onEnlarge: () => void;
  onFullscreenPlayer: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onToggleFavorite: () => void;
  onMove: (dir: -1 | 1) => void;
}

const CameraTile: React.FC<CameraTileProps> = ({
  camera,
  active,
  canMoveLeft,
  canMoveRight,
  onToggleConnect,
  onEnlarge,
  onFullscreenPlayer,
  onEdit,
  onDelete,
  onToggleFavorite,
  onMove,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const engineRef = useRef<PlaybackEngine | null>(null);
  const [snap, setSnap] = useState<PlaybackSnapshot | null>(null);

  useEffect(() => {
    if (!active) {
      if (engineRef.current) {
        engineRef.current.destroy();
        engineRef.current = null;
      }
      setSnap(null);
      return;
    }

    if (camera.connectionType === 'mjpeg') {
      return;
    }

    const engine = new PlaybackEngine();
    engineRef.current = engine;
    const unsub = engine.subscribe(setSnap);
    if (videoRef.current) {
      engine.attachVideoElement(videoRef.current);
      engine.toggleMute(); // multi-grid defaults muted to avoid audio overlap
    }

    const formatHint =
      camera.connectionType === 'hls'
        ? 'hls'
        : camera.connectionType === 'webrtc'
        ? 'webrtc'
        : 'rtsp';

    void engine.load({
      id: camera.id,
      kind: 'camera',
      sourceId: camera.id,
      title: camera.name,
      subtitle: camera.connectionType.toUpperCase(),
      streamUrl: camera.address,
      formatHint,
      gatewayUrl: camera.gatewayUrl,
      isLive: true,
    });

    return () => {
      unsub();
      engine.destroy();
      engineRef.current = null;
    };
  }, [active, camera.id, camera.address, camera.connectionType, camera.gatewayUrl, camera.name]);

  const isRtspWithoutGateway =
    camera.connectionType === 'rtsp_gateway' && !camera.gatewayUrl;

  return (
    <div className="flex flex-col overflow-hidden rounded-lg border border-white/[0.08] bg-[#12151b]">
      {/* Tile Video / Preview */}
      <div className="relative aspect-video w-full bg-[#090b0e]">
        {active ? (
          camera.connectionType === 'mjpeg' ? (
            <img
              src={camera.address}
              alt={camera.name}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          ) : (
            <>
              <video
                ref={videoRef}
                muted
                playsInline
                className="h-full w-full object-cover"
              />
              {(snap?.status === 'loading' || snap?.status === 'buffering') && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/60 text-xs text-[#f3f5f8]">
                  Connecting to {camera.connectionType.toUpperCase()} feed...
                </div>
              )}
              {(snap?.status === 'failed' ||
                snap?.status === 'gateway_required' ||
                snap?.status === 'unsupported') && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/85 p-4 text-center">
                  <AlertTriangle className="h-5 w-5 text-amber-400" />
                  <p className="mt-2 text-xs font-medium text-[#f3f5f8]">
                    {snap.status === 'gateway_required'
                      ? 'RTSP Gateway Required'
                      : 'Stream Unavailable'}
                  </p>
                  <p className="mt-1 max-w-xs text-[11px] text-[#9aa3b2]">
                    {snap.errorMessage}
                  </p>
                </div>
              )}
            </>
          )
        ) : (
          <div className="relative h-full w-full">
            <MediaArtwork
              src={camera.previewImage}
              alt={camera.name}
              kind="backdrop"
              className="h-full w-full object-cover opacity-55"
            />
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/55 p-3 text-center">
              {isRtspWithoutGateway ? (
                <>
                  <AlertTriangle className="h-5 w-5 text-amber-400" />
                  <p className="mt-1.5 text-xs font-medium text-[#f3f5f8]">
                    RTSP requires HLS / WebRTC gateway
                  </p>
                  <button
                    type="button"
                    onClick={onEdit}
                    className="mt-2 rounded-md border border-white/15 bg-[#181c24] px-3 py-1.5 text-xs font-medium text-[#f3f5f8] hover:bg-[#1f242f]"
                  >
                    Configure Gateway URL
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={onToggleConnect}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#3b82f6] px-4 py-2 text-xs font-medium text-white hover:bg-[#2563eb]"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  <span>Connect Stream</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Top Corner Status Strip */}
        <div className="absolute left-2.5 top-2.5 flex items-center gap-2 rounded bg-black/75 px-2 py-1 text-[11px] text-[#f3f5f8]">
          <span className="font-medium">{camera.connectionType.replace('_', ' ').toUpperCase()}</span>
          <span aria-hidden="true">·</span>
          <span className={active && snap?.status === 'playing' ? 'text-emerald-400' : 'text-[#9aa3b2]'}>
            {active
              ? snap?.status === 'playing'
                ? 'Live'
                : snap?.status || 'Active'
              : 'Standby'}
          </span>
        </div>

        {/* Enlarge & Fullscreen Quick Actions */}
        <div className="absolute right-2.5 top-2.5 flex items-center gap-1">
          <button
            type="button"
            onClick={onEnlarge}
            title="Focus in single view"
            className="flex h-7 w-7 items-center justify-center rounded bg-black/75 text-[#f3f5f8] hover:bg-[#3b82f6]"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Tile Footer Controls */}
      <div className="flex items-center justify-between gap-2 px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-[#f3f5f8]">{camera.name}</p>
          <p className="truncate font-[var(--font-mono)] text-[11px] text-[#657083]">
            {redactUrl(camera.address)}
          </p>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {canMoveLeft && (
            <button
              type="button"
              onClick={() => onMove(-1)}
              aria-label={`Move ${camera.name} earlier`}
              className="flex h-7 w-7 items-center justify-center rounded text-[#9aa3b2] hover:bg-white/5 hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>
          )}
          {canMoveRight && (
            <button
              type="button"
              onClick={() => onMove(1)}
              aria-label={`Move ${camera.name} later`}
              className="flex h-7 w-7 items-center justify-center rounded text-[#9aa3b2] hover:bg-white/5 hover:text-white"
            >
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onToggleFavorite}
            aria-label="Toggle favorite"
            className="flex h-7 w-7 items-center justify-center rounded text-[#9aa3b2] hover:bg-white/5 hover:text-amber-400"
          >
            <Heart className={`h-3.5 w-3.5 ${camera.favorite ? 'fill-amber-400 text-amber-400' : ''}`} />
          </button>
          <button
            type="button"
            onClick={onToggleConnect}
            aria-label={active ? 'Disconnect camera' : 'Connect camera'}
            className={`flex h-7 w-7 items-center justify-center rounded ${
              active
                ? 'bg-red-500/20 text-red-300 hover:bg-red-500/30'
                : 'bg-[#181c24] text-[#f3f5f8] hover:bg-[#3b82f6]'
            }`}
          >
            {active ? <Square className="h-3 w-3 fill-current" /> : <Power className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={onFullscreenPlayer}
            title="Open in full VLC player"
            className="flex h-7 w-7 items-center justify-center rounded text-[#9aa3b2] hover:bg-white/5 hover:text-white"
          >
            <Play className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onEdit}
            aria-label={`Edit ${camera.name}`}
            className="flex h-7 w-7 items-center justify-center rounded text-[#9aa3b2] hover:bg-white/5 hover:text-white"
          >
            <Edit3 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onDelete}
            aria-label={`Delete ${camera.name}`}
            className="flex h-7 w-7 items-center justify-center rounded text-[#9aa3b2] hover:bg-red-500/15 hover:text-red-400"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};

export const CamerasView: React.FC = () => {
  const {
    cameras,
    settings,
    saveCamera,
    deleteCamera,
    reorderCameras,
    toggleFavorite,
    playMedia,
  } = useApp();

  const [layout, setLayout] = useState<GridLayout>(settings.cameraDefaultLayout || 4);
  const [activeCameraIds, setActiveCameraIds] = useState<Set<string>>(new Set());
  const [focusedCameraId, setFocusedCameraId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingCamera, setEditingCamera] = useState<CameraSource | null>(null);

  // Camera editor form state
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [connType, setConnType] = useState<CameraConnectionType>('hls');
  const [gatewayUrl, setGatewayUrl] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [description, setDescription] = useState('');
  const [formError, setFormError] = useState('');

  const openEditor = (cam?: CameraSource) => {
    setFormError('');
    if (cam) {
      setEditingCamera(cam);
      setName(cam.name);
      setAddress(cam.address);
      setConnType(cam.connectionType);
      setGatewayUrl(cam.gatewayUrl || '');
      setUsername(cam.username || '');
      setPassword('');
      setDescription(cam.description || '');
    } else {
      setEditingCamera(null);
      setName('');
      setAddress('');
      setConnType('hls');
      setGatewayUrl('');
      setUsername('');
      setPassword('');
      setDescription('');
    }
    setModalOpen(true);
  };

  const handleSaveCamera = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setFormError('Camera name is required.');
      return;
    }
    const addrCheck = sanitizeUrl(address);
    if (!addrCheck.valid) {
      setFormError(addrCheck.error || 'Invalid camera URL.');
      return;
    }
    if (gatewayUrl.trim()) {
      const gwCheck = sanitizeUrl(gatewayUrl);
      if (!gwCheck.valid) {
        setFormError(`Gateway URL error: ${gwCheck.error}`);
        return;
      }
    }

    const cam: CameraSource = {
      id: editingCamera?.id || `cam_${Date.now()}`,
      name: name.trim(),
      address: addrCheck.url,
      connectionType: connType,
      gatewayUrl: gatewayUrl.trim() || undefined,
      username: username.trim() || undefined,
      hasEncryptedSecret: editingCamera?.hasEncryptedSecret,
      secretRefId: editingCamera?.secretRefId,
      description: description.trim() || undefined,
      previewImage: editingCamera?.previewImage,
      favorite: editingCamera?.favorite || false,
      order: editingCamera?.order ?? cameras.length,
      status: connType === 'rtsp_gateway' && !gatewayUrl.trim() ? 'gateway_required' : 'idle',
    };

    await saveCamera(cam, password.trim() || undefined);
    setModalOpen(false);
  };

  const toggleConnect = (id: string) => {
    setActiveCameraIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const disconnectAll = () => setActiveCameraIds(new Set());

  const connectVisible = () => {
    const slice = displayedCameras.slice(0, Math.min(layout, 9));
    setActiveCameraIds(new Set(slice.map((c) => c.id)));
  };

  const moveCamera = (idx: number, dir: -1 | 1) => {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= cameras.length) return;
    const ids = cameras.map((c) => c.id);
    const [moved] = ids.splice(idx, 1);
    ids.splice(targetIdx, 0, moved);
    void reorderCameras(ids);
  };

  const displayedCameras = focusedCameraId
    ? cameras.filter((c) => c.id === focusedCameraId)
    : cameras.slice(0, layout);

  const gridClass =
    focusedCameraId || layout === 1
      ? 'grid-cols-1'
      : layout === 2
      ? 'grid-cols-1 md:grid-cols-2'
      : layout === 4
      ? 'grid-cols-1 sm:grid-cols-2'
      : layout === 9
      ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
      : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4';

  return (
    <div className="space-y-5 p-4 lg:p-6">
      {/* Header & Layout Controls */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#f3f5f8]">Cameras</h1>
          <p className="mt-0.5 text-xs text-[#9aa3b2] tabular-nums">
            {cameras.length} configured · {activeCameraIds.size} active stream
            {activeCameraIds.size === 1 ? '' : 's'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Grid Layout Selector */}
          <div className="flex items-center rounded-lg border border-white/10 bg-[#12151b] p-0.5">
            {([1, 2, 4, 9, 16] as GridLayout[]).map((count) => (
              <button
                key={count}
                type="button"
                onClick={() => {
                  setFocusedCameraId(null);
                  setLayout(count);
                }}
                className={`rounded-md px-2.5 py-1.5 font-[var(--font-mono)] text-xs font-medium tabular-nums transition-colors ${
                  !focusedCameraId && layout === count
                    ? 'bg-[#3b82f6] text-white'
                    : 'text-[#9aa3b2] hover:text-white'
                } ${count === 16 ? 'hidden md:inline-block' : ''}`}
              >
                {count}x
              </button>
            ))}
          </div>

          {focusedCameraId && (
            <button
              type="button"
              onClick={() => setFocusedCameraId(null)}
              className="rounded-lg border border-white/10 bg-[#181c24] px-3 py-2 text-xs font-medium text-[#f3f5f8] hover:bg-[#1f242f]"
            >
              Exit Focus
            </button>
          )}

          {cameras.length > 0 && (
            <>
              <button
                type="button"
                onClick={activeCameraIds.size > 0 ? disconnectAll : connectVisible}
                className="rounded-lg border border-white/10 bg-[#12151b] px-3 py-2 text-xs font-medium text-[#f3f5f8] hover:bg-[#181c24]"
              >
                {activeCameraIds.size > 0 ? 'Disconnect All' : 'Connect Visible'}
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => openEditor()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#3b82f6] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#2563eb]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Camera</span>
          </button>
        </div>
      </div>

      {/* Resource & Protocol Notice */}
      <div className="flex items-start gap-2.5 rounded-lg border border-white/[0.07] bg-[#12151b] px-4 py-3 text-xs text-[#9aa3b2]">
        <Shield className="mt-0.5 h-4 w-4 shrink-0 text-[#3b82f6]" />
        <span>
          Camera streams connect on demand to protect device CPU and bandwidth. HLS, WebRTC (WHEP), and MJPEG play directly in the browser; RTSP/RTP feeds require an authorized HLS/WebRTC gateway endpoint.
        </span>
      </div>

      {cameras.length === 0 ? (
        <div className="rounded-xl border border-white/[0.07] bg-[#12151b] p-12 text-center">
          <Camera className="mx-auto h-8 w-8 text-[#657083]" />
          <p className="mt-3 text-sm font-medium text-[#f3f5f8]">No cameras configured</p>
          <p className="mt-1 text-xs text-[#9aa3b2]">
            Add independent HLS, WebRTC, MJPEG, or gateway-bridged RTSP camera connections.
          </p>
        </div>
      ) : (
        <div className={`grid gap-4 ${gridClass}`}>
          {displayedCameras.map((cam, idx) => (
            <CameraTile
              key={cam.id}
              camera={cam}
              active={activeCameraIds.has(cam.id)}
              canMoveLeft={!focusedCameraId && idx > 0}
              canMoveRight={!focusedCameraId && idx < displayedCameras.length - 1}
              onToggleConnect={() => toggleConnect(cam.id)}
              onEnlarge={() => setFocusedCameraId(focusedCameraId === cam.id ? null : cam.id)}
              onFullscreenPlayer={() =>
                playMedia({
                  id: cam.id,
                  kind: 'camera',
                  sourceId: cam.id,
                  title: cam.name,
                  subtitle: cam.description || cam.connectionType.toUpperCase(),
                  streamUrl: cam.address,
                  formatHint:
                    cam.connectionType === 'hls'
                      ? 'hls'
                      : cam.connectionType === 'webrtc'
                      ? 'webrtc'
                      : cam.connectionType === 'mjpeg'
                      ? 'mjpeg'
                      : 'rtsp',
                  gatewayUrl: cam.gatewayUrl,
                  isLive: true,
                })
              }
              onEdit={() => openEditor(cam)}
              onDelete={() => void deleteCamera(cam.id)}
              onToggleFavorite={() => {
                void saveCamera({ ...cam, favorite: !cam.favorite });
                void toggleFavorite({
                  itemId: cam.id,
                  kind: 'camera',
                  sourceId: cam.id,
                  title: cam.name,
                  subtitle: cam.connectionType.toUpperCase(),
                  image: cam.previewImage,
                });
              }}
              onMove={(dir) => moveCamera(idx, dir)}
            />
          ))}
        </div>
      )}

      {/* Add / Edit Camera Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setModalOpen(false)}
        >
          <form
            onSubmit={handleSaveCamera}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-xl border border-white/10 bg-[#12151b] p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#f3f5f8]">
                {editingCamera ? 'Edit Camera Source' : 'Add Camera Source'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#9aa3b2] hover:bg-white/5"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-[#9aa3b2]">
                  Camera Name
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Front Gate Cam"
                  className="h-10 w-full rounded-lg border border-white/10 bg-[#0b0d10] px-3 text-sm text-[#f3f5f8] focus:border-[#3b82f6] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#9aa3b2]">
                  Connection Type
                </label>
                <select
                  value={connType}
                  onChange={(e) => setConnType(e.target.value as CameraConnectionType)}
                  className="h-10 w-full rounded-lg border border-white/10 bg-[#0b0d10] px-3 text-sm text-[#f3f5f8]"
                >
                  <option value="hls">HLS (.m3u8)</option>
                  <option value="webrtc">WebRTC (WHEP)</option>
                  <option value="mjpeg">MJPEG Feed</option>
                  <option value="rtsp_gateway">RTSP (via Gateway)</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#9aa3b2]">
                  Camera Address
                </label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="https://... or rtsp://..."
                  className="h-10 w-full rounded-lg border border-white/10 bg-[#0b0d10] px-3 text-sm text-[#f3f5f8] focus:border-[#3b82f6] focus:outline-none"
                />
              </div>

              {connType === 'rtsp_gateway' && (
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-[#9aa3b2]">
                    Authorized Gateway Bridge URL (HLS / WebRTC)
                  </label>
                  <input
                    type="text"
                    value={gatewayUrl}
                    onChange={(e) => setGatewayUrl(e.target.value)}
                    placeholder="https://gateway.local/cam1/index.m3u8 or .../whep"
                    className="h-10 w-full rounded-lg border border-white/10 bg-[#0b0d10] px-3 text-sm text-[#f3f5f8] focus:border-[#3b82f6] focus:outline-none"
                  />
                  <p className="mt-1 text-[11px] text-[#657083]">
                    Browsers cannot decode raw RTSP directly. Supply your MediaMTX / go2rtc HLS or WebRTC bridge endpoint.
                  </p>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-[#9aa3b2]">
                  Username (Optional)
                </label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="h-10 w-full rounded-lg border border-white/10 bg-[#0b0d10] px-3 text-sm text-[#f3f5f8]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#9aa3b2]">
                  Password / Key (Optional)
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={editingCamera?.hasEncryptedSecret ? 'Stored in vault' : ''}
                  className="h-10 w-full rounded-lg border border-white/10 bg-[#0b0d10] px-3 text-sm text-[#f3f5f8]"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-[#9aa3b2]">
                  Description (Optional)
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Location or camera notes"
                  className="h-10 w-full rounded-lg border border-white/10 bg-[#0b0d10] px-3 text-sm text-[#f3f5f8]"
                />
              </div>
            </div>

            {formError && <p className="text-xs text-red-400">{formError}</p>}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg border border-white/10 px-4 py-2 text-xs font-medium text-[#9aa3b2] hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#3b82f6] px-4 py-2 text-xs font-medium text-white hover:bg-[#2563eb]"
              >
                Save Camera
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
